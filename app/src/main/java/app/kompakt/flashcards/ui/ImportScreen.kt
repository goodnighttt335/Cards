package app.kompakt.flashcards.ui

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.core.content.ContextCompat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.R
import app.kompakt.flashcards.core.DeckParser
import app.kompakt.flashcards.core.ImportReport
import app.kompakt.flashcards.core.exportZip
import app.kompakt.flashcards.data.ApkgImport
import app.kompakt.flashcards.data.FolderImport
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.OfflineAudioPack
import app.kompakt.flashcards.data.SettingsStore
import com.mudita.mmd.components.text.TextMMD
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.DateFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Bringing cards in from files on the phone, and saving them out again. Shared by the
 * public Import page and the personal Sync page.
 */
class Importer internal constructor(
    private val context: Context,
    private val store: LibraryStore,
    private val scope: CoroutineScope,
) {
    /** Called after "导出全部卡片" saves successfully (to remember the backup date). */
    internal var onExported: () -> Unit = {}
    var report by mutableStateOf<ImportReport?>(null)
        private set
    var time by mutableStateOf<Long?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var exportNote by mutableStateOf<String?>(null)
        private set
    var audioNote by mutableStateOf<String?>(null)
        private set
    var lastFolder by mutableStateOf(FolderImport.lastFolder(context))
        private set
    val lastFolderName: String? get() = lastFolder?.let { FolderImport.folderName(context, it) }

    internal var pickFiles: () -> Unit = {}
    internal var pickFolder: () -> Unit = {}
    internal var saveExport: () -> Unit = {}

    fun chooseFiles() = pickFiles()
    fun chooseFolder() = pickFolder()
    fun exportAll() {
        exportNote = null
        saveExport()
    }

    /** Records the result of an import. */
    fun received(r: ImportReport) {
        report = r
        time = System.currentTimeMillis()
    }

    internal fun importFiles(uris: List<Uri>) = run("无法读取所选文件。") {
        val audioPack = OfflineAudioPack(context.applicationContext)
        val apkgUris = mutableListOf<Uri>()
        val otherUris = mutableListOf<Uri>()
        for (uri in uris) {
            val name = FolderImport.displayName(context, uri)
            if (name?.endsWith(".apkg", ignoreCase = true) == true) apkgUris += uri else otherUris += uri
        }
        val incoming = FolderImport.readFiles(context, otherUris).toMutableList()
        var audioClips = 0
        for (uri in apkgUris) {
            val res = ApkgImport.import(context, uri, audioPack, ApkgImport.existingDeckPaths(store.data.value))
            incoming += res.files
            audioClips += res.audioClips
        }
        audioNote = if (audioClips > 0) "同时导入了 $audioClips 条单词发音。" else null
        store.importFiles(incoming)
    }

    fun importFolder(uri: Uri) = run("无法读取所选文件夹。") {
        audioNote = null
        store.importFiles(FolderImport.read(context, uri))
    }

    internal fun importLocalFolder(dir: File) = run("无法读取所选文件夹。") {
        audioNote = null
        store.importFiles(FolderImport.readDirectory(dir))
    }

    internal fun writeExportToLocalFile(fileName: String) {
        scope.launch {
            busy = true
            val savedPath = withContext(Dispatchers.IO) {
                runCatching {
                    val bytes = store.data.value.exportZip()
                    val dir = context.getExternalFilesDir(null) ?: context.filesDir
                    val out = File(dir, fileName)
                    out.writeBytes(bytes)
                    out.absolutePath
                }.getOrNull()
            }
            busy = false
            if (savedPath != null) onExported()
            exportNote = if (savedPath != null) {
                "已将全部卡片保存到：$savedPath"
            } else {
                "无法保存文件。"
            }
        }
    }

    internal fun rememberFolder(uri: Uri) {
        FolderImport.rememberFolder(context, uri)
        lastFolder = uri
    }

    internal fun writeExport(uri: Uri) {
        scope.launch {
            busy = true
            val ok = withContext(Dispatchers.IO) {
                runCatching {
                    val bytes = store.data.value.exportZip()
                    context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("no stream")
                }.isSuccess
            }
            busy = false
            if (ok) onExported()
            exportNote = if (ok) {
                "已将全部卡片保存到「${FolderImport.displayName(context, uri) ?: "Cards.zip"}」。"
            } else {
                "无法保存文件。"
            }
        }
    }

    private fun run(failure: String, work: () -> ImportReport) {
        scope.launch {
            busy = true
            val result = withContext(Dispatchers.IO) { runCatching(work) }
            busy = false
            val report = result.getOrElse { error ->
                audioNote = null
                ImportReport(warnings = listOf(error.message ?: failure))
            }
            received(report)
        }
    }
}

