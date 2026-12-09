package app.kompakt.flashcards.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.kompakt.flashcards.R
import app.kompakt.flashcards.core.LibraryData
import app.kompakt.flashcards.core.deck
import app.kompakt.flashcards.core.deckPath
import app.kompakt.flashcards.core.japaneseReading
import app.kompakt.flashcards.core.starredCards
import app.kompakt.flashcards.core.toggleStar
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.SettingsStore
import com.mudita.mmd.components.lazy.LazyColumnMMD

/** Every starred card, from any deck. */
@Composable
fun StarredScreen(store: LibraryStore, settingsStore: SettingsStore, nav: Navigator) {
    val data by store.data.collectAsState()
    val settings by settingsStore.settings.collectAsState()
    val starred = remember(data) { data.starredCards() }
    var detailCardId by remember { mutableStateOf<String?>(null) }
    val playback = rememberCardPlayback()
    val hasPack = remember(playback) { playback.hasPack() }

    fun practice() {
        nav.go(
            Route.Study(
                deckIds = emptySet(),
                title = "收藏",
                practice = true,
                cardIds = starred.map { it.id },
                fullScreen = true,
            ),
        )
    }

    ScreenScaffold(
        title = "收藏",
        onBack = null,
        actions = {
            if (starred.isNotEmpty()) IconAction(R.drawable.ic_play, "练习收藏的卡片") { practice() }
        },
    ) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (starred.isEmpty()) {
                EmptyState(
                    title = "还没有收藏",
                    message = "点卡片上的星标即可收藏，方便随时练习。",
                )
            } else {
                LazyColumnMMD(modifier = Modifier.fillMaxSize()) {
                    itemsIndexed(starred, key = { _, card -> card.id }) { index, card ->
                        CardRow(
                            card = card,
                            onClick = { detailCardId = card.id },
                            onToggleStar = { store.update { it.toggleStar(card.id) } },
                            onSpeak = if (hasPack || card.japaneseReading() != null) {
                                { playback.play(card, card.japaneseReading()) }
                            } else null,
                        )
                        if (index < starred.lastIndex) ListDivider()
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

/** "in Languages / Spanish / Verbs" — where a card lives. */
fun deckLabel(data: LibraryData, deckId: String): String? =
    data.deck(deckId)?.let { "位于 " + data.deckPath(it).replace("/", " / ") }
