package app.kompakt.flashcards.core

/** Summary of a bidirectional library merge between local and remote snapshots. */
data class SyncMergeResult(
    val merged: LibraryData,
    val addedFromRemote: Int,
    val updatedFromRemote: Int,
    val localOnlyOrNewer: Int,
)

/**
 * Merges [local] and [remote] libraries without losing study progress, stars, or newly added cards.
 * - Folders, decks, and cards are unioned by ID.
 * - When a card exists on both sides, a studied state beats an unstudied state, and otherwise the
 *   more recent [ReviewState.lastReview] wins.
 */
fun mergeLibraries(local: LibraryData, remote: LibraryData): SyncMergeResult {
    val localFolderIds = local.folders.mapTo(HashSet()) { it.id }
    val mergedFolders = local.folders + remote.folders.filter { it.id !in localFolderIds }

    val localDeckIds = local.decks.mapTo(HashSet()) { it.id }
    val mergedDecks = local.decks + remote.decks.filter { it.id !in localDeckIds }

    val localCardsById = local.cards.associateBy { it.id }
    val remoteCardsById = remote.cards.associateBy { it.id }

    var addedFromRemote = 0
    var updatedFromRemote = 0
    var localOnlyOrNewer = 0

    val mergedCards = mutableListOf<Card>()
    for (localCard in local.cards) {
        val remoteCard = remoteCardsById[localCard.id]
        if (remoteCard == null) {
            mergedCards += localCard
            localOnlyOrNewer++
        } else {
            val winner = mergeCard(localCard, remoteCard)
            mergedCards += winner
            if (winner != localCard) {
                updatedFromRemote++
            } else if (winner != remoteCard) {
                localOnlyOrNewer++
            }
        }
    }
    for (remoteCard in remote.cards) {
        if (remoteCard.id !in localCardsById) {
            mergedCards += remoteCard
            addedFromRemote++
        }
    }

    val (studyDay, studiedByDeck, studiedTotal) = mergeDailyCounts(local, remote)

    val merged = LibraryData(
        folders = mergedFolders,
        decks = mergedDecks,
        cards = mergedCards,
        newStudyDay = studyDay,
        newCardsStudied = studiedTotal,
        newCardsStudiedByDeck = studiedByDeck,
    )
    return SyncMergeResult(
        merged = merged,
        addedFromRemote = addedFromRemote,
        updatedFromRemote = updatedFromRemote,
        localOnlyOrNewer = localOnlyOrNewer,
    )
}

private fun mergeCard(local: Card, remote: Card): Card {
    val lr = local.review
    val rr = remote.review
    val preferRemote = when {
        lr.isNew && !rr.isNew -> true
        !lr.isNew && rr.isNew -> false
        rr.lastReview != lr.lastReview -> rr.lastReview > lr.lastReview
        rr.reps != lr.reps -> rr.reps > lr.reps
        rr.lapses != lr.lapses -> rr.lapses > lr.lapses
        else -> false
    }
    val base = if (preferRemote) remote else local
    val starred = if (lr.lastReview == rr.lastReview) local.starred || remote.starred else base.starred
    return base.copy(starred = starred)
}

private fun mergeDailyCounts(local: LibraryData, remote: LibraryData): Triple<Long, Map<String, Int>, Int> {
    return when {
        local.newStudyDay > remote.newStudyDay ->
            Triple(local.newStudyDay, local.newCardsStudiedByDeck, local.newCardsStudied)
        remote.newStudyDay > local.newStudyDay ->
            Triple(remote.newStudyDay, remote.newCardsStudiedByDeck, remote.newCardsStudied)
        else -> {
            val mergedByDeck = LinkedHashMap(local.newCardsStudiedByDeck)
            for ((deckId, count) in remote.newCardsStudiedByDeck) {
                mergedByDeck[deckId] = maxOf(mergedByDeck[deckId] ?: 0, count)
            }
            val total = maxOf(local.newCardsStudied, remote.newCardsStudied, mergedByDeck.values.sum())
            Triple(local.newStudyDay, mergedByDeck, total)
        }
    }
}
