package app.kompakt.flashcards.ui

import android.content.Context
import androidx.annotation.DrawableRes
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kompakt.flashcards.BuildConfig
import app.kompakt.flashcards.R
import app.kompakt.flashcards.core.IncomingFile
import app.kompakt.flashcards.data.NavTab
import com.mudita.mmd.components.text.TextMMD

/** Raise this when the welcome tips change, so everyone sees them again after updating. */
const val WELCOME_VERSION = 2

/**
 * Public edition, first launch: the app icon, a short welcome and the handful of things
 * that aren't obvious from the screen — long-press and double-tap, the ▷ Study & Practice menu, the two
 * ways of studying, writing and importing cards.
 */
@Composable
fun WelcomeDialog(mentionExamples: Boolean = true, onDone: () -> Unit) {
    DialogFrame(onDismiss = onDone) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier
                    .size(64.dp)
                    .border(2.dp, MaterialTheme.colorScheme.onSurface, RoundedCornerShape(16.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    painterResource(R.drawable.ic_cards_outline),
                    contentDescription = "Cards",
                    tint = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.size(40.dp),
                )
            }
            Spacer(Modifier.height(14.dp))
            TextMMD(text = "欢迎使用 Cards", fontSize = 23.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Spacer(Modifier.height(6.dp))
            TextMMD(
                text = "在墨水屏上专注学卡片。" + if (mentionExamples) "可在首页试用示例牌组。" else "",
                fontSize = 15.sp,
                lineHeight = 21.sp,
                textAlign = TextAlign.Center,
            )
        }
        Spacer(Modifier.height(18.dp))
        Column(
            Modifier
                .heightIn(max = 300.dp)
                .verticalScroll(rememberScrollState()),
        ) {
            WelcomeTip(
                R.drawable.ic_touch,
                "长按与双击",
                "长按文件夹或牌组，可重命名、移动、排序、导出或删除。" +
                    "双击可直接进入全屏，默认模式可在设置中选择。",
            )
            WelcomeTip(R.drawable.ic_play, "顶部的 ▷ 菜单", "可学习或练习当前页面的卡片。")
            WelcomeTip(R.drawable.ic_list, "学习和练习有什么区别？", "学习会按计划安排复习，练习可以随时刷卡且不改变计划。")
            WelcomeTip(R.drawable.ic_add, "点「+」", "即可新建卡片、牌组或文件夹。")
            WelcomeTip(
                NavTab.SYNC.icon(),
                NavTab.SYNC.title,
                if (BuildConfig.SYNC_ENABLED) "可通过 Wi‑Fi 导入电脑上的牌组，步骤见同步页。"
                else "可导入电脑上制作的牌组，步骤见导入页。",
            )
        }
        Spacer(Modifier.height(14.dp))
        PrimaryButton("开始使用", onDone)
    }
}

@Composable
private fun WelcomeTip(@DrawableRes icon: Int, lead: String, rest: String) {
    Row(Modifier.padding(bottom = 14.dp)) {
        Icon(
            painterResource(icon),
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier
                .padding(top = 1.dp)
                .size(20.dp),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            TextMMD(text = lead, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            TextMMD(text = rest, fontSize = 15.sp, lineHeight = 20.sp)
        }
    }
}

/** The example decks bundled with the public edition (assets/examples, with their folders). */
fun readExampleDecks(context: Context): List<IncomingFile> {
    val assets = context.assets
    val out = mutableListOf<IncomingFile>()
    fun walk(dir: String, prefix: String) {
        for (name in assets.list(dir).orEmpty()) {
            val path = "$dir/$name"
            val children = assets.list(path).orEmpty()
            if (children.isNotEmpty()) {
                walk(path, "$prefix$name/")
            } else {
                out += IncomingFile(prefix + name, assets.open(path).bufferedReader().use { it.readText() })
            }
        }
    }
    walk("examples", "")
    return out
}
