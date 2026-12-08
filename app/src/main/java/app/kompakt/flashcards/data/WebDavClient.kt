package app.kompakt.flashcards.data

import android.util.Base64
import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.File
import java.io.IOException
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.ProtocolException
import java.net.Socket
import java.net.URI
import java.net.URL
import java.nio.charset.StandardCharsets
import javax.net.ssl.SSLSocketFactory

data class WebDavConfig(
    val serverUrl: String = DEFAULT_SERVER_URL,
    val username: String = "",
    val password: String = "",
    val remoteFolder: String = DEFAULT_FOLDER,
) {
    val isConfigured: Boolean
        get() = serverUrl.isNotBlank() && username.isNotBlank() && password.isNotBlank()

    companion object {
        const val DEFAULT_SERVER_URL = "https://dav.jianguoyun.com/dav/"
        const val DEFAULT_FOLDER = "CardsSync"
    }
}

class WebDavException(message: String) : IOException(message)

data class RemoteMeta(val size: Long, val etag: String?)

data class ConditionalBytes(val notModified: Boolean, val bytes: ByteArray?, val etag: String?)

internal object WebDavClient {

    private const val CONNECT_TIMEOUT_MS = 15_000
    private const val READ_TIMEOUT_MS = 45_000

    fun testConnection(config: WebDavConfig) {
        ensureFolder(config)
        val url = folderUrl(config)
        val propfindBody =
            """<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>"""
        val (code, message) = sendCustomMethod(
            config = config,
            url = url,
            method = "PROPFIND",
            headers = mapOf("Depth" to "0", "Content-Type" to "application/xml; charset=utf-8"),
            body = propfindBody.toByteArray(StandardCharsets.UTF_8),
        )
        checkAuth(code, message)
        if (code !in 200..299) {
            throw WebDavException("连接目录失败（HTTP $code $message）")
        }
    }

