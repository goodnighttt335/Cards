package app.kompakt.flashcards.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import app.kompakt.flashcards.R
import app.kompakt.flashcards.core.Card
import app.kompakt.flashcards.core.RichText
import app.kompakt.flashcards.core.cardsOf
import app.kompakt.flashcards.core.deck
import app.kompakt.flashcards.core.deleteCard
import app.kompakt.flashcards.core.folderChain
import app.kompakt.flashcards.core.japaneseReading
import app.kompakt.flashcards.core.toggleStar
import app.kompakt.flashcards.data.LibraryStore
import app.kompakt.flashcards.data.OfflineCardPlayback
import com.mudita.mmd.components.lazy.LazyColumnMMD

private sealed interface CardsDialog {
    data class Actions(val card: Card) : CardsDialog
    data class Delete(val card: Card) : CardsDialog
}

/** Every card in one deck. Tap to edit, long-press for star / move / delete. */
@Composable
fun AllCardsScreen(store: LibraryStore, deckId: String, nav: Navigator) {
    val data by store.data.collectAsState()
    val deck = data.deck(deckId)
    if (deck == null) {
        LaunchedEffect(Unit) { nav.back() }
        return
    }
    val cards = remember(data) { data.cardsOf(deckId) }
    var dialog by remember { mutableStateOf<CardsDialog?>(null) }
    var detailCardId by remember { mutableStateOf<String?>(null) }
    val playback = rememberCardPlayback()
    val hasPack = remember(playback) { playback.hasPack() }

    ScreenScaffold(
        title = deck.name,
        titleSuffix = "全部卡片",
        subtitle = data.folderChain(deck.folderId).joinToString(" / ") { it.name }.ifEmpty { null },
        onBack = nav::back,
    ) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (cards.isEmpty()) {
                EmptyState(title = "还没有卡片", message = "点「新建」→「卡片」添加，也可以从电脑导入。")
            } else {
                LazyColumnMMD(modifier = Modifier.fillMaxSize()) {
                    itemsIndexed(cards, key = { _, card -> card.id }) { index, card ->
                        CardRow(
                            card = card,
                            onClick = { detailCardId = card.id },
                            onLongClick = { dialog = CardsDialog.Actions(card) },
                            onToggleStar = { store.update { it.toggleStar(card.id) } },
                            onSpeak = if (hasPack || card.japaneseReading() != null) {
                                { playback.play(card, card.japaneseReading()) }
                            } else null,
                        )
                        if (index < cards.lastIndex) ListDivider()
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
                nav.go(Route.EditCard(deckId, detailCard.id))
            },
            onDismiss = {
                playback.stop()
                detailCardId = null
            },
        )
    }

    when (val d = dialog) {
        null -> Unit
        is CardsDialog.Actions -> ActionsDialog(
            title = RichText.plain(d.card.front).lineSequence().first(),
            actions = listOf(
                (if (d.card.starred) "取消收藏" else "收藏") to {
                    store.update { it.toggleStar(d.card.id) }
                    dialog = null
                },
                "移到其他牌组" to {
                    dialog = null
                    nav.go(Route.MoveCard(d.card.id))
                },
                "删除" to { dialog = CardsDialog.Delete(d.card) },
            ),
            onDismiss = { dialog = null },
        )
        is CardsDialog.Delete -> ConfirmDialog(
            title = "删除这张卡片？",
            message = RichText.plain(d.card.front).take(80),
            confirmLabel = "删除",
            onConfirm = {
                store.update { it.deleteCard(d.card.id) }
                dialog = null
            },
            onDismiss = { dialog = null },
        )
    }
}

@Composable
internal fun rememberCardPlayback(): OfflineCardPlayback {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val playback = remember(context) {
        OfflineCardPlayback(context, scope) { Toast.makeText(context, it, Toast.LENGTH_LONG).show() }
    }
    val lifecycle = (context.findActivityComponent())?.lifecycle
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
    return playback
}

private tailrec fun Context.findActivityComponent(): ComponentActivity? = when (this) {
    is ComponentActivity -> this
    is ContextWrapper -> baseContext.findActivityComponent()
    else -> null
}
