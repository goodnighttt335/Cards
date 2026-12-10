# 学习顺序与双轨队列算法

> 适用范围：桌面端（TypeScript）与 Android 端（Kotlin）的日常学习入口（非自由练习模式）。

## 一、核心原则

1. **先复习旧词，再学新词**：无论是否开启「打乱学习顺序」，到期旧词（认词 + 到期默写）永远排在今日新词之前，避免复习债务滚雪球。
2. **到期分桶 + 受控随机**：到期任务按紧急度分 3 个桶：**重学中 → 已逾期（≥ 1 天）→ 今日到期（< 1 天）**；重学中不打乱，仅对后两桶各自内部随机。
3. **新词全量随机抽样**：开启随机时，从当前范围内全部未学新词中随机抽取今日额度 `newLimit`；关闭随机时，按词库顺序取前 `newLimit` 张。
4. **到期默写不溢出到新词区**：开启「学习中默写」的牌组，其到期默写仅穿插在「旧词认词」队列内，并保持同卡认词与默写的间距隔离。

---

## 二、总体流程图

```mermaid
flowchart TD
    A["开始构建学习队列 (scope, now, newLimit, shuffle)"] --> B["筛选到期认词 isDue(card, now)"]
    A --> C["筛选未学新词 isNew(card.review)"]

    B --> B1["桶 A：重学中 (relearning = true)<br/>按 due 升序，不打乱"]
    B --> B2["桶 B：已逾期 (now - due >= 1天)<br/>按 due 升序"]
    B --> B3["桶 C：今日到期 (now - due < 1天)<br/>按 due 升序"]

    B2 --> S1{"shuffle 开启?"}
    B3 --> S1
    S1 -- 是 --> B23["分别打乱桶 B、桶 C 内部顺序"]
    S1 -- 否 --> B_MERGE["合并：桶 A → 桶 B → 桶 C"]
    B23 --> B_MERGE

    C --> S2{"shuffle 开启?"}
    S2 -- 是 --> C1["打乱全部未学新词 → 取前 newLimit 张"]
    S2 -- 否 --> C2["按词库顺序 → 取前 newLimit 张"]
    C1 --> Q["基础认词队列 = 到期旧词 + 今日新词"]
    C2 --> Q

    Q --> SP["筛选开启默写牌组的到期默写 (spellReview.due <= now)"]
    SP --> SP1["按同样 3 桶规则排序/桶内打乱"]
    SP1 --> SP2["仅在「到期旧词」区间内按 i*3 穿插<br/>若同卡存在到期认词，将其推后至 at+5（不越出旧词区）"]
    SP2 --> OUT["最终初始队列 = [旧词认词 + 到期默写] + [今日新词]"]

    OUT --> RUN["学习中动态插队"]
    RUN --> R1["认词评「重来」：隔 3 项重考认词"]
    RUN --> R2["新词认词通过解锁默写：隔 4 项插入默写（很熟次日到期）"]
    RUN --> R3["默写错误/看提示纠错：隔 4 项无提示回测"]
```

---

## 三、分阶段规则说明

### 1. 到期旧词分桶（`orderByDueBuckets`）

同时用于**到期认词**与**到期默写**，按以下顺序排列：

| 优先级 | 桶 | 判定条件 | 关闭随机 | 开启随机 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | 重学中 | `relearning == true` | 按 `due` 升序 | **不打乱**（按 `due` 升序） |
| 2 | 已逾期 | `!relearning && now - due >= 1 天` | 按 `due` 升序 | **桶内打乱** |
| 3 | 今日到期 | `!relearning && now - due < 1 天` | 按 `due` 升序 | **桶内打乱** |

### 2. 今日新词抽样（`studyQueue` / `buildOrderedQueue`）

- 仅从 `isNew(card.review)` 的卡片中抽取，上限为今日剩余额度 `newLimit`（桌面端 `0` 表示不限；达到每日目标后点击「继续加学」会传入新一轮额度）。
- `shuffle = false`：按词库原有顺序取前 `newLimit` 张。
- `shuffle = true`：先对全部未学新词洗牌，再取前 `newLimit` 张（从整本词书随机抽词）。

### 3. 到期默写穿插（`interleaveSpelling`）

- 仅针对 `spellEnabled == true` 牌组中 `spellReview.due <= now` 且可提取拼写目标（`spellPrompt` 非空）的卡片。
- 将认词队列拆分为 `dueTasks`（旧词）和 `newTasks`（新词）两段，**只把到期默写插进 `dueTasks`**：
  - 按 `at = min(dueTasks.length, i * 3)` 插入默写任务；
  - 若同一张卡也在 `dueTasks` 中有到期认词，先移除它，再插回 `min(dueTasks.length, at + 5)`，避免同卡认词与默写紧邻提示；
  - 最后拼接 `dueTasks + newTasks`，确保所有到期任务清完后才进入新词。

### 4. 会话中的动态插队（保持原有闭环）

- **认词「重来」**：当前队列后移 3 位重考认词。
- **新词认词通过**（非「重来」且非「很熟」）：解锁未考核 `spellReview`（`due = now`），隔 4 项插入默写；评「很熟」则安排至次日（`now + 1 天`）。
- **默写纠错回测**：照答案重新拼对后，隔 4 项插入无提示回测；失败 3 次转为待巩固退出循环。

---

## 四、双端实现位置

- **桌面端**
  - 分桶与基础队列：[types.ts](file:///d:/WorkSpace/AI/Cards/desktop/src/shared/types.ts#L114-L185)（`shuffleItems`、`orderByDueBuckets`、`buildOrderedQueue`、`studyQueue`）
  - 筛选队列与入口：[libraryOps.ts](file:///d:/WorkSpace/AI/Cards/desktop/src/shared/libraryOps.ts#L184-L192)（`studyQueueWithFilters`、`buildStudyTasks`）
  - 默写穿插：[learning.ts](file:///d:/WorkSpace/AI/Cards/desktop/src/shared/learning.ts#L7-L31)（`interleaveSpelling`）
  - 设置文案：[SettingsScreen.tsx](file:///d:/WorkSpace/AI/Cards/desktop/src/renderer/screens/SettingsScreen.tsx#L67-L68)
- **Android 端**
  - 分桶与基础队列：[Library.kt](file:///d:/WorkSpace/AI/Cards/app/src/main/java/app/kompakt/flashcards/core/Library.kt#L115-L150)（`orderByDueBuckets`、`studyQueue`）
  - 默写穿插：[Learning.kt](file:///d:/WorkSpace/AI/Cards/app/src/main/java/app/kompakt/flashcards/core/Learning.kt#L3-L32)（`studyTasks`、`interleaveSpelling`）
  - 设置文案：[SettingsScreen.kt](file:///d:/WorkSpace/AI/Cards/app/src/main/java/app/kompakt/flashcards/ui/SettingsScreen.kt#L204-L208)
