package app.kompakt.flashcards.core

import java.security.MessageDigest

private val kana = Regex("[ぁ-ゖァ-ヺｦ-ﾝ]")
private val readingLine = Regex("""[\p{IsHiragana}\p{IsKatakana}\p{IsLatin}\p{N}\p{P}\p{Zs}ー～〜+]+""")

/** JLPT cards put the reading first on the back. Loanwords may have only a gloss there. */
fun Card.japaneseReading(): String? {
    val reading = RichText.plain(back).lineSequence().firstOrNull().orEmpty().trim()
    if (kana.containsMatchIn(reading) && readingLine.matches(reading)) return reading
    return RichText.plain(front).trim().takeIf(kana::containsMatchIn)
}

/** Stable across devices and reimports, even for distinct cards with the same written word. */
fun Card.offlineAudioEntry(): String {
    val key = (front.trim() + '\u0000' + back.trim()).toByteArray(Charsets.UTF_8)
    val hash = MessageDigest.getInstance("SHA-256").digest(key)
    return "words/${hash.joinToString("") { "%02x".format(it.toInt() and 0xff) }}.mp3"
}