@Composable
fun rememberImporter(store: LibraryStore, onExported: () -> Unit = {}): Importer {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val importer = remember { Importer(context.applicationContext, store, scope) }
    var localPickerMode by remember { mutableStateOf<LocalPickerMode?>(null) }
    var hasStoragePermission by remember { mutableStateOf(hasAllFilesAccess(context)) }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        hasStoragePermission = hasAllFilesAccess(context)
    }
    val manageStorageLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        hasStoragePermission = hasAllFilesAccess(context)
    }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) importer.importFiles(uris)
    }
    val folder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) {
            importer.rememberFolder(uri)
            importer.importFolder(uri)
        }
    }
    val export = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null) importer.writeExport(uri)
    }
    fun requestAllFilesAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val intent = Intent(
                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:${context.packageName}"),
            )
            runCatching { manageStorageLauncher.launch(intent) }
                .onFailure { permissionLauncher.launch(Manifest.permission.READ_EXTERNAL_STORAGE) }
        } else {
            permissionLauncher.launch(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }
    fun openLocalPicker(mode: LocalPickerMode) {
        hasStoragePermission = hasAllFilesAccess(context)
        localPickerMode = mode
    }
    importer.pickFiles = {
        // Plain text, spreadsheets and zips; "*/*" too, since some file managers label .txt oddly.
        try {
            files.launch(arrayOf("text/*", "application/zip", "application/x-zip-compressed", "*/*"))
        } catch (_: ActivityNotFoundException) {
            openLocalPicker(LocalPickerMode.FILE)
        }
    }
    importer.pickFolder = {
        try {
            folder.launch(null)
        } catch (_: ActivityNotFoundException) {
            openLocalPicker(LocalPickerMode.FOLDER)
        }
    }
    importer.onExported = onExported
    importer.saveExport = {
        val fileName = "Cards-${SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())}.zip"
        try {
            export.launch(fileName)
        } catch (_: ActivityNotFoundException) {
            importer.writeExportToLocalFile(fileName)
        }
    }
    localPickerMode?.let { mode ->
        LocalStoragePickerDialog(
            mode = mode,
            hasStoragePermission = hasStoragePermission,
            onRequestPermission = ::requestAllFilesAccess,
            onPickFile = { file ->
                localPickerMode = null
                importer.importFiles(listOf(Uri.fromFile(file)))
            },
            onPickFolder = { dir ->
                localPickerMode = null
                importer.importLocalFolder(dir)
            },
            onDismiss = { localPickerMode = null },
        )
    }
    return importer
}

private enum class LocalPickerMode { FILE, FOLDER }

