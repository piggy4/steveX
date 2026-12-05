结合 **steveX** 的技术画像，先做三个关键工程判断，这直接决定了哪些 Benchmark 能“低改造成本直接跑通并公平对比”：

1. **版本兼容性是你的优势**：`Mineflayer 4.39.0` 原生支持 MC 1.8 ～ 1.21.11；这意味着除了 1.21.x 的基准外，那些依赖 **1.19.2 / 1.20.1 / 1.20.4** 预设世界存档的 Benchmark，你只需用 Docker 另起一个对应版本的离线服务端，**`steveX` 的 Bot 与 79 个命令层几乎不用改就能连上去**。
2. **纯文本 LLM + 固定命令集的接口对齐**：`steveX` 当前接的是 **DeepSeek 纯文本模型 + 79 个封装命令**（无 RGB 视觉、无任意 JS `eval`）。因此，**不强制依赖屏幕截图（RGB/VLM）**、以结构化查询/自然语言指令驱动的 Benchmark 可行性最高。
3. **多 Bot 原生能力是最大差异化卖点**：`steveX` 支持同时管理多个独立连接与 LLM 配置的 Bot，并且有统一 HTTP 入口（`POST /api/agents/:name/planner/message`）和预算控制，这使得 **多智能体协作/对抗类 Benchmark** 既好接入，又最容易跑出比传统单代理更亮眼的对比结果。

---

### 最值得做的 8 个 Mineflayer Benchmark 精选榜

按 **「接入可行性 × 论文对标价值」** 从高到低排序：

|  优先级  | Benchmark（出处）                                             | 开源仓库                            | 测试能力与任务规模                                                 | 与 `steveX` 的接口契合度                                                                                             | 建议接入时的适配要点（含 MC 版本）                                                                                                               | 可直接对比的论文/基线                                                                        |
| :---: | --------------------------------------------------------- | ------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **1** | **MineCollab**<br>（*Mindcraft*, 2025）                     | `mindcraft-bots/mindcraft`      | **多智能体具身协作**：烹饪、合成、蓝图建造（单/多 Bot 均可）                       | **极高**：Mindcraft 本身就是 Node.js + Mineflayer + **47 个参数化工具**，与 `steveX` 的 79 命令、现有 `craft/query` 及“采集-建造”契约天然同构 | MC 推荐 **1.21.1**（支持至 1.21.6，与你的 1.21.11 最接近）；只需把任务 JSON（`initial_inventory`、`target`、`timeout`）转成 `POST .../planner/message` 请求即可 | Mindcraft 官方基线（GPT-4o / Claude / DeepSeek 等多模型对比）                                  |
| **2** | **MultiAgentBench (MARBLE)**<br>（ACL 2025 Main）           | `ulab-uiuc/MARBLE`              | **多智能体建筑建造**：`minecraft_main.jsonl` 共 **100 个标准化建筑任务**    | **极高**：纯文本状态与工具调用（原框架封装 11 个建造工具），Offline 服务端，多 Bot 分工直接复用 `steveX` 多 Agent 管理                                | 默认搭配 MC **1.19.2** 离线端（`localhost:25565`，可改端口）；用 `steveX` 的建造/查询命令替换其 11 个工具，按其里程碑 KPI 脚本算分                                       | **ACL 2025 主会基线**：含 **DeepSeek-R1**、GPT-4o 及不同协作拓扑的公开分数                            |
| **3** | **VillagerBench**<br>（*VillagerAgent*, ACL 2024 Findings） | `cnsdqd-dyb/VillagerAgent`      | **复杂依赖协同**：建造、烹饪、密室逃脱（含空间/因果/时序依赖）                        | **极高**：纯文本环境状态 + 多 Bot 协调，无需视觉；几乎是 Mineflayer 多智能体领域的“必测基准”                                                   | 需启一个 **MC 1.19.2** 离线端加载其任务场景；把你的 `steveX` 多 Bot 控制接入其评估器（Completion / Efficiency / Balance）                                      | **VillagerAgent**、AgentVerse、**CausalMACE (EMNLP 2025)**、Gated Coordination (2026) |
| **4** | **MineCEraft**<br>（ACL Anthology 2026）                    | `SewoongLee/mineCEraft`         | **单智能体建筑工程**：**723 条**专家手写自然语言建造指令（17 类，另有 25 题 `Lite` 版） | **极高**：纯文本输入、零 VLM 依赖；直接考察 `steveX` 的建造动作与 6 个创造命令在结构准确性与物理稳定性上的表现                                            | 无需手动裁判：跑完指令后，直接运行仓库的规则与物理计算脚本，自动评测方块准确率、工程安全性（Safety）与规划质量                                                                        | 2026 ACL 最新基线：Claude-4.5-Sonnet、GPT-5-mini、Gemini-3-Pro、Llama-4                    |
| **5** | **PillagerBench**<br>（IEEE CoG 2025）                      | `aialt/PillagerBench`           | **实时团队对抗**：*Mushroom War*（抢占破坏）与 *Dash & Dine*（种植交付竞赛）    | **极高**：JSON/文本观察 + 仓库原生内置 **DeepSeek API** 支持；非常考验 `steveX` 的并发调度与 HTTP 调用/时长预算控制                             | 官方提供 Docker 环境与确定的**规则对手（Rule-based Opponents）**，可让 `steveX` 小队直接与论文同款对手打比赛，计算 Points、Sabotage 与胜率                                | **CoG 2025 基线**：LLM 团队 vs RL 基线（含 Token 消耗对比）                                      |
| **6** | **MC-EvoBench**<br>（arXiv 2026.10 / ICLR 2027 投稿）         | `xzw-ustc/mc-bench-open-source` | **生存/合成能力链与经验迁移**：**80 个任务、19 条能力链**（木/石工具链等）             | **高**：自带 **Mineflayer bridge runner**（重置背包与位置 → 执行 → 校验目标物/方块），与你现有的 `task-crafting` 验收脚本高度重合                 | 把 `steveX` 封装为一个受测执行器接入其 bridge，即可直接把本地验收升级为标准的 **TSR / WGP / VMP** 指标（若 `steveX` 后续加入记忆/技能沉淀，还能直接测跨任务迁移）                         | 论文对比了 Controller-backed 与 Planner-backed 两大家族基线                                    |
| **7** | **Odyssey Benchmark**<br>（IJCAI 2025）                     | `zju-vipa/Odyssey`              | **开放世界单智能体通用能力**：长程规划、动态即时规划、自主探索                         | **高**：纯 Mineflayer + 文本状态。注意 Odyssey 原生用“生成式 JS 组合技能”，而 `steveX` 用“79 个固定命令”，跑同一个任务集正好构成极佳的**控制架构对比**         | 需启 **MC 1.19** 离线服务端；将 Odyssey 三类任务的初始条件与完成判定接入 `src/benchmarks/`，直接比对各场景成功率                                                      | **Odyssey (IJCAI 2025)**、**Voyager** 及多款开源 LLM 基线                                  |
| **8** | **EviCraft**<br>（arXiv 2026.11）                           | `AllenReder/EviCraft`           | **受限感知下的生存与探索审计**：Survival 与 Discovery 任务                 | **高**：Mineflayer 纯状态任务，专门对比“标准 `findBlock` 全加载区块查询（L）”与“仅视线/动作证据（G）”的差距                                       | `steveX` 拥有 **15 个查询命令**，跑 EviCraft 一方面可与 Voyager/Tool 基线比生存探索分，另一方面能定量证明 `steveX` 的查询接口在多大程度上遵循了真实感知边界                           | EviCraft 复现的 **Voyager**、Tool-based 与 Perception-grounded 基线                       |

