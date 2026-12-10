package app.kompakt.flashcards.ui

import app.kompakt.flashcards.core.StudyKind
import app.kompakt.flashcards.core.SessionTransition
import app.kompakt.flashcards.core.applyStudyResult
import app.kompakt.flashcards.core.insertUnlockedTask
import app.kompakt.flashcards.core.studyTasks
import app.kompakt.flashcards.core.spellPrompt
import app.kompakt.flashcards.core.LearningSession
import app.kompakt.flashcards.core.StudyTask
import app.kompakt.flashcards.core.englishContent
import app.kompakt.flashcards.core.RichText
import androidx.activity.compose.BackHandler
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.kompakt.flashcards.R
import app.kompakt.flashcards.core.Card
import app.kompakt.flashcards.core.Fsrs
import app.kompakt.flashcards.core.LibraryData
import app.kompakt.flashcards.core.Rating
import app.kompakt.flashcards.core.ReviewState
import app.kompakt.flashcards.core.counts
import app.kompakt.flashcards.core.japaneseReading
import app.kompakt.flashcards.core.newCardsStudiedOn
import app.kompakt.flashcards.core.nextDue
import app.kompakt.flashcards.core.remainingNewCards
import app.kompakt.flashcards.core.requeueCard
import app.kompakt.flashcards.core.sessionNewLimit
import app.kompakt.flashcards.core.setReview
import app.kompakt.flashcards.core.studyDay
import app.kompakt.flashcards.core.studyQueue
import app.kompakt.flashcards.core.toggleStar
import app.kompakt.flashcards.data.AppSettings
import app.kompakt.flashcards.data.SettingsStore
import app.kompakt.flashcards.data.TextSize
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.OfflineCardPlayback
import com.mudita.mmd.components.buttons.ButtonMMD
import com.mudita.mmd.components.buttons.OutlinedButtonMMD
import com.mudita.mmd.components.lazy.LazyColumnMMD
import com.mudita.mmd.components.text.TextMMD
import kotlinx.coroutines.delay

/**
 * One card at a time: read the front, tap to reveal the back, then say how well you knew it.
 * Nothing animates, so the e-ink screen only refreshes when the card actually changes.
 */