@Composable
private fun LocalStoragePickerDialog(
    mode: LocalPickerMode,
    hasStoragePermission: Boolean,
    onRequestPermission: () -> Unit,
    onPickFile: (File) -> Unit,
    onPickFolder: (File) -> Unit,
    onDismiss: () -> Unit,
) {
    val root = remember { Environment.getExternalStorageDirectory() }
    var currentDir by remember {
        mutableStateOf(
            File(root, "Download").takeIf { it.isDirectory } ?: root,
        )
    }
    val entries = remember(currentDir, hasStoragePermission) {
        val list = currentDir.listFiles()?.toList().orEmpty()
            .filter { !it.name.startsWith(".") }
            .filter { f ->
                if (f.isDirectory) true
                else if (mode == LocalPickerMode.FOLDER) false
                else isImportableFile(f.name)
            }
            .sortedWith(compareBy<File> { !it.isDirectory }.thenBy(String.CASE_INSENSITIVE_ORDER) { it.name })
        list
    }
    DialogFrame(onDismiss = onDismiss) {
        TextMMD(
            text = if (mode == LocalPickerMode.FILE) "选择导入文件" else "选择导入文件夹",
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold,
        )
        Spacer(Modifier.height(4.dp))
        TextMMD(text = currentDir.absolutePath, fontSize = 13.sp, color = MutedText)
        if (!hasStoragePermission) {
            Spacer(Modifier.height(8.dp))
            SecondaryButton("授权读取存储空间", onRequestPermission)
        }
        Spacer(Modifier.height(10.dp))
        if (currentDir != root && currentDir.parentFile != null) {
            TextMMD(
                text = "← 返回上级目录",
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { currentDir = currentDir.parentFile ?: root }
                    .padding(vertical = 8.dp),
            )
            ListDivider()
        }
        LazyColumn(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 280.dp),
        ) {
            if (entries.isEmpty()) {
                item {
                    TextMMD(
                        text = if (mode == LocalPickerMode.FILE) "当前目录没有可导入的文件（.apkg / .zip / .txt / .csv）" else "当前目录没有子文件夹",
                        fontSize = 14.sp,
                        color = MutedText,
                        modifier = Modifier.padding(vertical = 16.dp),
                    )
                }
            } else {
                items(entries, key = { it.absolutePath }) { entry ->
                    TextMMD(
                        text = if (entry.isDirectory) "📁 ${entry.name}" else entry.name,
                        fontSize = 16.sp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                if (entry.isDirectory) currentDir = entry
                                else onPickFile(entry)
                            }
                            .padding(vertical = 10.dp),
                    )
                    ListDivider()
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        if (mode == LocalPickerMode.FOLDER) {
            PrimaryButton("导入当前文件夹", { onPickFolder(currentDir) })
            Spacer(Modifier.height(8.dp))
        }
        SecondaryButton("取消", onDismiss)
    }
}

private fun hasAllFilesAccess(context: Context): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Environment.isExternalStorageManager()
    } else {
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) ==
            PackageManager.PERMISSION_GRANTED
    }

private fun isImportableFile(name: String): Boolean {
    val ext = name.substringAfterLast('.', "").lowercase()
    return ext == "apkg" || ext == "zip" || DeckParser.isSupported(name)
}

/**
 * The public edition's Import page: two clear buttons up top, then short illustrated
 * guides — how to get files onto the phone, how to write cards, and how to keep a backup.
 */
@Composable
fun ImportScreen(store: LibraryStore, settingsStore: SettingsStore, nav: Navigator, showBack: Boolean) {
    val importer = rememberImporter(store, onExported = { settingsStore.markBackedUp() })
    ScreenScaffold(title = "同步与导入", onBack = if (showBack) nav::back else null) {
        Column(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = ScreenPadding),
        ) {
            WebDavSyncSection(store)
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp, bottom = 22.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                TextMMD(text = "导入卡片", fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                Spacer(Modifier.height(8.dp))
                TextMMD(
                    text = "在电脑上制作卡片文件，复制到此设备后，在这里选择文件。",
                    fontSize = 16.sp,
                    lineHeight = 22.sp,
                    textAlign = TextAlign.Center,
                )
            }
            ImportButtons(importer)
            ImportResult(importer)

            GuideHeading("导入步骤")
            Step(1, "编写卡片", "用文本编辑器写卡片，或把表格另存为 .csv。格式见下方「卡片格式」。")
            Step(2, "复制到此设备", "用 USB 线连接电脑后复制文件，也可以通过邮件在此设备上下载。")
            Step(3, "选择文件", "点「选择文件」导入 .txt、.csv 或 .zip，也可以选择整个文件夹。每个文件会成为一个牌组。")
            Step(4, "随时更新", "修改文件后重新导入即可更新牌组，已有学习进度会保留。")
            Tip(
                R.drawable.ic_info,
                "Mudita Kompakt 用户请先在系统设置里开启 USB 文件传输。电脑端可能需要 Mudita Center 等传输工具。",
            )

            GuideHeading("卡片格式")
            TextMMD(
                text = "每个牌组保存为单独的纯文本文件，文件名就是牌组名。",
                fontSize = 16.sp,
                lineHeight = 22.sp,
            )
            Spacer(Modifier.height(14.dp))
            FormatGuide()

            GuideHeading("备份词库")
            TextMMD(
                text = "将全部牌组连同文件夹打包为一个 .zip，可在其他设备导入这些卡片。",
                fontSize = 16.sp,
                lineHeight = 22.sp,
            )
            Spacer(Modifier.height(14.dp))
            importer.exportNote?.let {
                TextMMD(text = it, fontSize = 14.sp, color = MutedText)
                Spacer(Modifier.height(10.dp))
            }
            PrimaryButton("导出全部卡片", importer::exportAll, enabled = !importer.busy)
            Spacer(Modifier.height(32.dp))
        }
    }
}