---

### 为什么另外几个热门 Benchmark 没进前 8？

为了避免你在调研中走弯路，这里简要说明被排除的原因：
- **MineAnyBuild**（NeurIPS 2025 D&B，开源）：虽然底层用了 Mineflayer 1.20.4，但核心评测对象是 **MLLM 多模态大模型**（包含约 2,000 道图片 VQA 和视觉刺激建图）。如果 `steveX` 一直保持 DeepSeek 纯文本链路，无法测全套；*(备选方案：若你后续接入 VLM，或者只取它无需图片的“文本指令生成蓝图”子集，可排在第 9 位。)*
- **TeamCraft** / **MineLand**：强依赖 **RGB 图像流**或特定生理需求 Mod/插件，和 `steveX` 轻量级纯协议+命令接口的路线不匹配。
- **TickingCollabBench** / **MirrorCraft** / **MineNPC-Task**：设计理念都非常契合（尤其是 `TickingCollabBench` 已在 HuggingFace 放出 634 个 YAML 配置），但目前检索到的公开信息中，完整的可一键复现的服务端编排/评测执行仓库尚未全部公开或文档尚不完备，现阶段开箱即用的工程确定性不如前 8 个。

---

### 给 `steveX` 的分阶段落地建议（基于 `src/benchmarks/`）

建议利用你空置的 `src/benchmarks/` 目录，做一个统一的 **Adapter（评测适配器）**，直接复用 `POST /api/agents/:name/planner/message` 驱动，分三步走：

1. **第一阶段（零环境切换，最快出数）**：先接 **MineCollab**（1.21.x 兼容度最好）和 **MineCEraft-Lite**（25 题极速跑通）。这一步能在几天内同时拿到**多智能体协作**与**单智能体工程建造**两组顶会级基线对比。
2. **第二阶段（Docker 起一个 MC 1.19.2 离线镜像，收割高引对比）**：跑通 **MultiAgentBench (MARBLE)**（直接比对 DeepSeek-R1 官方分）和 **VillagerBench**（对标 CausalMACE / VillagerAgent），再加上 **PillagerBench** 补全对抗维度。
3. **第三阶段（深化单智能体技术栈验证）**：把你现有的 `craft/query/task-crafting` 验收脚本重构进 **MC-EvoBench** 与 **Odyssey / EviCraft** 的评测体系中，用“固定 79 命令层 vs 代码生成技能库（Odyssey/Voyager）”以及“15 个查询命令的感知边界（EviCraft）”讲出一个完整的系统工程故事。