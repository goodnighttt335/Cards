package app.kompakt.flashcards.ui

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.R
import app.kompakt.flashcards.core.Card
import app.kompakt.flashcards.core.deck
import app.kompakt.flashcards.core.japaneseReading
import app.kompakt.flashcards.core.spellPrompt
import app.kompakt.flashcards.core.studyDay
import app.kompakt.flashcards.core.todayStudied
import app.kompakt.flashcards.core.toggleStar
import app.kompakt.flashcards.data.LibraryStore
import com.mudita.mmd.components.buttons.ButtonMMD
import com.mudita.mmd.components.buttons.OutlinedButtonMMD
import com.mudita.mmd.components.lazy.LazyColumnMMD
import com.mudita.mmd.components.text.TextMMD

/** Shows cards studied today, split into newly learned cards and reviewed cards. */
@Composable
fun TodayStudiedScreen(
    store: LibraryStore,
    deckIds: Set<String>?,
    title: String,
    nav: Navigator,
) {
    val data by store.data.collectAsState()
    val now = rememberStudyTime()
    val day = studyDay(now)
    val today = remember(data, day, deckIds) { data.todayStudied(day, deckIds) }
    var tab by remember { mutableIntStateOf(0) } // 0 = 今日新学, 1 = 今日复习
    var detailCardId by remember { mutableStateOf<String?>(null) }
    val playback = rememberCardPlayback()
    val hasPack = remember(playback) { playback.hasPack() }

    val spelled = data.cards.filter { c -> (deckIds == null || c.deckId in deckIds) &&
        c.spellReview?.let { it.reps > 0 && studyDay(it.lastReview) == day } == true }
    val list = if (tab == 0) today.learned else today.reviewed

    ScreenScaffold(
        title = title,
        subtitle = "今日新学 ${today.learned.size} 张 · 今日复习 ${today.reviewed.size} 张",
        onBack = nav::back,
    ) {
        if (spelled.isNotEmpty()) TextMMD(text = "今日默写 ${spelled.size} 个词 · 待巩固 ${spelled.count { it.spellReview?.relearning == true }} 个", fontSize = 15.sp, modifier = Modifier.padding(horizontal = ScreenPadding))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = ScreenPadding, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            TabChoiceButton(
                label = "今日新学 (${today.learned.size})",
                selected = tab == 0,
                modifier = Modifier.weight(1f),
                onClick = { tab = 0 },
            )
            TabChoiceButton(
                label = "今日复习 (${today.reviewed.size})",
                selected = tab == 1,
                modifier = Modifier.weight(1f),
                onClick = { tab = 1 },
            )
        }
        ListDivider()
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (list.isEmpty()) {
                EmptyState(
                    title = if (tab == 0) "今天还没有新学卡片" else "今天还没有复习卡片",
                    message = "完成卡片评分后，这里会实时记录今天背过的单词。",
                )
            } else {
                LazyColumnMMD(modifier = Modifier.fillMaxSize()) {
                    itemsIndexed(list, key = { _, card -> card.id }) { index, card ->
                        val deckName = if (deckIds == null || deckIds.size > 1) data.deck(card.deckId)?.name else null
                        val canSpeak = hasPack || card.japaneseReading() != null
                        CardRow(
                            card = card,
                            place = deckName,
                            onClick = { detailCardId = card.id },
                            onToggleStar = { store.update { it.toggleStar(card.id) } },
                            onSpeak = if (canSpeak) {
                                { playback.play(card, card.japaneseReading()) }
                            } else null,
                        )
                        if (index < list.lastIndex) ListDivider()
                    }
                }
            }
        }
    }

    val detailCard = detailCardId?.let { id -> data.cards.firstOrNull { it.id == id } }
    if (detailCard != null) {
        CardDetailDialog(
            card = detailCard,
            canSpeak = hasPack || detailCard.japaneseReading() != null,
            onSpeak = { playback.play(detailCard, detailCard.japaneseReading()) },
            onToggleStar = { store.update { it.toggleStar(detailCard.id) } },
            onEdit = {
                detailCardId = null
                nav.go(Route.EditCard(detailCard.deckId, detailCard.id))
            },
            onDismiss = {
                playback.stop()
                detailCardId = null
            },
        )
    }
}

@Composable
private fun TabChoiceButton(
    label: String,
    selected: Boolean,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    val padding = PaddingValues(horizontal = 6.dp, vertical = 6.dp)
    val btnMod = modifier.heightIn(min = 44.dp)
    if (selected) {
        ButtonMMD(onClick = onClick, modifier = btnMod, contentPadding = padding) {
            TextMMD(text = label, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1)
        }
    } else {
        OutlinedButtonMMD(border = inkBorder(), onClick = onClick, modifier = btnMod, contentPadding = padding) {
            TextMMD(text = label, fontSize = 15.sp, maxLines = 1)
        }
    }
}

@Composable
fun CardDetailDialog(
    card: Card,
    canSpeak: Boolean,
    onSpeak: () -> Unit,
    onToggleStar: () -> Unit,
    onEdit: () -> Unit,
    onDismiss: () -> Unit,
) {
    DialogFrame(onDismiss = onDismiss) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            TextMMD(
                text = card.front,
                fontSize = 24.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (canSpeak) IconAction(R.drawable.ic_volume, "朗读单词", onClick = onSpeak)
                StarButton(card.starred, onToggleStar)
                IconAction(R.drawable.ic_edit, "编辑卡片", onClick = onEdit)
            }
        }
        Spacer(Modifier.height(12.dp))
        Box(
            Modifier
                .size(width = 48.dp, height = 2.dp)
                .background(MaterialTheme.colorScheme.onSurface),
        )
        Spacer(Modifier.height(12.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 280.dp)
                .verticalScroll(rememberScrollState()),
        ) {
            TextMMD(text = richText(card.back), fontSize = 17.sp, lineHeight = 24.sp)
        }
        Spacer(Modifier.height(18.dp))
        card.spellReview?.let { r ->
            TextMMD(text = "默写：${if (r.reps == 0) "已解锁，尚未考核" else "${r.reps} 次考核 · ${if (r.relearning) "待巩固" else "已安排复习"}"}", fontSize = 15.sp)
            Spacer(Modifier.height(10.dp))
        }
        PrimaryButton("关闭", onDismiss)
    }
}
