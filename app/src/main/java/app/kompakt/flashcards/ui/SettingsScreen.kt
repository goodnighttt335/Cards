package app.kompakt.flashcards.ui

import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.clickable
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import android.net.Uri
import android.content.Intent
import android.content.ActivityNotFoundException
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.BuildConfig
import app.kompakt.flashcards.R
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.NavTab
import app.kompakt.flashcards.data.SettingsStore
import app.kompakt.flashcards.data.SpellInputMode
import app.kompakt.flashcards.data.TextSize
import com.mudita.mmd.components.buttons.ButtonMMD
import com.mudita.mmd.components.buttons.OutlinedButtonMMD
import com.mudita.mmd.components.lazy.LazyColumnMMD
import com.mudita.mmd.components.text.TextMMD

@Composable
fun SettingsScreen(store: LibraryStore, settingsStore: SettingsStore, nav: Navigator) {
    val settings by settingsStore.settings.collectAsState()
    val importer = rememberImporter(store, onExported = { settingsStore.markBackedUp() })

    var editDailyLimit by remember { mutableStateOf(false) }
    if (editDailyLimit) {
        TextInputDialog(
            title = "每日新卡目标（0 表示不设目标）",
            initial = settings.dailyNewLimit.toString(),
            confirmLabel = "保存",
            validate = { text ->
                if (text.toIntOrNull()?.let { it >= 0 } == true) null else "请输入 0 或正整数。"
            },
            onConfirm = { text ->
                settingsStore.update { it.copy(dailyNewLimit = text.toInt()) }
                editDailyLimit = false
            },
            onDismiss = { editDailyLimit = false },
            keyboardType = KeyboardType.Number,
        )
    }
    var showAbout by remember { mutableStateOf(false) }
    if (showAbout) {
        AboutDialog(
            onShowWelcome = {
                showAbout = false
                settingsStore.update { it.copy(seenWelcome = false) }
            },
            onDismiss = { showAbout = false },
        )
    }

    ScreenScaffold(
        title = "设置",
        onBack = null,
        actions = { IconAction(R.drawable.ic_info, "关于 Cards") { showAbout = true } },
    ) {
        // One row per item, and the scroll-bar arrows move two rows at a time, so nothing is
        // skipped over unseen.
        LazyColumnMMD(modifier = Modifier.fillMaxSize(), scrollStep = 2) {
            item(key = "h-daily-study") { SectionHeader("学习", Modifier.padding(top = 0.dp)) }
            item(key = "daily-new-limit") {
                val limit = if (settings.dailyNewLimit == 0) "不设目标" else "${settings.dailyNewLimit} 张"
                Column(Modifier.padding(horizontal = ScreenPadding)) {
                    SeeMoreLink("每日新卡目标 · $limit", bold = false) { editDailyLimit = true }
                    TextMMD(text = "按每个牌组分别计算；达到目标后仍可继续学习新卡，到期复习照常。", fontSize = 14.sp, color = MutedText)
                }
            }
            item(key = "auto-play-audio") {
                SwitchRow(
                    title = "显示答案时自动播放音频",
                    subtitle = "翻面后自动朗读当前单词（需有本地录音或系统日语语音）。",
                    checked = settings.autoPlayAudio,
                ) { on -> settingsStore.update { it.copy(autoPlayAudio = on) } }
            }
            item(key = "spell-input-mode") {
                Column {
                    TextMMD(
                        text = "默写输入方式",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 10.dp, bottom = 8.dp),
                    )
                    Choice(
                        options = SpellInputMode.entries.map { it to it.label },
                        selected = settings.spellInputMode,
                    ) { mode -> settingsStore.update { it.copy(spellInputMode = mode) } }
                }
            }
            item(key = "spell-kanji-hint") {
                SwitchRow(
                    title = "拼写时允许汉字提示",
                    subtitle = "默写时可手动查看汉字，使用后会安排无提示回测。",
                    checked = settings.spellShowKanjiHint,
                ) { on -> settingsStore.update { it.copy(spellShowKanjiHint = on) } }
            }
            item(key = "h-display") { SectionHeader("显示") }
            item(key = "dark") {
                SwitchRow(
                    title = "深色模式",
                    subtitle = null,
                    checked = settings.darkMode,
                ) { on -> settingsStore.update { it.copy(darkMode = on) } }
            }
            item(key = "display-size") {
                Column {
                    TextMMD(
                        text = "界面大小",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 10.dp, bottom = 8.dp),
                    )
                    // −1 stands for "自定义", which keeps the current size and adds − / + below.
                    Choice(
                        options = listOf(100 to "默认", 115 to "大", 130 to "更大", -1 to "自定义"),
                        selected = if (settings.displayCustom) -1 else settings.displayScale,
                    ) { choice ->
                        settingsStore.update {
                            if (choice == -1) it.copy(displayCustom = true) else it.copy(displayScale = choice, displayCustom = false)
                        }
                    }
                    if (settings.displayCustom) {
                        ScaleStepper(settings.displayScale) { scale -> settingsStore.update { it.copy(displayScale = scale) } }
                    }
                }
            }
            item(key = "h-text") { SectionHeader("卡片文字") }
            item(key = "front") {
                SizeChoice("正面", settings.frontSize) { size -> settingsStore.update { it.copy(frontSize = size) } }
            }
            item(key = "back") {
                SizeChoice("反面", settings.backSize) { size -> settingsStore.update { it.copy(backSize = size) } }
            }
            item(key = "align") {
                Column {
                    TextMMD(
                        text = "对齐方式",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 10.dp, bottom = 8.dp),
                    )
                    Choice(
                        options = listOf(false to "居中", true to "左对齐"),
                        selected = settings.leftAlignCards,
                    ) { left -> settingsStore.update { it.copy(leftAlignCards = left) } }
                }
            }
            item(key = "h-double-tap") { SectionHeader("双击") }
            item(key = "double-tap") {
                Column {
                    TextMMD(
                        text = "双击文件夹或牌组时，以全屏进入：",
                        fontSize = 16.sp,
                        lineHeight = 22.sp,
                        modifier = Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 4.dp, bottom = 10.dp),
                    )
                    Choice(
                        options = listOf(true to "练习", false to "学习"),
                        selected = settings.doubleTapPractice,
                    ) { practice -> settingsStore.update { it.copy(doubleTapPractice = practice) } }
                }
            }
            item(key = "h-study") { SectionHeader("随机顺序") }
            item(key = "shuffle") {
                SwitchRow(
                    title = "打乱学习顺序",
                    subtitle = "先复习到期旧词再学新词；开启后在各阶段内打乱顺序，并从全部未学新词中随机抽取今日额度。",
                    checked = settings.shuffle,
                ) { on -> settingsStore.update { it.copy(shuffle = on) } }
            }
            item(key = "show-shuffle") {
                SwitchRow(
                    title = "显示随机顺序按钮",
                    subtitle = null,
                    checked = settings.showShuffleButton,
                ) { on -> settingsStore.update { it.copy(showShuffleButton = on) } }
            }
            item(key = "h-buttons") { SectionHeader("自定义设置") }
            item(key = "customize") {
                Box(Modifier.fillMaxWidth().padding(start = ScreenPadding - 12.dp, end = ScreenPadding, top = 2.dp, bottom = 2.dp)) {
                    SeeMoreLink("更多自定义选项", bold = false) { nav.go(Route.Customize) }
                }
            }
            item(key = "h-nav") { SectionHeader("导航栏") }
            item(key = "labels") {
                SwitchRow(
                    title = "显示文字标签",
                    subtitle = null,
                    checked = settings.showNavLabels,
                ) { on -> settingsStore.update { it.copy(showNavLabels = on) } }
            }
            item(key = "nav-help") {
                TextMMD(
                    text = "用箭头调整顺序。关闭开关可隐藏对应入口，首页和设置始终显示。",
                    fontSize = 14.sp,
                    modifier = Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 4.dp, bottom = 8.dp),
                )
            }
            itemsIndexed(settings.tabOrder, key = { _, tab -> "tab" + tab.name }) { index, tab ->
                NavTabRow(
                    tab = tab,
                    visible = tab !in settings.hiddenTabs,
                    canMoveUp = index > 0,
                    canMoveDown = index < settings.tabOrder.lastIndex,
                    onMove = { delta ->
                        settingsStore.update { s ->
                            val order = s.tabOrder.toMutableList()
                            val target = index + delta
                            if (target in order.indices) {
                                order[index] = order[target].also { order[target] = order[index] }
                            }
                            s.copy(tabOrder = order)
                        }
                    },
                    onVisibleChange = { show ->
                        settingsStore.update { s ->
                            s.copy(hiddenTabs = if (show) s.hiddenTabs - tab else s.hiddenTabs + tab)
                        }
                    },
                )
                if (index < settings.tabOrder.lastIndex) DottedDivider()
            }
            item(key = "h-backup") { SectionHeader("备份") }
            item(key = "backup-note") {
                val last = settings.lastBackupAt
                TextMMD(
                    text = if (last > 0) {
                        "上次备份：" + java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM).format(java.util.Date(last)) + "."
                    } else {
                        "将全部牌组连同文件夹打包为 .zip，可在其他设备导入这些卡片。"
                    },
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                    modifier = Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 4.dp, bottom = 10.dp),
                )
            }
            item(key = "backup-button") {
                Column(Modifier.padding(horizontal = ScreenPadding)) {
                    importer.exportNote?.let {
                        TextMMD(text = it, fontSize = 14.sp, color = MutedText)
                        Spacer(Modifier.height(8.dp))
                    }
                    PrimaryButton("导出全部卡片", importer::exportAll, enabled = !importer.busy)
                }
            }
            item(key = "backup-reminder") {
                SwitchRow(
                    title = "备份提醒",
                    subtitle = null,
                    checked = settings.backupReminder,
                ) { on -> settingsStore.update { it.copy(backupReminder = on) } }
            }
            if (settings.backupReminder) {
                item(key = "backup-often") {
                    Choice(
                        options = listOf(14 to "每两周", 30 to "每月"),
                        selected = settings.backupEveryDays,
                    ) { days -> settingsStore.update { it.copy(backupEveryDays = days) } }
                }
            }
            item(key = "end") { Spacer(Modifier.height(32.dp)) }
        }
    }
}

