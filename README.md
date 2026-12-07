# Cards（简体中文增强版）

> 本项目 Fork 自原仓库 [mrgrtapk/Cards](https://github.com/mrgrtapk/Cards)，在保留原版极简墨水屏体验与 FSRS 算法的基础上，针对中文用户和阅星瞳 S4 等设备做了以下增强：
>
> - **简体中文界面**：全套菜单、学习提示、导入向导与 FSRS 间隔提示中文化（应用名保留 `Cards`）。
> - **`.apkg` 直导与离线音频**：支持直接导入 Anki `.apkg`（保留已有学习进度），自动提取单词 `.mp3` 到私有音频包，支持翻面手动/自动朗读（无本地录音时回退系统日语 TTS）。
> - **按牌组独立的每日新卡目标**：支持全局默认或单牌组独立设定每日新卡目标，达到目标后仍可继续学习。
> - **完整 4 档评分**：在「重来 / 记得 / 很熟」基础上补回「困难」，点「重来 / 困难」均会放回本轮队列末尾巩固。
> - **兼容精简系统文件选择器**：在无系统 `DocumentsUI` 的设备（如阅星瞳 S4）上自动切换内置文件/目录浏览器。

---

# Cards

**Flashcards for calm, focused study, made for e-ink devices, and inspired by Mudita Mindful Design.**

![Cards on e-ink devices: a card and its answer, Home in light and dark mode, Import, and Settings](docs/mockup.png)

I've been needing a good flashcard app for all of my e-ink devices, and I couldn't find one, so I made one myself. Cards is simple, quiet, and easy on any e-ink screen. There are no animations, no clutter, and no distractions.

It was designed for the Mudita Kompakt and my Supernote Manta, and it works on other Android e-ink phones, tablets, and readers too.

---

## Private and secure.

Cards is **completely offline**. I wouldn't have felt comfortable making this app without these protections, and that's why it works this way:

- **No internet access at all.** Cards doesn't have Android's internet permission, so the system won't let it connect to anything. You can check for yourself: it isn't in [`AndroidManifest.xml`](app/src/main/AndroidManifest.xml).
- **No accounts, no sign-ins, no ads, no analytics, no trackers.** There's no server for Cards to talk to, and no third-party services inside it.
- **Your cards stay on your device.** They're kept in the app's own private storage, which other apps can't read.
- **No automatic cloud backup.** Android's app backup and device-to-device transfer are switched off for Cards, so your data isn't copied anywhere behind your back.
- **You decide when anything leaves.** The only way cards leave the app is when you choose **Export all cards** and pick where to save the file.
- **Open source.** All of the code is here, so anyone can read exactly what the app does.

---

## What it does

- **Folders and decks.** Nest folders as deep as you like, and sort them A–Z or in your own order.
- **Study and Practice.**
  - **Study** shows cards when they're due and spaces out your reviews (using the FSRS algorithm), so you remember them for longer.
  - **Practice** goes through any cards, at any time, without changing your schedule. That makes it good for cramming or a quick review.
- **Full-screen studying.** Only the card is on screen. Tap the middle to see the answer, the right side for the next card, and the left side for the previous one.
- **Double-tap to start.** Double-tap a folder or deck to jump straight into its cards in full screen, in Practice or Study (your choice in Settings).
- **Centered or left-aligned cards,** whichever is easier for you to read.
- **Choose which cards.** Pick all of them, or any mix of due, new, and starred cards.
- **Stars, search, and shuffle.**
- **Write cards right on your device,** or write them on a computer and import them. Anki decks can be imported too.
- **Dark mode** that swaps black and white.
- **Easy on e-ink:** high contrast, generous spacing, large touch targets, and Mudita's e-ink design components.
- **Examples included:** a Getting Started deck, World Capitals, Spanish Basics, and a Jeopardy-style Trivia Night deck.

---

## Install

1. Open the [**Releases**](../../releases) page and download **Cards.apk** from the latest release.
2. Open the file on your device. If Android asks, allow installing apps from that source.
3. Open **Cards**. A short welcome explains the basics.

> **Mudita Kompakt users:** turn on USB file transfer in the Kompakt's Settings, copy the APK to the phone over USB, then open it on the phone to install.

---

## Importing your cards

1. **Write your cards** in any plain-text app, or save a spreadsheet as `.csv`.
2. **Copy the files to your device,** over USB or by downloading them.
3. In Cards, open **Import** and tap **Choose files** (`.txt`, `.csv`, or `.zip`) or **Choose a folder**.

Each file becomes a deck, and folders become folders. If you import a file again after editing it, the deck is updated and your progress is kept.

### How to write cards

**One line per card.** Put `::` between the front and the back:

```
Photosynthesis :: Turning light into food
Mitosis :: Cell division
```

**Longer cards.** Start the front with `Q:` and the back with `A:`, and leave a blank line between cards:

```
Q: What are the three
branches of government?
A: Legislative, executive,
and judicial.
```

**From a spreadsheet.** Save it as `.csv`. Column A is the front and column B is the back:

```
Front,Back
gato,cat
perro,dog
```

**From Anki.** In Anki, choose **File › Export…**, pick **Notes in Plain Text (.txt)**, and tick **Include deck name** and **Include notetype name**. Import the .txt in Cards: Anki's decks and sub-decks become decks and folders, and each cloze blank becomes its own card. Images and sounds are left out, and cards start fresh (Anki's review history isn't carried over).

**Bold and italics.** Wrap words in `**` for **bold** or `*` for *italics*, like `**malice aforethought**`. In the app's card editor, the **B** and **I** buttons do it for you.

**Folders.** Folders on your computer become folders in Cards. Lines that start with `#` are ignored, so you can use them as headings.

---

## Transparency

I made Cards with the help of **Claude Code**, Anthropic's AI coding assistant. I designed the app, decided how it should look and work, and tested it on my own devices. Claude Code helped me write the code.

---

## Building it yourself

The app is written in Kotlin with Jetpack Compose. Every push to this repository is built automatically by GitHub Actions; see the **Actions** tab. To build locally, open the project in Android Studio and run it, or run `./gradlew assembleDebug`.

## Credits

- [Mudita Mindful Design](https://github.com/mudita/MMD) for the e-ink components and the Lato typeface. Cards is an independent project and isn't affiliated with or endorsed by Mudita.
- The [FSRS](https://github.com/open-spaced-repetition) spaced-repetition algorithm.
