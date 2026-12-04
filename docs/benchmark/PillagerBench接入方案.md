# PillagerBench 基准接入与双架构对比方案

> 论文：*PillagerBench: Benchmarking LLM-Based Agents in Competitive Minecraft Team Environments*（Schipper 等，IEEE CoG 2025，arXiv:2509.06235，以下称"论文"）
> 论文代码：本地 `D:\Code(py)\MC_agent\PillagerBench-main\PillagerBench-main`（以下称 PillagerBench）
> 姊妹方案：[MineCollab接入方案.md](MineCollab接入方案.md)。本方案沿用它的总体思路（中立裁判、两臂同条件、配对统计、补丁化改动），只写 PillagerBench 不同的部分。
> 日期：2026-12-03　状态：**§9 全部拍板，P0 完成，进入 P1**。

---

## 0. 目标与边界

**目标**：在同一服务器、同一场景、同一组内置对手、同一模型、同一计分下，分别运行

- **A 臂**：论文的 TactiCrafter 多 agent 系统（PillagerBench 原样代码），
- **B 臂**：steveX 当前已实现的架构（Brain 串行循环 + 现有命令集，沿用 MineCollab §9.1 的定义），

与论文的 8 个内置对手对战，记录可复核的数据，用配对统计回答"我们的架构在**对抗、实时**环境中是否可行、是否更优"。

**与 MineCollab 的根本区别**（决定了本方案的大部分设计）：

| 维度 | MineCollab | PillagerBench |
|---|---|---|
| 性质 | 合作，固定目标，成败 0/1 或蓝图分 | **对抗**（2 队 × 2 人），零和，按分差和胜率计 |
| 时间 | 任务自带超时（分钟级），慢一点不致命 | **每局固定 2 分钟实时**，模型延迟直接吃掉得分时间 |
| 单位 | 单个任务，互相独立 | **一场比赛 = 对同一对手连续 5 局**，允许跨局学习 |
| 对手 | 无 | 规则脚本对手（4+4 个）+ 什么都不做的对手，由环境驱动 |
| 服务器 | 1.21.1，我们自建 | **1.19.4**，PillagerBench 自带 server.jar 和两张地图，每局重启并复制新世界 |

**边界**：

1. 不复现论文表 IV–VII 的绝对数字（论文用 gpt-4o）。要证明的是**同条件下 A 与 B 的相对差距**。
2. **任务层信息**两臂完全相同：场景描述（`scenario.description`）、队伍目标（`team_objectives`）、自己和队友的名字、出生点、地图。**架构层的东西**各用各的：TactiCrafter 的战术/因果/对手模块、Voyager 的写代码动作、控制原语文档；steveX 的 Brain 循环和命令集。
   - 两臂都**不告诉** agent 每局时长（论文的场景描述写的是 "ends after an unknown amount of time"）。
   - B 臂不加任何针对 PillagerBench 的提示或策略（如"先清史莱姆再收蘑菇"），理由同 MineCollab §0.2 和 [agent-learns-not-taught]。
3. 计分只由**中立裁判**（§3.2）完成。PillagerBench 原有的 Mushroom War 计分代码跑在 agent 自己的进程里，B 臂没有这个进程，所以必须换成服务端计分（见 §2.1 第 5 点）。

---

## 1. 论文要点（对接所需的部分）

| 项 | 论文设定 |
|---|---|
| 平台 | Python（Hydra 配置）驱动；每个玩家一个 Mineflayer 进程（Voyager 的 express 桥），本地 1.19.4 服务器；推荐 Docker |
| 队伍 | 红队 Ryn、Raze；蓝队 Byte、Blink。被测系统固定打**红队**，内置对手打蓝队 |
| 一局 | 2 分钟。分三阶段：**pre-game**（拿到场景元数据和初始观测，可无限时思考，不计时）→ **game**（2 分钟实时）→ **post-game**（复盘）。多 agent 系统对象跨局保留，允许学习 |
| 观测 | 每次动作后返回事件序列：聊天、附近方块、箱子内容、附近生物、背包、自身状态 |
| 动作 | 写 JavaScript，调用控制原语（mineBlock、craftItem、placeItem、farm、smeltItem、killMob、giveToPlayer、useChest、sendSignal/waitSignal 等）或 Mineflayer API；代码可以无限循环 |
| **Mushroom War** | 两队各 3 个蘑菇（红/棕蘑菇块）和 3 片史莱姆。史莱姆被挖后随机重生；本队区域史莱姆 ≤ 7 块时蘑菇块才随机重生。挖蘑菇块得 0–2 个蘑菇，**持有的**本队蘑菇每个 1 分。考察：**分工**。可破坏对方蘑菇或往对方区域放史莱姆 |
| **Dash & Dine** | 共享农场（8 种作物、鸡、牛、熔炉、箱子），做食物交给本队"服务员"玩家（Red_Server / Blue_Server）得分，分值 = 饱食度；**每队最多锁定 3 种食物**。随机刻速度 200，作物长得极快。考察：**提前规划、因果依赖、针对对手** |
| 内置对手 | MW：aggressive / balanced / passive / slimy（破坏对方蘑菇、放史莱姆的组合）；D&D：berries / cake_beetroot / melon_pumpkin / potato_cookie（各刷 1–2 种食物，部分会破坏对方作物）；两场景都有 do_nothing |
| TactiCrafter | **战术模块**（每局开始前生成 ≤6 条自然语言战术）+ **因果模型**（从聊天和背包推断动作因果图）+ **对手模型**（从对手聊天推断其战术）+ **基础 agent**（Voyager 式：写代码 → 执行 → 批评者自评 → 重写，最多 10 轮） |
| 指标 | 得分 P、破坏 S（让对手少得的分，需要基准值 σ_blue）、分差 D、胜率 W（平局算 0.5）；以及响应时间 T_resp、输出 token、每局 rollout 次数 I。D&D 的分数 ÷10 与 MW 对齐 |
| 规模 | 每个对手连续 5 局，重复 3 次：2 场景 × 5 对手 × 5 局 × 3 = 150 局 |
| 结论 | TactiCrafter（gpt-4o）P=13.05、D=−1.16、W=0.46，略胜 CoT 基线，**仍打不过多数内置对手**；对同一对手 5 局后有明显适应；自博弈在 D&D 上会过拟合 |

---

## 2. 现状核对（2026-12-03 读代码所得）

### 2.1 PillagerBench 侧

