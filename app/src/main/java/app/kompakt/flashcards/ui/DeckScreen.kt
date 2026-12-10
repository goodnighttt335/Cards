package app.kompakt.flashcards.ui

import app.kompakt.flashcards.core.RichText
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.R
import app.kompakt.flashcards.core.Card
import app.kompakt.flashcards.core.Fsrs
import app.kompakt.flashcards.core.cardsOf
import app.kompakt.flashcards.core.counts
import app.kompakt.flashcards.core.newCardsStudiedOn
import app.kompakt.flashcards.core.remainingNewCards
import app.kompakt.flashcards.core.sessionNewLimit
import app.kompakt.flashcards.core.StudyKind
import app.kompakt.flashcards.core.studyDay
import app.kompakt.flashcards.core.studyTasks
import app.kompakt.flashcards.core.spellPrompt
import app.kompakt.flashcards.core.todayStudied
import app.kompakt.flashcards.core.deck
import app.kompakt.flashcards.core.deleteDeck
import app.kompakt.flashcards.core.folderChain
import app.kompakt.flashcards.core.nameTakenInFolder
import app.kompakt.flashcards.core.nextDue
import app.kompakt.flashcards.core.practiceCards
import app.kompakt.flashcards.core.renameDeck
import app.kompakt.flashcards.core.resetDeck
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.SettingsStore
import com.mudita.mmd.components.text.TextMMD

private enum class DeckDialog { RENAME, DAILY_GOAL, RESET, DELETE }

/**
 * A deck at a glance: counts, Study, Practice, Shuffle, and a way into the full card list.
 * The cards themselves live on their own page so the answers aren't sitting here in view.
 */