/** Choose files (filled) and Choose a folder, plus "Import … again" for the last folder. */
@Composable
fun ImportButtons(importer: Importer) {
    PrimaryButton("选择文件", importer::chooseFiles, enabled = !importer.busy)
    Spacer(Modifier.height(6.dp))
    TextMMD(
        text = ".txt  ·  .csv  ·  .zip  ·  .apkg",
        fontSize = 14.sp,
        color = MutedText,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
    Spacer(Modifier.height(12.dp))
    SecondaryButton("选择文件夹", importer::chooseFolder, enabled = !importer.busy)
    val again = importer.lastFolder
    val againName = importer.lastFolderName
    if (again != null && againName != null) {
        Spacer(Modifier.height(10.dp))
        SecondaryButton("重新导入「$againName」", { importer.importFolder(again) }, enabled = !importer.busy)
    }
}

/** What the last import did, in a quiet outlined box. */
@Composable
fun ImportResult(importer: Importer) {
    val report = importer.report
    if (!importer.busy && report == null) return
    Spacer(Modifier.height(18.dp))
    Column(
        Modifier
            .fillMaxWidth()
            .border(1.5.dp, MaterialTheme.colorScheme.onSurface, RoundedCornerShape(12.dp))
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (importer.busy || report == null) {
            TextMMD(text = "正在导入…", fontSize = 17.sp)
            return@Column
        }
        val ok = report.cardsTotal > 0 || report.decksRemoved > 0
        TextMMD(text = if (ok) "导入成功 ✓" else "没有导入卡片", fontSize = 19.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        TextMMD(
            text = if (ok) report.summary else "未找到牌组文件。请选择 .txt、.csv、.apkg 或包含牌组的 .zip。",
            fontSize = 15.sp,
            textAlign = TextAlign.Center,
        )
        importer.audioNote?.let {
            Spacer(Modifier.height(4.dp))
            TextMMD(text = it, fontSize = 14.sp, textAlign = TextAlign.Center)
        }
        importer.time?.let {
            TextMMD(text = "导入时间：" + DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(it)), fontSize = 13.sp, color = MutedText)
        }
        if (report.warnings.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            report.warnings.take(2).forEach { TextMMD(text = it, fontSize = 13.sp, color = MutedText, textAlign = TextAlign.Center) }
            val more = report.warnings.size - 2
            if (more > 0) TextMMD(text = "另有 $more 行被跳过。", fontSize = 13.sp, color = MutedText)
        }
    }
}

/** The four ways to write cards, each as a small card with an example. */
@Composable
fun FormatGuide() {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        GuideCard(
            title = "一行一卡",
            sample = "光合作用 :: 利用光能合成有机物\n- 有丝分裂 :: 一种细胞分裂方式\n渗透 :: 水通过半透膜移动",
            caption = "在同一行内用 :: 分隔正反面，行首可以加「- 」。",
        )
        GuideCard(
            title = "多行卡片",
            sample = "Q: 什么是蒸发？\nA: 液体从表面\n变为气体的过程。",
            caption = "正面以 Q: 开头，反面以 A: 开头。两张卡之间留一行空行。",
        )
        GuideCard(
            title = "加粗和斜体",
            sample = "渗透 :: **水**通过半透膜移动\n*生物学示例*",
            caption = "用 ** 包住文字表示加粗，用 * 表示斜体。编辑卡片时也可以点 B 或 I。",
        )
        GuideCard(
            title = "从表格导入",
            sample = "Front,Back\ngato,猫\nperro,狗",
            caption = "另存为 .csv，A 列是正面，B 列是反面。",
        )
        GuideCard(
            title = "从 Anki 导入",
            sample = "文件 → 导出…\n纯文本笔记 (.txt)\n✓ 包含牌组名称\n✓ 包含笔记模板名称",
            caption = "在这里导入导出的 .txt。Anki 的牌组会转换成牌组和文件夹，每个填空会单独生成一张卡。图片和音频会省略。",
        )
        GuideCard(
            title = "文件夹",
            sample = "科学/\n  生物/\n    细胞.txt\n西班牙语.csv",
            caption = "电脑上的文件夹会保留层级。以 # 开头的行会被忽略，可用于写标题。",
        )
    }
}

