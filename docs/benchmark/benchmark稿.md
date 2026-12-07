# Minecraft Benchmark 适配进度与 Baseline

更新：2026-12-07。范围：[仓库内 8 项评测](../../benchmarks/README.md)。分数来自历史版本和各自协议，不代表当前 main 的重跑结果。“可公平对比”指同协议重跑后可比，不等于已取得对照结果。

| Benchmark | 适配进度与已跑结果 | 哪个 baseline 能公平对比 |
| --- | --- | --- |
| MineCollab | **有两臂实机入口**。MC 1.21.1；同 5 个双 Agent 合成任务，SteveX P3 **3/5**，Mindcraft P2 **5/5**。这是接入验收，旧 Mindcraft 多人记录存在开场对话未送达问题。[接入记录](MineCollab接入方案.md) · [运行指南](MineCollab使用流程.md) | 固定补丁版 Mindcraft，重新跑同任务、同模型、同预算、同裁判，并核对开场信息实际送达。可以比较整套系统；工具和通信机制不同，不能把差异单独归因于 planner。 |
| PillagerBench | **有运行器与规则对手接入**。MC 1.19.4；#6 两名 DeepSeek 红队复用赛前战术，对被动蓝队，120 秒、原裁判 **83:0**。这是本地采集局，脚本与原始轨迹不在 Git；另有单 Agent、300 秒交餐调试，不能混算。[接入](PillagerBench接入方案.md) · [交餐复跑](PillagerBench作物采集复跑.md) | 优先固定同一个原版脚本对手、地图、红蓝角色、计时和裁判，比较不同策略。赛前调用单独记账，辅助投递权限一致。83:0 不能对比论文 TactiCrafter / CoT 胜率。 |
| MARBLE Minecraft | **有冻结结果和复算脚本，无仓内实机运行器**。MC 1.19.2，三 Bot，100/100 有效终态；平均方块命中 **15.71%**、视图命中 **23.07%**，2 题满分。[冻结报告](MARBLE与MC-EvoBench冻结评测-2026-12-04.md) | 原生 MARBLE Engine 要在同题、同裁判和相同输出指标上重跑；公开协作总分不是几何命中率。若比较 planner，必须匹配蓝图可见性、建造脚本权限和动作预算。 |
| VillagerBench | **有运行适配器与两种裁判记录**。Paper 1.19.2，官方建造裁判 idx 0–3、720 秒：平均方块 **0.292**、视图 **0.338**。自建 referee 的 24 题：**4/24** 整题成功，方块准确率 **12.0%**；历史预算和当前入口不一致。另有熔炼与逃脱冒烟。[报告](VillagerBench评测报告.md) · [入口](../../benchmarks/villagerbench/README.md) | VillagerAgent 用相同任务 ID、初态、人数、预算和官方裁判重跑。不要把 24 题 referee 批次与官方四题合并，也不能直接与论文整套协作指标比较。 |
| Odyssey | **有资源子集适配**。用 1.19.2 专服和上游存档，自建 RCON 场景及库存判定；固定预算四次 **2/4**，另有一个预算不同的成功先导，混合描述 **3/5**。[报告](Odyssey评测报告.md) · [入口](../../benchmarks/odyssey/README.md) | 让 Odyssey / Voyager 在相同自建场景、资源初态与 RCON 判定下重跑，可比较系统表现。现有试次没有运行官方任务判定器，不对照原论文分数。 |
| MC-EvoBench | **有冻结结果和复算脚本，无仓内实机运行器**。MineRL / MC 1.16.5，官方 external 接口，画面与键鼠，关闭分阶段 profile；正式 **0/12**，校准/探针 **3/7**，正式实际到达 28 阶段、通过 16。[冻结报告](MARBLE与MC-EvoBench冻结评测-2026-12-04.md) | 论文 Controller-backed / Planner-backed 仅作参考，除非对齐版本、初态、profile、观测、动作预算和计分。SteveX 1.21.11 无 RGB 木镐短链是衍生任务，不继承官方分数；可在同接口下做 JEPA 开/关与 MiniCPM 对照。 |
| MineCEraft | **有离线意图基线、脚本和快照**。DeepSeek V4 Flash，723 题、747 轮、3530 项检查，加权 **83.92%**；评估生成建造计划，不是 Minecraft 实机建造。[报告](../mineceraft-stevex-intent-baseline-2026-12-03.md) · [快照](../../benchmarks/mineceraft/README.md) | 其他模型或提示词在同输入、同多轮协议、同计划解析器和同评估器下复跑。未核对论文各模型表是否同一口径，不直接排名；不与 MARBLE 几何命中率比较。 |
| EviCraft | **有接口差距分析，未接入、无本地跑分**。现有 Mineflayer Agent 不能直接接管 EviCraft Runtime 的受控 Bot，也没有对齐它的知识存储与 tick budget。[差距分析](../mineceraft-stevex-intent-baseline-2026-12-03.md#附录evicraft-与-stevex-的结构性阻塞) | 先接通受控 Bot、动作桥、知识门控与原裁判，再在同条件比较 Tool / Voyager 等基线。不能用 SteveX 当前的区块查询充当受限感知条件。 |

## 12 月 6 日补充：两套 DeepSeek 双臂阶段评测

来源为组内 ZIP（SHA-256：`ddce3589366dc1c4693cb025aa15c31704ffb1229f27c7d2629f25f08c961239`）。按任务或配置、重复和臂，取首次有有效终态的尝试；PillagerBench 的每个计入局另以逐局 trial 的中立记分板终值与 match 记录交叉核对，不是重新运行裁判。两套均用 `deepseek-v4.1-flash`，不属于 [Unified JEPA v1](https://github.com/swallow-cell/steveX/releases/tag/jepa-unified-v1) 的实验。

- [MineCollab 逐臂结果](../../benchmarks/minecollab/data/paired-2026-12-06.csv)：213 条 trial 记录，计入 194 条。A = Mindcraft，B = SteveX；MC 1.21.1；归档最终代码指纹 benchmark `ed73cf72d3130665`、SteveX `e9c975dbe9ae585e`，不视为 Git 提交。
- [PillagerBench 逐局结果](../../benchmarks/pillagerbench/data/paired-2026-12-06.csv)：29 个 match 记录，计入 20 场共 100 局。A = TactiCrafter，B = SteveX；MC 1.19.4；SteveX 提交 `2808fe6b`。CSV 保留未除以 10 的原始分，复算分差时先按 `score_divisor` 换算。
- [未计入的记录](paired-2026-12-06-excluded.csv)：含中止、基础设施异常、无终态或未被首次有效规则选中的档案条目。未计入不等于判零分。

- **MineCollab**：352 题中有 **97 个配对任务**，Mindcraft **47/97**，SteveX **20/97**；两臂都成功 12，只有 Mindcraft 成功 35，只有 SteveX 成功 8，都失败 42。合成 23/40 vs 16/40，烹饪 19/42 vs 3/42，Hell's Kitchen 5/10 vs 1/10；建造 5 题两臂均未整题完成，平均蓝图完成度 40.7% vs 0.1%。这是历史整套系统对比：并行工位、共享 API 配额，汇总中限流次数为 A 15、B 1749，且 manifest 记录了代码哈希变更。不能把差距单独归因于规划器。
- **PillagerBench**：**10 个配对配置**，每配置仅首个有效重复，每臂 50 有效局（每场 5 局，每局 120 秒）。TactiCrafter vs SteveX：平均分差 **4.99 vs -13.79**，平均配对差（SteveX 减 TactiCrafter）**-18.79**。SteveX 的 Dash & Dine 得分为 0，D&D 分数已除以 10。两臂同对手、种子及赛内计时，但 TactiCrafter 有赛外思考和跨局更新；这不是等总推理预算对照。另一次带赛前战术的 83:0 采集局不并入。
- **JEPA release**：发布页标明源码 `c11e5940df11217af651aa9d4edd27b899594687`，为 MC 1.21.11 合成与橡木资源链提供离线预测与候选选择。现有 ZIP 没有给出该 release 在 MineCollab 或 PillagerBench 上的成绩；不要把这两个 DeepSeek 批次登记成 JEPA 验收。

## 下一步优先级

1. **先补 MineCollab 同题双臂对照。** 用同一批小样本确认目标和开场消息送达、日志可审计，再决定是否扩大；旧 **3/5 vs 5/5** 不作正式结论。
2. **PillagerBench 单独整理对抗与采集两条协议。** #6 冻结为教师轨迹；若测活跃对手，先验证脚本正常运行，再开始计分。
3. **JEPA / MiniCPM 单独做模型实验。** 固定环境、目标编码协议、观测、候选来源、执行器、终止条件和预算；若只想验证预测模块的作用，用同一提议器、同一候选集做 JEPA 开/关。DeepSeek 负责采集不等于它已是同输入 baseline。

每批记录任务 ID、环境/代码版本、地图/种子、模型、观测和动作权限、队友/对手、预算、裁判、终态及证据位置。无裁判终态的基础设施异常单列，不算零分。
