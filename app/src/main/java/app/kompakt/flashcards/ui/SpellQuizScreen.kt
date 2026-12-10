package app.kompakt.flashcards.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.core.*
import app.kompakt.flashcards.data.AppSettings
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.SettingsStore
import app.kompakt.flashcards.data.SpellInputMode
import com.mudita.mmd.components.buttons.OutlinedButtonMMD
import com.mudita.mmd.components.text.TextMMD
import com.mudita.mmd.components.text_field.TextFieldMMD

/**
 * Non-FSRS spelling self-test over a chosen list of cards (typically Today's Studied cards).
 * Supports tap-to-assemble character tiles (e-ink friendly default) and keyboard input.
 */
@Composable
fun SpellQuizScreen(store: LibraryStore, settingsStore: SettingsStore, cardIds: List<String>, title: String, nav: Navigator) {
    val data by store.data.collectAsState()
    val settings by settingsStore.settings.collectAsState()
    var session by remember { mutableStateOf(LearningSession(cardIds.distinct().filter { id ->
        data.cards.firstOrNull { it.id == id }?.spellPrompt() != null
    }.map { StudyTask(it, StudyKind.SPELLING) })) }
    var turn by remember { mutableIntStateOf(0) }
    val card = data.cards.firstOrNull { it.id == session.queue.firstOrNull()?.cardId }
    fun advance(next: LearningSession) { session = next; turn++ }
    ScreenScaffold(title = "$title · 自由练习", onBack = nav::back) {
        when {
            session.paused -> SessionSummary(session.section, session.queue.size, { advance(session.continueSection()) }, nav::back)
            card == null -> EmptyState("没有可用于拼写的单词", "可以返回牌组开始学习。") { SecondaryButton("返回", nav::back) }
            else -> key(turn) {
                SpellExercise(card, settings, onWrong = { session = session.spellingFailed() },
                    onCorrected = { advance(session.spellingCorrected().session) },
                    onPass = { hint, easy -> advance(session.spellingPassed(hint, easy).session) })
            }
        }
    }
}

@Composable
fun SessionSummary(
    section: Section,
    remaining: Int,
    onContinue: () -> Unit,
    onDone: () -> Unit,
    titleOverride: String? = null,
    extraNote: String? = null,
    moreLabel: String? = null,
    onMore: (() -> Unit)? = null,
    doneLabel: String = "先到这里（返回）",
) {
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        TextMMD(titleOverride ?: if (remaining > 0) "本节完成" else "本轮完成", fontSize = 24.sp, fontWeight = FontWeight.Bold)
        TextMMD(section.description, fontSize = 18.sp)
        if (!extraNote.isNullOrBlank()) TextMMD(extraNote, fontSize = 16.sp, color = MutedText)
        if (section.pending > 0) TextMMD("待巩固的词留待后续复习，本次不会无限重考。", fontSize = 16.sp)
        if (remaining > 0) {
            PrimaryButton("继续下一组", onContinue)
            SecondaryButton(doneLabel, onDone)
        } else if (moreLabel != null && onMore != null) {
            PrimaryButton(moreLabel, onMore)
            SecondaryButton(doneLabel, onDone)
        } else {
            PrimaryButton(doneLabel, onDone)
        }
    }
}

