// Ported from SyncMerge.kt / SyncCodec.kt on branch origin/feat/sync.
// Do not "improve" these rules locally: both devices must pick the same winner.

import type { CatalogSnapshot, ProgressEntry, ProgressSnapshot } from './codec'
import { isNew, type LibraryData } from './types'

export function mergeCatalog(local: CatalogSnapshot, remote: CatalogSnapshot): CatalogSnapshot {
  const folderIds = new Set(local.folders.map((f) => f.id))
  const deckIds = new Set(local.decks.map((d) => d.id))
  const cardIds = new Set(local.cards.map((c) => c.id))
  return {
    folders: [...local.folders, ...remote.folders.filter((f) => !folderIds.has(f.id))],
    decks: [...local.decks, ...remote.decks.filter((d) => !deckIds.has(d.id))],
    cards: [...local.cards, ...remote.cards.filter((c) => !cardIds.has(c.id))],
  }
}

export function mergeProgress(local: ProgressSnapshot, remote: ProgressSnapshot): ProgressSnapshot {
  const localById = new Map(local.entries.map((e) => [e.id, e]))
  const remoteById = new Map(remote.entries.map((e) => [e.id, e]))
  const entries: ProgressEntry[] = []

  for (const le of local.entries) {
    const re = remoteById.get(le.id)
    entries.push(re ? mergeProgressEntry(le, re) : le)
  }
  for (const re of remote.entries) {
    if (!localById.has(re.id)) entries.push(re)
  }

  const { newStudyDay, newCardsStudiedByDeck, newCardsStudied } = mergeDailyCounts(local, remote)
  return { newStudyDay, newCardsStudied, newCardsStudiedByDeck, entries }
}

function mergeProgressEntry(local: ProgressEntry, remote: ProgressEntry): ProgressEntry {
  const lr = local.review
  const rr = remote.review
  const preferRemote =
    (isNew(lr) && !isNew(rr)) ||
    (!isNew(lr) && isNew(rr)) ||
    (rr.lastReview !== lr.lastReview && rr.lastReview > lr.lastReview) ||
    (rr.reps !== lr.reps && rr.reps > lr.reps) ||
    (rr.lapses !== lr.lapses && rr.lapses > lr.lapses)
  const base = preferRemote ? remote : local
  return {
    id: local.id,
    review: base.review,
    starred: lr.lastReview === rr.lastReview ? local.starred || remote.starred : base.starred,
  }
}

function mergeDailyCounts(local: ProgressSnapshot, remote: ProgressSnapshot) {
  if (local.newStudyDay > remote.newStudyDay) {
    return {
      newStudyDay: local.newStudyDay,
      newCardsStudiedByDeck: local.newCardsStudiedByDeck,
      newCardsStudied: local.newCardsStudied,
    }
  }
  if (remote.newStudyDay > local.newStudyDay) {
    return {
      newStudyDay: remote.newStudyDay,
      newCardsStudiedByDeck: remote.newCardsStudiedByDeck,
      newCardsStudied: remote.newCardsStudied,
    }
  }
  const byDeck = { ...local.newCardsStudiedByDeck }
  for (const [deckId, count] of Object.entries(remote.newCardsStudiedByDeck)) {
    byDeck[deckId] = Math.max(byDeck[deckId] ?? 0, count)
  }
  return {
    newStudyDay: local.newStudyDay,
    newCardsStudiedByDeck: byDeck,
    newCardsStudied: Math.max(local.newCardsStudied, remote.newCardsStudied, ...Object.values(byDeck)),
  }
}

/** Used for the final local merge after a sync, mirroring mergeLibraries in Kotlin. */
export function mergeLibraries(local: LibraryData, remote: LibraryData): LibraryData {
  const folderIds = new Set(local.folders.map((f) => f.id))
  const deckIds = new Set(local.decks.map((d) => d.id))
  const localCardsById = new Map(local.cards.map((c) => [c.id, c]))

  const cards = [...local.cards]
  for (const remoteCard of remote.cards) {
    const localCard = localCardsById.get(remoteCard.id)
    if (!localCard) {
      cards.push(remoteCard)
      continue
    }
    const winner = mergeProgressEntry(
      { id: localCard.id, review: localCard.review, starred: localCard.starred },
      { id: remoteCard.id, review: remoteCard.review, starred: remoteCard.starred },
    )
    const index = cards.findIndex((c) => c.id === localCard.id)
    cards[index] = { ...localCard, review: winner.review, starred: winner.starred }
  }

  const synced = {
    ...local,
    folders: [...local.folders, ...remote.folders.filter((f) => !folderIds.has(f.id))],
    decks: [...local.decks, ...remote.decks.filter((d) => !deckIds.has(d.id))],
    cards,
  }
  const { newStudyDay, newCardsStudied, newCardsStudiedByDeck } = mergeDailyCounts(
    {
      newStudyDay: local.newStudyDay,
      newCardsStudied: local.newCardsStudied,
      newCardsStudiedByDeck: local.newCardsStudiedByDeck,
      entries: [],
    },
    {
      newStudyDay: remote.newStudyDay,
      newCardsStudied: remote.newCardsStudied,
      newCardsStudiedByDeck: remote.newCardsStudiedByDeck,
      entries: [],
    },
  )
  return { ...synced, newStudyDay, newCardsStudied, newCardsStudiedByDeck }
}
