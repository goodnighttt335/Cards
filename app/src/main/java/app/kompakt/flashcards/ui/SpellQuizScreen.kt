package app.kompakt.flashcards.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.R
import app.kompakt.flashcards.core.Card
import app.kompakt.flashcards.core.Rating
import app.kompakt.flashcards.core.buildSpellTiles
import app.kompakt.flashcards.core.isSpellCorrect
import app.kompakt.flashcards.core.japaneseReading
import app.kompakt.flashcards.core.requeueCard
import app.kompakt.flashcards.core.spellPrompt
import app.kompakt.flashcards.core.toggleStar
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.SettingsStore
import app.kompakt.flashcards.data.SpellInputMode
import com.mudita.mmd.components.buttons.OutlinedButtonMMD
import com.mudita.mmd.components.text_field.TextFieldMMD
import com.mudita.mmd.components.text.TextMMD

/**
 * Non-FSRS spelling self-test over a chosen list of cards (typically Today's Studied cards).
 * Supports tap-to-assemble character tiles (e-ink friendly default) and keyboard input.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SpellQuizScreen(
    store: LibraryStore,
    settingsStore: SettingsStore,
    cardIds: List<String>,
    title: String,
    nav: Navigator,
) {
    val data by store.data.collectAsState()
    val settings by settingsStore.settings.collectAsState()
    val playback = rememberCardPlayback()

    val initialQueue = remember(cardIds) {
        val shuffled = if (settings.shuffle) cardIds.shuffled() else cardIds
        shuffled.filter { id -> data.cards.firstOrNull { it.id == id }?.spellPrompt() != null }
    }
    var queue by remember { mutableStateOf(initialQueue) }
    var roundIndex by remember { mutableIntStateOf(0) }
    var checked by remember { mutableStateOf(false) }
    var passedCount by remember { mutableIntStateOf(0) }
    var attemptCount by remember { mutableIntStateOf(0) }

    var typedInput by remember { mutableStateOf("") }
    var pickedIndices by remember { mutableStateOf(listOf<Int>()) }

    val current: Card? = queue.firstOrNull()?.let { id -> data.cards.firstOrNull { it.id == id } }
    val prompt = remember(current?.id) { current?.spellPrompt() }
    val poolTargets = remember(data, cardIds) {
        cardIds.mapNotNull { id -> data.cards.firstOrNull { it.id == id }?.spellPrompt()?.target }
    }
    val tiles = remember(current?.id, roundIndex) {
        if (prompt != null) buildSpellTiles(prompt.target, poolTargets) else emptyList()
    }

    val reading = remember(current?.id) { current?.japaneseReading() }
    val hasClip by produceState(initialValue = false, current?.id) {
        value = if (current != null) playback.hasClip(current) else false
    }
    val canSpeak = current != null && (hasClip || reading != null)

    LaunchedEffect(current?.id, roundIndex, settings.autoPlayAudio) {
        if (current != null && settings.autoPlayAudio && prompt?.isJapanese == false) {
            if (playback.hasClip(current) || reading != null) {
                playback.play(current, reading)
            }
        }
    }
    DisposableEffect(playback, current?.id) {
        onDispose { playback.stop() }
    }

    LaunchedEffect(queue, current, prompt) {
        if (queue.isNotEmpty() && (current == null || prompt == null)) {
            queue = queue.drop(1)
        }
    }

    val useTiles = when (settings.spellInputMode) {
        SpellInputMode.AUTO -> prompt?.isJapanese == true
        SpellInputMode.TILES -> true
        SpellInputMode.KEYBOARD -> false
    }
    val userAnswer = if (useTiles) {
        pickedIndices.joinToString("") { idx -> tiles.getOrElse(idx) { "" } }
    } else {
        typedInput
    }

    fun resetInput() {
        typedInput = ""
        pickedIndices = emptyList()
        checked = false
    }

    fun submitCheck() {
        if (prompt == null || userAnswer.isBlank()) return
        checked = true
        attemptCount++
        if (isSpellCorrect(userAnswer, prompt.target)) {
            passedCount++
        }
    }

    fun advance(requeue: Boolean) {
        val card = current ?: return
        val remaining = queue.drop(1)
        queue = if (requeue) requeueCard(remaining, card.id, Rating.AGAIN) else remaining
        roundIndex++
        resetInput()
    }

    ScreenScaffold(
        title = if (current != null) "拼写剩余 ${queue.distinct().size} 张" else title,
        onBack = nav::back,
        backIcon = R.drawable.ic_close,
        actions = {
            if (current != null) {
                StarButton(current.starred) { store.update { it.toggleStar(current.id) } }
            }
        },
    ) {
        if (current == null || prompt == null) {
            EmptyState(
                title = "拼写自测完成",
                message = if (attemptCount == 0) {
                    "当前没有可用于拼写的单词。"
                } else {
                    "共作答 $attemptCount 次，拼对 $passedCount 次。"
                },
            ) {
                if (initialQueue.isNotEmpty()) {
                    PrimaryButton("再测一遍", {
                        queue = if (settings.shuffle) initialQueue.shuffled() else initialQueue
                        passedCount = 0
                        attemptCount = 0
                        roundIndex++
                        resetInput()
                    })
                    Spacer(Modifier.height(12.dp))
                }
                SecondaryButton("完成", nav::back)
            }
            return@ScreenScaffold
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = ScreenPadding, vertical = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (canSpeak) {
                IconAction(R.drawable.ic_volume, "朗读单词") { playback.play(current, reading) }
                Spacer(Modifier.height(8.dp))
            }
            if (settings.spellShowKanjiHint && prompt.kanjiHint != null) {
                TextMMD(
                    text = prompt.kanjiHint,
                    fontSize = 26.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(6.dp))
            }
            TextMMD(
                text = prompt.meaning,
                fontSize = 19.sp,
                lineHeight = 26.sp,
                textAlign = TextAlign.Center,
            )

            Spacer(Modifier.height(22.dp))

            if (!checked) {
                if (useTiles) {
                    val slotShape = RoundedCornerShape(8.dp)
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 56.dp)
                            .border(1.5.dp, MaterialTheme.colorScheme.onSurface, slotShape)
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (pickedIndices.isEmpty()) {
                            TextMMD(text = "点击下方拼块拼出读音", fontSize = 15.sp, color = MutedText)
                        } else {
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                pickedIndices.forEachIndexed { pos, tileIdx ->
                                    Box(
                                        modifier = Modifier
                                            .border(1.5.dp, MaterialTheme.colorScheme.onSurface, slotShape)
                                            .clickable {
                                                pickedIndices = pickedIndices.toMutableList().also { it.removeAt(pos) }
                                            }
                                            .padding(horizontal = 12.dp, vertical = 6.dp),
                                    ) {
                                        TextMMD(text = tiles.getOrElse(tileIdx) { "" }, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(16.dp))
                    FlowRow(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        tiles.forEachIndexed { idx, ch ->
                            val used = idx in pickedIndices
                            OutlinedButtonMMD(
                                onClick = { if (!used) pickedIndices = pickedIndices + idx },
                                enabled = !used,
                                border = inkBorder(),
                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                                modifier = Modifier.widthIn(min = 52.dp),
                            ) {
                                TextMMD(
                                    text = if (used) "·" else ch,
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                    }
                } else {
                    TextFieldMMD(
                        value = typedInput,
                        onValueChange = { typedInput = it },
                        singleLine = true,
                        placeholder = { TextMMD("输入拼写…") },
                        keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { submitCheck() }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            } else {
                val ok = isSpellCorrect(userAnswer, prompt.target)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.5.dp, MaterialTheme.colorScheme.onSurface, RoundedCornerShape(12.dp))
                        .padding(16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    TextMMD(
                        text = if (ok) "✓ 拼写正确" else "✗ 拼写有误",
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    if (!ok) {
                        Spacer(Modifier.height(6.dp))
                        TextMMD(text = "你的作答：${userAnswer.trim()}", fontSize = 16.sp, color = MutedText)
                        TextMMD(text = "正确拼写：${prompt.target}", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Spacer(Modifier.height(20.dp))
                TextMMD(
                    text = richText(current.front),
                    fontSize = 26.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(10.dp))
                Box(
                    Modifier
                        .size(width = 48.dp, height = 2.dp)
                        .background(MaterialTheme.colorScheme.onSurface),
                )
                Spacer(Modifier.height(10.dp))
                TextMMD(
                    text = richText(current.back),
                    fontSize = 17.sp,
                    lineHeight = 24.sp,
                    textAlign = TextAlign.Center,
                )
            }
        }

        Column(Modifier.padding(start = ScreenPadding, end = ScreenPadding, bottom = ScreenPadding, top = 8.dp)) {
            if (!checked) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (useTiles) {
                        SecondaryButton(
                            text = "退格",
                            enabled = pickedIndices.isNotEmpty(),
                            compact = true,
                            modifier = Modifier.weight(1f),
                            onClick = { pickedIndices = pickedIndices.dropLast(1) },
                        )
                    }
                    SecondaryButton(
                        text = "跳过",
                        enabled = queue.size > 1,
                        compact = true,
                        modifier = Modifier.weight(1f),
                        onClick = {
                            queue = queue.drop(1) + current.id
                            roundIndex++
                            resetInput()
                        },
                    )
                }
                Spacer(Modifier.height(10.dp))
                PrimaryButton("检查", ::submitCheck, enabled = userAnswer.isNotBlank())
            } else {
                val ok = isSpellCorrect(userAnswer, prompt.target)
                if (!ok) {
                    SecondaryButton("稍后重拼", { advance(requeue = true) })
                    Spacer(Modifier.height(10.dp))
                }
                PrimaryButton("下一张", { advance(requeue = false) })
            }
        }
    }
}