@Composable
fun StudyScreen(store: LibraryStore, settingsStore: SettingsStore, route: Route.Study, nav: Navigator) {
    val data by store.data.collectAsState()
    val settings by settingsStore.settings.collectAsState()
    val fsrs = remember { Fsrs() }

    var queue by remember { mutableStateOf(buildQueue(data, route, settings)) }
    var session by remember { mutableStateOf(LearningSession(queue)) }
    var turn by remember { mutableIntStateOf(0) }
    var revealed by remember { mutableStateOf(false) }
    var studied by remember { mutableIntStateOf(0) }
    var editingCardId by remember { mutableStateOf<String?>(null) }
    var choosingCard by remember { mutableStateOf(false) }
    // Every step forward (rate, skip, jump) is remembered so "上一张" can undo it:
    // the line of cards goes back to how it was, and a rating is taken back.
    var history by remember { mutableStateOf(listOf<Step>()) }

    fun record(step: Step) {
        history = (history + step).takeLast(200)
    }

    fun previous() {
        val step = history.lastOrNull() ?: return
        history = history.dropLast(1)
        if (step.undoReview != null && step.ratedDay != null) {
            store.update { lib ->
                val restored = if (step.kind == StudyKind.RECOGNITION) lib.setReview(step.cardId, step.undoReview, step.ratedDay) else lib
                restored.copy(cards = restored.cards.map { c -> if (c.id == step.cardId) c.copy(spellReview = step.undoSpellReview) else c })
            }
        }
        if (step.counted) studied--
        queue = step.queueBefore
        step.sessionBefore?.let { session = it }
        turn++
        revealed = false
    }

    // Look the card up in live data so edits made elsewhere show immediately.
    val task = queue.firstOrNull()
    val current: Card? = task?.let { t -> data.cards.firstOrNull { it.id == t.cardId } }
    val context = LocalView.current.context
    val scope = rememberCoroutineScope()
    val playback = remember(context) {
        OfflineCardPlayback(context, scope) { Toast.makeText(context, it, Toast.LENGTH_LONG).show() }
    }
    val lifecycle = (context.findActivity() as? ComponentActivity)?.lifecycle
    DisposableEffect(playback, lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_PAUSE) playback.stop()
        }
        lifecycle?.addObserver(observer)
        onDispose {
            lifecycle?.removeObserver(observer)
            playback.close()
        }
    }
    DisposableEffect(playback, current?.id, revealed, editingCardId, choosingCard) {
        onDispose { playback.stop() }
    }
    val reading = if (revealed) remember(current) { current?.japaneseReading() } else null
    val hasClip by produceState(initialValue = false, current?.id, revealed) {
        value = if (revealed && current != null) playback.hasClip(current) else false
    }
    val onSpeak: (() -> Unit)? = if (revealed && current != null && (hasClip || reading != null)) {
        { playback.play(current, reading) }
    } else null
    LaunchedEffect(current?.id, revealed, settings.autoPlayAudio) {
        if (revealed && settings.autoPlayAudio && current != null && task?.kind == StudyKind.RECOGNITION) {
            if (playback.hasClip(current) || reading != null) {
                playback.play(current, reading)
            }
        }
    }
    LaunchedEffect(queue, current) {
        if (queue.isNotEmpty() && (current == null || (task?.kind == StudyKind.SPELLING && current.spellPrompt() == null))) {
            queue = queue.drop(1) // card was deleted
            session = session.copy(queue = queue, paused = queue.isEmpty())
        }
    }

    fun complete(card: Card, transition: SessionTransition, outcome: Rating) {
        val active = queue.firstOrNull() ?: return
        val now = System.currentTimeMillis()
        val before = if (route.practice) null else store.updateAndGet { library ->
            library.applyStudyResult(active, transition.rating, outcome, now) to library.cards.firstOrNull { it.id == card.id }
        }
        record(Step(cardId = card.id, queueBefore = queue, sessionBefore = session,
            undoReview = before?.review, undoSpellReview = before?.spellReview,
            ratedDay = if (before != null) studyDay(now) else null,
            kind = active.kind, counted = active !in transition.session.queue && !transition.pending))
        val after = store.data.value.cards.firstOrNull { it.id == card.id }
        val nextQueue = if (!route.practice && active.kind == StudyKind.RECOGNITION)
            insertUnlockedTask(transition.session.queue, card, after, now) else transition.session.queue
        session = transition.session.copy(queue = nextQueue)
        queue = nextQueue
        if (active !in transition.session.queue && !transition.pending) studied++
        turn++
        revealed = false
    }
    fun rate(card: Card, rating: Rating) {
        if (!revealed) return
        complete(card, session.copy(queue = queue).recognitionRated(rating), rating)
    }
    fun leave() {
        if (!route.practice) {
            val pending = session.attempts.filter { (t, a) -> t.kind == StudyKind.SPELLING && a.failures > 0 && !a.submitted }
            store.update { lib -> pending.keys.fold(lib) { acc, t -> acc.applyStudyResult(t, Rating.AGAIN, Rating.AGAIN, System.currentTimeMillis()) } }
        }
        nav.back()
    }
    BackHandler(enabled = editingCardId == null && !choosingCard) { leave() }

    // Editing opens right here, so the study session carries on where it was afterwards.
    val editing = editingCardId
    if (editing != null) {
        BackHandler { editingCardId = null }
        CardEditor(
            store = store,
            deckId = null,
            cardId = editing,
            folderHint = null,
            onClose = { editingCardId = null },
            nav = null,
        )
        return
    }

    // "跳转到卡片": every card in this session's decks, fronts only.
    if (choosingCard) {
        BackHandler { choosingCard = false }
        val ids = if (!route.practice && settings.dailyNewLimit > 0) queue.map { it.cardId }.distinct() else route.cardIds
        val scope = ids?.mapNotNull { id -> data.cards.firstOrNull { it.id == id } }
            ?: data.cards.filter { it.deckId in route.deckIds }
        CardPicker(
            cards = scope,
            currentId = current?.id,
            onPick = { id ->
                if (id != current?.id) record(Step(cardId = id, queueBefore = queue))
                queue = listOf(StudyTask(id)) + queue.filter { it != StudyTask(id) }
                revealed = false
                choosingCard = false
            },
            onClose = { choosingCard = false },
        )
        return
    }

    val left = queue.size

    // Full screen (the default): only the card, with tap zones — left = previous card,
    // middle = show the answer, right = next card. The phone's own bars are hidden too.
    // A double-tap opens full screen this once, whatever the usual view is.
    var forcedFullScreen by remember { mutableStateOf(route.fullScreen) }
    val fullScreen = (settings.studyFullScreen || forcedFullScreen) && current != null && task?.kind == StudyKind.RECOGNITION && !session.paused
    ImmersiveMode(fullScreen)

    fun next(card: Card) {
        when {
            revealed -> rate(card, Rating.GOOD) // "记得" in Study, "会了" in Practice
            left > 1 -> {
                record(Step(cardId = card.id, queueBefore = queue))
                queue = queue.drop(1) + StudyTask(card.id)
            }
            else -> revealed = true // the last card: nothing to skip to, so show its answer
        }
    }

    // The first Study session, and separately the first Practice session, open with a short
    // guide to full screen and its tap zones.
    val tipsSeen = if (route.practice) settings.seenPracticeTips else settings.seenStudyTips
    if (!tipsSeen) {
        StudyTipsDialog(practice = route.practice) {
            settingsStore.update {
                if (route.practice) it.copy(seenPracticeTips = true) else it.copy(seenStudyTips = true)
            }
        }
    }

    if (session.paused) {
        ImmersiveMode(false)
        val now = remember(turn, queue.size) { System.currentTimeMillis() }
        val day = studyDay(now)
        val targetTotal = route.deckIds.sumOf(settings::dailyNewLimitFor)
        val newRemaining = data.remainingNewCards(day, route.deckIds, settings::dailyNewLimitFor)
        val studiedToday = data.newCardsStudiedOn(day, route.deckIds)
        val goalReached = !route.practice && targetTotal > 0 && newRemaining == 0
        val nextBatch = if (queue.isEmpty() && !route.practice) buildQueue(data, route, settings).size else 0
        ScreenScaffold(title = route.title, onBack = ::leave) {
            SessionSummary(
                section = session.section,
                remaining = queue.size,
                onContinue = { session = session.continueSection() },
                onDone = ::leave,
                titleOverride = if (queue.isEmpty() && goalReached) "今日目标已达成 ✓" else null,
                extraNote = when {
                    queue.isNotEmpty() -> null
                    goalReached && nextBatch > 0 -> "今日新学已达标（$studiedToday/$targetTotal 张），是否继续加学下一批？"
                    goalReached -> "今日新学已达标（$studiedToday/$targetTotal 张）。"
                    else -> null
                },
                moreLabel = if (queue.isEmpty() && nextBatch > 0) {
                    if (goalReached) "继续加学下一批 · $nextBatch" else "继续学习 · $nextBatch"
                } else null,
                onMore = if (queue.isEmpty() && nextBatch > 0) {
                    {
                        queue = buildQueue(store.data.value, route, settingsStore.settings.value)
                        studied = 0
                        history = emptyList()
                        session = LearningSession(queue)
                        revealed = false
                        turn++
                    }
                } else null,
                doneLabel = if (queue.isEmpty()) "返回" else "先到这里（返回）",
            )
        }
        return
    }

    if (task?.kind == StudyKind.SPELLING && current != null) {
        ScreenScaffold(title = "默写 · 剩余 $left 项", onBack = ::leave) {
            key(turn, current.id) {
                SpellExercise(current, settings,
                    onWrong = { session = session.copy(queue = queue).spellingFailed() },
                    onCorrected = { complete(current, session.copy(queue = queue).spellingCorrected(), Rating.AGAIN) },
                    onPass = { hint, easy ->
                        val transition = session.copy(queue = queue).spellingPassed(hint, easy)
                        complete(current, transition, transition.rating ?: Rating.GOOD)
                    })
            }
        }
        return
    }

    if (fullScreen && current != null) {
        key(current.id, queue.size) {
            FullScreenCard(
                card = current,
                frontSize = settings.frontSize,
                backSize = settings.backSize,
                revealed = revealed,
                leftAlign = settings.leftAlignCards,
                onSpeak = onSpeak,
                actions = {
                    // Optional buttons (Settings › Customization › Full-screen options), the
                    // All three appear only once the answer shows; the question side
                    // shows just the regular-view button.
                    if (settings.fullScreenEdit && revealed) {
                        IconAction(R.drawable.ic_edit, "编辑卡片") { editingCardId = current.id }
                    }
                    if (settings.fullScreenStar && revealed) {
                        StarButton(current.starred) { store.update { it.toggleStar(current.id) } }
                    }
                    if (settings.fullScreenAllCards && revealed) {
                        IconAction(R.drawable.ic_list, "跳转到卡片") { choosingCard = true }
                    }
                },
                onMiddle = { if (!revealed) revealed = true },
                onLeft = ::previous,
                onRight = { next(current) },
                onExit = {
                    forcedFullScreen = false
                    settingsStore.update { it.copy(studyFullScreen = false) }
                },
            )
        }
        return
    }

    ScreenScaffold(
        title = if (current != null) "剩余 $left 张" else route.title,
        onBack = ::leave,
        backIcon = R.drawable.ic_close,
        actions = {
            if (current != null) {
                if (revealed) {
                    IconAction(R.drawable.ic_edit, "编辑卡片") { editingCardId = current.id }
                }
                StarButton(current.starred) { store.update { it.toggleStar(current.id) } }
                IconAction(R.drawable.ic_list, "跳转到卡片") { choosingCard = true }
                IconAction(R.drawable.ic_fullscreen, "全屏") {
                    settingsStore.update { it.copy(studyFullScreen = true) }
                }
            }
        },
    ) {
        if (current == null) {
            Finished(
                data = data,
                route = route,
                studied = studied,
                dailyNewLimitFor = settings::dailyNewLimitFor,
                onMore = {
                    queue = buildQueue(store.data.value, route, settingsStore.settings.value)
                    studied = 0
                    history = emptyList()
                    session = LearningSession(queue)
                },
                onDone = ::leave,
            )
            return@ScreenScaffold
        }

        key(current.id, queue.size) {
            CardFace(
                card = current,
                frontSize = settings.frontSize,
                backSize = settings.backSize,
                revealed = revealed,
                onReveal = { revealed = true },
                modifier = Modifier.weight(1f),
                leftAlign = settings.leftAlignCards,
                onSpeak = onSpeak,
            )
        }

        Column(Modifier.padding(start = ScreenPadding, end = ScreenPadding, bottom = ScreenPadding, top = 8.dp)) {
            if (!revealed) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    // Previous card: step back to the card before, undoing its rating.
                    SecondaryButton(
                        text = "上一张",
                        enabled = history.isNotEmpty(),
                        icon = R.drawable.ic_back,
                        compact = true,
                        modifier = Modifier.weight(1.7f),
                        onClick = ::previous,
                    )
                    // Skip: send this card to the back of the line without rating it.
                    SecondaryButton(
                        text = "跳过",
                        enabled = left > 1,
                        compact = true,
                        modifier = Modifier.weight(1f),
                        onClick = {
                            record(Step(cardId = current.id, queueBefore = queue))
                            queue = queue.drop(1) + StudyTask(current.id)
                        },
                    )
                }
                Spacer(Modifier.height(10.dp))
                PrimaryButton("显示答案", { revealed = true })
            } else if (route.practice) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    RateButton("重来", null, filled = false) { rate(current, Rating.AGAIN) }
                    RateButton("会了", null, filled = true) { rate(current, Rating.GOOD) }
                }
            } else {
                val now = remember(current.id) { System.currentTimeMillis() }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    RateButton("重来", fsrs.previewLabel(current.review, Rating.AGAIN, now), filled = false) {
                        rate(current, Rating.AGAIN)
                    }
                    RateButton("困难", fsrs.previewLabel(current.review, Rating.HARD, now), filled = false) {
                        rate(current, Rating.HARD)
                    }
                    RateButton("记得", fsrs.previewLabel(current.review, Rating.GOOD, now), filled = true) {
                        rate(current, Rating.GOOD)
                    }
                    RateButton("很熟", fsrs.previewLabel(current.review, Rating.EASY, now), filled = false) {
                        rate(current, Rating.EASY)
                    }
                }
            }
        }
    }
}

