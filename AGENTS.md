# AGENTS.md — Cards 项目协作与开发规范

本文件约定 **Cards（简体中文增强版）** 仓库的开发、提交、测试与墨水屏适配规范，供后续协作对齐使用。

---

## 一、仓库与设备信息

- **上游仓库（`upstream`）**：`https://github.com/mrgrtapk/Cards.git`
- **个人仓库（`origin`）**：`https://github.com/goodnighttt335/Cards.git`（GitHub 账号 `goodnighttt335`）
- **主要分支**：
  - `zh-cn`：简体中文增强版主分支
  - `feat/sync`：坚果云 WebDAV 多端双向同步分支
  - `feat/desktop-electron`：桌面端探索分支
  - `main`：保持与上游对照
- **应用包名**：`app.cardsapp.cards.zhcn`（应用显示名保留 `Cards`）
- **目标设备**：
  - 主力真机：**阅星瞳 S4**（Android 11 Go，`armeabi-v7a`，4.3 寸墨水屏，无系统 `DocumentsUI`），ADB 设备号 `S4AB03CN2611026506X`
  - 辅助模拟器：MuMu（`127.0.0.1:16384`）

---

## 二、Git 分支与提交规范

1. **Conventional Commits 中文提交**：
   - 格式：`<type>: <简洁中文描述>` 或 `<type>(<scope>): <简洁中文描述>`
   - 常用前缀：
     - `feat`：新增功能（如 `feat: 牌组页直接提供今日拼写自测入口`）
     - `fix`：修复 Bug（如 `fix: 修复坚果云首次同步 409 Conflict`）
     - `refactor`：重构代码（不改外部行为）
     - `perf`：性能优化（提速、省流量、降内存）
     - `style`：格式/UI 样式微调（不影响逻辑）
     - `docs`：文档或注释更新
     - `test`：新增或修改测试
     - `build` / `ci` / `chore` / `revert`：构建依赖、CI、杂项维护或回滚
2. **单功能单提交**：每次提交聚焦一个明确功能或修复，不要把无关文件混入同一次提交。
3. **分支策略**：新特性或大改动（如同步、桌面端）从 `zh-cn` 拉新分支（`feat/...`）开发验证，稳定后再合并回 `zh-cn`。

---

## 三、构建、测试与装机流程

1. **Android SDK 环境变量**（Windows PowerShell）：
   ```powershell
   $env:ANDROID_HOME = "C:\Users\ndh\AppData\Local\Android\Sdk"
   ```
2. **本地构建与单测**（无新增外部依赖时优先加 `--offline`）：
   ```powershell
   .\gradlew.bat testDebugUnitTest assembleDebug --offline
   ```
3. **ADB 装机验证**：
   ```powershell
   adb -s S4AB03CN2611026506X install -r app\build\outputs\apk\debug\app-debug.apk
   adb -s 127.0.0.1:16384 install -r app\build\outputs\apk\debug\app-debug.apk
   ```
4. **纯逻辑与单元测试要求**：
   - `app/src/main/java/app/kompakt/flashcards/core/` 下的核心算法（FSRS-6、`SyncMerge`、`SyncCodec`、`Spelling`、`DeckParser` 等）保持纯 Kotlin、不依赖 Android/UI，并配套 JUnit 单元测试。

---

## 四、墨水屏与产品设计约定

1. **墨水屏优先（4.3 寸小屏）**：
   - 沿用 Mudita Mindful Design (`MMD`) 组件体系，保持高对比度、大触控区、无过渡动画。
   - **克制布局**：不轻易在列表/学习页堆砌筛选栏或多余弹窗，避免信息量过载和误触。
2. **全简体中文 UI**：所有用户可见界面、提示、设置项保持简体中文（应用名保留 `Cards`）。
3. **数据与媒体安全**：
   - 导入 `.apkg` / 音频包时，务必保留并合并已有 `word-audio.zip`，禁止无意覆盖。
   - 本地存储继续沿用 `LibraryStore`（`library.json`）保障读写稳定；WebDAV 同步走动静分离 Gzip（`catalog.json.gz` + `progress.json.gz` + `ETag`），音频包独立按需同步，且按 `lastReview` 时间戳合并防覆盖。
4. **代码与文档整洁**：
   - 保留与当前改动无关的已有注释和 docstring。
   - 阶段性功能完成后，按 Obsidian 仓库规范同步更新 `D:\WorkSpace\Obsidian\良夜笔记(ndh)\看板-墨水屏背日语单词.md`。