1. **一局的流程**（`bench/pillager_bench.py`）：每局重启服务器、复制原始世界到 `world/` → 为裁判和每个 agent 各起一个 Mineflayer 进程并入服 → 裁判执行出生点、生存模式、计分板命令 → 场景 pre-game → 双方 agent 的 pre-game（**不计时**）→ 设定开始时间，场景脚本和双方 agent 并行跑 → 超时 → post-game → 断开、停服。
2. **服务器**：`bench/mc_server/server.jar`（1.19.4，47 MB）和两张地图 `Mushroom War`、`Dash and Dine` 随仓库附带；Java 堆 1 GB；`server.properties` 由模板生成，**没开 RCON**，端口默认 49172。服务器目录是写死的 `bench/mc_server/`，**同一时间只能跑一个服务器**。
3. **所有入服玩家都被自动 OP**（`mc_server.py` 的 `_op_everyone_callback`），包括双方 agent。agent 写的代码可以 `bot.chat('/give ...')`，理论上能作弊。内置对手脚本里没有斜杠命令；Voyager 控制原语里只有 `givePlacedItemBack` 用了，而它不在这两个场景的原语列表里。
4. **场景逻辑跑在裁判 bot 里**：MW 的史莱姆/蘑菇重生是裁判（Judy，旁观模式）每秒用 `/setblock` 按 `Math.random()` 概率执行的；D&D 的两个服务员是创造模式的裁判 bot，每 2 秒把背包里的食物换算成分数并清空背包。**随机数没有种子**。
5. **Mushroom War 的计分在 agent 自己的进程里**：`PillagerEnv.step()` 给每次执行的代码前面加一段 `scoreRewards`，在该 agent 的 Mineflayer 里每秒按"持有蘑菇数的变化"增减计分板。问题有两个：
   - B 臂的 agent 不是 PillagerEnv，**完全不会被计分**；
   - 每次 `step` 都会再注册一个 `setInterval`，而 TactiCrafter 一局里可能多次 step（论文 I≈1.35），**疑似会重复计分**。这一点未验证，P2 用服务端真值核对。
6. **成绩文件**：裁判每秒把计分板值追加到 `rewards/<team>.txt`；`collate_results.py` 取**第 121 行**（`[120]`）作为终局分数，并内置了一张论文测得的 σ_blue 表（`blue_team_normal_rewards`）。
7. **模型接入**（`voyager/llm.py`）：按模型名前缀选 langchain 客户端：gpt → OpenAI，deepseek → DeepSeek 官方，openrouter- / ollama-。**不支持自定义 base URL 加请求头**，接 OpenCode Go 需要打补丁。只在日志里记 usage，不落成本数据。
8. **隐藏的 OpenAI 依赖**：Voyager 的技能库用 `OpenAIEmbeddings` + Chroma，技能管理器、课程 agent 默认用 gpt-3.5-turbo / gpt-4。读代码看 TactiCrafter 不会调用这几处（不调用 `add_new_skill`，技能库为空时检索直接返回），但构造时可能要求 `OPENAI_API_KEY`。P0 用假 key 加网络日志确认**只有实验模型的接口被调用**。
9. **环境依赖**：Python 3.10（本机是 3.13，可用 uv 装 3.10）、Node 20、Java 17+（本机 Java 25，跑 1.19.4 待 P0 验证）；`requirements.txt` **没有锁版本**（langchain 系列变化快），需要在 P0 锁定。本机没有 Docker，走 README 的本地安装路线。
10. **仓库不是 git**（下载的 zip），改动需要像 mindcraft 一样先 `git init` 建基线，再导出补丁。

### 2.2 steveX 侧

- **版本**：steveX 按 1.21.11 开发，在 1.21.1 上做过 MineCollab 验证；**1.19.4 没跑过**。代码里有不少按 1.20.5+ 物品组件写的逻辑（`item_details`、`transfer`、`craft` 等），在 1.19.4 上可能失效。这是本方案**最大的技术风险**，P0 第一件事就验证（见 §9-Q2）。
- **命令覆盖**：两个场景需要的动作都有对应命令：挖（`dig`/`collect`）、放（右键放置）、种（右键）、合成（`craft`）、熔炼（`furnace`）、箱子（`transfer`/窗口）、打生物（`attack`）、挤奶（`interactentity`）、交物品（`goto` + `drop`）、说话（`say`）。
- **结构性差异**（不补，作为架构差异记录）：
  1. **没有循环/脚本动作**：每个动作都要一次模型调用。TactiCrafter 在不计时的 pre-game 写好一段 `while(true)` 代码，开局后不用再等模型；steveX 每步都要等，2 分钟内按每次 3–6 秒估算，每个 agent 只能执行约 20–40 个动作。
  2. **没有 pre-game 思考阶段**：Brain 收到目标就开始行动，没有"开局前只想不动"的接口。
  3. **没有跨局学习**：任务之间不保留经验（Brain 的执行历史只在一个任务内）。
  4. 没有"交给玩家"的高层命令（走过去再 drop，与 Voyager 的 `giveToPlayer` 实际做法一样）。
- **多 agent、按名字配置、OpenCode Go 请求头、事件日志（events.jsonl）**：MineCollab 的 B 臂适配器已经实现，可以直接复用。

### 2.3 场景与对手清单

| 编号 | 场景 | 蓝队对手 | 对手行为（论文表 I / III） | 论文测得的 σ_blue |
|---|---|---|---|---|
| #1 | Mushroom War | do_nothing | 不动 | 0 |
| #2 | Mushroom War | aggressive | 破坏对方蘑菇 + 往对方区域放史莱姆 | 20.27 |
| #3 | Mushroom War | balanced | 只破坏对方蘑菇 | 16.75 |
| #4 | Mushroom War | passive | 不破坏，只刷自己的 | 25.23 |
| #5 | Mushroom War | slimy | 只放史莱姆 | 22.18 |
| #6 | Dash & Dine | do_nothing | 不动 | 0 |
| #7 | Dash & Dine | berries | 两人刷甜浆果；把土豆、甜菜改种成浆果 | 34.73 |
| #8 | Dash & Dine | cake_beetroot | 蛋糕 + 甜菜汤；把西瓜南瓜茎改成甜菜 | 7.83 |
| #9 | Dash & Dine | melon_pumpkin | 西瓜 + 南瓜派；不破坏 | 15.82 |
| #10 | Dash & Dine | potato_cookie | 烤土豆 + 曲奇；把浆果改种土豆、胡萝卜改小麦 | 13.12 |

σ_blue 是对手在红队 do_nothing 时 20 局的平均分，用来算破坏分 S。D&D 的 σ 已按论文惯例 ÷10。

---

## 3. 总体设计：保留 PillagerBench 当环境，换掉计分，加一个 steveX 队伍

```text
             ┌──────── PillagerBench（Python，原样 + 最小补丁）────────┐
 match.yaml →│ 起服/复制世界 → 裁判 bot → 出生/计分板 → pre-game → 2 分钟 │
             │   场景脚本（重生/服务员）  蓝队：内置对手（Voyager 进程）  │
             │   中立计分（新）：裁判每秒读服务端真值，写 rewards/*.txt  │
             └──────────────┬─────────────────────────┬────────────────┘
                     红队 A 臂                     红队 B 臂
             TactiCrafter（原样，                agents/stevex_team.py（新）
             Voyager 进程写代码执行）            ↔ steveX 进程（Node，复用
                                                  MineCollab 的 B 臂适配器）
```

### 3.1 为什么不像 MineCollab 那样自己重写裁判

MineCollab 的初始化和判分写在 agent 内部，必须抽出来。PillagerBench 不同：