    fun getText(config: WebDavConfig, fileName: String): String? {
        val conn = open(config, fileUrl(config, fileName), "GET")
        try {
            val code = conn.responseCode
            val msg = conn.responseMessage.orEmpty()
            checkAuth(code, msg)
            if (code == 404) return null
            if (code !in 200..299) {
                throw WebDavException("下载 $fileName 失败（HTTP $code $msg）")
            }
            return conn.inputStream.bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    fun putText(config: WebDavConfig, fileName: String, content: String) {
        ensureFolder(config)
        val bytes = content.toByteArray(StandardCharsets.UTF_8)
        val conn = open(config, fileUrl(config, fileName), "PUT", "application/json; charset=utf-8")
        try {
            conn.doOutput = true
            conn.setFixedLengthStreamingMode(bytes.size)
            conn.outputStream.use { it.write(bytes) }
            val code = conn.responseCode
            val msg = conn.responseMessage.orEmpty()
            checkAuth(code, msg)
            if (code !in 200..299) {
                throw WebDavException("上传 $fileName 失败（HTTP $code $msg）")
            }
        } finally {
            conn.disconnect()
        }
    }

    fun headSize(config: WebDavConfig, fileName: String): Long? =
        headMeta(config, fileName)?.size

    fun headMeta(config: WebDavConfig, fileName: String): RemoteMeta? {
        val conn = open(config, fileUrl(config, fileName), "HEAD")
        try {
            val code = conn.responseCode
            val msg = conn.responseMessage.orEmpty()
            checkAuth(code, msg)
            if (code == 404) return null
            if (code !in 200..299) {
                throw WebDavException("检查 $fileName 失败（HTTP $code $msg）")
            }
            val len = conn.contentLengthLong
            val etag = conn.getHeaderField("ETag")?.trim()?.ifEmpty { null }
            return RemoteMeta(if (len >= 0L) len else -1L, etag)
        } finally {
            conn.disconnect()
        }
    }

    fun getBytes(config: WebDavConfig, fileName: String): Pair<ByteArray, String?>? {
        val conn = open(config, fileUrl(config, fileName), "GET")
        try {
            val code = conn.responseCode
            val msg = conn.responseMessage.orEmpty()
            checkAuth(code, msg)
            if (code == 404) return null
            if (code !in 200..299) {
                throw WebDavException("下载 $fileName 失败（HTTP $code $msg）")
            }
            val bytes = conn.inputStream.use { it.readBytes() }
            val etag = conn.getHeaderField("ETag")?.trim()?.ifEmpty { null }
            return bytes to etag
        } finally {
            conn.disconnect()
        }
    }

    /** Conditional GET: 304 means the file is unchanged and no body is transferred. */
    fun getBytesIfChanged(
        config: WebDavConfig,
        fileName: String,
        ifNoneMatch: String,
    ): ConditionalBytes? {
        val conn = open(config, fileUrl(config, fileName), "GET").apply {
            setRequestProperty("If-None-Match", ifNoneMatch)
        }
        try {
            val code = conn.responseCode
            val msg = conn.responseMessage.orEmpty()
            checkAuth(code, msg)
            if (code == 404) return null
            if (code == 304) return ConditionalBytes(true, null, ifNoneMatch)
            if (code !in 200..299) {
                throw WebDavException("下载 $fileName 失败（HTTP $code $msg）")
            }
            val bytes = conn.inputStream.use { it.readBytes() }
            val etag = conn.getHeaderField("ETag")?.trim()?.ifEmpty { null }
            return ConditionalBytes(false, bytes, etag)
        } finally {
            conn.disconnect()
        }
    }

    fun putBytes(
        config: WebDavConfig,
        fileName: String,
        bytes: ByteArray,
        contentType: String = "application/gzip",
    ): String? {
        ensureFolder(config)
        val conn = open(config, fileUrl(config, fileName), "PUT", contentType)
        try {
            conn.doOutput = true
            conn.setFixedLengthStreamingMode(bytes.size)
            conn.outputStream.use { it.write(bytes) }
            val code = conn.responseCode
            val msg = conn.responseMessage.orEmpty()
            checkAuth(code, msg)
            if (code !in 200..299) {
                throw WebDavException("上传 $fileName 失败（HTTP $code $msg）")
            }
            return conn.getHeaderField("ETag")?.trim()?.ifEmpty { null }
        } finally {
            conn.disconnect()
        }
    }

    fun uploadFile(config: WebDavConfig, fileName: String, source: File) {
        ensureFolder(config)
        val conn = open(config, fileUrl(config, fileName), "PUT", "application/zip")
        try {
            conn.doOutput = true
            conn.setFixedLengthStreamingMode(source.length())
            source.inputStream().buffered().use { input ->
                conn.outputStream.buffered().use { output ->
                    input.copyTo(output, bufferSize = 64 * 1024)
                }
            }
            val code = conn.responseCode
            val msg = conn.responseMessage.orEmpty()
            checkAuth(code, msg)
            if (code !in 200..299) {
                throw WebDavException("上传 $fileName 失败（HTTP $code $msg）")
            }
        } finally {
            conn.disconnect()
        }
    }

    fun downloadToFile(config: WebDavConfig, fileName: String, dest: File): Boolean {
        val conn = open(config, fileUrl(config, fileName), "GET")
        try {
            val code = conn.responseCode
            val msg = conn.responseMessage.orEmpty()
            checkAuth(code, msg)
            if (code == 404) return false
            if (code !in 200..299) {
                throw WebDavException("下载 $fileName 失败（HTTP $code $msg）")
            }
            BufferedInputStream(conn.inputStream).use { input ->
                dest.outputStream().buffered().use { output ->
                    input.copyTo(output, bufferSize = 64 * 1024)
                }
            }
            return true
        } finally {
            conn.disconnect()
        }
    }

    fun ensureFolder(config: WebDavConfig) {
        val base = normalizedServer(config.serverUrl)
        val segments = config.remoteFolder.split('/').map { it.trim() }.filter { it.isNotEmpty() }
        var current = base
        for (segment in segments) {
            current = "$current$segment/"
            val (code, msg) = sendCustomMethod(config, current, "MKCOL")
            checkAuth(code, msg)
            if (code !in 200..299 && code != 405) {
                throw WebDavException("创建远端目录失败（HTTP $code $msg）")
            }
        }
    }

    private fun open(
        config: WebDavConfig,
        url: String,
        method: String,
        contentType: String? = null,
    ): HttpURLConnection {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            instanceFollowRedirects = true
            requestMethod = method
            setRequestProperty("Authorization", authHeader(config))
            if (contentType != null) setRequestProperty("Content-Type", contentType)
        }
        return conn
    }

    /**
     * Sends WebDAV-specific HTTP methods (MKCOL, PROPFIND). Tries [HttpURLConnection] first and
     * falls back to a minimal HTTP/1.1 socket request when Android rejects non-standard method names.
     */
    private fun sendCustomMethod(
        config: WebDavConfig,
        url: String,
        method: String,
        headers: Map<String, String> = emptyMap(),
        body: ByteArray? = null,
    ): Pair<Int, String> {
        try {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                instanceFollowRedirects = false
                requestMethod = method
                setRequestProperty("Authorization", authHeader(config))
                headers.forEach { (k, v) -> setRequestProperty(k, v) }
                if (body != null) {
                    doOutput = true
                    setFixedLengthStreamingMode(body.size)
                }
            }
            try {
                if (body != null) conn.outputStream.use { it.write(body) }
                return conn.responseCode to conn.responseMessage.orEmpty()
            } finally {
                conn.disconnect()
            }
        } catch (_: ProtocolException) {
            return sendRawHttpMethod(config, url, method, headers, body)
        }
    }