/** Shared answer surface. Each presentation owns its hints and correction input. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SpellExercise(card: Card, settings: AppSettings, onWrong: () -> Unit, onCorrected: () -> Unit, onPass: (Boolean, Boolean) -> Unit) {
    val prompt = card.spellPrompt() ?: return
    val playback = rememberCardPlayback()
    var typed by remember { mutableStateOf("") }
    var picked by remember { mutableStateOf(listOf<Int>()) }
    val tiles = remember { buildSpellTiles(prompt.target, emptyList()) }
    var correction by remember { mutableStateOf(false) }
    var answerVisible by remember { mutableStateOf(false) }
    var correct by remember { mutableStateOf(false) }
    var hint by remember { mutableStateOf(false) }
    var showHint by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var useTiles by remember { mutableStateOf(when (settings.spellInputMode) {
        SpellInputMode.AUTO -> prompt.isJapanese
        SpellInputMode.TILES -> true
        SpellInputMode.KEYBOARD -> false
    }) }
    var finished by remember { mutableStateOf(false) }
    var pronounced by remember { mutableStateOf(false) }
    val answer = if (useTiles) picked.joinToString("") { tiles[it] } else typed
    fun beginInput() { answerVisible = false; showHint = false }
    fun reset() { typed = ""; picked = emptyList() }
    fun wrong() {
        if (finished) return
        onWrong(); correction = true; answerVisible = true; showHint = false; correct = false; reset()
        error = "先记住正确拼写，开始作答后答案会隐藏；纠错完成后还会延迟回测。"
    }
    fun finish(easy: Boolean = false) {
        if (finished) return
        finished = true
        if (correction) onCorrected() else onPass(hint, easy)
    }
    fun check() {
        if (finished) return
        if (correct) { finish(); return }
        if (!isSpellCorrect(answer, prompt.target)) {
            if (!correction) wrong() else {
                answerVisible = true
                error = "还没有拼对，请再记一次；继续输入后答案会隐藏。"
            }
        } else {
            correct = true
            error = ""
            if (!pronounced) {
                pronounced = true
                playback.play(card, card.japaneseReading())
            }
        }
    }
    Column(Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = ScreenPadding, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            TextMMD(prompt.meaning, fontSize = 20.sp, lineHeight = 27.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
            TextMMD(if (prompt.isJapanese) "写出假名读音" else "拼出英文单词", fontSize = 13.sp, color = MutedText)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                SmallChip(label = "朗读", selected = false) {
                    if (!correct && !correction) hint = true
                    playback.play(card, card.japaneseReading())
                }
                if (settings.spellShowKanjiHint && prompt.kanjiHint != null) {
                    SmallChip(label = "汉字提示", selected = showHint) {
                        hint = true
                        showHint = true
                    }
                }
                SmallChip(label = if (useTiles) "键盘" else "拼块", selected = false) {
                    if (!correct && !finished) {
                        useTiles = !useTiles
                        reset()
                    }
                }
            }
            if (showHint && prompt.kanjiHint != null) {
                TextMMD("提示：${prompt.kanjiHint}", fontSize = 18.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            }
            if (correction || correct) {
                val boxShape = RoundedCornerShape(10.dp)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.5.dp, MaterialTheme.colorScheme.onSurface, boxShape)
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    if (correction && !correct) {
                        TextMMD(if (answerVisible) "正确拼写：${prompt.target}" else "答案已隐藏，请凭记忆拼写", fontSize = 20.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                        if (!answerVisible) SmallChip(label = "再看答案", selected = false) { answerVisible = true }
                        if (error.isNotEmpty()) TextMMD(error, fontSize = 13.sp, color = MutedText, textAlign = TextAlign.Center)
                    } else {
                        TextMMD(
                            text = if (correction) "✓ 纠错完成，稍后回测" else if (hint) "✓ 提示后拼对（稍后无提示回测）" else "✓ 拼写正确",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
            if (useTiles) {
                val slotShape = RoundedCornerShape(8.dp)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 50.dp)
                        .border(1.5.dp, MaterialTheme.colorScheme.onSurface, slotShape)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                        if (picked.isEmpty()) {
                            TextMMD("点击下方拼块", fontSize = 14.sp, color = MutedText)
                        } else {
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                picked.forEachIndexed { pos, tileIdx ->
                                    Box(
                                        modifier = Modifier
                                            .border(1.5.dp, MaterialTheme.colorScheme.onSurface, slotShape)
                                            .clickable(enabled = !correct && !finished) {
                                                picked = picked.toMutableList().also { it.removeAt(pos) }
                                            }
                                            .padding(horizontal = 10.dp, vertical = 4.dp),
                                    ) {
                                        TextMMD(tiles.getOrElse(tileIdx) { "" }, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                    if (picked.isNotEmpty() && !correct && !finished) {
                        TextMMD(
                            text = "⌫",
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier
                                .clickable { picked = picked.dropLast(1) }
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                        )
                    }
                }
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    tiles.forEachIndexed { i, tile ->
                        val used = i in picked
                        OutlinedButtonMMD(
                            onClick = { beginInput(); picked = picked + i },
                            enabled = !correct && !finished && !used,
                            border = inkBorder(),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                            modifier = Modifier.widthIn(min = 48.dp),
                        ) {
                            TextMMD(if (used) "·" else tile, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            } else {
                TextFieldMMD(
                    value = typed,
                    onValueChange = { if (!correct) { if (it.isNotEmpty()) beginInput(); typed = it } },
                    singleLine = true,
                    placeholder = { TextMMD("输入拼写…") },
                    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { check() }),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (!correction && error.isNotEmpty()) {
                    TextMMD(error, fontSize = 14.sp, color = MutedText, textAlign = TextAlign.Center)
                }
            }
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = ScreenPadding, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            when {
                correct && correction -> PrimaryButton("稍后回测", ::check, enabled = !finished, modifier = Modifier.fillMaxWidth())
                correction -> PrimaryButton(
                    text = "确认纠错",
                    onClick = ::check,
                    enabled = answer.isNotBlank() && !finished,
                    modifier = Modifier.fillMaxWidth(),
                )
                correct && !hint -> {
                    SecondaryButton("很熟", { finish(true) }, enabled = !finished, compact = true, modifier = Modifier.weight(0.75f))
                    PrimaryButton("下一题（记得）", ::check, enabled = !finished, compact = true, modifier = Modifier.weight(1.25f))
                }
                correct -> PrimaryButton("下一题", ::check, enabled = !finished, modifier = Modifier.fillMaxWidth())
                else -> {
                    SecondaryButton("不会，看答案", ::wrong, enabled = !finished, compact = true, modifier = Modifier.weight(1f))
                    PrimaryButton("检查", ::check, enabled = answer.isNotBlank() && !finished, modifier = Modifier.weight(1f))
                }
            }
        }
    }
}