1. **对手是环境的一部分**：内置对手是 Python 驱动的 Voyager bot，两臂必须面对完全相同的对手。重写对手等于重写半个 PillagerBench。
2. **场景逻辑已经在中立的裁判 bot 里**（史莱姆/蘑菇重生、服务员计分），本身就不属于任何一方。
3. **A 臂深度嵌在 Python 框架里**（pre-game/run/post-game 三阶段、PillagerEnv 执行代码、跨局 checkpoint），移植成本最高的就是它。

所以本方案**保留 PillagerBench 作为环境**，只做三处改动：换掉 MW 计分（§3.2）、取消 agent 的 OP（§3.3）、让一个队伍可以由外部进程控制（§3.5）。

### 3.2 中立计分（两个场景、两臂统一）

| 场景 | 原做法 | 新做法 |
|---|---|---|
| Mushroom War | 每个 agent 进程每秒数自己背包里的本队蘑菇，按增量改计分板 | **裁判 bot 每秒**对每个队员执行 `/execute store result score <玩家> held run clear <玩家> red_mushroom 0`（数量为 0 的 `clear` 只计数不删除），队伍分 = 队员持有数之和，写计分板。语义与原做法相同（持有即得分，丢出即扣分），但读的是**服务端真值**，与 agent 是谁无关 |
| Dash & Dine | 服务员 bot 吃掉背包里的食物并加分 | 不变（本来就是中立的），只给它加上与 MW 相同的逐秒记录 |

- **终局分数取开局后第 120 秒的值**（按墙钟对齐，而不是 `collate_results.py` 数第 121 行），并保留整条逐秒曲线。
- **场景随机数加种子**：把 MW 重生脚本和 D&D 用到的 `Math.random()` 换成按 (编号, 重复, 局) 播种的伪随机，两臂用同一序列。作物生长的随机刻由服务器决定，控制不了，靠重复次数平均。
- **验收**：A 臂跑同一批局，原计分与新计分逐秒记录，确认差异只来自 §2.1 第 5 点的已知问题（如果属实）。查清每一处差异后才进入正式实验。

### 3.3 公平的权限和信息

> **2026-12-03 修订**（P0 发现 Voyager 环境层自己依赖 OP，见 §5 P0 结果；用户已拍板）。原方案"只给裁判 OP"作废，改为下面的分层处理。

1. **环境层的 OP 命令保留**：Voyager 环境代码自己发的命令（寻路卡住时 `/tp` 脱困、重置时 `/clear` `/give`、`scoreRewards` 的 `/scoreboard`）属于环境基础设施，不是 agent 的决策，原样保留。内置对手因此与论文一致，两臂面对的对手完全相同。
2. **agent 决策层禁止斜杠命令**：A 臂模型写的代码、B 臂 steveX 的 `say` 都不允许发斜杠命令。不拦截、不改写，只做**事后审计**：按服务器日志的 `issued server command` 加 Voyager 的调用来源，区分"环境层发的"和"agent 代码发的"。一局中只要出现 agent 代码发的斜杠命令，该局判**无效**并记录原因。
3. **披露环境代劳**：每局记录 A 臂和内置对手的 `/tp` 脱困次数（Voyager `onStuck` / `teleportBot` 加日志），报告中作为"环境替 A 臂做的事"单列。steveX 没有这个能力，记为架构差异，不补。
4. **审计记录**：服务器日志里所有斜杠命令及权限拒绝都按来源（裁判 / 环境层 / agent 代码）记进该局记录。
7. **无需权限的命令两臂都放行**（2026-12-03 实现 P3 时细化）：`/tell`、`/msg`、`/w`、`/me`、`/list`、`/help`、`/trigger`、`/teammsg` 任何玩家不用 OP 都能执行，改变不了游戏状态，不判无效。
   - A 臂持有 OP，代码发出的**需要权限的命令**判该局无效。
   - B 臂（steveX）没有 OP，需要权限的命令在服务端执行失败，只记录尝试，不判无效。steveX 的命令目录明确告诉模型可以用 `say /命令`，所以这类尝试预计会出现。
5. **任务层文本一致**：B 臂收到的目标文本 = 队伍目标 + 场景描述 + "你是 X，队友是 Y"，**逐字取自** PillagerBench 的 `scenario` 对象，与 A 臂提示词中这几段相同。不加时长、不加策略。
6. **聊天公开**：两个场景里所有聊天双方可见（论文设定，对手模型就靠它）。steveX 的 `say` 也走公开聊天，一致。

### 3.4 适配器 A（TactiCrafter）

改动保持最小，全部以补丁形式记录（`patches/pillagerbench/*.patch`）：

1. **模型接入**：给 `create_llm` 加一个 `opencode-` 前缀，走 OpenAI 兼容接口，带 `x-opencode-session` 和 User-Agent 请求头（与 mindcraft 补丁、steveX 配置同一套）。配置里**所有**模型名（tactics/causal/opponent/action/critic，以及不会被调用的 curriculum/skill）都换成实验模型，杜绝悄悄调用 OpenAI。
2. **用量记录**：`invoke_with_log` 每次调用追加一行到 `llm-usage.jsonl`（时间、模块、耗时、token、是否限流），格式与 MineCollab 一致，供成本和 T_resp 统计。
3. **温度**：保持论文配置 0.3（见 §9-Q5）。
4. **跨局状态**：一场比赛（5 局）内 TactiCrafter 对象保留，局间学习照常；**不同比赛之间不共享**（每场从零开始，同论文主实验）。

### 3.5 适配器 B（steveX 队伍）

新增 `agents/stevex_team.py`（PillagerBench 的 Agent 子类），它只是一个薄壳，实际工作交给 Node 侧（复用 MineCollab 的 `arms/stevex.js` 逻辑）：

| 阶段 | 做什么 |
|---|---|
| 入服（新钩子） | 原框架在 reset 时为每个 agent 起 Voyager 进程。B 臂队伍改为启动 steveX，用 Ryn/Raze 的名字入服，**不创建** PillagerEnv。需要给框架加"外部控制的队伍"开关 |
| pre-game | 什么都不做（steveX 没有只想不动的阶段，见 §9-Q3） |
| game | 开局瞬间通过 `planner/message`（continuous）给两个 agent 各发目标文本；之后只轮询状态，到 120 秒时取消任务 |
| post-game | 收集 events.jsonl、llm-usage.jsonl、steveX 日志到该局目录 |
| 跨局 | **一场比赛内保留同一个 steveX 进程**，每局 bot 重新入服；steveX 自身能记住的东西自然保留，不额外加记忆（见 §9-Q4） |

预算设置沿用 MineCollab：调用次数不设上限，墙钟由裁判控制，steveX 内部的截止时间只作为兜底。

### 3.6 实验运行方式（复用 MineCollab 控制台）

- **最小单位是"一场比赛"**：(场景, 对手, 臂, 重复序号) 连续 5 局。不能拆开跑，因为 TactiCrafter 局间要学习。
- **编号**：#1–#10（§2.3 的表），每个编号每臂 3 场（r1–r3）。
- **控制台**：左侧目录加一个基准切换（MineCollab / PillagerBench）。运行页和记录页复用现有框架：
  - 序列输入、队列、工位；
  - 跑完当前比赛后暂停、立即中止；
  - 记录页新增**逐秒分数曲线**（红蓝两条，A/B 两臂对同一对手并排）和每局的战术文本、模型输入输出。