/** "Front: Small | Medium | Large" — the selected size is a filled MMD button. */
@Composable
private fun SizeChoice(label: String, selected: TextSize, onSelect: (TextSize) -> Unit) {
    Column(Modifier.padding(horizontal = ScreenPadding, vertical = 10.dp)) {
        TextMMD(text = label, fontSize = 18.sp, fontWeight = FontWeight.Medium)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextSize.entries.forEach { size ->
                val modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 44.dp)
                val padding = PaddingValues(horizontal = 4.dp, vertical = 6.dp)
                if (size == selected) {
                    ButtonMMD(onClick = { onSelect(size) }, modifier = modifier, contentPadding = padding) {
                        TextMMD(text = size.label, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    }
                } else {
                    OutlinedButtonMMD(border = inkBorder(), onClick = { onSelect(size) }, modifier = modifier, contentPadding = padding) {
                        TextMMD(text = size.label, fontSize = 16.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun SwitchRow(title: String, subtitle: String?, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = ScreenPadding, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            TextMMD(text = title, fontSize = 18.sp, fontWeight = FontWeight.Medium)
            if (subtitle != null) {
                Spacer(Modifier.height(2.dp))
                TextMMD(text = subtitle, fontSize = 14.sp)
            }
        }
        SmallSwitch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
private fun NavTabRow(
    tab: NavTab,
    visible: Boolean,
    canMoveUp: Boolean,
    canMoveDown: Boolean,
    onMove: (Int) -> Unit,
    onVisibleChange: (Boolean) -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(start = ScreenPadding, end = 8.dp, top = 2.dp, bottom = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            painter = painterResource(tab.icon()),
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.size(24.dp),
        )
        Spacer(Modifier.width(12.dp))
        TextMMD(
            text = tab.title,
            fontSize = 17.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (canMoveUp) {
            IconAction(R.drawable.ic_up, "上移${tab.title}", boxSize = 36.dp, iconSize = 20.dp) { onMove(-1) }
        } else {
            Spacer(Modifier.width(36.dp))
        }
        if (canMoveDown) {
            IconAction(R.drawable.ic_down, "下移${tab.title}", boxSize = 36.dp, iconSize = 20.dp) { onMove(1) }
        } else {
            Spacer(Modifier.width(36.dp))
        }
        Spacer(Modifier.width(4.dp))
        SmallSwitch(
            checked = visible,
            onCheckedChange = if (tab.hideable) onVisibleChange else null,
            enabled = tab.hideable,
        )
    }
}

/** Settings › Customize further: the Customization page — what shows on each page. */
@Composable
fun CustomizeScreen(settingsStore: SettingsStore, nav: Navigator) {
    val settings by settingsStore.settings.collectAsState()
    ScreenScaffold(title = "自定义设置", subtitle = "设置", onBack = nav::back) {
        LazyColumnMMD(modifier = Modifier.fillMaxSize(), scrollStep = 2) {
            item(key = "h-menu") {
                IconSectionHeader("学习与练习") {
                    Icon(
                        painter = painterResource(R.drawable.ic_play_filled),
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
            item(key = "show-play") {
                SwitchRow(
                    title = "显示 ▷ 按钮",
                    subtitle = null,
                    checked = settings.showPlayButton,
                ) { on -> settingsStore.update { it.copy(showPlayButton = on) } }
            }
            item(key = "play-home") {
                SwitchRow(
                    title = "在首页显示 ▷ 按钮",
                    subtitle = null,
                    checked = settings.showPlayOnHome,
                ) { on -> settingsStore.update { it.copy(showPlayOnHome = on) } }
            }
            item(key = "menu-study") {
                SwitchRow(
                    title = "在 ▷ 菜单显示「学习」",
                    subtitle = null,
                    checked = settings.menuStudy,
                ) { on -> settingsStore.update { it.copy(menuStudy = on) } }
            }
            item(key = "menu-practice") {
                SwitchRow(
                    title = "在 ▷ 菜单显示「练习」",
                    subtitle = null,
                    checked = settings.menuPractice,
                ) { on -> settingsStore.update { it.copy(menuPractice = on) } }
            }
            item(key = "tips-button") {
                SwitchRow(
                    title = "显示全屏提示按钮",
                    subtitle = null,
                    checked = settings.showTipsButton,
                ) { on -> settingsStore.update { it.copy(showTipsButton = on) } }
            }
            item(key = "h-full-screen") {
                IconSectionHeader("全屏选项") {
                    Icon(
                        painter = painterResource(R.drawable.ic_fullscreen),
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            item(key = "fs-note") {
                TextMMD(
                    text = "这些按钮会在翻出答案后显示。",
                    fontSize = 15.sp,
                    lineHeight = 21.sp,
                    color = MutedText,
                    modifier = Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 2.dp, bottom = 4.dp),
                )
            }
            item(key = "fs-edit") {
                SwitchRow(
                    title = "显示编辑按钮",
                    subtitle = null,
                    checked = settings.fullScreenEdit,
                ) { on -> settingsStore.update { it.copy(fullScreenEdit = on) } }
            }
            item(key = "fs-star") {
                SwitchRow(
                    title = "显示收藏按钮",
                    subtitle = null,
                    checked = settings.fullScreenStar,
                ) { on -> settingsStore.update { it.copy(fullScreenStar = on) } }
            }
            item(key = "fs-all-cards") {
                SwitchRow(
                    title = "显示全部卡片按钮",
                    subtitle = null,
                    checked = settings.fullScreenAllCards,
                ) { on -> settingsStore.update { it.copy(fullScreenAllCards = on) } }
            }
            item(key = "h-counts") { IconSectionHeader("数量显示") { NumberBadge() } }
            item(key = "show-cards") {
                SwitchRow(
                    title = "显示卡片数量",
                    subtitle = null,
                    checked = settings.showCardCount,
                ) { on -> settingsStore.update { it.copy(showCardCount = on) } }
            }
            item(key = "show-decks") {
                SwitchRow(
                    title = "显示牌组数量",
                    subtitle = null,
                    checked = settings.showDeckCount,
                ) { on -> settingsStore.update { it.copy(showDeckCount = on) } }
            }
            item(key = "show-new") {
                SwitchRow(
                    title = "显示新卡数量",
                    subtitle = null,
                    checked = settings.showNewCount,
                ) { on -> settingsStore.update { it.copy(showNewCount = on) } }
            }
            item(key = "show-due") {
                SwitchRow(
                    title = "显示到期卡片数量",
                    subtitle = null,
                    checked = settings.showDueCount,
                ) { on -> settingsStore.update { it.copy(showDueCount = on) } }
            }
            item(key = "end") { Spacer(Modifier.height(32.dp)) }
        }
    }
}

/** A section heading with a small picture before it. */
@Composable
private fun IconSectionHeader(text: String, top: androidx.compose.ui.unit.Dp = 24.dp, icon: @Composable () -> Unit) {
    Row(
        Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = top, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // A fixed-width slot, so the heading text lines up whatever the picture's width.
        Box(Modifier.width(34.dp), contentAlignment = Alignment.CenterStart) { icon() }
        Spacer(Modifier.width(6.dp))
        TextMMD(text = text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
    }
}

/** A little filled "123" tile, standing in for numbers. */
@Composable
private fun NumberBadge() {
    Box(
        Modifier
            .background(MaterialTheme.colorScheme.onSurface, RoundedCornerShape(5.dp))
            .padding(horizontal = 4.dp, vertical = 1.dp),
        contentAlignment = Alignment.Center,
    ) {
        TextMMD(text = "123", fontSize = 12.sp, fontWeight = FontWeight.Black, color = MaterialTheme.colorScheme.surface)
    }
}

/** Two or three side-by-side choices; the chosen one is filled (like the text sizes). */
@Composable
private fun <T> Choice(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    Row(
        Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 2.dp, bottom = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        options.forEach { (value, label) ->
            val modifier = Modifier
                .weight(1f)
                .heightIn(min = 44.dp)
            if (value == selected) {
                ButtonMMD(onClick = { onSelect(value) }, modifier = modifier, contentPadding = PaddingValues(horizontal = 4.dp)) {
                    TextMMD(text = label, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                }
            } else {
                OutlinedButtonMMD(border = inkBorder(), onClick = { onSelect(value) }, modifier = modifier, contentPadding = PaddingValues(horizontal = 4.dp)) {
                    TextMMD(text = label, fontSize = 16.sp, maxLines = 1)
                }
            }
        }
    }
}


private const val GITHUB_URL = "https://github.com/mrgrtapk/Cards"

/** Settings › ⓘ: what Cards is, its version, where the code lives, and the welcome tips. */
@Composable
private fun AboutDialog(onShowWelcome: () -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    var linkNote by remember { mutableStateOf<String?>(null) }
    DialogFrame(onDismiss = onDismiss) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                painter = painterResource(R.drawable.ic_cards_outline),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.size(30.dp),
            )
            Spacer(Modifier.width(10.dp))
            Column {
                TextMMD(text = "Cards", fontSize = 23.sp, fontWeight = FontWeight.Bold)
                TextMMD(text = "版本 ${BuildConfig.VERSION_NAME}", fontSize = 14.sp, color = MutedText)
            }
        }
        Spacer(Modifier.height(14.dp))
        TextMMD(
            text = "为墨水屏设计的专注学习闪卡，采用 Mudita Mindful Design。",
            fontSize = 16.sp,
            lineHeight = 22.sp,
        )
        Spacer(Modifier.height(10.dp))
        TextMMD(
            text = "卡片保存在本机，无需账号，没有广告或追踪。",
            fontSize = 16.sp,
            lineHeight = 22.sp,
        )
        Spacer(Modifier.height(16.dp))
        TextMMD(text = "在 GitHub 查看源码", fontSize = 16.sp, fontWeight = FontWeight.Bold)
        TextMMD(
            text = AnnotatedString("github.com/mrgrtapk/Cards", SpanStyle(textDecoration = TextDecoration.Underline)),
            fontSize = 16.sp,
            modifier = Modifier
                .padding(vertical = 4.dp)
                .clickable(onClickLabel = "在 GitHub 打开") {
                    // Hands the link to the phone's browser; Cards itself doesn't go online.
                    // No browser (e.g. some e-ink phones): copy the link instead.
                    try {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(GITHUB_URL)))
                    } catch (e: ActivityNotFoundException) {
                        clipboard.setText(AnnotatedString(GITHUB_URL))
                        linkNote = "找不到浏览器，链接已复制。"
                    }
                },
        )
        linkNote?.let { TextMMD(text = it, fontSize = 14.sp, color = MutedText) }
        Spacer(Modifier.height(8.dp))
        Box(Modifier.offset(x = (-12).dp)) {
            SeeMoreLink("查看新手提示", bold = false, onClick = onShowWelcome)
        }
        Spacer(Modifier.height(10.dp))
        PrimaryButton("完成", onDismiss)
    }
}


/** Display size › Custom: − and + in 5% steps, from 80% to 160%. */
@Composable
private fun ScaleStepper(scale: Int, onChange: (Int) -> Unit) {
    Row(
        Modifier.padding(start = ScreenPadding, end = ScreenPadding, top = 2.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val step = 5
        OutlinedButtonMMD(
            border = inkBorder(),
            onClick = { onChange((scale - step).coerceAtLeast(80)) },
            enabled = scale > 80,
            modifier = Modifier.heightIn(min = 44.dp).width(64.dp),
            contentPadding = PaddingValues(0.dp),
        ) { TextMMD(text = "−", fontSize = 22.sp, fontWeight = FontWeight.Bold) }
        TextMMD(
            text = "$scale%",
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
            modifier = Modifier.weight(1f),
        )
        OutlinedButtonMMD(
            border = inkBorder(),
            onClick = { onChange((scale + step).coerceAtMost(160)) },
            enabled = scale < 160,
            modifier = Modifier.heightIn(min = 44.dp).width(64.dp),
            contentPadding = PaddingValues(0.dp),
        ) { TextMMD(text = "+", fontSize = 22.sp, fontWeight = FontWeight.Bold) }
    }
}
