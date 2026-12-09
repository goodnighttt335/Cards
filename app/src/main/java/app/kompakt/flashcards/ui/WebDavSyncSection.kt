package app.kompakt.flashcards.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.WebDavConfig
import app.kompakt.flashcards.data.WebDavSyncStore
import com.mudita.mmd.components.text.TextMMD
import com.mudita.mmd.components.text_field.TextFieldMMD
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

@Composable
fun WebDavSyncSection(store: LibraryStore) {
    val context = LocalContext.current
    val syncStore = remember(context) { WebDavSyncStore(context) }
    val status by syncStore.status.collectAsState()
    val scope = rememberCoroutineScope()

    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var showConfig by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 20.dp, bottom = 18.dp)
            .border(1.5.dp, MaterialTheme.colorScheme.onSurface, RoundedCornerShape(12.dp))
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        TextMMD(text = "云同步（WebDAV · 坚果云）", fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        if (status.config.isConfigured) {
            TextMMD(
                text = "账号：${status.config.username} · 目录：/${status.config.remoteFolder}/",
                fontSize = 14.sp,
                color = MutedText,
                textAlign = TextAlign.Center,
            )
            if (status.lastSyncAt > 0L) {
                val timeStr = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT)
                    .format(Date(status.lastSyncAt))
                TextMMD(
                    text = "上次同步：$timeStr",
                    fontSize = 13.sp,
                    color = MutedText,
                    textAlign = TextAlign.Center,
                )
            }
            val displayNote = message ?: status.lastSummary
            if (!displayNote.isNullOrBlank()) {
                Spacer(Modifier.height(8.dp))
                TextMMD(
                    text = displayNote,
                    fontSize = 14.sp,
                    textAlign = TextAlign.Center,
                )
            }
            Spacer(Modifier.height(14.dp))
            PrimaryButton(
                text = if (busy) "正在同步…" else "立即同步",
                enabled = !busy,
                onClick = {
                    busy = true
                    message = "正在连接并合并词库…"
                    scope.launch {
                        val res = syncStore.syncLibrary(store)
                        message = res.fold(
                            onSuccess = { it },
                            onFailure = { "同步失败：${it.message ?: it.javaClass.simpleName}" },
                        )
                        busy = false
                    }
                },
            )
            Spacer(Modifier.height(10.dp))
            SecondaryButton(
                text = "同步离线音频包",
                enabled = !busy,
                onClick = {
                    busy = true
                    message = "正在检查离线音频包…"
                    scope.launch {
                        val res = syncStore.syncAudioPack(context)
                        message = res.fold(
                            onSuccess = { it },
                            onFailure = {
                                android.util.Log.e("WebDavSync", "syncAudioPack failed", it)
                                "音频同步失败：${it.message ?: it.javaClass.simpleName}"
                            },
                        )
                        busy = false
                    }
                },
            )
            Spacer(Modifier.height(6.dp))
            SeeMoreLink("修改 WebDAV 配置") { showConfig = true }
        } else {
            TextMMD(
                text = "支持坚果云、Alist 等 WebDAV 服务，多设备双向合并学习进度、收藏与卡片。",
                fontSize = 14.sp,
                color = MutedText,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(14.dp))
            PrimaryButton("配置坚果云 / WebDAV", { showConfig = true })
        }
    }

    if (showConfig) {
        WebDavConfigDialog(
            initial = status.config,
            onTest = { cfg -> syncStore.testConnection(cfg) },
            onSave = { cfg ->
                syncStore.updateConfig(cfg)
                showConfig = false
                message = "配置已保存，可点击「立即同步」。"
            },
            onDismiss = { showConfig = false },
        )
    }
}

@Composable
private fun WebDavConfigDialog(
    initial: WebDavConfig,
    onTest: suspend (WebDavConfig) -> Result<String>,
    onSave: (WebDavConfig) -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var server by remember { mutableStateOf(initial.serverUrl) }
    var username by remember { mutableStateOf(initial.username) }
    var password by remember { mutableStateOf(initial.password) }
    var showPassword by remember { mutableStateOf(false) }
    var folder by remember { mutableStateOf(initial.remoteFolder) }
    var testing by remember { mutableStateOf(false) }
    var testMessage by remember { mutableStateOf<String?>(null) }

    fun currentConfig() = WebDavConfig(
        serverUrl = server,
        username = username,
        password = password,
        remoteFolder = folder,
    )

    DialogFrame(onDismiss = onDismiss) {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            TextMMD(text = "配置 WebDAV（坚果云）", fontSize = 20.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(6.dp))
            TextMMD(
                text = "坚果云请在网页端「账户信息 → 安全选项 → 第三方应用管理」添加应用密码，不要填登录密码。",
                fontSize = 13.sp,
                color = MutedText,
            )
            Spacer(Modifier.height(10.dp))
            TextFieldMMD(
                value = server,
                onValueChange = { server = it },
                singleLine = true,
                label = { TextMMD("服务器地址") },
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(8.dp))
            TextFieldMMD(
                value = username,
                onValueChange = { username = it },
                singleLine = true,
                label = { TextMMD("账号（邮箱）") },
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(8.dp))
            TextFieldMMD(
                value = password,
                onValueChange = { password = it },
                singleLine = true,
                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Password),
                label = { TextMMD("应用密码") },
                trailingIcon = {
                    TextMMD(
                        text = if (showPassword) "隐藏" else "显示",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier
                            .clickable { showPassword = !showPassword }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                },
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(8.dp))
            TextFieldMMD(
                value = folder,
                onValueChange = { folder = it },
                singleLine = true,
                label = { TextMMD("远端同步目录") },
                modifier = Modifier.fillMaxWidth(),
            )
            if (testMessage != null) {
                Spacer(Modifier.height(8.dp))
                TextMMD(text = testMessage!!, fontSize = 14.sp)
            }
            Spacer(Modifier.height(14.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                SecondaryButton(
                    text = if (testing) "测试中…" else "测试连接",
                    enabled = !testing,
                    modifier = Modifier.weight(1f),
                    onClick = {
                        testing = true
                        testMessage = "正在连接…"
                        scope.launch {
                            val res = onTest(currentConfig())
                            testMessage = res.fold(
                                onSuccess = { "✓ $it" },
                                onFailure = { "✗ ${it.message ?: it.javaClass.simpleName}" },
                            )
                            testing = false
                        }
                    },
                )
                PrimaryButton(
                    text = "保存",
                    enabled = !testing && currentConfig().isConfigured,
                    modifier = Modifier.weight(1f),
                    onClick = { onSave(currentConfig()) },
                )
            }
            Spacer(Modifier.height(6.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                SeeMoreLink("取消", onClick = onDismiss)
            }
        }
    }
}