- **工位**：PillagerBench 的服务器目录写死且端口固定，要并行就要像 MineCollab 一样给每个槽位复制一份 `bench/mc_server`、错开 MC 端口和 Mineflayer 桥端口（3000 起，每局 5–6 个）。**单机默认一个串行工位**。
- **执行器**：控制台为每场比赛生成一份 Hydra 配置，调用 `python main.py -cn <match>`。Python 侧把每局结果写成与 MineCollab 相同风格的 `trial.json`。

---

## 4. 公平性控制清单

| 维度 | 控制方式 |
|---|---|
| 模型 | 两臂同一模型、同一接口（OpenCode Go `deepseek-v4.1-flash`）；记录模型 ID 和日期 |
| 服务器 | 同一个 server.jar、同一份原始世界、每局重新复制；同一 gamerule（PillagerBench 场景代码设定） |
| 对手 | 同一组内置对手脚本，同一阵营（对手打蓝、被测打红）。D&D 地图不对称（浆果离蓝队近），两臂都在红方，影响相同 |
| 随机性 | 场景脚本随机数按 (编号, 重复, 局) 播种；随机刻不可控，用重复次数覆盖 |
| 权限 | 裁判和 Voyager 环境层保留 OP；agent 代码发斜杠命令判该局无效；按来源审计，`/tp` 脱困次数单列披露（§3.3） |
| 信息 | 任务层文本逐字一致；都不告诉时长 |
| 时间 | 每局 120 秒墙钟，由裁判计时；pre-game 不计时（论文设定），两臂都可以用，但 steveX 没有这个阶段（§9-Q3） |
| 资源 | 正式实验每台机器只跑一个工位，避免 CPU 争抢影响寻路和响应时间（实时基准对负载更敏感） |
| 执行顺序 | 两臂的比赛交替排队、编号顺序随机化，消除时段影响（OpenCode Go 高峰期延迟可能变化） |
| 代码冻结 | 沿用控制台的代码哈希检查，PillagerBench 目录也纳入哈希 |

---

## 5. 实施阶段

每个阶段都有验收标准，前一阶段未通过不进入下一阶段。

### P0 环境就绪（约 1 天）

- uv 建 Python 3.10 虚拟环境，**锁定依赖版本**写进 `requirements.lock`；`npm install` Voyager 的 Mineflayer 并编译 collectblock。
- PillagerBench 目录 `git init` 建基线。
- 用 do_nothing 对 do_nothing 跑 1 局，确认 1.19.4 服务器能在本机 Java 上启动、5 个 bot 能入服、rewards 文件正常。
- **steveX 1.19.4 兼容性冒烟**：让一个 steveX agent 在 1.19.4 世界里依次做挖、收集、合成、熔炼、开箱子、丢物品、攻击。逐条记录能否成功。
- **验收**：环境能跑通一局；steveX 的冒烟结果出来，按 §9-Q2 拍板版本路线。

#### P0 结果（2026-12-02）

**环境**
- PillagerBench 目录已 `git init`，基线提交 `5c707ed`；P0 改动另一提交（`.gitignore`、`configs/p0_smoke.yaml`、`requirements.lock`）。
- Python 3.10.21（uv venv `.venv`），依赖冻结在 `requirements.lock`。**已遇到一次漂移**：最新 setuptools（84）移除了 `pkg_resources`，Voyager 导入即失败，已锁 `setuptools==80.10.2`。
- `api_keys.py` 改为从环境变量读，缺省为占位值，已 gitignore。
- Node：用自带 lock 安装；**实际 Mineflayer 是 4.23.0**（原先写的 4.8 有误），已支持到 1.21.1。
- 1.19.4 服务器在本机 Java 25 上正常启动。

**冒烟局（无模型）**：`p0_smoke.yaml`，红方 do_nothing，两局都完整跑完、6 个 bot 入服、正常收尾，rewards 每秒一行共 123 行：

| 局 | 红方第 120 秒 | 蓝方第 120 秒 | 论文 σ_blue |
|---|---|---|---|
| MW × balanced | 0 | 10 | 16.75（均值） |
| D&D × berries | 0 | 338 | 34.73 |

D&D 的原始分 338 与表中 34.73 相差约 10 倍，印证 σ 表是 ÷10 后的单位。

**steveX 1.19.4 兼容性冒烟**
- 工具：`benchmarks/pillagerbench/tools/compat-env.js`。
- 方法：PillagerBench 自带 server.jar 和世界，单 agent，直接调命令 API，**不经模型**，结果以 RCON 读服务端真值核对。

| 动作 | 世界 | 结果 |
|---|---|---|
| 查询：inventory / hp / hunger / nearby / findblock / pos | D&D | ✅ |
| goto | D&D、MW | ✅ |
| dig 实体方块（西瓜、红/棕蘑菇方块、粘液块）+ collect | D&D、MW | ✅（蘑菇方块掉落 0–2 个红蘑菇，符合原版） |
| 开箱子 + transfer withdraw / deposit | D&D | ✅ |
| equip + interactentity（桶挤牛奶） | D&D | ✅ |
| craft（面包、糖、蛋糕；工作台和手搓） | D&D | ✅ |
| 熔炉 input / take（烤土豆） | D&D | ✅ |
| right click 放置方块（粘液块）、对耕地种种子 | MW、D&D | ✅ |
| drop、say | D&D、MW | ✅ |
| attack（开阔地上的鸡） | D&D | ✅（服务端记伤害） |
| **收割无碰撞箱的作物**（小麦、甜浆果丛；同类还有胡萝卜、土豆、甜菜、甘蔗、蘑菇植株） | D&D | ❌ 见下 |

**结论：没有发现 1.19.4 特有的问题。** 物品、容器、合成、熔炉相关的代码在 1.19.4 上都按预期工作。