@Composable
fun DeckScreen(store: LibraryStore, settingsStore: SettingsStore, deckId: String, nav: Navigator) {
    val data by store.data.collectAsState()
    val settings by settingsStore.settings.collectAsState()
    val deck = data.deck(deckId)
    if (deck == null) {
        LaunchedEffect(Unit) { nav.back() }
        return
    }
    val now = rememberStudyTime()
    val day = studyDay(now)
    val deckLimit = settings.dailyNewLimitFor(deckId)
    val customLimit = settings.deckDailyNewLimits[deckId]
    val newRemaining = remember(data, deckLimit, day, deckId) {
        data.remainingNewCards(deckLimit, day, setOf(deckId))
    }
    val sessionNewLimit = remember(data, deckLimit, day, deckId) {
        data.sessionNewLimit(deckLimit, day, setOf(deckId))
    }
    val cards = remember(data) { data.cardsOf(deckId) }
    val c = remember(data, now) { data.counts(setOf(deckId), now) }
    val starred = cards.count { it.starred }
    var dialog by remember { mutableStateOf<DeckDialog?>(null) }
    var showTips by remember { mutableStateOf(false) }

    ScreenScaffold(
        title = deck.name,
        subtitle = data.folderChain(deck.folderId).joinToString(" / ") { it.name }.ifEmpty { null },
        onBack = nav::back,
        actions = {
            if (settings.showShuffleButton) {
                IconAction(
                    R.drawable.ic_shuffle,
                    if (settings.shuffle) "已开启随机顺序" else "已关闭随机顺序",
                    selected = settings.shuffle,
                ) { settingsStore.update { it.copy(shuffle = !it.shuffle) } }
            }
            // Full-screen tips, just before ⋮ (can be hidden in Settings › Customize).
            if (settings.showTipsButton) {
                IconAction(R.drawable.ic_fullscreen, "全屏操作提示") { showTips = true }
            }
            val limitLabel = if (deckLimit == 0) "不设目标" else "$deckLimit 张"
            OverflowMenu(
                listOfNotNull(
                    "每日新卡目标 · $limitLabel" to { dialog = DeckDialog.DAILY_GOAL },
                    if (customLimit != null) "恢复全局目标（${if (settings.dailyNewLimit == 0) "不设目标" else "${settings.dailyNewLimit} 张"}）" to {
                        settingsStore.update { it.withDeckDailyNewLimit(deckId, null) }
                    } else null,
                    (if (deck.spellEnabled) "学习中默写：已开启" else "学习中默写：已关闭") to {
                        store.update { lib -> lib.copy(decks = lib.decks.map { d -> if (d.id == deckId) d.copy(spellEnabled = !d.spellEnabled, spellChangedAt = System.currentTimeMillis()) else d }) }
                    },
                    "自由拼写练习" to {
                        nav.go(Route.SpellQuiz(cards.filter { it.spellPrompt() != null }.map { it.id }, "${deck.name} · 自由拼写"))
                    },
                    "重命名牌组" to { dialog = DeckDialog.RENAME },
                    "移动牌组" to { nav.go(Route.MoveItem(deckIds = setOf(deckId))) },
                    "重置进度" to { dialog = DeckDialog.RESET },
                    "删除牌组" to { dialog = DeckDialog.DELETE },
                ),
            )
        },
    ) {
        // Centered and airy: the deck's size, Study and Practice, and the way into the cards.
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val minHeight = maxHeight
            Column(
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .heightIn(min = minHeight)
                    .padding(horizontal = ScreenPadding),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                val today = remember(data, day, deckId) { data.todayStudied(day, setOf(deckId)) }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Spacer(Modifier.height(30.dp))
                    TextMMD(text = c.total.toString(), fontSize = 52.sp, lineHeight = 56.sp, fontWeight = FontWeight.Bold)
                    TextMMD(text = "张卡片", fontSize = 17.sp)
                    Spacer(Modifier.height(8.dp))
                    TextMMD(
                        text = buildList {
                            add("收藏 $starred 张")
                            if (settings.showDueCount) add("到期 ${c.due} 张")
                            if (settings.showNewCount) add("新卡 ${c.new} 张")
                        }.joinToString(" · "),
                        fontSize = 14.sp,
                        color = MutedText,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(28.dp))

                    if (settings.menuStudy) {
                        // Study follows the All / Due / New / Starred choice too.
                        val tasks = data.studyTasks(setOf(deckId), now, sessionNewLimit, filters = settings.practiceFilters)
                        val n = tasks.size
                        val spellTasks = tasks.count { it.kind == StudyKind.SPELLING }
                        val recCards = tasks.filter { it.kind == StudyKind.RECOGNITION }.mapNotNull { t -> cards.firstOrNull { it.id == t.cardId } }
                        val dueRecCount = recCards.count { !it.review.isNew }
                        val newRecCount = recCards.count { it.review.isNew }
                        val studiedToday = data.newCardsStudiedOn(day, setOf(deckId))
                        val todayTotal = remember(data, day, deckId) { data.todayStudied(day, setOf(deckId)).total }
                        val hasStudiedToday = todayTotal > 0 || studiedToday > 0
                        val goalReached = deckLimit > 0 && newRemaining == 0
                        val todayDone = goalReached && dueRecCount == 0 && spellTasks == 0
                        val next = if (c.total > 0) data.nextDue(setOf(deckId), now) else null
                        PrimaryButton(
                            text = when {
                                todayDone && n > 0 -> "今日已完成 ✓ · 加学 $n"
                                todayDone && n == 0 -> "今日任务已全部完成 ✓"
                                n > 0 && hasStudiedToday -> "继续学习 · $n"
                                n > 0 -> "开始学习 · $n"
                                else -> "暂无待学卡片"
                            },
                            enabled = n > 0,
                            icon = if (n > 0) R.drawable.ic_play_filled else null,
                            onClick = { nav.go(Route.Study(setOf(deckId), deck.name, practice = false, filters = settings.practiceFilters)) },
                        )
                        val breakdown = buildList {
                            if (newRecCount > 0) add("新卡 $newRecCount")
                            if (dueRecCount > 0) add("复习 $dueRecCount")
                            if (spellTasks > 0) add("拼写 $spellTasks")
                        }.joinToString(" · ")
                        val statusLine = when {
                            todayDone -> buildList {
                                add("今日新学 $studiedToday/$deckLimit · 到期已清")
                                if (next != null) add(if (next <= now) "可以开始复习" else "${Fsrs.formatInterval(next - now)}后复习")
                            }.joinToString(" · ")
                            n > 0 && goalReached -> buildList {
                                add("今日新学已达标（$studiedToday/$deckLimit）")
                                if (breakdown.isNotEmpty()) add("剩余 $breakdown")
                            }.joinToString(" · ")
                            n > 0 && hasStudiedToday -> buildList {
                                if (deckLimit > 0) add("今日新学 $studiedToday/$deckLimit") else add("今日已学 $todayTotal")
                                if (breakdown.isNotEmpty()) add("还剩 $breakdown")
                            }.joinToString(" · ")
                            n > 0 && breakdown.isNotEmpty() -> "含 $breakdown"
                            next != null -> if (next <= now) "可以开始复习" else "${Fsrs.formatInterval(next - now)}后复习"
                            else -> null
                        }
                        if (statusLine != null) {
                            Spacer(Modifier.height(6.dp))
                            TextMMD(
                                text = statusLine,
                                fontSize = 14.sp,
                                color = MutedText,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                    if (settings.menuPractice) {
                        val filters = settings.practiceFilters
                        val practiceN = data.practiceCards(setOf(deckId), filters, now).size
                        val start = {
                            val ids = store.data.value.practiceCards(setOf(deckId), filters, System.currentTimeMillis()).map { it.id }
                            nav.go(Route.Study(setOf(deckId), deck.name, practice = true, cardIds = ids))
                        }
                        if (settings.menuStudy) Spacer(Modifier.height(10.dp))
                        val icon = R.drawable.ic_play_filled
                        if (settings.menuStudy) {
                            SecondaryButton("练习 · $practiceN", start, enabled = practiceN > 0, icon = icon)
                        } else {
                            PrimaryButton("练习 · $practiceN", start, enabled = practiceN > 0, icon = icon)
                        }
                    }
                    // Which cards Study and Practice use; the grey words name whichever is shown.
                    if (settings.menuStudy || settings.menuPractice) {
                        Spacer(Modifier.height(4.dp))
                        PracticeFilterPicker(
                            prefix = when {
                                settings.menuStudy && settings.menuPractice -> "学习或练习"
                                settings.menuStudy -> "学习"
                                else -> "练习"
                            },
                            filters = settings.practiceFilters,
                            count = { f ->
                                if (settings.menuPractice) {
                                    data.practiceCards(setOf(deckId), f, now).size
                                } else {
                                    data.studyTasks(setOf(deckId), now, sessionNewLimit, filters = f).size
                                }
                            },
                            onChange = { f -> settingsStore.update { it.copy(practiceFilters = f) } },
                        )
                    }


                }

                // The cards themselves stay a tap away, so the answers aren't in view here.
                val todayCount = today.total
                Column(
                    Modifier.padding(top = 24.dp, bottom = 16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (cards.isEmpty()) {
                        TextMMD(text = "还没有卡片", fontSize = 17.sp, color = MutedText)
                    } else {
                        SeeMoreLink("今日已学 · $todayCount") {
                            nav.go(Route.TodayStudied(setOf(deckId), "${deck.name} · 今日已学"))
                        }
                        Spacer(Modifier.height(4.dp))
                        SeeMoreLink("查看全部卡片") { nav.go(Route.AllCards(deckId)) }
                    }
                }
            }
        }
    }

    if (showTips) StudyTipsDialog(practice = null) { showTips = false }

    // The first time a deck page opens: what Study and Practice each do.
    if (!settings.seenModesTips && (settings.menuStudy || settings.menuPractice)) {
        DialogFrame(onDismiss = { settingsStore.update { it.copy(seenModesTips = true) } }) {
            TextMMD(text = "学习和练习有什么区别？", fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(14.dp))
            TextMMD(text = "学习", fontSize = 18.sp, fontWeight = FontWeight.Bold)
            TextMMD(
                text = "学习模式会显示到期卡片和新卡。你选择「重来」「记得」或「很熟」，系统会据此安排下次复习。",
                fontSize = 15.sp,
                lineHeight = 21.sp,
            )
            Spacer(Modifier.height(12.dp))
            TextMMD(text = "练习", fontSize = 18.sp, fontWeight = FontWeight.Bold)
            TextMMD(
                text = "练习模式可以随时刷卡，不影响复习计划，适合快速过一遍。",
                fontSize = 15.sp,
                lineHeight = 21.sp,
            )
            Spacer(Modifier.height(12.dp))
            TextMMD(
                text = "点按钮下方的选项，可选全部卡片，或按到期、新卡、收藏筛选。",
                fontSize = 15.sp,
                lineHeight = 21.sp,
                color = MutedText,
            )
            Spacer(Modifier.height(18.dp))
            PrimaryButton("知道了", { settingsStore.update { it.copy(seenModesTips = true) } })
        }
    }

    when (dialog) {
        null -> Unit
        DeckDialog.RENAME -> TextInputDialog(
            title = "重命名牌组",
            initial = deck.name,
            confirmLabel = "保存",
            validate = { name ->
                if (data.nameTakenInFolder(deck.folderId, name, exceptId = deck.id)) "这个名称已被使用" else null
            },
            onConfirm = { name -> store.update { it.renameDeck(deckId, name) }; dialog = null },
            onDismiss = { dialog = null },
        )
        DeckDialog.DAILY_GOAL -> TextInputDialog(
            title = "本牌组每日新卡目标（0 不设目标）",
            initial = deckLimit.toString(),
            confirmLabel = "保存",
            validate = { text ->
                if (text.toIntOrNull()?.let { it >= 0 } == true) null else "请输入 0 或正整数。"
            },
            onConfirm = { text ->
                settingsStore.update { it.withDeckDailyNewLimit(deckId, text.toInt()) }
                dialog = null
            },
            onDismiss = { dialog = null },
            keyboardType = KeyboardType.Number,
        )
        DeckDialog.RESET -> ConfirmDialog(
            title = "重置学习进度？",
            message = "「${deck.name}」中的卡片将重新按新卡安排。",
            confirmLabel = "重置",
            onConfirm = { store.update { it.resetDeck(deckId) }; dialog = null },
            onDismiss = { dialog = null },
        )
        DeckDialog.DELETE -> ConfirmDialog(
            title = "删除「${deck.name}」？",
            message = "此牌组及其学习进度将从设备上删除。",
            confirmLabel = "删除",
            onConfirm = {
                dialog = null
                store.update { it.deleteDeck(deckId) }
            },
            onDismiss = { dialog = null },
        )
    }
}

/**
 * A card in a list, laid out like the deck rows on Home: star on the left where the deck
 * icon would be, the front in bold, the back on one line beneath, and a chevron.
 */
@Composable
fun CardRow(
    card: Card,
    onClick: () -> Unit,
    onToggleStar: () -> Unit,
    onLongClick: (() -> Unit)? = null,
    place: String? = null,
    onSpeak: (() -> Unit)? = null,
) {
    ListRow(
        title = RichText.plain(card.front).replace('\n', ' '),
        subtitle = RichText.plain(card.back).replace('\n', ' '),
        subtitleMaxLines = 1,
        detail = place,
        onClick = onClick,
        onLongClick = onLongClick,
        bold = true,
        titleMaxLines = 2,
        leading = { StarButton(card.starred, onToggleStar) },
        trailing = {
            if (onSpeak != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconAction(R.drawable.ic_volume, "朗读单词", onClick = onSpeak)
                    Chevron()
                }
            } else {
                Chevron()
            }
        },
    )
}
