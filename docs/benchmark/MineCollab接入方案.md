# MineCollab 基准接入与双架构对比方案（草案，待审阅）

> 论文：*Collaborating Action by Action: A Multi-agent LLM Framework for Embodied Reasoning*（White, Nottingham 等，arXiv:2504.17950，以下称"论文"）
> 论文代码：本地 `D:\Code(py)\MC_agent\mindcraft-develop\mindcraft-develop`（以下称 mindcraft）
> 日期：2026-12-02　状态：**草案，未实施**。§9 的选择点需审阅拍板后再动代码。

---

## 0. 目标与边界

**目标**：在同一服务器、同一任务集、同一模型、同一裁判下，分别运行

- **A 臂**：论文的 MINDcraft agent 架构（mindcraft 原样代码），
- **B 臂**：我们的 steveX agent 架构，

完成 MineCollab 三类任务，记录可复核的数据，用配对统计回答"我们的架构是否可行、是否更优"。

**边界**：

1. 不复现论文表 3 的绝对数字。论文用 gpt-4o / claude-3.5-sonnet / llama3.3-70b，且作者声明仓库在论文后"有重大改动"（可复现版本在 `icwhite/mindcraft` fork）。我们要证明的是**同条件下 A 与 B 的相对差距**，不是重跑论文。
2. **任务层信息**两臂完全相同：目标、配方、初始物品、被屏蔽的动作、超时、蓝图。**架构层的东西**各用各的：系统提示词、few-shot、命令集、记忆、通信机制。
   - B 臂不加任何针对 MineCollab 的提示或规则，比如"先查背包""做完说 DONE"。这些属于"教 agent 写法"，与 [agent-learns-not-taught] 原则冲突，也会让对比失效。
3. 判分只由**中立裁判**（§3）完成，不采信任一臂 agent 的自报结果。

---

## 1. 论文要点（对接所需的部分）

| 项 | 论文设定 |
|---|---|
| 平台 | Mineflayer + 47 个参数化命令（`!givePlayer`、`!craftRecipe` 等），可选 `!newAction` 让 LLM 写 JS |
| 观测 | 工具式查询（`!inventory`、`!nearbyBlocks`、`!craftable`），无视觉 |
| 多 agent 通信 | conversation manager：`!startConversation` / `!endConversation`；同一时刻最多两两对话；双方都在执行动作时暂停对话 |
| 提示 | 通用 conversing prompt + 按任务类型的 profile + 按嵌入相似度检索 few-shot（RAG） |
| 任务 | **Cooking**：烹饪世界里分工收集食材，含 Hell's Kitchen 变体（配方分散在各 agent 手里）。**Crafting**：资源分散，配方有时被屏蔽，需要互通库存、互给物品。**Construction**：按程序生成的蓝图建造，材料和能力分给不同 agent |
| 规模 | 测试集：Cooking 90、Crafting 100、Construction 30；agent 数 2–5 |
| 指标 | Cooking / Crafting：0/1 成功率。Construction：方块匹配比例（`matches / total_blocks`，代码见 `construction_tasks.js` 第 20 行） |
| 消融 | agent 数 2→5；计划可见性（Full / Partial / Hell's Kitchen）；蓝图复杂度（材料数、房间数） |
| 结论 | 瓶颈在"自然语言沟通效率"，要求沟通详细计划时成功率下降超过 15% |

---

## 2. 现状核对（2026-12-02 读代码所得）

### 2.1 mindcraft 侧

- **版本**：README 写支持到 1.21.11，推荐 1.21.6；`settings.js` 默认 `minecraft_version: "auto"`，端口 55916。我们的服务器正好是 1.21.11。
- **任务文件**：仓库只带了部分。`crafting_tasks/test_tasks/2_agent.json` 只有 17 个任务。论文完整测试集和 `server_data.zip` 在 minecollab.md 给出的 Google Drive 链接里，**需要下载**。
- **任务运行时与 agent 耦合**：初始化（`/clear`、`/give`、`/tp`，cooking 还有 `/fill`、`/data merge` 搭建场地）由 agent 0 通过聊天命令执行，见 `src/agent/tasks/tasks.js` 和 `cooking_tasks.js`。完成判定也在 agent 进程内（`Task.isDone()` → validator）。所以 mindcraft 的 bot **需要 OP 权限**。
- **通信**：bot 之间的消息经 mindserver 转发（`sendBotChatToServer`），**不走游戏聊天**。
- **被屏蔽的动作**：按 agent 屏蔽命令名（`blocked_actions` → `blacklistCommands`）。
- **评测脚本**：`tasks/evaluation_script.py` 依赖 tmux，Windows 跑不了；Windows 只能用 `tasks/run_task_file.py` 逐个任务串行执行，或我们自己写调度。
- **模型**：`src/models/gpt.js` 支持自定义 `baseURL`，所以 OpenAI 兼容接口能接；但**不支持自定义请求头**。接 OpenCode Go 需要给它打补丁，加 `x-opencode-session` 和 User-Agent。
- **Construction**：需要 `allow_insecure_coding`（LLM 写 JS 并在本机执行），官方建议放在 Docker 里跑。

### 2.2 steveX 侧

- **决策循环**：Brain 是串行的"一次推理 → 一条命令 → 等待结果"，有任务预算、继续/追加/暂停/取消，执行历史只保留最近 10 条。没有 HBT、显式工作记忆、群体学习（见 [交接文档](../agent-architecture-experiment-handoff-2026-10-24.md)）。
- **多 agent 能力**：
  - `AgentManager` 支持同时运行多个 agent；
  - 能看到别人说的话：`chat_context.recentChat` 会把最近的游戏聊天放进提示；
  - 有 `say`、`drop`、`transfer`、`craft`、`furnace`、`collect` 等命令；
  - **没有**点对点私聊，没有"把物品交给某玩家"的高层命令（只能走到对方附近再 `drop`）；
  - **没有**蓝图查询能力。
- **任务入口**：`POST /api/agents/:name/planner/message`，`mode=continuous`。
- **完成协议**：没有通用的完成/受阻协议（交接文档第 5 点：外部裁判只评分，不承担停止机制）。

> ⚠️ **"我们的架构"现在指什么，需要先说清楚**。目标画像里的 HBT、快慢树、胶囊库、群体进化都还在设计阶段。如果现在就跑 B 臂，测到的是 **steveX 当前的 Brain 循环**，不能称为"我们的论文架构"。建议把 B 臂分成版本：B0 = 当前 Brain；B1、B2… = 后续架构里程碑。每个版本都在同一套基准上跑，这样基准本身也成了架构迭代的回归尺子（见 §9-Q1）。

### 2.3 完整测试集（Drive 下载，2026-12-03 统计）