两处失败都与版本无关（minecraft-data 中这些作物在 1.19.4 和 1.21.1 都是 `boundingBox: empty`），属于 steveX 当前实现的能力边界：
1. **作物无法作为目标。**
   - `dig x y z` 拒绝无碰撞箱方块（`TARGET_NOT_DIGGABLE`）；`look block` 按碰撞箱瞄准（`AIM_SHAPE_UNAVAILABLE`）。
   - `look at` 一个点后，`dig` 或 `right click` 的射线会穿过作物，打到后面的方块。
   - 实测结果：挖到的是作物下面的耕地，小麦确实掉落、能拿到，但耕地被毁；甜浆果右键无法收获。
   - D&D 的主要食物来源都受影响，西瓜、南瓜、可可除外。
   - **2026-12-03 复测**：上游提交 `6b588ccf`（Fix crop selection and obstructed digging）已合入 piggy。在 1.19.4 的 D&D 世界里用 compat-env 复测：

     | 作物 | 操作 | 结果 |
     |---|---|---|
     | 小麦（age 7） | `dig x y z` | ✅ 作物被挖掉，下面的耕地完好 |
     | 甜浆果丛（age 3） | `look block` 后 `right click`，再 `collect` | ✅ 浆果丛变为 age 1，拾得 2 个甜浆果 |
     | 土豆、胡萝卜、甜菜根 | `dig x y z` | ❌ `TARGET_NOT_DIGGABLE` |
     | 甘蔗 | `dig x y z` | ❌ `TARGET_NOT_DIGGABLE` |

     原因是上游只给小麦和甜浆果丛补了选择框（`cropSelectionShape`），其他无碰撞箱的作物还没有。
   - **2026-12-03 已修复**：上游 `06e59b91` 改用从原版导出的选择框表，但只覆盖 1.21.11。我们离线导出了 1.19.4 和 1.21.1 的表，运行时按 `bot.version` 自动选表（见 [block-outlines.md](../block-outlines.md)）。`scripts/crop-selection-live.js` 在原版 1.19.4 上 15 项全部通过：小麦、胡萝卜、土豆、甘蔗、棕蘑菇、甜浆果收获与挖除，还有墙后拒挖、普通挖掘、按钮、箱子和放置。
   - **2026-12-03 D&D 世界复测**：用 piggy `3d642692`（已合入上游 `f277880e`）、1.19.4、D&D 原始地图和 compat-env，不经模型，以 RCON 读到的服务端状态为准：

     | 作物 | `dig x y z` | 服务端核对 |
     |---|---|---|
     | 土豆 (-19,-60,5) | ✅ | 作物变为空气，耕地保留 |
     | 胡萝卜 (-19,-60,-9) | ✅ | 同上；入包 4 个胡萝卜 |
     | 甜菜根 (-15,-60,5) | ✅ | 同上；入包 1 个甜菜根 |
     | 甘蔗 (-11,-60,-9) | ✅ | 甘蔗变为空气，下方泥土保留；掉落物拾取后入包 1 个 |

     **选择框问题在 D&D 里已解决**，D&D 的全部作物都能作为目标。
     - 掉落物要另外拾取：`dig` 只保证挖掉，不保证入包，与原版行为一致。
     - **新发现一个导航卡点**：从甜菜田 (-12.5, 5.5) 向北 `goto`（去甘蔗田或红队一侧），两次都在 (-10.3, -60, 2.3) 卡住，30 秒超时。旁边 (-11,-60,1) 是一张工作台，路径斜着贴过它的角。从红队出生点到五块田都正常（1–4.4 秒），从土豆田、浆果田出发的路线也正常。这是 steveX goto 的问题，与选择框无关，记为已知失败类型，不在基准侧处理。
       **更新（2026-12-04 上游 03b25dce）**：上游定位到这是 npm 版 mineflayer-pathfinder 2.4.5 的局部路径执行问题（首个路点斜跨耕地边缘），改为固定官方提交 `0eb15c1` 后，同一起点的普通 `goto` 约 0.75 秒到达、无 `stuck`。已随合并装上新依赖；实跑时再观察这一路段。
2. **goto 的寻路会挖穿障碍物。** 实测挖穿了牛圈的栅栏，同时切换了手持栏位，导致随后的 interactentity 用小麦喂了牛。这本身是 steveX 的既有行为，记录在案，不处理。

**§3.3 需要修订：OP 不只裁判在用。** Voyager 的环境本身对所有 Voyager bot（A 臂和内置对手）用 OP 命令：
- 寻路卡住时自动 `/tp` 脱困，见 `voyager/env/mineflayer/index.js` 的 `onStuck` / `teleportBot`；
- 重置时 `/clear`、`/give`；
- 场景原语 `scoreRewards` 用 `/scoreboard`。

只给裁判 OP 会改变 A 臂和内置对手的行为（尤其是脱困）。注意：steveX 没有这类脱困能力。**已按此修订 §3.3（2026-12-03 拍板）。**

### P1 环境与 A 臂原生基线（约 1 天）

- **内置对手互打**（无模型成本）：每个对手对 do_nothing 跑 10 局，得到本机的 σ_blue，与论文表对比。差距大的要查明原因（版本、性能、随机性）。
- A 臂原生跑 1 场比赛（MW × balanced，5 局），确认 OpenCode Go 补丁、用量记录、跨局学习都正常。
- **补做 P0 漏掉的一项**：用假 `OPENAI_API_KEY` 加网络日志，确认整场只调用了实验模型的接口（§2.1 第 8 条）。
- **验收**：本机 σ_blue 与论文同一量级；A 臂一场比赛完整跑完，日志齐全。

### P2 中立计分与权限（约 2 天）

- 实现 §3.2 的服务端计分、逐秒记录、终局取第 120 秒、随机数播种；§3.3 的按来源命令审计、agent 代码斜杠命令判无效、`/tp` 脱困计数。
- A 臂在新旧计分下各跑若干局，逐秒对比。
- **验收**：新旧计分差异全部能解释（包括确认或排除重复计分问题）；审计能正确区分环境层和 agent 代码发的命令（用一段故意发 `/give` 的 A 臂代码验证会被判无效）；内置对手的 σ_blue 与 P1 一致。

#### P2 实现（2026-12-03，代码完成，实跑验收按用户要求放到最后统一做）

改动都在 PillagerBench 本地仓库，尚未提交、尚未导出补丁。

| 项 | 做法 | 文件 |
|---|---|---|
| MW 服务端计分 | 裁判每秒对每个队员执行 `scoreboard players set <p> PbHeld 0` → `execute store result score <p> PbHeld run clear <p> <物品> 0`，累加到 `#<队> PbTmp`，最后一条命令一次性赋给 `<队> Scores`，读者不会看到加到一半的值 | `control_primitives/scenario.js` 的 `neutralHeldScores`；`scenarios/mushroom_war.py` |
| 旧计分并行保留 | agent 进程里的 `scoreRewards` 改写 `LegacyScores`，走环境命令通道。为了让裁判客户端能读到，它挂在 `sidebar.team.dark_gray` 上（没有玩家属于该颜色的队伍，所以没人看得见） | `scenario.js`、`bench/pillager_env.py` |
| 逐秒曲线与终局取值 | 裁判每秒写 `rewards/score_curve.jsonl`（`t` 是距开局的墙钟毫秒，含 `Scores` 和 `LegacyScores`）；终局取 `t ≤ 120000` 的最后一个样本；最后样本早于 117.5 秒判无效。原 `rewards/<team>.txt` 保留，内容变为新计分 | `saveScoreCurve`、`bench/trial.py` |
| D&D | 计分本来就是中立的，不改；红方服务员加写同样的曲线 | `scenarios/dash_and_dine.py` |
| 随机数播种 | `ScenarioConfig.seed` 设定后，MW 重生脚本和内置对手脚本里的 `Math.random()` 换成 mulberry32；种子 = sha256(比赛种子, 局, bot 名, 第几次 step)。不设则保持原样 | `bench/seeding.py`、`agents/*_base.py` |
| 命令审计 | Mineflayer 桥里所有斜杠命令都打 `[pb-audit]` 日志，带来源：`env` 是桥自身发的（重置、`unstuck` 脱困、旧计分），`code` 是被执行代码经 `bot.chat` 发的。agent 玩家只要有 `code` 来源的命令就判无效；agent 代码引用环境通道（`__pbEnvChat`）也判无效；裁判的 `code` 命令放行。开局后的 `/tp` 脱困次数按玩家计数。服务器日志里 agent 玩家的 OP 反馈行只作旁证 | `mineflayer/index.js`、`bench/pillager_env.py`、`bench/trial.py` |
| 外部队伍不给 OP | `no_op_players` 名单里的玩家入服时执行 `deop`（`ops.json` 会跨次保留，只"不 op"不够） | `bench/mc_server/mc_server.py`、`bench/config.py` |
| 每局记录 | 每局写 `trial.json`：终局分、旧计分终局分、种子、labels、审计摘要、是否有效及原因 | `bench/trial.py`、`bench/pillager_bench.py` |

