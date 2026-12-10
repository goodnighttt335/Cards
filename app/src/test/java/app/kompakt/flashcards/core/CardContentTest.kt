package app.kompakt.flashcards.core

import org.junit.Assert.*
import org.junit.Test

class CardContentTest {
    @Test fun spellingExcludesPhoneticsDefinitionsAndExamples() {
        val c = Card("c", "d", "variety", "/vəˈraɪ.ə.t̬i/ · noun\n品种，种类；变化，多样化\n\na type of something:\n\nWe need variety.")
        assertEquals("品种，种类；变化，多样化", c.spellPrompt()!!.meaning)
    }
    @Test fun japaneseSpellingExcludesExamplesWithOrWithoutBlankLines() {
        listOf("\n", "\n\n").forEach { separator ->
            val c = Card("c", "d", "町民", "ちょうみん\n镇上的居民${separator}町民が集まった。\n镇上的居民聚集了。")
            assertEquals("镇上的居民", c.spellPrompt()!!.meaning)
        }
        assertEquals("猫\n家猫", spellingGloss("ねこ\n猫\n家猫\n\n猫がいる。", "ねこ"))
    }
    @Test fun missingGlossNeverFallsBackToAnswer() {
        assertNull(Card("c", "d", "町民", "ちょうみん").spellPrompt())
        assertEquals("", spellingGloss("/kæt/"))
    }
    @Test fun englishAnswerHasDistinctSectionsAndKeepsStoredText() {
        val c = Card("c", "d", "variety", "/vəˈraɪ.ə.t̬i/ · noun\n**品种，种类**\n\na different type:\nmany types:\n\nWe need variety.\nGenetic variety matters.")
        val original = c.back
        assertEquals(EnglishContent("/vəˈraɪ.ə.t̬i/ · noun", "**品种，种类**", listOf("a different type:", "many types:"), listOf("We need variety.", "Genetic variety matters.")), c.englishContent())
        assertEquals(original, c.back)
        assertNull(Card("c", "d", "町民", "ちょうみん\n居民").englishContent())
    }
}
