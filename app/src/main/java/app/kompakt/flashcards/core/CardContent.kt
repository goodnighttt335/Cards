package app.kompakt.flashcards.core

private val phoneticLine = Regex("""^(?:/[^/\n]+/|\[[^\]\n]+\])\s*[·・•]?\s*""")
private val partOfSpeech = Regex("""^(?:(?:n|v|vt|vi|adj|adv|prep|pron|conj|int|num|aux)\.|noun\b|verb\b|adjective\b|adverb\b|exclamation\b)[\s,/.·-]*""", RegexOption.IGNORE_CASE)

/** Display-only extraction; stored text and audio identifiers stay intact. */
fun spellingGloss(back: String, reading: String? = null): String {
    val block = RichText.plain(back).trim().split(Regex("\n\\s*\n"), limit = 2).first()
    val lines = mutableListOf<String>()
    for (raw in block.lines()) {
        var line = raw.trim()
        if (line.isEmpty()) continue
        if (line == reading) {
            Regex("""^[ぁ-ゖァ-ヺー\s]+[/／]\s*([A-Za-z].*)$""").matchEntire(line)?.groupValues?.get(1)?.let { lines += it }
            continue
        }
        if (Regex("""^(?:例句|例文|examples?)\s*[:：]""", RegexOption.IGNORE_CASE).containsMatchIn(line) ||
            (reading != null && Regex("[ぁ-ゖァ-ヺｦ-ﾝ]").containsMatchIn(line))) break
        val phonetic = phoneticLine.containsMatchIn(line)
        line = line.replace(phoneticLine, "")
        if (phonetic && Regex("[A-Za-z\\s,/.·()-]+").matches(line)) continue
        line = line.replace(partOfSpeech, "").trim()
        if (line.isNotEmpty()) lines += line
    }
    return lines.joinToString("\n")
}

data class EnglishContent(val metadata: String, val meaning: String, val definitions: List<String>, val examples: List<String>)
fun Card.englishContent(): EnglishContent? {
    val word = RichText.plain(front).trim()
    if (!Regex("^[A-Za-z][A-Za-z0-9' -]{0,29}$").matches(word)) return null
    val blocks = back.trim().split(Regex("\n\\s*\n"))
    val head = blocks.first().lines().map { it.trim() }.filter { it.isNotEmpty() }
    val metadata = head.filter { phoneticLine.containsMatchIn(RichText.plain(it)) }.joinToString("\n")
    val meaning = head.filterNot { phoneticLine.containsMatchIn(RichText.plain(it)) }.joinToString("\n")
    if (meaning.isEmpty()) return null
    val rest = blocks.drop(1).map { b -> b.lines().map { it.trim() }.filter { it.isNotEmpty() } }.toMutableList()
    val last = rest.lastOrNull()
    val examples = if (last != null && (rest.size > 1 || last.any { RichText.plain(it).contains(word, ignoreCase = true) })) rest.removeAt(rest.lastIndex) else emptyList()
    return EnglishContent(metadata, meaning, rest.flatten(), examples)
}