**读代码已确认的旧计分问题**：`scoreRewards` 每次 step 都注册一个新的 `setInterval`，每个 interval 都从 `lastRewardCount = 0` 起算，所以第二次 step 时已持有的蘑菇会被再加一遍。受影响的不只是 A 臂，内置对手的 `run_agent` 最多 step 10 次，**蓝方的旧计分同样会被重复累加，论文的 MW σ_blue 可能偏高**。实跑时用 `LegacyScores` 与 `Scores` 的逐秒差异量化。

**语义上的细微差别**：`clear … 0` 统计的是玩家全部物品，包括副手、光标上拿着的和 2×2 合成格里的；旧做法只数 `bot.inventory.items()`。这种差异只在极少情况下出现，记录在案。

**已做的离线检查**：
- 同一种子产生的序列相同，不同 step 的序列不同；
- 两个场景实际生成的裁判代码、种子化后的对手脚本都能编译；
- `trial.json` 在正常局和违规局（agent 代码发 `/give`）上的判定都正确，取值点为 119.3 秒的样本，重置时的 `/tp` 不计入脱困次数。

**留给最后实跑的验收**：
- 裁判每秒约 16 条命令时，服务器是否跟得上；
- `clear` 找不到物品时，`execute store` 是否存 0（已先置 0 兜底）；
- 新旧计分对比；
- 故意发 `/give` 的 A 臂局被判无效；
- steveX 玩家入服后确实没有 OP。

### P3 B 臂适配（约 2 天）

- 外部队伍开关、`stevex_team.py`、Node 侧启动和目标注入、到时取消、日志收集、比赛内进程复用。
- **验收**：B 臂对 do_nothing 和一个内置对手各完整跑完 1 场（5 局），计分正确，无残留进程，事件日志齐全。

#### P3 实现（2026-12-03，代码完成，实跑验收放到最后）

| 部分 | 做法 | 文件 |
|---|---|---|
| 外部队伍开关 | `Agent.external`。外部队伍不建 PillagerEnv（没有 Voyager bot），队员自动加入不给 OP 的名单；新增三个钩子，原有 agent 不受影响：`episode_connect`（在出生点 `/tp`、`/gamemode`、`/team` 命令之前让队员入服）、`episode_disconnect`（停服前下线）、`close`（比赛结束） | `bench/agent.py`、`bench/pillager_bench.py` |
| Python 薄壳 | `stevex_team`：比赛第一局启动控制器，之后每局重连。开局时给两人各发目标，到 120 秒取消。每局写 `stevex_team.json`（入服耗时、目标送达延迟、取消结果、任务状态） | `agents/stevex_team.py` |
| 目标文本 | 逐字拼接 TactiCrafter 提示词里的对应段落：`Your team name is …`、`Your Task: …`、`Scenario: …`、`Username: You are …`，不加别的内容。MW 1208 字，D&D 2590 字，都在 steveX 的 4000 字上限内 | 同上 |
| Node 控制器 | 每场比赛一个 steveX 进程，通过 stdin/stdout 按行收发 JSON。启动方式复用 MineCollab B 臂的 `stevex-entry.js`（用量日志、事件日志、优雅关闭），模型、接口、请求头沿用 MineCollab 配置，key 只经环境变量传。任务预算与 MineCollab 相同（`taskLimits`）。辅助投递开启，跟随上游默认（dc196036 起），在 agent 配置里显式写 `brain.allowAssistedDrop: true`，防止上游默认值再变时悄悄改变 B 臂。MineCollab B 臂同样开启：上游的投掷模型原本只放行 1.19.4（1.21.1 上每次 `to` 都报 `DROP_ASSIST_UNSUPPORTED_VERSION`），2026-12-04 对照源码确认物理参数相同、`scripts/drop-assist-live.js` 在 1.21.1 实测通过后放行 1.21.1 | `benchmarks/pillagerbench/arms/stevex-team.js` |
| 日志 | steveX 的 `events.jsonl`、`llm-usage.jsonl`、`stevex.log` 放在 `logs/scenario<i>/stevex/`，按局的时间窗切分；B 臂的 `say /…` 尝试写进 `trial.json` 的 `audit.external_say_commands` | `bench/trial.py` |
| 验收配置 | B 臂在 MW 上对 do_nothing 和 balanced 各打 1 场（5 局） | `configs/p3_stevex_mw.yaml` |

**已做的检查（不调模型）**：
- 在 1.19.4 MW 服务器上走完整个控制器生命周期：启动后两人入服 0.9 秒；断开后重连 0.5 秒；没有任务时 cancel 返回 `NO_TASK`；关闭后无残留进程。
- `stevex-config.json` 里只有环境变量名，没有 key。
- 审计规则单测：A 臂的 `/tell` 放行、`/give` 判违规；B 臂只记录本局时间窗内的尝试，并标出是否需要权限。

**留给实跑的验收**：
- B 臂对 do_nothing 和 balanced 各打完 1 场；
- 计分正确、事件日志齐全、无残留进程；
- steveX 玩家确实没有 OP；
- 目标送达延迟和取消延迟在可接受范围内。

### P4 控制台接入与小规模试跑（约 2 天）

- 控制台加基准切换、比赛队列、分数曲线。
- 两臂各跑 #2、#4、#7、#9 各 1 场。
- **只修基础设施问题**，不调任何一臂的提示词或策略。
- **验收**：基础设施导致的无效局少于 5%；得到每局耗时和花费，估算完整实验规模。

#### P4 实现（2026-12-03，控制台部分完成；小规模试跑放到最后统一实跑）

**使用方式**：照常运行 `run-minecollab.bat` 打开控制台，点左侧"⇄ 切换到 PillagerBench"（地址是 `/pb/`）。两个基准共用一个控制台进程，但不能同时运行：一方在跑时，另一方的"开始"会被拒绝，因为实时对抗需要独占机器。