/**
 * The card alone, filling the screen. Taps: left 30% = previous card, right 30% = next card,
 * middle = show the answer. A long card can still be scrolled. The only control is the
 * corner button back to the regular view.
 */
@Composable
private fun FullScreenCard(
    card: Card,
    frontSize: TextSize,
    backSize: TextSize,
    revealed: Boolean,
    leftAlign: Boolean,
    onSpeak: (() -> Unit)?,
    actions: @Composable RowScope.() -> Unit,
    onMiddle: () -> Unit,
    onLeft: () -> Unit,
    onRight: () -> Unit,
    onExit: () -> Unit,
) {
    Box(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        BoxWithConstraints(
            Modifier
                .fillMaxSize()
                .pointerInput(card.id, revealed) {
                    detectTapGestures { offset ->
                        val w = size.width
                        when {
                            offset.x < w * 0.3f -> onLeft()
                            offset.x > w * 0.7f -> onRight()
                            else -> onMiddle()
                        }
                    }
                },
        ) {
            val minHeight = maxHeight
            Column(
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .heightIn(min = minHeight)
                    .padding(horizontal = 28.dp, vertical = 56.dp),
                horizontalAlignment = if (leftAlign) Alignment.Start else Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                CardText(card, frontSize, backSize, revealed, leftAlign, onSpeak)
            }
        }
        Row(
            Modifier
                .align(Alignment.TopEnd)
                .padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            actions()
            IconAction(R.drawable.ic_fullscreen_exit, "普通视图", onClick = onExit)
        }
    }
}

