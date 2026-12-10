package app.kompakt.flashcards.core

import kotlin.random.Random

/** Target word/reading and prompt text extracted from a [Card] for spelling practice. */
data class SpellPrompt(
    val target: String,
    val meaning: String,
    val kanjiHint: String?,
    val isJapanese: Boolean,
)

private val ASCII_WORD = Regex("^[A-Za-z][A-Za-z0-9' -]{0,29}$")
private val KANA_CLEAN = Regex("[^ぁ-ゖァ-ヺー]")

private val HIRAGANA_POOL = listOf(
    "あ", "い", "う", "え", "お", "か", "き", "く", "け", "こ",
    "さ", "し", "す", "せ", "そ", "た", "ち", "つ", "て", "と",
    "な", "に", "ぬ", "ね", "の", "は", "ひ", "ふ", "へ", "ほ",
    "ま", "み", "む", "め", "も", "ら", "り", "る", "れ", "ろ",
    "や", "ゆ", "よ", "わ", "ん", "が", "ぎ", "ぐ", "だ", "ば",
    "ゃ", "ゅ", "ょ", "っ", "ー",
)

private val KATAKANA_POOL = listOf(
    "ア", "イ", "ウ", "エ", "オ", "カ", "キ", "ク", "ケ", "コ",
    "サ", "シ", "ス", "セ", "ソ", "タ", "チ", "ツ", "テ", "ト",
    "ナ", "ニ", "ヌ", "ネ", "ノ", "ハ", "ヒ", "フ", "ヘ", "ホ",
    "マ", "ミ", "ム", "メ", "モ", "ラ", "リ", "ル", "レ", "ロ",
    "ン", "ー", "ッ", "ャ", "ュ", "ョ",
)

private val LATIN_POOL = ('a'..'z').map { it.toString() }

/**
 * Extracts a spellable target from [Card]:
 * - Japanese cards: targets the kana reading, using the gloss lines as prompt.
 * - Simple Latin/English cards: targets [Card.front], using [Card.back] as prompt.
 * - Other cards (e.g. long Chinese encyclopedia cards): returns null.
 */
fun Card.spellPrompt(): SpellPrompt? {
    val reading = japaneseReading()
    if (reading != null) {
        val target = KANA_CLEAN.replace(reading, "")
        if (target.isEmpty() || target.length > 20) return null
        val backLines = RichText.plain(back)
            .lineSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .toList()
        val firstIsReading = backLines.firstOrNull() == reading
        val meaningLines = if (firstIsReading) backLines.drop(1) else backLines
        val meaning = meaningLines.take(2).joinToString("\n").ifEmpty { RichText.plain(front).trim() }
        val kanji = RichText.plain(front).trim().takeIf { it.isNotEmpty() && it != target }
        return SpellPrompt(
            target = target,
            meaning = meaning,
            kanjiHint = kanji,
            isJapanese = true,
        )
    }

    val cleanFront = RichText.plain(front).trim()
    if (ASCII_WORD.matches(cleanFront)) {
        val firstBlock = RichText.plain(back).trim().split(Regex("\\n\\s*\\n"), limit = 2).first()
        val meaning = firstBlock.lineSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .take(2)
            .joinToString("\n")
        if (meaning.isNotEmpty()) {
            return SpellPrompt(
                target = cleanFront,
                meaning = meaning,
                kanjiHint = null,
                isJapanese = false,
            )
        }
    }
    return null
}

fun isSpellCorrect(input: String, target: String): Boolean =
    input.trim().equals(target.trim(), ignoreCase = true)

/**
 * Builds shuffled character tiles containing all characters of [target] plus [distractorCount]
 * plausible distractors from [poolTargets] or script-appropriate fallback pools.
 */
fun buildSpellTiles(
    target: String,
    poolTargets: List<String> = emptyList(),
    distractorCount: Int = 4,
    random: Random = Random.Default,
): List<String> {
    val targetChars = target.map { it.toString() }
    val hasKatakana = target.any { it in '\u30A0'..'\u30FF' }
    val hasHiragana = target.any { it in '\u3040'..'\u309F' }
    val fallback = when {
        hasKatakana && !hasHiragana -> KATAKANA_POOL
        hasHiragana -> HIRAGANA_POOL
        else -> LATIN_POOL
    }
    val candidateSet = LinkedHashSet<String>()
    for (other in poolTargets) {
        for (ch in other) {
            val s = ch.toString()
            if (s !in targetChars) candidateSet += s
        }
    }
    for (s in fallback.shuffled(random)) {
        if (candidateSet.size >= distractorCount * 3) break
        if (s !in targetChars) candidateSet += s
    }
    val distractors = candidateSet.toList().shuffled(random).take(distractorCount)
    return (targetChars + distractors).shuffled(random)
}