@Composable
private fun GuideHeading(text: String) {
    Spacer(Modifier.height(36.dp))
    TextMMD(text = text, fontSize = 21.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(14.dp))
}

/** A numbered step: a black circle with the number, then a bold title and a line or two. */
@Composable
private fun Step(number: Int, title: String, body: String) {
    Row(Modifier.padding(bottom = 16.dp)) {
        Box(
            Modifier
                .size(30.dp)
                .background(MaterialTheme.colorScheme.onSurface, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            TextMMD(text = number.toString(), fontSize = 16.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.surface)
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            TextMMD(text = title, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(3.dp))
            TextMMD(text = body, fontSize = 15.sp, lineHeight = 21.sp)
        }
    }
}

/** A side note with an icon, in a light outlined box. */
@Composable
private fun Tip(@DrawableRes icon: Int, text: String) {
    val ink = MaterialTheme.colorScheme.onSurface
    Row(
        Modifier
            .fillMaxWidth()
            .drawBehind {
                // A dotted outline, like the dotted dividers elsewhere.
                val stroke = 1.5.dp.toPx()
                drawRoundRect(
                    color = ink,
                    topLeft = Offset(stroke / 2, stroke / 2),
                    size = Size(size.width - stroke, size.height - stroke),
                    cornerRadius = CornerRadius(10.dp.toPx()),
                    style = Stroke(
                        width = stroke,
                        cap = StrokeCap.Round,
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(0.01f, 4.5.dp.toPx()), 0f),
                    ),
                )
            }
            .padding(14.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(12.dp))
        TextMMD(text = text, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.weight(1f))
    }
}

/** One format: a title, the example in a grey code box, and a short caption. */
@Composable
private fun GuideCard(title: String, sample: String, caption: String) {
    Column(
        Modifier
            .fillMaxWidth()
            .border(1.5.dp, MaterialTheme.colorScheme.onSurface, RoundedCornerShape(12.dp))
            .padding(16.dp),
    ) {
        TextMMD(text = title, fontSize = 17.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(10.dp))
        Box(
            Modifier
                .fillMaxWidth()
                .background(CodeBackground, RoundedCornerShape(8.dp))
                .padding(horizontal = 12.dp, vertical = 10.dp),
        ) {
            TextMMD(text = sample, fontSize = 14.sp, lineHeight = 20.sp, fontFamily = FontFamily.Monospace)
        }
        Spacer(Modifier.height(10.dp))
        TextMMD(text = caption, fontSize = 15.sp, lineHeight = 21.sp)
    }
}

private val CodeBackground: Color
    @Composable
    get() = if (MaterialTheme.colorScheme.surface.luminance() < 0.5f) Color(0xFF262626) else Color(0xFFEFEFEF)