/** Hides the phone's status and navigation bars while [on] (swipe from an edge to peek). */
@Composable
private fun ImmersiveMode(on: Boolean) {
    val view = LocalView.current
    DisposableEffect(on) {
        val window = view.context.findActivity()?.window
        val controller = window?.let { WindowCompat.getInsetsController(it, view) }
        if (controller != null) {
            if (on) {
                controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
        }
        onDispose { controller?.show(WindowInsetsCompat.Type.systemBars()) }
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/** The full-screen guide. [practice] null = the general version (from a deck page). */
@Composable
fun StudyTipsDialog(practice: Boolean?, onOkay: () -> Unit) {
    DialogFrame(onDismiss = onOkay) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                painterResource(R.drawable.ic_fullscreen),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.size(24.dp),
            )
            Spacer(Modifier.width(10.dp))
            TextMMD(
                text = when (practice) {
                    true -> "全屏练习"
                    false -> "全屏学习"
                    null -> "全屏操作提示"
                },
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        Spacer(Modifier.height(8.dp))
        TextMMD(
            text = "全屏模式只显示当前卡片。",
            fontSize = 15.sp,
            lineHeight = 21.sp,
        )
        Spacer(Modifier.height(14.dp))
        TipLine("屏幕中央", "显示答案")
        TipLine("屏幕右侧", "下一张")
        TipLine("屏幕左侧", "上一张")
        Spacer(Modifier.height(6.dp))
        TextMMD(
            text = when (practice) {
                true -> "看到答案后直接翻页，会标记为「会了」。"
                false -> "看到答案后直接翻页，会标记为「记得」。要选「重来」或「很熟」，请切到普通视图。"
                null -> "看到答案后直接翻页，学习模式会记为「记得」，练习模式会记为「会了」。要选「重来」或「很熟」，请切到普通视图。"
            },
            fontSize = 15.sp,
            lineHeight = 21.sp,
        )
        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                painterResource(R.drawable.ic_fullscreen_exit),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.size(20.dp),
            )
            Spacer(Modifier.width(10.dp))
            TextMMD(
                text = "点角落按钮切到普通视图，可使用收藏、编辑和卡片列表等功能。",
                fontSize = 15.sp,
                lineHeight = 21.sp,
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(18.dp))
        PrimaryButton("知道了", onOkay)
    }
}

/** "点屏幕中央显示答案": a bold zone name and what tapping it does. */
@Composable
private fun TipLine(zone: String, action: String) {
    Row(Modifier.padding(bottom = 6.dp)) {
        TextMMD(text = zone, fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(96.dp))
        TextMMD(text = action, fontSize = 16.sp)
    }
}

/** One step forward in a session, kept so it can be undone. */
private data class Step(
    val cardId: String,
    val queueBefore: List<StudyTask>,
    val kind: StudyKind = StudyKind.RECOGNITION,
    val undoSpellReview: ReviewState? = null,
    val sessionBefore: LearningSession? = null,
    /** The card's schedule before it was rated (null when nothing was saved). */
    val undoReview: ReviewState? = null,
    val ratedDay: Long? = null,
    /** Whether the step added to the "went through N cards" total. */
    val counted: Boolean = false,
)

private fun buildQueue(data: LibraryData, route: Route.Study, settings: AppSettings): List<StudyTask> {
    val now = System.currentTimeMillis()
    val ids = when {
        route.cardIds != null -> route.cardIds.filter { id -> data.cards.any { it.id == id } }
        route.practice -> data.cards.filter { it.deckId in route.deckIds }.map { it.id }
        else -> return data.studyTasks(
            route.deckIds, now, data.sessionNewLimit(studyDay(now), route.deckIds, settings::dailyNewLimitFor),
            settings.shuffle, filters = route.filters,
        )
    }
    return (if (settings.shuffle) ids.shuffled() else ids).map { StudyTask(it) }
}

/** Card text sizes for Small / Medium / Large (Settings). */
private fun TextSize.frontSp() = when (this) {
    TextSize.SMALL -> 22.sp
    TextSize.MEDIUM -> 28.sp
    TextSize.LARGE -> 34.sp
}

private fun TextSize.backSp() = when (this) {
    TextSize.SMALL -> 17.sp
    TextSize.MEDIUM -> 21.sp
    TextSize.LARGE -> 25.sp
}

@Composable
private fun CardFace(
    card: Card,
    frontSize: TextSize,
    backSize: TextSize,
    revealed: Boolean,
    onReveal: () -> Unit,
    modifier: Modifier,
    leftAlign: Boolean,
    onSpeak: (() -> Unit)?,
) {
    BoxWithConstraints(
        modifier
            .fillMaxWidth()
            .clickable(
                enabled = !revealed,
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClickLabel = "显示答案",
                onClick = onReveal,
            ),
    ) {
        val minHeight = maxHeight
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .heightIn(min = minHeight)
                .padding(horizontal = 28.dp, vertical = 24.dp),
            horizontalAlignment = if (leftAlign) Alignment.Start else Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            CardText(card, frontSize, backSize, revealed, leftAlign, onSpeak)
        }
    }
}