    private fun sendRawHttpMethod(
        config: WebDavConfig,
        url: String,
        method: String,
        headers: Map<String, String>,
        body: ByteArray?,
    ): Pair<Int, String> {
        val uri = URI(url)
        val isHttps = uri.scheme.equals("https", ignoreCase = true)
        val port = if (uri.port > 0) uri.port else if (isHttps) 443 else 80
        val host = uri.host ?: throw WebDavException("无效的服务器地址：$url")
        val path = (uri.rawPath ?: "/").ifEmpty { "/" } + (uri.rawQuery?.let { "?$it" } ?: "")

        val socket: Socket = if (isHttps) {
            SSLSocketFactory.getDefault().createSocket(host, port)
        } else {
            Socket(host, port)
        }
        socket.soTimeout = READ_TIMEOUT_MS
        socket.use { sock ->
            val req = buildString {
                append("$method $path HTTP/1.1\r\n")
                append("Host: $host\r\n")
                append("Authorization: ${authHeader(config)}\r\n")
                append("Connection: close\r\n")
                headers.forEach { (k, v) -> append("$k: $v\r\n") }
                append("Content-Length: ${body?.size ?: 0}\r\n")
                append("\r\n")
            }
            val out = sock.getOutputStream()
            out.write(req.toByteArray(StandardCharsets.US_ASCII))
            if (body != null) out.write(body)
            out.flush()

            val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.US_ASCII))
            val statusLine = reader.readLine() ?: throw WebDavException("服务器未返回响应")
            val parts = statusLine.split(' ', limit = 3)
            val code = parts.getOrNull(1)?.toIntOrNull() ?: throw WebDavException("无法解析响应：$statusLine")
            val msg = parts.getOrNull(2).orEmpty()
            return code to msg
        }
    }

    private fun authHeader(config: WebDavConfig): String {
        val token = "${config.username.trim()}:${config.password}".toByteArray(StandardCharsets.UTF_8)
        return "Basic " + Base64.encodeToString(token, Base64.NO_WRAP)
    }

    private fun checkAuth(code: Int, message: String) {
        if (code == 401 || code == 403) {
            throw WebDavException("认证失败（HTTP $code）：请检查账号，坚果云需使用「第三方应用密码」而非登录密码。")
        }
        if (code >= 500) {
            throw WebDavException("WebDAV 服务器错误（HTTP $code $message）")
        }
    }

    private fun normalizedServer(raw: String): String {
        val trimmed = raw.trim().ifEmpty { WebDavConfig.DEFAULT_SERVER_URL }
        return if (trimmed.endsWith("/")) trimmed else "$trimmed/"
    }

    private fun folderUrl(config: WebDavConfig): String {
        val base = normalizedServer(config.serverUrl)
        val segments = config.remoteFolder.split('/').map { it.trim() }.filter { it.isNotEmpty() }
        return if (segments.isEmpty()) base else base + segments.joinToString("/") + "/"
    }

    private fun fileUrl(config: WebDavConfig, fileName: String): String =
        folderUrl(config) + fileName.trimStart('/')
}