| 部分 | 做法 | 文件 |
|---|---|---|
| 配置 | PillagerBench 路径、端口、每场局数（5）、每局时长（120 s）、重复数（3）、实验种子。模型、接口、key 来源沿用 MineCollab 配置 | `benchmarks/pillagerbench/config.json` |
| 编号与种子 | #1–#10 按 §2.3。比赛 = (编号, 臂, 重复)。种子 = sha256(实验种子, 编号, 重复)，两臂相同 | `harness/catalog.js` |
| 存储与代码冻结 | `runs/benchmark/pillagerbench/<实验>/`，结构为 manifest + queue + `matches/<NN>-<臂>-r<k>-a<n>/`。冻结哈希覆盖 5 项：基准目录；PillagerBench 代码（排除 `.venv`、`__pycache__`、logs、每局复制的 world）；原始地图和 server.jar；steveX `src`；MineCollab B 臂入口。规则与 MineCollab 相同：改动需要确认，并记入 manifest | `harness/store.js` |
| 执行 | 单一串行工位。每场生成一份 Hydra 配置（`match.yaml`，用 `-cd` 加入搜索路径，A 臂沿用 `tacticrafter_opencode`），运行 `python main.py`，按退出码和已完成局数判定结果：`completed`、`incomplete`、`infra_error`（超过 1 小时也算），或 `aborted`。基础设施错误最多重试 3 次。中止的比赛放回队首，不计入统计。每次开始前先查端口、清理上次残留的进程（只匹配 PillagerBench 的 server.jar、Mineflayer 桥、本实验的 `main.py`、steveX 控制器） | `harness/runner.js` |
| 排队顺序 | 加入队列时，每个重复内按种子打乱编号，同一编号的两臂相邻、先后也按种子决定（§4"执行顺序"） | 同上 |
| OpenAI 绊线 | 比赛期间把 `OPENAI_BASE_URL`、`OPENAI_API_BASE`、`DEEPSEEK_API_BASE` 指向本机 3130 端口，任何请求都记录下来并返回 403。有记录的比赛会被标为"需复核"。这就是 §2.1-8 要求的"只调用实验模型"核实，每场都自动做 | `harness/tripwire.js` |
| 用量 | A 臂的 `llm.py` 改为记录原始 `usage`（含 OpenCode 的 list_cost），和 MineCollab 的格式一样，两臂共用 `summarizeUsage` | PillagerBench `voyager/llm.py` |
| 汇总 | `summary.json/.md`。按 (臂, 编号) 统计有效局、平均 P、平均 D、胜率、调用次数、限流、费用、`/tp` 脱困、B 臂 `say /` 尝试；配对比较 D_B − D_A；学习曲线（第 1–5 局的平均 D）。D&D 分数 ÷10 | `harness/store.js` |
| 页面 | 运行页：选编号、重复、臂；预览排队顺序；开始、暂停、中止；当前比赛的局数和实时比分；队列与系统消息。记录页：汇总表；(编号, 重复) × 两臂的结果表；点开看每局的明细（有效性、P、D、旧计分对照、脱困、命令尝试、B 臂目标送达和取消延迟）、逐秒分数曲线、B 臂每局的 steveX 事件流。支持 `#records/<编号>-<重复>` 直达 | `console/api.js`、`console/public/` |
| MineCollab 侧改动 | 控制台挂载 `/api/pb/*` 和 `/pb/`；左侧加切换链接；两边互斥运行；`adapter.js` 导出 `stevexEvents`。这些文件不在 MineCollab 的冻结哈希里，不触发它的代码改动确认 | `minecollab/console/` |

**已做的检查（不跑真实比赛）**：
- 两臂生成的 Hydra 配置都用 `--cfg job` 解析通过：A 臂展开为论文配置、只换模型；B 臂为 steveX 队伍；种子和 labels 正确。
- 在测试端口上调用控制台 API：状态、预览、加入队列、去重、清空、越界输入报错、目录穿越被拒；MineCollab 页面和 API 不受影响。
- 用假 `main.py` 跑执行器：
  - 正常完成时，5 局都读到，无效局不计入均值；
  - 故意发出的 embeddings 请求被绊线拦下（403），比赛标为需复核；
  - 已完成的比赛不会再次排队；
  - 中止后标为 `aborted` 并放回队首，子进程被清理。
- 无头 Chrome 截图检查了运行页、记录页、明细页的渲染。

**还没做**：小规模试跑（两臂各跑 #2、#4、#7、#9 各 1 场）和 P1–P3 留下的实跑验收，按用户要求放到最后统一做。**实时日志（2026-12-04 补）**：运行页加了和 MineCollab 同样的事件面板，跟随当前比赛；记录页每场可点"查看完整日志"。来源是该场的 `run.log`（两臂都有：环境状态、TactiCrafter 的战术／因果图／对手建模／动作代码与评价、每次模型调用的耗时与 token、服务器里的玩家对话、告警）和 B 臂的 steveX 事件（模型回复可看输入、命令结果）。按游标增量读取，每批按时间合并。见 `console/live_log.js`。PillagerBench 只有一个串行工位（实时对抗要独占机器、端口固定），所以页面上不设工位选择。

### P5 正式实验

- 冻结代码，按 §7 的实验矩阵运行。

### P6 分析与报告

- 按 §8 出结果表、逐局分数曲线、学习曲线（第 1–5 局的 D），附失败案例分类：没清史莱姆、互相抢同一方块、锁错食物、动作太慢等。

---

## 6. 记录的数据

结果写在 `runs/benchmark/pillagerbench/experiments/<name>/` 下（git 忽略，只留本地）。

**每局一条 `trial.json`**，按比赛分组存放：

```json
{
  "no": 2, "scenario": "Mushroom War", "opponent": "mushroom_war_aggressive",
  "arm": "tacticrafter|stevex", "repeat": 1, "episode": 0, "seed": 123,
  "model": "...", "provider": "OpenCode Go",
  "score": { "red": 0, "blue": 0, "diff": 0, "win": 1.0, "atSec": 120, "timeline": [[0,0,0], [1,0,0]] },
  "sabotage": { "sigmaBlue": 20.27, "S": 0 },
  "timing": { "startedAt": "...", "preGameMs": 0, "firstActionSec": 0 },
  "llm": { "calls": 0, "byModule": {}, "promptTokens": 0, "completionTokens": 0, "costUsd": 0, "avgRespMs": 0, "rateLimited": 0 },
  "actions": { "rollouts": 0, "commands": 0, "failed": 0 },
  "audit": { "slashCommands": [], "notes": [] },
  "outcome": "completed|infra_error|aborted"
}
```

- **主指标**：分差 D、胜率 W（每局；比赛内平均）。
- **辅助指标**：得分 P、破坏 S（用 P1 在本机测得的 σ_blue；论文值并列给出）。
- **效率与实时性**：首个有效动作的时间（steveX 的结构性劣势会在这里体现）、平均响应时间、每局调用数和花费、rollout 次数（A）或命令数（B）。
- **学习**：第 1–5 局的 D 曲线。
- `infra_error` 和 `aborted` 的局不计入，整场比赛作废重跑（因为跨局学习不能断）。

---

## 7. 实验矩阵（建议，待拍板）