存放在 `D:\Code(py)\MC_agent\Mindcraft Tasks\`，解压到其下的 `extracted\tasks\`。

| 类别 | 文件 | 任务数 |
|---|---|---|
| Crafting | `crafting_tasks/test_tasks/2_agent.json`、`filtered_tasks_{3,4,5}_agents.json` | 25 × 4 = **100** |
| Cooking | `cooking_tasks/test_tasks/*.json`，14 个变体（Full / Partial / 阻断配方 / Hell's Kitchen / 1–5 agent / 长超时） | **132** |
| Construction | `construction_tasks/test/{2,3,4,5}_agents_distributed_tasks.json` | 30 × 4 = **120** |

合计 352 个任务。论文主表用的是 Crafting 100、Cooking 90、Construction 30（2 agent）。训练集和开发集（`train*`、`dev_tasks`）用于 SFT，不进入对比实验。另外两个压缩包（`data`、`human-ai tasks`）与本实验无关。

---

## 3. 总体设计：中立裁判 + 两个 agent 适配器

```text
            ┌──────────── benchmarks/minecollab/harness（Node，新写）────────────┐
 task.json →│ 任务加载 → 世界重置(RCON) → 场地搭建 → 发物品 → 启动某一臂 agents │
            │      ↑                                                  ↓          │
            │   结果记录 ← 裁判判分(RCON 读服务端真值) ← 超时/全体结束        │
            └──────────────────────────────────────────────────────────────────┘
                     │ 适配器 A                         │ 适配器 B
             node main.js（mindcraft，               steveX AgentManager +
             关闭其自带初始化/判分）                  planner/message continuous
```

### 3.1 为什么必须抽出中立裁判

1. mindcraft 的初始化和判分写在 agent 内部，B 臂无法复用；在两臂里各写一份，又无法保证一致。
2. 判分读的是 agent 自己的客户端状态，被测对象给自己打分，不可信。
3. 两臂共用的初始化代码一旦有差异（比如 cooking 场地的随机种子），对比就失效。

### 3.2 裁判的职责

| 职责 | 做法 |
|---|---|
| 世界重置 | 每个任务前用 RCON 清理：`/kill` 掉落物、`/clear` 所有 agent、把上一轮的场地恢复为固定快照（cooking 场地重建、construction 区域 `/fill air`） |
| 场地搭建 | 把 `cooking_tasks.js` 的搭建命令移植成 RCON 命令序列；**随机种子写进记录** |
| 发物品 | 按 `initial_inventory[i]` 用 RCON `/give` |
| 启动 agent | 调对应适配器；两臂的 agent 名称统一（如 `andy_0`、`jill_0`），保证 mindcraft 里按名字分配目标的逻辑不变 |
| 判分 | **Crafting / Cooking**：轮询（如每 2 秒）RCON `/data get entity <name> Inventory`，用 `CookingCraftingTaskValidator` 同样的规则判断 target 数量（Hell's Kitchen 按原代码规则判）。**Construction**：任务结束时用 RCON 逐格 `/execute if block` 比对蓝图（或用只读的裁判 bot 读取），算 `matches / total_blocks` |
| 结束 | 达成目标、超时（用任务自带的 `timeout`）、或全部 agent 掉线，三者先到者结束；结束时立即让两臂停止决策 |
| 记录 | §6 的数据模式 |

**裁判正确性验证**：先用 A 臂在 mindcraft 原生模式和裁判模式下各跑同一批任务，逐任务比对判分。不一致的必须查清原因再进入正式实验（见 P2 的验收标准）。

### 3.3 适配器 A（mindcraft）

改动保持最小，全部以 patch 文件形式记录，不在原仓库里随手改：

1. 关掉自带的初始化和判分：在 `initBotTask`、`isDone` 处加开关，由裁判接管。**判分逻辑本身原样移植进裁判，不修改**。
2. 模型接入：给 `gpt.js` 加可配置的 `defaultHeaders`（用于 OpenCode Go 的会话头和 User-Agent），或者直接用 DeepSeek 官方接口免改（见 §9-Q2）。
3. 嵌入检索：few-shot RAG 需要嵌入模型，要么配置一个，要么明确关闭并记录（这会影响 A 臂能力，见 §9-Q4）。
4. profile 原样使用 `profiles/tasks/{crafting,cooking,construction}_profile.json`，只把 `model` 换成实验用模型。

### 3.4 适配器 B（steveX）

1. **多 agent 启动**：用临时配置文件（`STEVEX_CONFIG`）生成 N 个 agent，名称与 A 臂一致；Web 绑定 `127.0.0.1`。
2. **目标注入**：把 `getAgentGoal()` 为每个 agent 生成的目标文本，**一字不差地**通过 `planner/message`（`mode=continuous`）提交。可以直接把该函数移植进裁判复用。论文 7.1.5 节的初始消息（"Immediately start a conversation…"）属于任务层，也原样附上。
3. **被屏蔽的动作**：把 mindcraft 命令名映射到 steveX 命令（如 `!craftRecipe` → `craft`），通过每个 agent 的 `brain.allowedCommands` 去掉。**映射表写进文档**，有歧义的项交审阅。
4. **禁用创造模式和管理类命令**：`setinventory`、`clearinventory`、`flyto`、`setcommandblock` 等加入屏蔽，B 臂 agent **不给 OP 权限**（A 臂原本需要 OP 是为了自带初始化，裁判接管后也应撤掉 OP，保持两臂一致）。
5. **Construction 的蓝图查询**：MineCollab 把 `!checkBlueprint` / `!checkBlueprintLevel` 当作**任务提供的环境工具**，不是 agent 能力。B 臂要提供等价的只读查询，只在基准模式下注册，返回与 mindcraft 同源的文本（复用 `Blueprint.explainBlueprintDifference`）。否则 B 臂在 construction 上缺少任务给定的信息，对比不公平。
6. **已知能力缺口**（是否补需要审阅，见 §9-Q5）：没有"交给玩家"的高层命令、没有私聊、没有写代码的动作。原则上缺口就是架构差异的一部分，**不应为了这个基准临时补专用能力**。如果要补，应作为通用命令进入主线、独立验收，并在报告里标明补的时间点。

---

## 4. 公平性控制清单

| 维度 | 控制方式 |
|---|---|
| 模型 | 两臂同一模型、同一提供商、同一 temperature（若接口支持）；记录模型 ID 与日期 |
| 服务器 | 同一个 1.21.11 服务器、同一份 `server_data` 世界、同一 `server.properties`（难度、gamerule、怪物生成） |
| 任务 | 同一批任务 ID、同一初始物品、同一超时；cooking 场地随机种子按 (task_id, 重复序号) 固定，两臂共用 |
| 资源 | 同时只跑一组（不并行），避免机器负载影响寻路和超时 |
| 预算 | 墙钟超时以任务 `timeout` 为准；模型调用不设上限，但必须记录（成本也是比较维度之一）。如果要设调用上限，两臂必须相同 |
| 执行顺序 | A/B 交替、任务顺序随机化，消除时段影响（OpenCode Go 高峰期价格翻倍，也可能影响延迟） |
| 代码冻结 | 每次正式运行记录两臂代码的 commit 或内容哈希；运行期间不改代码 |

---

## 5. 实施阶段

每个阶段都有验收标准，前一阶段未通过不进入下一阶段。

### P0 环境就绪（约 0.5 天）
- 下载 Drive 上的任务文件和 `server_data.zip`，解压到 mindcraft 的 `tasks/`。核对世界存档的版本，用 1.21.11 打开会自动升级，需确认结构完好。
- `server.properties` 开启 RCON（只监听 127.0.0.1，密码放在被忽略的 `runs/` 目录里）。
- mindcraft `npm install`，按 minecollab.md 跑通 `gather_oak_logs` 单 agent 任务。
- **验收**：mindcraft 单 agent 任务能在我们的 1.21.11 服务器上完成并输出分数。

### P1 A 臂原生基线（约 1 天）
- 用 `run_task_file.py` 原生运行 crafting 2_agent 的一个小子集（约 10 个任务），模型用实验选定的模型。
- **验收**：拿到原生成功率和日志，了解 mindcraft 在 1.21.11 上的典型失败形式（版本不兼容的物品、寻路问题等）。

### P2 中立裁判（约 3–4 天）
- 新建 `steveX-piggy/benchmarks/minecollab/`：
  - `harness/`：任务加载、RCON 客户端、场地搭建、发物品、判分、记录；
  - `adapters/mindcraft.js`、`adapters/stevex.js`；
  - `patches/mindcraft/*.patch`：A 臂的最小改动；
  - `tasks/`：选定任务集的副本和来源说明（数据文件进 git，按 [training-products-stay-local] 的例外规则）。
- 单测覆盖：判分规则（含 Hell's Kitchen）、命令映射、蓝图比对。
- **验收**：同一批任务用 A 臂分别跑原生模式和裁判模式，**判分逐任务一致**（成功/失败一致；construction 分数差小于 1%）。不一致的每一项都要查明原因。

### P3 B 臂适配（约 2–3 天）
- 多 agent 配置生成、目标注入、命令屏蔽、基准模式下的蓝图查询、裁判控制停止。
- **验收**：B 臂在 crafting 2_agent 上能完整跑完 5 个任务（不论成败），日志齐全，裁判判分正确，没有残留 agent 或残留任务。

### P4 小规模试跑（约 1–2 天）
- 两臂各跑 crafting 和 cooking 2_agent 各约 10 个任务。
- **只修基础设施问题**（裁判、适配器、环境），不调任何一臂的提示词或策略。
- **验收**：基础设施导致的无效试次小于 5%；预估完整实验的耗时和花费。

### P5 正式实验
- 冻结代码，按 §7 的实验矩阵运行。
- 每次运行产出 manifest（代码哈希、模型、配置、任务列表、种子）和逐试次记录。

### P6 分析与报告
- 按 §8 的统计方法出结果表和图，附失败案例分类与逐试次的原始日志索引。

---

## 6. 记录的数据

结果写在 `runs/benchmark/minecollab/<run_id>/` 下（被 git 忽略，只留本地）。

**每个试次（trial）一条记录**：

```json
{
  "runId": "...", "arm": "A|B0", "taskId": "...", "taskType": "crafting|cooking|construction",
  "agentCount": 2, "repeat": 0, "seed": 123,
  "model": "...", "provider": "...",
  "outcome": { "success": true, "score": 1.0, "endReason": "goal|timeout|disconnect|infra_error" },
  "timing": { "startedAt": "...", "wallMs": 0, "timeToSuccessMs": 0 },
  "llm":   { "calls": 0, "promptTokens": 0, "completionTokens": 0, "cachedTokens": 0, "costUsd": 0 },
  "actions": { "total": 0, "failed": 0, "byCommand": {} },
  "comms": { "messages": 0, "chars": 0 },
  "perAgent": [ { "name": "andy_0", "calls": 0, "actions": 0, "messages": 0 } ],
  "logs": { "agentLogs": ["..."], "refereeLog": "..." }
}
```

- **主指标**：成功率（crafting / cooking）、蓝图匹配分（construction）。
- **效率指标**：完成用时、LLM 调用数、token 数、费用、动作数、消息数与字数。
- **诊断**：endReason、失败动作分布、按论文附录分类的失败模式（没交换物品、重复劳动、拆了对方的成果、没要配方等），先人工标注，后续再考虑半自动。
- `infra_error` 试次不计入成功率，单独统计并在报告中列出。

---

## 7. 实验矩阵（建议，待拍板）

| 层级 | 内容 | 用途 |
|---|---|---|
| 主实验 | Crafting / Cooking / Construction，每类 2 个 agent，论文完整测试集 | 主结论 |
| 消融 1 | agent 数 2/3/4/5（crafting、cooking） | 对应论文图 3a/3b，看协调负载增加时谁衰减得更慢 |
| 消融 2 | 计划可见性 Full / Partial / Hell's Kitchen | 对应论文图 3c/3d，检验沟通瓶颈 |
| 消融 3 | 蓝图复杂度（材料数 / 房间数） | 对应论文图 3e/3f |

**重复次数**：主实验每个任务每臂至少 3 次（LLM 有随机性），消融可以先跑 1 次看趋势。

**粗略量级估算**（以主实验 crafting 为例）：100 任务 × 3 次 × 2 臂 = 600 个试次；按每试次 2 个 agent、每个 20–60 次调用估算，约 2.4 万–7.2 万次模型调用。必须先在 P4 实测，再决定矩阵规模。

---

## 8. 统计与结论口径

- **配对设计**：同一 (任务, 重复序号) 下比较 A 与 B。
  - 成功率：McNemar 检验，报差值和 95% 置信区间（按任务聚合后 bootstrap）。
  - Construction 分数：Wilcoxon 符号秩检验，报中位数差。
  - 效率：只在两臂都成功的试次上比较用时和调用数；同时报"每次成功的平均成本"。
- **"可行性"的判定**：B 臂在主实验上的成功率显著高于 0，并且基础设施导致的失败可以排除。
- **"优越性"的判定**：在预先声明的主指标上，B 相对 A 的提升达到显著（p < 0.05，指标和检验方法在跑之前写进本文档，事后不改）。
- 只跑一次、不显著、样本太少的结果，报告中一律写成"趋势"，不写成结论（与交接文档的口径一致）。
- **不按结果挑任务子集**；如需过滤任务（例如 1.21.11 下物品不存在、任务本身不可完成），在看结果之前按客观规则过滤，并列出清单。

---

## 9. 待审阅的选择点

| 编号 | 问题 | 建议 |
|---|---|---|
| Q1 | B 臂测哪个版本？ | 先测 B0（当前 Brain），作为基线和基础设施验收；正式的优越性结论等架构里程碑（HBT 等）完成后用 B1 重跑 |
| Q2 | 用哪个模型和提供商？ | 正式实验建议用 **DeepSeek 官方 API**。理由：两臂都不用改请求头；OpenCode Go 声明聊天模型面向编码 agent 并监控滥用，几万次游戏类调用有限流或封号风险，而且高峰时段计费翻倍。试跑阶段可以用 OpenCode Go |
| Q3 | 是否只跑 2 agent 主实验？ | 先做主实验的 crafting 和 cooking；construction 要放开 LLM 执行任意 JS，建议放进 Docker 后再做 |
| Q4 | A 臂的嵌入检索怎么处理？ | 按论文设定开启（需要一个嵌入模型）；如果关闭，必须在报告中注明 A 臂被削弱 |
| Q5 | B 臂的能力缺口（交给玩家、私聊）要不要补？ | 不为基准专门补。如果主线本来就要做，按通用命令进入主线并独立验收，报告中注明 |
| Q6 | 结果数据放在哪里？ | 原始日志和试次记录放 `runs/`（本地、git 忽略）；汇总表和报告进 `docs/benchmark/` |
| Q7 | 是否在 A 臂里使用论文的可复现 fork（`icwhite/mindcraft`）？ | 用当前下载的版本，因为它支持 1.21.11；在报告中注明版本差异 |

---

### 9.1 已拍板（2026-12-03）

1. **B 臂 = steveX 当前已实现的架构**（Brain 串行循环 + 现有命令集），不考虑未完成的设计。报告里写明"steveX（2026-12 实现状态）"。
2. **模型：OpenCode Go 的 `deepseek-v4.1-flash`**，两臂同一接口。B 臂复用已实现的 `sessionHeader` / `headers` 配置；A 臂给 mindcraft 的 `gpt.js` 打补丁，加上同样的请求头。用户已知晓 §9-Q2 列出的风险。
3. **对接全部测试任务**（来源：Drive 下载的 `tasks` 包，见 §2.3）。

### 9.2 实施中确定的事实

- **服务器版本用 1.21.1**：论文的 `server_data` 是 1.21.1 的 `server.jar` 加 Forest 和 Superflat 两个世界（当前启用 Superflat），任务数据也是在这个版本下制作的。两臂都在这个服务器上跑，不升级到 1.21.11，避免物品 ID 和世界结构变化引入额外变量。steveX 在 1.21.1 上的兼容性在 P0 验证。

### 9.3 P0 实施记录（2026-12-03）

**目录与文件**（新增在 `steveX-piggy/benchmarks/minecollab/`）：

| 路径 | 内容 | 是否进 git |
|---|---|---|
| `config.json` | 服务器、模型、mindcraft 和任务路径；Key 不写在这里，运行时从 `configs/environments/app.json` 读取 | 是 |
| `harness/rcon.js`、`harness/config.js` | RCON 客户端、配置加载 | 是 |
| `tools/mindcraft-native.js` | 用 mindcraft 自带任务流程跑单个任务（P0 冒烟、P1 原生基线） | 是 |
| `patches/mindcraft/*.patch` | 对 mindcraft 的全部改动 | 是 |
| `server/`、`worlds/`、`.secrets/` | 1.21.1 服务器实例、论文的原始存档（还原用）、RCON 密码 | 否（gitignore） |

**服务器**：论文的 1.21.1 `server.jar`，端口 55916，RCON 只监听 127.0.0.1:25576。相对论文 `server.properties` 只改了两项：开启 RCON；`spawn-protection` 从 16 改为 0。后者是因为正式实验中两臂 agent 都**不给 OP**（裁判用 RCON 做初始化），而非 OP 玩家无法在出生点 16 格内放置或破坏方块。

**对 mindcraft 的改动**（本地 git 基线 `b13cc33` 是下载的原样代码，改动提交为 `bfb9957`，补丁文件已导出）：

1. **mineflayer 4.33.0 → 4.39.0**。实测 4.33.0 连 1.21.1 服务器时，被传送后一下落就会因 `invalid_player_movement` 被踢；4.39.0 正常。作者的 mineflayer 补丁共三处：水下挖掘时间、使用物品的朝向这两处 4.39.0 上游已经修好；放方块的等待逻辑上游已重写，收到确认即结束等待。只有第三处 `incorrect_for_wooden_tool → mineable/pickaxe` 仍需要，已移植。**steveX 也用 4.39.0，两臂底层 mineflayer 版本一致。**
2. **视觉模块按需加载**。`camera.js` 依赖的原生模块 `gl` 没有 Node 24 的预编译包，本机也编译不了。改为只在开启视觉时才加载；论文没有评测视觉，基准里视觉保持关闭，行为不变。依赖用 `npm install --ignore-scripts` 安装，`canvas` 单独装预编译包，作者的 `patch-package` 补丁手动执行，6 个全部生效。
3. **`gpt.js` 加了可选的请求头和用量日志**（环境变量 `MINDCRAFT_LLM_EXTRA`）。每个 agent 进程一个会话 ID；每次请求的 token、耗时和 OpenCode 返回的费用写入 JSONL。提示词、重试、解析都没有改。

**与论文设置的对齐**：A 臂运行时设置 `blocked_actions: []`。当前上游默认屏蔽了全部蓝图查询命令，而论文的可复现 fork（`icwhite/mindcraft`）里这个列表为空，论文的 construction few-shot 也在用 `!checkBlueprintLevel`。任务自带的按 agent 屏蔽规则照常生效。其余参数与论文评测脚本一致：`max_messages=15`、`num_examples=2`；agent 命名为 `Andy_0`、`Jill_0`、`Bob_0`……；crafting 用 Forest 世界，cooking 和 construction 用 Superflat 世界。

**验收结果**：
- steveX 能连上 1.21.1 服务器，`pos`、`inventory`、`recipes`、`findblock` 等查询都正常。
- mindcraft 原生流程跑通 `gather_oak_logs`，得分 1，用时 25 秒，2 次模型调用（约 6.3K 输入 token，平均约 3 秒一次）。
- 两臂登录时都会出现一次 `PartialReadError`（解析带盔甲纹饰组件的数据包失败），不影响上线和后续命令，记为环境层面的已知问题。

**待解决**：OpenCode Go 账号的嵌入模型 `text-embedding-3-small` 返回 403（`Model access is disabled`）。A 臂会自动退化为按词重叠挑选 few-shot，和论文的嵌入检索设置不同。需要在 OpenCode 控制台开启这个模型的访问权限。

**观察到的原版流程特点**（裁判设计要用到）：
- 原版在 bot 刚上线时就设定目标，发物品、传送、搭场地是异步进行的，agent 可能在环境还没准备好时就开始行动。裁判模式改为"全部上线 → 裁判完成初始化 → 统一开始"，对两臂一视同仁。
- cooking 场地给熔炉和烟熏炉加煤用的是旧写法 `Count:64b`，在 1.21.1 上可能不生效；放床用的是不存在的方块 ID `bed`。裁判移植时保持原样还是修正，等 P2 实测后决定。

### 9.4 P1 A 臂原生基线（2026-12-03）

**新增工具**
- `harness/server.js`：每个试次从 `worlds/` 恢复原始存档，启动服务器并等 RCON 就绪，结束后停服。P2 裁判直接复用。
- `tools/native-batch.js`：批量执行「恢复世界 → 启动服务器 → mindcraft 原生跑任务 → 停服」，写出 `runs/benchmark/native-batch/<ts>/summary.json`。
- `tools/mindcraft-native.js` 改为可调用函数；每次运行前清空 `bots/<name>`，结果中附带 LLM 用量汇总。

**批次**：crafting `2_agent.json` 共 25 个任务，每隔一个取一个，共 10 个；Forest 世界；deepseek-v4.1-flash。

| 任务 | 结果 | 用时 | chat 调用 | 费用（list cost） |
|---|---|---|---|---|
| pink_wool full d0 | ✅ | 119s | 27 | $0.027 |
| purple_banner full ctable d0 | ✅ | 105s | 21 | $0.021 |
| bookshelf full ctable d0 | ✅ | 128s | 34 | $0.039 |
| fishing_rod full ctable d1 | ✅ | 62s | 14 | $0.014 |
| golden_carrot full ctable d0 | ✅ | 120s | 35 | $0.038 |
| blue_wool full d0 | ❌ 超时 | 306s | 98 | $0.126 |
| magenta_wool full d2 | ❌ 超时 | 307s | 86 | $0.094 |
| barrel partial ctable d1 | ✅ | 131s | 15 | $0.020 |
| clock partial ctable d0 | ✅ | 36s | 9 | $0.011 |
| enchanting_table partial ctable d0 | ✅ | 77s | 16 | $0.017 |

合计：**8/10 成功**，0 个基础设施错误；355 次 chat 调用，0 次失败；输入约 116 万 token（其中缓存命中约 17.5 万），输出约 9.2 万 token；list cost 合计 **$0.41**，平均每个任务约 $0.04。失败的试次因为跑满超时，消耗约为成功试次的 3–5 倍。

**失败原因**
- **blue_wool**：物品拆在两人身上（Andy 有 blue_dye，Jill 有 white_wool）。Jill 只拿着 white_wool 就去合成；mindcraft 合成失败时提示的是配方表里的第一个变体（`black_wool + 染料`），两个 agent 都信了这个提示，转去找鱿鱼做黑色染料，最终超时。这属于 A 臂自身的协作与工具问题。
- **magenta_wool**：任务数据里的初始物品 `rose_red` 是 1.14 之前的旧名，在 1.21.1 上不存在，导致 agent 0 缺少红色染料。另外同样被上面那条 `black_wool` 提示误导。**这是任务数据本身的问题**，对两臂影响相同；P2 裁判需要在初始化时校验物品 ID，并把无法发放的物品记录到试次数据里（处理办法见 §10）。用 minecraft-data 1.21.1 扫描了全部 352 个测试任务的初始物品和目标：只有 **2 个任务**涉及旧 ID（`rose_red`、`wooden_slab`，都在 crafting `2_agent.json` 中）。P2 中补扫了 120 张 construction 蓝图：共用到 11 种方块，全部在 1.21.1 中存在。

**分数记录口径**：原生流程中，先完成的 agent 调用 `killAll` 结束全部进程，所以只有它写入分数，另一个 agent 为 null。成功判定为「任一 agent 得分 ≥ 1」，与论文 evaluation_script 取最大值的做法一致。

**修复：嵌入并发突发导致检索降级**。mindcraft 启动时会并发嵌入约 130 条示例，**只要有一条失败，这个 agent 的整套示例检索就会退化为词重叠匹配**，而且没有任何报错。本批第 1、2、10 个试次出现了 236 次 "Connection error"。修复在 mindcraft 补丁 `0002`（提交 4a4ed63）中：benchmark 模式下嵌入请求每个进程最多 4 个并发，遇到连接错误、429 或 5xx 时指数退避重试，最多 6 次。修复后突发 130 个请求全部一次成功。正式实验中，任何试次只要 `embedFailed > 0` 就会被标记出来。上述 3 个试次的结论不受影响（均为成功），但不能作为正式数据。

### 9.5 P2 中立裁判实施记录（2026-12-03）

**一个试次的流程**（`harness/referee.js` 中的 `runTrial`）：
1. 从 `worlds/` 恢复原始存档，启动服务器；
2. 由被测的一臂启动 agent，裁判等全部 agent 上线；
3. 裁判通过 RCON 初始化场地；
4. 发出开始信号，从此刻开始计时；
5. 裁判定时用自己的判分器检查（物品类每 2 秒，construction 每 15 秒），成功或超时即结束；
6. 按服务器上的状态做最终判分，结束 agent 进程、停服，写出 `trial.json`。

两臂都不自己初始化，也不自己判分，agent 也都没有 OP 权限。

**模块**
| 文件 | 作用 |
|---|---|
| `harness/tasks.js` | 加载测试集（352 个任务）；agent 命名与世界选择沿用 evaluation_script；超时缺省 300 秒；**目标文本逐字照搬 getAgentGoal 和 setAgentGoal** |
| `harness/setup.js` | 清空背包 → 发放物品 → 搭建 cooking 场地（以 agent 0 的位置为锚点）→ 传送；construction 则 `tp @a` 到蓝图起点并清理蓝图区域。随机数使用固定种子（由任务 ID 和试次编号生成），保证同一试次两臂拿到同一个场地 |
| `harness/validators.js` | 物品类：用 `data get entity` 读取服务器端背包，规则同 checkItemForSingleAgent，任一 agent 集齐即成功；Hell's Kitchen 要求 agent 0 和 1 各自达标，且达标状态是粘滞的（与原版的进度文件一致）。construction：用 `execute if block` 逐格核对，空气对空气的格子跳过，得分 = 匹配格数 / 参与核对的格数 × 100 |
| `harness/snbt.js` | 解析 `data get` 返回的 SNBT |
| `arms/mindcraft.js` | A 臂适配器：生成 profile 和环境变量（与原生模式共用）；construction 任务设置 `INSECURE_CODING`（同论文设置） |
| `tools/referee-run.js` | 批量运行，支持 `--test-set` 跑全部 352 个任务，或用 `--task-path`/`--ids`/`--types` 选择任务 |
| `tools/referee-selftest.js` | 不调用 LLM 的自检：用空壳 bot 加 RCON 直接制造「完成状态」，验证初始化和判分 |

**mindcraft 补丁 `0003`（提交 e2e8710）**：设置 `MINDCRAFT_REFEREE_GO=<信号文件>` 后进入裁判模式，不设置时行为与原版完全相同。
- 裁判模式下，agent 跳过 initBotTask 和 isDone，等信号文件出现后，按 initBotTask 末尾的原有逻辑执行：agent 0 发起对话，再调用 setAgentGoal。
- `MINDCRAFT_REFEREE_SHADOW` 指定一个日志文件，mindcraft 自己的判分器在 agent 视角下照常运行，但只记录结论、不结束任务，用来逐个试次核对裁判与原版判分是否一致。

**裁判模式与原生流程的差异**（对两臂相同）：
- 原生流程里，agent 在环境还没准备好时就拿到了目标；裁判模式下，等初始化全部完成后才下发目标。
- 计时起点从 agent 进程启动改为开始信号。
- 原生流程在「30 秒内 agent 没到齐即判 0 分」，裁判模式下这种情况改记为基础设施错误。

**自检结果**（`referee-selftest.js`）：13 项全部通过。
- 物品判定、Hell's Kitchen 的粘滞规则、cooking 集齐判定都正确；
- construction 方面：完整摆出蓝图得 100 分，拿掉 1 格后判定为不通过、得分 99.77；核对 3375 格耗时约 0.25 秒；
- 编排流程：用空壳 agent 跑满 10 秒超时，得 0 分。

**裁判与影子判分的一致性核对**：P2 批次中有 2 个成功试次（purple_banner、bookshelf）没有记录到影子判分的成功。原因是计时上的竞争：裁判和影子判分都每 2 秒检查一次，裁判先检测到成功后立即结束了 agent。已修改为：裁判定下结论后再等 5 秒才结束 agent，留出时间让影子判分记录。这一修改从 P2 的 cooking 批次开始生效。补跑验证不单独进行，**改为 P4 试跑的验收项**：P4 和 P5 中 A 臂的每个试次都会核对裁判与影子判分是否一致，出现不一致就先排查，再进入正式运行。

**移植中发现的原版事实**（均保持原样，并在试次数据中记录）：
- `agent_count + human_count > 1` 这个条件在测试集上永远为假（任务没有 `human_count` 字段，相加得 NaN），所以目标中**从不**附加 "You have to collaborate…" 这句。裁判照搬这一行为，B 臂拿到的文本与 A 臂逐字一致。
- cooking 场地给熔炉和烟熏炉加煤用的是 `Count:64b`，在 1.21.1 上大写的 `Count` 被忽略，实际**只放进 1 个煤**。
- 原版放床用的方块 ID `bed` 不存在，这条命令在每个 cooking 试次都会失败，屋里没有床。
- construction 蓝图里的门占两格；判分只比较方块名、不比较方块状态，与原版一致。

**修复：目标含双引号时 A 臂收不到目标（mindcraft 补丁 `0005`，2026-12-03）**
- **现象**：正式实验 102 号任务连续 6 次，mindcraft 开局后再没有模型调用和日志，只能手动中止。
- **原因**：`setAgentGoal` 用 `!goal("<目标>")` 下发目标，命令解析器在第一个 `"` 处截断参数。含土豆的菜谱里有 `search for 'potatoes' (not 'potato')`，转成目标文本时这一步被双引号包起来，于是解析返回"参数个数不对"。`setAgentGoal` 不检查这个返回值，目标没设上，自我驱动也没启动，而且没有任何报错。单人任务会一直空闲到超时；多人任务里，没拿到目标的 bot 只能靠队友的消息推动。这是原版的 bug，论文的运行里同样存在。
- **影响范围**：测试集中 52 个 cooking 任务（102、104、105、108、110、111、115、119、123、127、131、133、135、137、141、144、146、147、165、167、169、171、173–176、178、187、188、191、192、194–196、198、200、201、204、206、207、210、212、213、216、218、219、222、224、225、228、230、231）。其中 144、146、147 只有一名 agent 受影响。
- **修复**：下发前把目标里的 `"` 换成 `'`；如果下发仍然失败，在日志中打出警告。这次修改不属于架构差异，只是让任务信息能送达 A 臂。为保持两臂文本逐字一致，`harness/tasks.js` 的 `agentGoal()` 也做同样替换，B 臂拿到的目标同样改用单引号。
- **验证**：用 mindcraft 自己的解析器检查全部 1102 条目标（352 个任务 × 各 agent），全部能被正确解析，且参数与原文一致。改前 102 号的目标返回 `was given 0 args`。

**补丁 `0004` 此前没有打到 mindcraft 上**
- **现象**：`0004` 修复的是开场对话发给 `[object Object]` 的问题，但实际运行的 mindcraft 里没有这处改动，日志中开场对话的对象一直是 `[object Object]`。
- **原因**：`setup-env.js` 只要看到 `0003` 的标记就认为补丁已全部打好，后加的补丁不会再打。
- **修复**：现在按顺序检查有多少个补丁已经打上，然后补打剩下的。几个补丁会改到同一段代码，所以检查时把前缀补丁拼成一个整体做反向检查。实测三种状态都正确：只打了 0001–0003、已打全部 5 个、实际使用的 mindcraft。
- **对已有数据的影响**：已完成的 14 个任务中，A 臂多人任务的开场对话（任务文件里的 `conversation` 一句）都没有送达队友，目标本身不受影响。

### 9.6 P3 B 臂适配实施记录（2026-12-03）

**被测对象**：steveX 当前实现（Brain 单命令循环 + 默认命令目录），**不改 steveX 源码**。
- 适配只在基准专用的启动脚本里做；
- 启动方式与 `src/main.js` 相同：AgentManager 加 Web 面板。

**模块**
| 文件 | 作用 |
|---|---|
| `arms/stevex.js` | B 臂适配器，实现与 A 臂相同的 `launch` 接口：`go`、`stop`、`alive`，另有可选的 `stopped` |
| `arms/stevex-entry.js` | 子进程入口，按 `main.js` 的方式启动，另加三项（都不改变 agent 行为）：①记录日志；②仅 construction 任务注册蓝图查询；③通过 IPC 优雅退出 |
| `arms/blueprint-tools.js` | 把 mindcraft 的 `Blueprint` 类移植为 CommonJS，输出文本逐字一致 |
| `tools/stevex-selftest.js` | 不调用 LLM 的自检，覆盖蓝图查询和退出流程 |

**配置**（每个试次生成一份 `stevex-config.json`，放在试次目录里）：
- agent 名称与 A 臂一致（`Andy_0`、`Jill_0`…）；
- Minecraft 版本取基准服务器的版本（1.21.1）；
- 模型、接口、会话头、User-Agent 与 A 臂相同；
- Web 面板只绑定 `127.0.0.1:8095`，不和你自己的 steveX（8090）冲突；
- 密钥通过环境变量 `apiKeyEnv` 传入，配置文件里不含密钥；
- 渲染和世界地图关闭；
- 子进程的工作目录设为试次目录，所以 interaction-memory 写在试次目录里，不会混进项目的 `runs/`。

**任务下发**：与 A 臂裁判模式的启动流程一一对应。
1. 收到开始信号后，`Andy_0` 通过命令接口执行 `say <task.conversation>`。A 臂对应的是 `!startConversation(other, conversation)`。steveX 没有私聊式的会话通道，所以这句发在公共聊天里，其他 agent 在 RECENT CHAT 里能看到。
2. 每个 agent 通过 `planner/message` 接口（`mode=continuous`）收到 `agentGoal(task, i)`，文本与 A 臂逐字一致。实际下发的文本记录在 `trial.json` 的 `armDetail.delivered` 里，可以核对。

**任务预算**：steveX 的交互式默认值是最多 32 次调用、连续失败 3 次就停在 `blocked` 等人接手。基准里没有人接手，而 §4 规定两臂都不设调用上限，所以放宽到 steveX 允许的最大值：`maxCalls=1000`、`maxConsecutiveFailures=20`。墙钟时间由裁判控制；steveX 自己的期限设为 timeout + 120 秒，只作兜底。

**命令屏蔽映射**
| 屏蔽来源 | mindcraft 命令 | steveX 对应 | 处理 |
|---|---|---|---|
| 测试集 `blocked_actions`（94 次，全部是这一项） | `!getCraftingPlan`（递归给出完整合成方案） | 无对应能力 | 无需屏蔽 |
| 同上 | —— | `recipes`（单个物品的配方目录，不递归） | **保留**。它相当于 mindcraft 合成失败时给出的配方提示，不是完整方案。⚠️ 有歧义，交你审阅 |
| 裁判模式（两臂一致） | OP 权限、`/give` 等 | 创造类和管理类命令 | steveX 的默认目录本来就隐藏这些命令（`setinventory`、`flyto`、`setcommandblock`、`quit` 等），agent 也没有 OP，`say /give` 会被服务器拒绝 |
| `blocked_access_to_recipe`（cooking，72 个任务） | mindcraft 代码中没有执行逻辑，只体现在目标文本里 | —— | 两臂拿到同样的目标文本，无需额外处理 |

**construction 的蓝图查询**：只在 construction 任务中注册，自成一个目录分类「Task-provided tools」。
- `blueprint [levelNum]` 对应 `!getBlueprint` / `!getBlueprintLevel`；
- `checkblueprint [levelNum]` 对应 `!checkBlueprint` / `!checkBlueprintLevel`。

命令描述和返回文本都来自 mindcraft 原文，同样读取 agent 自己客户端里的世界。注入方式是在任何 steveX 模块载入命令表之前包装 `loadCommands`，并给 `catalog.categories` 追加这个分类。

**结束判定**：新增结局 `agents_stopped`。如果所有 agent 的 steveX 任务都已自行停下（`blocked`、`budget_exhausted` 等），世界不会再变化，裁判提前结束并给出最终判分。A 臂的 agent 不会自行停下，这一判定对它不适用。

**记录的数据**（每个试次目录）：
| 文件 | 内容 |
|---|---|
| `llm-usage.jsonl` | 只包装发往模型接口的 fetch，记录原始 usage（含缓存和 OpenCode 计费），格式与 A 臂相同，由同一个 `summarizeUsage` 汇总 |
| `events.jsonl` | 每步的模型输出和执行结果，以及任务状态变化；每个任务的第一次调用记录完整提示词（含命令目录），之后省略命令目录 |
| `stevex-status.json` | 退出时各 agent 的 Brain 和任务快照（调用数、步数、耗时、无效回复数） |
| `stevex.log` | 进程日志 |

**自检**（`stevex-selftest.js`）：9 项全部通过。
- 蓝图查询登记在自己的分类里，Brain 默认可见；
- `blueprint` 返回各层起点，`blueprint 0` 返回布局网格；
- 空场地上 `checkblueprint 0` 列出第 0 层全部 169 个方块；用 RCON 放下 1 块后变成 168 个；
- 越界的层号会被拒绝；
- 优雅退出耗时 45ms，最终状态已记录。

**P3 验收批次**（`runs/benchmark/referee/2026-12-03T04-24-46-821Z-stevex-p3-accept`）：crafting 双 agent 任务 5 个，与 A 臂 P2 批次的任务相同。

| 任务 | B 臂 | 用时 | 调用 | 费用 | A 臂（P2） |
|---|---|---|---|---|---|
| pink_wool | 成功 | 203s | 70 | $0.030 | 成功 36s |
| purple_banner | 成功 | 88s | 42 | $0.014 | 成功 111s |
| bookshelf | 超时 | 301s | 93 | $0.048 | 成功 119s |
| fishing_rod | 超时 | 301s | 88 | $0.042 | 成功 58s |
| golden_carrot | 成功 | 185s | 59 | $0.030 | 成功 141s |

- 验收通过：5 个试次全部完整跑完，没有基础设施错误。日志齐全，裁判判分与服务器上的背包一致，结束后没有残留进程或端口。
- 两次超时都是 agent 行为上的失败：
  - bookshelf：书和木板分散在两人手里，一直没有交接；
  - fishing_rod：两人各有 1 根线，需要 2 根，但没有把线交给对方，而是分头去找蜘蛛网。
- 记为"失败"的调用共 11 次：
  - 其中 10 次是裁判结束试次时被取消的在途请求（`Brain stopped`），每个试次每个 agent 各 1 次；
  - 另有 1 次是 pink_wool 中的一次网络错误（`fetch failed`）。steveX 的 Brain 按失败处理，下一步继续运行。
- 这 5 个任务只是验收样本，不能据此比较两臂的优劣。

**两臂共有的环境现象**：两臂登录时都会报 `PartialReadError: Missing characters in string`（mineflayer 解析 1.21.1 的一个大数据包时出错）。A 臂 P2 的日志里同样存在。两臂都能正常游戏，属于共享环境问题，不影响对比。

### 9.7 一键运行与 P5 准备（2026-12-03）

**拍板**（用户，2026-12-03）：
- P4 并入 P5：P5 计划的前 20 个试次作为检查段，覆盖各类任务；
- mindcraft 使用官方仓库，由脚本按固定版本自动打补丁；
- construction 按论文设置开启 `INSECURE_CODING`；
- 目标：下载 steveX-piggy 和 mindcraft、配好环境后，双击 `run-minecollab.bat` 即可开始实验。

使用者看的操作文档见 [MineCollab使用流程.md](MineCollab使用流程.md)。

**mindcraft 版本**：本地快照（`b13cc33`）与官方 develop 分支的 **`e1c1fc3`**（2026-10-26）比对文件树后，只有 `src/models/hyperbolic.js` 的换行符不同，内容完全一致。
- 3 个补丁按顺序能干净地打在 `e1c1fc3` 上，结果与本地补丁后的版本逐文件一致。
- mindcraft 不提交锁文件，依赖版本会浮动。现在把实测使用的 `package-lock.json` 放在 `patches/mindcraft/`，安装时先复制过去再执行 `npm ci`。新装与旧装的关键依赖版本逐一核对过，完全相同，例如 mineflayer 4.39.0、minecraft-data 3.119.0、minecraft-protocol 1.68.0。

**任务数据进仓库**：`benchmarks/minecollab/tasks/`，即 352 个测试任务。
- 只做了格式变化：压成单行 JSON，键、值和顺序都不变。原始 23 MB，压缩后 4.3 MB；
- `tasks/SOURCE.md` 记录了来源和每个原始文件的 sha256。

**新增模块**
| 文件 | 作用 |
|---|---|
| `run-minecollab.bat`（steveX-piggy 根目录） | 双击入口，调用 `tools/minecollab.js` |
| `tools/minecollab.js` | 三个子命令：`run`（默认，先做环境检查再运行或继续实验）、`setup`、`status` |
| `harness/setup-env.js` | 环境检查与自动修复，可重复执行：Node、Java 21+、Git、steveX 依赖、密钥、mindcraft 下载/切版本/打补丁、锁定版本的依赖安装、从 `server_data.zip` 解压服务器和世界、RCON 密码与 `server.properties`、遗留进程、端口 |
| `harness/processes.js` | 识别并清理上次中断遗留的实验进程。只匹配带 `-Dminecollab.bench=true` 的 java、`stevex-entry.js`，以及从 mindcraft 目录启动、参数中带实验路径的进程 |
| `harness/experiment.js` | P5 运行器：固定计划、代码冻结、断点续跑、自动汇总 |
| `config.local.json`（不进 git） | 本机配置，覆盖 `config.json` 中的同名项 |

**P5 运行器的规则**
- **计划**：任务顺序用固定种子（20261203）打乱；同一任务的两臂相邻执行，先后随机。前 20 个试次是检查段：3 个 crafting、3 个 cooking、2 个 Hell's Kitchen、2 个 construction，两臂各跑一遍。
- **代码冻结**：创建实验时记录以下内容的哈希，继续实验时只要有一项不同就拒绝运行，除非显式加 `--allow-code-change`，这时改动会记入 manifest：
  - 裁判、适配器、工具和补丁；
  - 任务数据；
  - steveX 的 `src/`；
  - mindcraft 的源码和配置；
  - mindcraft 实际安装的 mineflayer 版本。
- **续跑**：有最终结局的试次不重跑。`infra_error` 自动重试，最多 3 次；没跑完的试次（没有结局）直接重跑。
- **汇总**：每个试次结束后更新 `summary.md`，内容包括：
  - 各臂、各类别的成功率、平均分、用时、调用数和费用；
  - 同一任务两臂的配对结果；
  - 需要关注的试次：基础设施错误、A 臂嵌入失败、A 臂裁判与影子判分不一致（construction 除外）、初始物品发放失败。

**自检**
- 在 `MC_agent/mindcraft` 位置模拟新用户：脚本自动克隆官方仓库，切到 `e1c1fc3`，打补丁，再执行 `npm ci`；
- 从 `server_data.zip` 解压到临时目录：`server.jar`、两个世界、`server.properties`（不含密码和 level-name）与现用版本逐一相同。唯一差异是 zip 里有一个作者机器留下的 `session.lock`，解压时已跳过；
- 构造一个脱离父进程的实验服务器：环境检查识别出它并清理掉，你自己的服务器（PID 9284）没有受影响。

**修复：agent 中途离线导致误判为基础设施错误**。双击冒烟测试中，A 臂一个 3-agent 任务里，`Jill_0` 的 agent 进程崩溃退出（退出码 1）。mindcraft 原版会自动重启这个 agent。重启期间裁判读取她的背包，得到 "No entity was found"，于是抛出异常，整个试次被记为 `infra_error`。
- 这是 agent 自身的状态，不是基础设施故障，现改为：离线的 agent 视为背包为空；离线和恢复的时间记入 `trial.json` 的 `notes`。

**新增：服务器端背包时间线**（`trial.json` 的 `inventoryTimeline`，仅 crafting 和 cooking 任务）。
- 记录内容：开始信号时记一份所有 agent 的背包，此后裁判每 2 秒检查一次，有变化就记一条，结束时再记一份。离线的 agent 记为 `null`。
- 用途：发言次数、交接次数、失败原因这些分析指标，原则上都能事后从各臂日志里统计。但两臂的交接方式不同：A 臂用 `!givePlayer`，B 臂是扔出再捡起，按各自日志分别解析，口径难以对齐。背包时间线来自服务器，两臂同一口径，交接和进度都能直接从中数出来。
- 开销：裁判本来就要读这些背包，没有增加额外的服务器查询。
- 验证：B 臂 pink_wool 试次（`runs/benchmark/referee/2026-12-03T05-34-58-931Z-stevex-inv-timeline`）记录了 12 条变化，时间点与 `events.jsonl` 里的 `drop`、`collect` 一一对上，误差在 1 秒以内。
  - 这个试次超时。时间线显示：Jill 在第 160、199、237、281 秒四次扔出黑羊毛，又三次自己捡了回去；Andy 直到第 299 秒才捡到，这时已经超时。这是 B 臂交接失败的一个典型样本。
- 加上这一项之后，裁判自检全部通过。

## 10. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| `server_data` 世界和任务是旧版本制作的 | 物品 ID 变化、结构损坏 | P0 核对；不可用的任务按客观规则过滤并列出 |
| mindcraft 在 1.21.11 上不稳定 | A 臂因基础设施原因失败，B 臂被不公平地显得更好 | P1 单独测原生基线；基础设施失败单独统计、不计入成功率 |
| 裁判移植与原判分不一致 | 结论无效 | P2 的逐任务一致性验收 |
| 通信方式不同（mindserver 转发 vs 游戏聊天） | 不是单一变量 | 承认这是架构差异的一部分；在报告中写明 |
| 调用量和费用超出预期 | 实验做不完 | P4 实测后再定矩阵规模；先做主实验 |
| construction 需要执行 LLM 写的代码 | 本机安全风险 | 放进 Docker，或者暂不做 construction |
| 任务数据中有 1.21.1 不存在的旧物品 ID（如 `rose_red`） | 任务在开始前就已无法完成 | 裁判在初始化时校验所有物品 ID；对涉及的任务，两臂按同一规则处理（默认保留并单独标注，另报去除这些任务后的结果） |

---

## 11. 下一步

审阅本文档后：

1. 先拍板 §9 的 Q1–Q3；
2. 由你下载 Drive 上的任务文件和 `server_data.zip`（这一步需要你在浏览器操作）；
3. 我从 P0 开始实施，每个阶段完成后按验收标准汇报，再进入下一阶段。