/** The front in bold, and once revealed a short rule and the back beneath it. */
@Composable
private fun CardText(
    card: Card,
    frontSize: TextSize,
    backSize: TextSize,
    revealed: Boolean,
    leftAlign: Boolean,
    onSpeak: (() -> Unit)?,
) {
    val align = if (leftAlign) TextAlign.Start else TextAlign.Center
    // Left-aligned text fills the width, so its first line starts at the left edge.
    val textModifier = if (leftAlign) Modifier.fillMaxWidth() else Modifier
    TextMMD(
        text = richText(card.front),
        fontSize = frontSize.frontSp(),
        lineHeight = frontSize.frontSp() * 1.25f,
        fontWeight = FontWeight.Bold,
        textAlign = align,
        modifier = textModifier,
    )
    if (revealed) {
        Spacer(Modifier.height(28.dp))
        Box(
            Modifier
                .size(width = 56.dp, height = 3.dp)
                .background(MaterialTheme.colorScheme.onSurface),
        )
        Spacer(Modifier.height(28.dp))
        if (onSpeak != null) {
            IconAction(R.drawable.ic_volume, "朗读单词", onClick = onSpeak)
        }
        val english = card.englishContent()
        if (english == null) {
            TextMMD(text = richText(card.back), fontSize = backSize.backSp(), lineHeight = backSize.backSp() * 1.3f,
                textAlign = align, modifier = textModifier)
        } else {
            var expanded by remember(card.id) { mutableStateOf(false) }
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (english.metadata.isNotEmpty()) TextMMD(richText(english.metadata), fontSize = 14.sp, color = MutedText)
                TextMMD(richText(english.meaning), fontSize = backSize.backSp(), lineHeight = backSize.backSp() * 1.4f, fontWeight = FontWeight.Medium)
                if (english.definitions.isNotEmpty()) {
                    SmallChip(label = "英文释义 · ${english.definitions.size} 条", selected = expanded) { expanded = !expanded }
                    if (expanded) english.definitions.forEachIndexed { i, line ->
                        TextMMD("${i + 1}. ${richText(line)}", fontSize = 16.sp, lineHeight = 22.sp)
                    }
                }
                if (english.examples.isNotEmpty()) {
                    TextMMD("例句", fontSize = 14.sp, color = MutedText, fontWeight = FontWeight.Bold)
                    english.examples.forEach { line ->
                        TextMMD(richText(line), fontSize = 16.sp, lineHeight = 23.sp,
                            modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(12.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun RowScope.RateButton(label: String, hint: String?, filled: Boolean, onClick: () -> Unit) {
    val content: @Composable RowScope.() -> Unit = {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            TextMMD(text = label, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false)
            if (hint != null) {
                TextMMD(text = hint, style = MaterialTheme.typography.labelSmall, maxLines = 1, softWrap = false)
            }
        }
    }
    val modifier = Modifier
        .weight(1f)
        .heightIn(min = 60.dp)
    val padding = PaddingValues(horizontal = 4.dp, vertical = 6.dp)
    if (filled) {
        ButtonMMD(onClick = onClick, modifier = modifier, contentPadding = padding, content = content)
    } else {
        OutlinedButtonMMD(border = inkBorder(), onClick = onClick, modifier = modifier, contentPadding = padding, content = content)
    }
}

@Composable
private fun Finished(
    data: LibraryData,
    route: Route.Study,
    studied: Int,
    dailyNewLimitFor: (String) -> Int,
    onMore: () -> Unit,
    onDone: () -> Unit,
) {
    val now = rememberStudyTime()
    val day = studyDay(now)
    val remaining = remember(data, now) { data.counts(route.deckIds, route.filters, now) }
    val newRemaining = data.remainingNewCards(day, route.deckIds, dailyNewLimitFor)
    val sessionNew = data.sessionNewLimit(day, route.deckIds, dailyNewLimitFor)
    val moreCount = studyCount(remaining, sessionNew)
    val moreAvailable = !route.practice && moreCount > 0
    val targetTotal = route.deckIds.sumOf(dailyNewLimitFor)
    val goalReached = !route.practice && targetTotal > 0 && newRemaining == 0
    val next = remember(data, now, route.deckIds) { data.nextDue(route.deckIds, now) }

    val message = when {
        studied == 0 && route.practice -> "这个牌组还没有卡片。"
        studied == 0 -> "目前没有到期卡片。"
        goalReached -> "已完成 $studied 张卡片。\n今日新卡目标已达成（${data.newCardsStudiedOn(day, route.deckIds)}/$targetTotal 张），可继续学习。"
        else -> "已完成 $studied 张卡片。"
    }
    val nextLine = if (!route.practice && !moreAvailable && next != null && next > now) {
        "${Fsrs.formatInterval(next - now)}后复习。"
    } else ""

    EmptyState(
        title = if (studied > 0) "练习完成！" else "学习完成",
        message = listOf(message, nextLine).filter { it.isNotEmpty() }.joinToString("\n"),
    ) {
        if (moreAvailable) {
            PrimaryButton("继续学习 · $moreCount", onMore)
            Spacer(Modifier.height(12.dp))
            SecondaryButton("完成", onDone)
        } else if (route.practice && studied > 0) {
            PrimaryButton("再练一次", onMore)
            Spacer(Modifier.height(12.dp))
            SecondaryButton("完成", onDone)
        } else {
            PrimaryButton("完成", onDone)
        }
    }
}

/** "跳转到卡片": the fronts of every card in the session; tap one to study it next. */
@Composable
private fun CardPicker(cards: List<Card>, currentId: String?, onPick: (String) -> Unit, onClose: () -> Unit) {
    ScreenScaffold(
        title = "跳转到卡片",
        titleSuffix = "${cards.size} 张卡片",
        onBack = onClose,
        backIcon = R.drawable.ic_close,
    ) {
        LazyColumnMMD(modifier = Modifier.weight(1f).fillMaxWidth()) {
            itemsIndexed(cards, key = { _, c -> c.id }) { index, card ->
                ListRow(
                    title = RichText.plain(card.front).replace('\n', ' '),
                    subtitle = if (card.id == currentId) "当前卡片" else null,
                    bold = card.id == currentId,
                    titleSize = 17,
                    onClick = { onPick(card.id) },
                    trailing = {},
                )
                if (index < cards.lastIndex) ListDivider()
            }
        }
    }
}

@Composable
fun rememberStudyTime(): Long = produceState(initialValue = System.currentTimeMillis()) {
    while (true) {
        delay(60_000L - System.currentTimeMillis() % 60_000L)
        value = System.currentTimeMillis()
    }
}.value