| 层级 | 内容 | 局数（每臂） | 用途 |
|---|---|---|---|
| 环境校准 | 8 个对手各对 do_nothing 10 局 | 80（无模型成本） | 本机 σ_blue；环境正确性 |
| **主实验** | #1–#10，每个 3 场，每场 5 局 | **150** | 主结论（与论文主实验同规模） |
| 扩展 1：正面对决 | A 对 B 直接比赛，两个场景，**交换红蓝各一次**，每种 3 场 | 60（两臂共用） | 最直观的"谁更强"；交换阵营抵消地图不对称 |
| 扩展 2：基线锚点 | 论文的 CoT 基线跑主实验的 #2、#4、#7、#9 | 60 | 判断 steveX 是否至少强过"一次 CoT 写代码" |

**耗时粗估**：一局约 2 分钟比赛 + 0.5–1 分钟起停服 + A 臂 pre-game 的模型调用 ≈ 3–5 分钟。主实验两臂共 300 局 ≈ **15–25 小时机器时间**。

**花费粗估**：
- A 臂每局约 8–10 次调用，但提示很长（含控制原语源码）。
- B 臂每局约 40–80 次调用，提示较短。

两臂都远低于 MineCollab，P4 实测后再定。

---

## 8. 统计与结论口径

- **配对单位**：同一 (编号, 重复序号) 的一场比赛，A 与 B 面对同一对手、同一随机种子序列。主实验共 30 对。
- **主指标在运行前声明**：**每场比赛 5 局的平均分差 D**。
  - Wilcoxon 符号秩检验（30 对），报中位数差和 bootstrap 95% 置信区间（按编号聚合重采样）。
  - 胜率 W 作为第二指标，同样配对比较。
- 两个场景**分开报告**再合并。论文显示两个场景考察的能力不同，合并数字可能掩盖相反的趋势。
- **学习曲线**：分别报第 1 局和第 5 局的 D，只作为描述，不做显著性结论（每点样本太少）。
- **"可行性"**：B 臂对 do_nothing 能稳定得正分，对内置对手的 D 明显高于 do_nothing 红队的水平，且基础设施失败可以排除。
- **"优越性"**：在预先声明的主指标上 B 相对 A 显著更好（p < 0.05）。结果不显著、只跑一次、样本太少时，一律写成"趋势"。
- 对抗基准方差大（论文图 14、15 中相邻局分数大起大落）。如果 P4 后估算的置信区间太宽，**在看主实验结果之前**决定把重复次数从 3 加到 5，不事后加。

---

## 9. 选择点

> **2026-12-02 拍板**：Q1、Q3–Q8 按下表建议执行；Q2 暂缓，等 P0 冒烟结果再定。
> **2026-12-03 拍板**：Q2 定为 **1.19.4**（P0 冒烟未发现 1.19.4 特有问题，作物失败与版本无关）；§3.3 权限按修订后的分层处理。

| 编号 | 问题 | 建议 |
|---|---|---|
| Q1 | A 臂用什么？ | 用论文的 TactiCrafter 完整版（含因果和对手模块），配置同论文，只换模型。CoT 基线作为可选锚点（§7 扩展 2） |
| Q2 | 服务器版本怎么定？ | **先按论文用 1.19.4**，P0 测 steveX 兼容性。若只有少量命令失败、修复属于通用兼容性，按主线修复并独立验收；若大面积不兼容，改为**两臂都升级到 1.21.1**：升级世界存档，确认 PillagerBench 的 Mineflayer（lock 文件实际锁的是 4.23.0，已支持 1.21.1，P0 核实）在 1.21.1 下 Voyager 原语正常，重新做 P1 校准，并在报告中注明偏离论文 |
| Q3 | steveX 没有 pre-game 思考阶段，怎么处理？ | **不补**。开局时才下发目标，"首个有效动作时间"单独统计。这正是架构差异，补了就不是"当前实现的 steveX"。可在报告里加一个敏感性说明：A 臂 pre-game 用时多少 |
| Q4 | steveX 在一场比赛的 5 局之间保留什么？ | 保留同一个进程，不额外加记忆。steveX 现在没有跨任务学习，测出来的学习曲线大概率是平的，作为结果如实报告 |
| Q5 | 温度怎么设？ | 两臂各用自己的设置：A 臂 0.3（论文配置的一部分），B 臂 steveX 默认值；记录在 manifest。也可以统一成 0.3，但那需要给 steveX 客户端加温度配置 |
| Q6 | 主实验之外先做哪个扩展？ | 先做**正面对决**（成本低、结论直观），CoT 锚点视主实验结果再定 |
| Q7 | Mushroom War 的计分改成服务端真值，是否会让 A 臂分数与论文不可比？ | 会有差异（如果原实现确实重复计分），但两臂公平是第一位。P2 量化新旧差异并写进报告，论文值只作参照 |
| Q8 | 实验和控制台的关系？ | 复用现有控制台和记录格式，加基准切换；不另做一套界面 |

---

## 10. 风险

| 风险 | 影响 | 应对 |
|---|---|---|
| steveX 在 1.19.4 上大面积不兼容 | B 臂跑不了 | P0 已测，未发现版本特有问题，Q2 定 1.19.4 |
| steveX 不能收割无碰撞箱作物（土豆、胡萝卜、甜菜根、甘蔗） | D&D（#6–#10）的 B 臂基本无法得分 | 已修复（2026-12-03，1.19.4 选择框表，原版服务器实测通过）；待在 D&D 世界复测。MW 用的是蘑菇方块和粘液块，不受影响，B 臂先在 MW 上打通 |
| 依赖版本漂移（langchain 不锁版本） | A 臂跑不起来或行为变化 | P0 锁定版本；补丁只改必要处 |
| Windows 下 PillagerBench 的进程管理（psutil、子进程、路径带空格的世界名） | 残留进程、端口占用 | 复用 MineCollab 的残留进程清理；P0 专门测中止和重启 |
| 实时基准对机器负载敏感 | 同一臂在不同机器、不同时段结果漂移 | 正式实验单机单工位；manifest 记录机器信息；队友机器的数据单独标注 |
| OpenCode Go 限流或延迟波动 | 实时场景下直接影响得分，而且对 B 臂影响更大（调用多） | 记录每次调用的耗时和 429；两臂交替运行；限流占比超过阈值的局标注并在报告中单列 |
| 对抗基准方差大 | 30 对可能不够显著 | §8 预先声明加样规则 |
| 地图不对称 | 绝对分数偏向蓝方 | 主实验两臂都在红方；正面对决交换阵营 |

---

## 11. 下一步

1. ~~审阅本方案，拍板 §9 的选择点~~（2026-12-03 全部拍板）。P0 已完成，下一步 P1：内置对手互打测本机 σ_blue → A 臂 OpenCode 补丁 → A 臂跑 1 场 MW 并核实无 OpenAI 调用。
2. 代码放在 `steveX-piggy/benchmarks/pillagerbench/`，代码放在 `steveX-piggy/benchmarks/pillagerbench/`，结构对齐 `benchmarks/minecollab/`：
   - `harness/`：比赛配置生成、结果整理；
   - `arms/`：steveX 队伍的 Node 侧；
   - `patches/pillagerbench/`：A 臂和环境的补丁；
   - `tools/`。
   
   PillagerBench 原仓库保留在 `D:\Code(py)\MC_agent\PillagerBench-main`，与 mindcraft 的处理方式相同。
