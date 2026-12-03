# MineCEraft × SteveX 意图基线测试报告

- 日期：2026-12-03
- 状态：完整基线已完成
- 范围：MineCEraft Model / Planning Benchmark
- 测试模型：`deepseek-v4-flash`
- 被测模型接口：SteveX 当前配置的 LLM
- 官方 evaluator：MineCEraft `eval_from_raw.py`
- 数据快照：[mineceraft-baseline-2026-12-03](./mineceraft-baseline-2026-12-03/)

## 结论

本次测试覆盖 MineCEraft 主 benchmark 的全部 25 个文件、723 个提示词变体和
747 个任务轮次，没有缺失文件或 adapter error。

最终加权结果为：

```text
2962.4101907005156 / 3530 = 83.92%
```

其中 407/747 个轮次的所有检查项均为满分，占 54.48%。

| 一级类别 | 得分 | 满分 | 百分比 |
|---|---:|---:|---:|
| Accuracy | 2018.0 | 2494 | 80.91% |
| Safety | 679.4101907005156 | 768 | 88.46% |
| Planning | 265.0 | 268 | 98.88% |
| **合计** | **2962.4101907005156** | **3530** | **83.92%** |

| 子类别 | 得分 | 满分 | 百分比 |
|---|---:|---:|---:|
| Material | 594.0 | 686 | 86.59% |
| Shape | 1105.0 | 1439 | 76.79% |
| Size | 319.0 | 369 | 86.45% |
| Physical Plausibility | 665.0 | 747 | 89.02% |
| Structural Stability | 14.410190700515361 | 21 | 68.62% |
| Efficiency | 112.0 | 112 | 100.00% |
| Dependency | 153.0 | 156 | 98.08% |

这是一份“模型建筑意图”基线，不是 MineCEraft 原版 action-code agent 基线，也不是
真实 Minecraft 世界执行成功率基线。

## Benchmark 组成

官方主数据集位于 MineCEraft 仓库的 `mineCEraft/benchmarks`。本次固定使用：

- 仓库：<https://github.com/SewoongLee/mineCEraft>
- commit：`213fe05edb85ee88350907d516000f1e7aef9938`

| 类别 | 文件数 | 题目变体 | 轮次 |
|---|---:|---:|---:|
| Structural Elements | 7 | 322 | 322 |
| Building Types | 4 | 140 | 140 |
| Architectural Element | 4 | 69 | 69 |
| Construction Management | 4 | 75 | 99 |
| Civil Engineering | 6 | 117 | 117 |
| **合计** | **25** | **723** | **747** |

## 测试方法

SteveX 当前 Brain 每次只接受一条命令，不能满足复杂建筑的多区域、多材质和修订
需求。因此本次没有把完整的 MineCEraft 任务压缩成单条 `/fill`，而是新增了独立的
意图适配器：

```text
benchmark prompt
  -> configured LLM
  -> strict JSON BuildPlan
  -> virtual ordered block state
  -> MineCEraft eval_from_raw.py
```

适配器的关键约束：

- 所有文件均运行全部提示词变体，即 `--all-cases --all-variants`。
- 每个题目变体使用独立虚拟结构。
- 虚拟世界以 `(0, 0, 0)` 为原点，`y=0` 是地面；地下任务可使用负 `y`。
- BuildPlan 支持 `fill`、`set`、`remove`、`clear`。
- `fill` 支持 `replace`、`keep`、`hollow`、`outline`、`destroy`。
- 多轮任务保留上一轮计划和虚拟结构，通过增量操作完成修订。
- 默认温度 `0`，输出上限 `32768` tokens，解析重试 2 次。
- model 返回空 JSON、非法 JSON 或 token 截断时自动重试。
- 房屋类计划有通用完整性复核，不读取 benchmark 的 `checks`。
- `/fill` 在虚拟世界中按连续蛇形路径展开，避免展开方式造成虚假的 efficiency 损失。

适配器实现：

- [mineceraft_intent.py](../scripts/mineceraft_intent.py)
- [run_mineceraft_baseline.py](../scripts/run_mineceraft_baseline.py)
- [test_mineceraft_intent.py](../scripts/test_mineceraft_intent.py)
- [使用说明](./mineceraft-intent-testing.md)

## 逐文件结果

| 文件 | 题目 | 轮次 | 得分 | 满分 | 百分比 |
|---|---:|---:|---:|---:|---:|
| 1-se-1.1-foundations.json | 64 | 64 | 256.0 | 256 | 100.00% |
| 1-se-1.2-foundations_deep.json | 48 | 48 | 216.0 | 288 | 75.00% |
| 1-se-2-walls.json | 48 | 48 | 226.0 | 240 | 94.17% |
| 1-se-3.1-roofs_cols.json | 96 | 96 | 344.0 | 384 | 89.58% |
| 1-se-3.2-roofs_cols-one_layer-stress.json | 6 | 6 | 33.3083 | 36 | 92.52% |
| 1-se-3.2-roofs_cols-two_layer-stress.json | 6 | 6 | 31.8172 | 36 | 88.38% |
| 1-se-4-frames.json | 54 | 54 | 171.0 | 216 | 79.17% |
| 2-bt-1-basic-fine_grained.json | 21 | 21 | 157.0 | 168 | 93.45% |
| 2-bt-2-multi_rooms.json | 56 | 56 | 166.0 | 168 | 98.81% |
| 2-bt-3-multi_beds.json | 55 | 55 | 140.0 | 220 | 63.64% |
| 2-bt-4-multi-story.json | 8 | 8 | 23.0 | 24 | 95.83% |
| 3-ae-5.1-accessibility_house.json | 24 | 24 | 119.0 | 168 | 70.83% |
| 3-ae-5.2-accessibility_theater.json | 9 | 9 | 53.0 | 63 | 84.13% |
| 3-ae-6.1-creative_sym.json | 18 | 18 | 59.0 | 72 | 81.94% |
| 3-ae-6.2-creative_3ceiling.json | 18 | 18 | 64.0 | 69 | 92.75% |
| 4-cm-7-resource-optimization.json | 12 | 12 | 27.0 | 48 | 56.25% |
| 4-cm-8.1-single_turn-planning-single_story.json | 24 | 24 | 48.0 | 48 | 100.00% |
| 4-cm-8.2-single_turn-planning-two_story.json | 24 | 24 | 69.0 | 72 | 95.83% |
| 4-cm-9-multi(2)-turn-revision.json | 12 | 24 | 69.0 | 72 | 95.83% |
| 4-cm-9-multi(5)-turn-revision.json | 3 | 15 | 40.0 | 45 | 88.89% |
| 5-ce-1-basic_bridges.json | 36 | 36 | 224.0 | 252 | 88.89% |
| 5-ce-2-arched_bridges-stress.json | 9 | 9 | 25.2847 | 45 | 56.19% |
| 5-ce-2-arched_bridges.json | 36 | 36 | 244.0 | 324 | 75.31% |
| 5-ce-3.1-dome.json | 18 | 18 | 73.0 | 108 | 67.59% |
| 5-ce-3.2-dome-igloo.json | 18 | 18 | 84.0 | 108 | 77.78% |

完整数值见：

- [baseline-summary.json](./mineceraft-baseline-2026-12-03/results/baseline-summary.json)
- [baseline-summary.csv](./mineceraft-baseline-2026-12-03/results/baseline-summary.csv)

## 结果分析

### 优势

- Efficiency 为 100%，说明 `/fill` 的蛇形虚拟展开没有继续制造此前的路径惩罚。
- Dependency 为 98.08%，模型对施工材料的先后关系表达较好。
- Physical Plausibility 为 89.02%，结构大多能从地面连通。
- 多房间建筑为 98.81%，两轮修订为 95.83%，五轮修订为 88.89%，说明增量修订
  和任务上下文保留已经可用。
- 单层建筑规划为 100%，双层建筑规划为 95.83%。
- 基础地基为 100%。

### 主要短板

- Shape 仅 76.79%，是全量表中最主要的精度损失来源。
- 多床建筑仅 63.64%，并且没有一个轮次所有检查项同时满分。
- 资源优化仅 56.25%。高层 intent 计划主要表达几何，未充分反映材料约束。
- 拱桥压力测试仅 56.19%，Structural Stability 也只有 68.62%。
- 常规拱桥 75.31%，大多数轮次只能获得部分检查分。
- 无障碍住宅 70.83%，穹顶 67.59%，深层地基 75.00%。
- Frame 79.17%。复杂多层框架需要的推理 token 较多，早期 8192 输出上限曾造成
  空响应；改为 32768 后才完整返回计划。

## 运行时说明

最终汇总 JSON 中的 `elapsed_seconds=9515.1` 只代表最后一次恢复进程从第 21 个
文件运行到第 25 个文件的时间，即约 2 小时 38 分 35 秒。

从第一个 raw 文件写入到最后一次 raw 文件写入的墙钟时间约为 9 小时 37 分钟，
其中包含：

- 中途余额不足；
- 更换模型 API Key；
- 用户主动暂停；
- 修复 token 上限；
- 重跑受影响的文件。

因此这两个数字不能与“单题平均模型延迟”混用。

## 数据附件

数据目录：[mineceraft-baseline-2026-12-03](./mineceraft-baseline-2026-12-03/)

- `benchmark-inputs/`：25 个 MineCEraft benchmark JSON 输入。
- `results/baseline-summary.json`：最终跨文件汇总。
- `results/baseline-summary.csv`：逐文件汇总表。
- `results/per-file/*.summary.json`：每个文件的 evaluator 汇总。
- `results/per-file/*.checks.csv`：每个文件逐检查项结果。
- `raw/*.jsonl`：每个题目变体的提示词、模型原始响应、BuildPlan、累计坐标和检查数据。
- `manifest.json`：全部附件的 SHA-256 与字节数。
- `LICENSE-MineCEraft.txt`：上游数据使用的 MIT 许可证。

API Key 不会写入数据集。运行环境配置和本地 `runs/` 日志目录不会提交。

## 复现

前提：

- 将 MineCEraft 克隆到 SteveX 的同级目录。
- 在本地、被 git ignore 的 SteveX 环境配置中提供模型 Key。
- 使用默认 Python 环境；本次使用 `D:\MiniConda\python.exe`，不是
  `deeplearning` conda 环境。
- Evaluator 的结构稳定性评分需要 `numpy`。

运行全部 25 个文件：

```powershell
cd D:\mc\steveX
python -X utf8 scripts\run_mineceraft_baseline.py `
  --out D:\mc\steveX\runs\mineceraft-baseline-20261203-full
```

中断后使用相同 `--out` 再运行即可恢复。只有完整、题数匹配且没有
`adapter_error` 的文件才会计入有效汇总。

## 局限与后续建议

1. 本基线评估的是 JSON BuildPlan 的建筑意图，不是真实执行结果。
2. 与 MineCEraft 原版 action-code 的输入表达能力不同，不应把 83.92% 直接当作
   原版 agent 排名。
3. 当前 adapter 将高层的 `fill` 展开成逐方块坐标，efficiency 衡量的是虚拟展开
   顺序，不是服务器执行效率。
4. 应继续加强 Shape 约束，特别是房间、床、拱面、穹顶、无障碍开口和结构连接。
5. 资源优化应增加显式的材料预算、复用和数量约束，而不只是几何形状。
6. 后续应单独增加 Agent Execution Benchmark，记录真实服务器确认、方块变化、
   权限、失败恢复和最终世界快照。

---

# 附录：EviCraft 与 SteveX 的结构性阻塞

以下内容合并自 `D:\mc\EviCraft-SteveX-结构阻塞分析.md`，用于区分本次
MineCEraft 意图基线与 EviCraft 原生 Harness 接入问题。

## 结论

当前 SteveX 不能作为 EviCraft 的现成 Harness 直接运行 EviCraft 实验。

这里的“不能”不是指缺少一个配置项，也不是 Windows 或摄像头单独造成的，而是两个系统对以下关键资源拥有互不兼容的所有权和控制协议：

- Minecraft Bot 的生命周期；
- Agent 与 Minecraft 之间的动作接口；
- 世界观测与知识边界；
- 游戏时间推进；
- 实验终止；
- 评分数据来源。

因此，至少需要新增一个 EviCraft Harness 适配进程。仅修改 benchmark JSON、启动参数或任务提示词，无法完成接入。

## 1. Bot 所有权冲突

EviCraft Runner 在运行实验前创建受控 Bot，然后启动 Harness。Harness 只能控制这个已经存在的 Bot，不能自行创建另一个 Bot。

SteveX 当前是完整 Agent 运行时，会自行建立 Mineflayer 连接并创建自己的 Bot。

如果直接启动 SteveX：

```text
EviCraft Runner
  └─ 创建 Bot A

SteveX
  └─ 再创建 Bot B
```

最终 SteveX 操作的是 Bot B，而 EviCraft Runtime、观测采样和评分记录针对的是 Bot A。两者不是同一个实体，实验事实无法对应。

这是结构冲突，不是可以通过修改账号、端口或服务器地址绕过的配置问题。

## 2. Harness 进程契约缺失

EviCraft 通过独立进程契约启动 Agent。Harness 必须：

1. 从 `EVICRAFT_TASK_FILE` 读取任务；
2. 连接 `EVICRAFT_RUNTIME_URL`；
3. 使用 `EVICRAFT_RUNTIME_BEARER_TOKEN` 鉴权；
4. 控制 Runner 已创建的 Bot；
5. 接收终止信号并完成清理。

SteveX 当前入口是自身的完整应用入口，没有实现这套环境变量、任务文件和 Runtime JSON-RPC 契约。

EviCraft 启动的是 Harness 子进程，SteveX 启动的是自己的 Agent 应用。两者入口语义不同。

参考：[EviCraft Harness interface](https://github.com/AllenReder/EviCraft/blob/main/docs/harness-interface.md)

## 3. 动作协议不兼容

EviCraft 的动作接口是：

```text
Runtime JSON-RPC
  -> tool.list
  -> tool.call
  -> EviCraft Runtime 执行
```

SteveX 的动作接口是：

```text
Brain 输出一条命令
  -> SteveX Command Runtime
  -> Mineflayer 执行
```

两者虽然都能表达 `goto`、挖掘、采集、合成和放置，但参数结构、结果字段、失败分类、取消方式和动作生命周期都不同。

例如：

- EviCraft 使用 `failure_type` 表示失败原因；
- SteveX 使用 `errorCode`、`confirmed`、`changes` 和 `evidence`；
- EviCraft 的 Bot 动作由 Runtime 持有；
- SteveX 的动作由 Mineflayer 和自身 Action Executor 持有。

没有动作桥接器时，SteveX 生成的命令不会被 EviCraft Runtime 执行。

## 4. 观测和知识边界不同

EviCraft 的 G 条件要求 Agent 只能使用 Bot 已经观察到的知识。该条件由 Runtime 的知识存储强制执行。

SteveX 的查询命令直接读取 Mineflayer 已加载区块，例如 `findblock`、`nearby` 和部分玩家状态查询。

如果让 SteveX 直接连接服务器：

- 它可能看到 EviCraft G 条件不允许看到的已加载区块；
- 它的观测不会进入 EviCraft 的知识存储；
- EviCraft 的 G/L 条件无法被正确执行和记录。

因此，SteveX 的查询层不能直接替代 EviCraft 的：

```text
observation.observe
knowledge.query
find_known_blocks
```

参考：[EviCraft Runtime 观测与知识接口](https://github.com/AllenReder/EviCraft/blob/main/docs/harness-interface.md)

## 5. 游戏时间模型冲突

EviCraft 默认启用 `pauseWhenIdle`：

- 模型思考时世界暂停；
- 只有执行工具或调用 `wait` 时游戏时间才推进；
- tick budget 由 Runtime 控制。

SteveX 的 Brain 使用真实时间定时器，并通过 Mineflayer 动作推进自己的世界。

如果 SteveX 不接入 EviCraft Runtime：

- 它无法消耗 EviCraft 的 tick budget；
- 可能一直思考但世界不推进；
- 无法正确产生阶段性 observation；
- 无法在 EviCraft 的预算 tick 上终止实验。

这不是调整 `intervalMs` 能解决的问题，而是两个时间权威不能同时存在。

## 6. 视觉输入链路不连通

EviCraft 摄像头是一个独立的无界面 Minecraft 客户端，通过：

```text
observation.capture_view
```

向 Agent 返回第一人称 PNG 画面。

当前 SteveX 的模型请求只发送文本消息。其现有 Fabric 视觉采集链路也不是 EviCraft 摄像头，不能自动替代：

```text
EviCraft camera
  -> capture_view
  -> PNG
  -> multimodal model request
```

因此，即使 EviCraft 成功启动摄像头，SteveX 当前的 Brain 也不会把该图片用于决策。

这项会阻塞依赖视觉输入的实验；纯文本/工具实验可以不启用摄像头。

## 7. 评分证据来源不匹配

EviCraft 评分读取 Runtime 记录的：

```text
task/observations.jsonl.gz
```

其中包含受控 Bot 的位置、背包、成就、传送门和死亡状态等证据。

SteveX 自己的运行日志、命令历史和任务统计不是 EviCraft 的评分输入。

如果 SteveX 没有通过 EviCraft Runtime 操作 Bot，那么：

- EviCraft 看不到 SteveX 的实际动作；
- 没有有效的 observation 变化；
- 官方 scorer 不能得到有意义的结果；
- 即使手工解析 SteveX 日志，也会破坏实验事实链。

## 8. Agent 循环与实验规模不匹配

SteveX 当前 Brain 每轮只输出一条命令，并保留有限的近期命令历史。

EviCraft 的正式任务可能是：

- Survival：72,000 ticks；
- Item Discovery：144,000 ticks；
- 多个世界和重复实验；
- 长时间探索、死亡恢复和跨维度目标。

这不构成绝对不可运行的接口错误，但会导致：

- 决策轮次和模型调用量过高；
- 长程计划容易丢失；
- 历史窗口不足以维持目标；
- 实验耗时和 API 成本不可控；
- 结果主要反映 SteveX 的循环设计，而非统一 Harness 下的模型能力。

## 9. Minecraft 与运行栈版本不同

EviCraft Runtime 基于 Minecraft 1.21.1、NeoForge 和受控假玩家实现。

SteveX 当前主要面向 Minecraft 1.21.11 和 Mineflayer。

如果直接连接：

- 方块、物品和协议版本需要额外对齐；
- Mineflayer 行为不进入 EviCraft Runtime；
- EviCraft 的控制器权限和 Bot 生命周期仍然无法复用。

如果通过 EviCraft Runtime 工具桥接，则可以避免直接协议兼容，但这本身就是新增适配层，不再是“SteveX 原样测试”。

## 10. 为什么“改 benchmark 配置”不够

EviCraft 的配置可以修改：

- 世界快照；
- G/L 条件；
- tick budget；
- 摄像头；
- Harness 命令。

但这些配置只决定“启动哪个 Harness”。它们不能自动把 SteveX 的内部 Agent 循环转换成 EviCraft Runtime 协议。

因此，只改 benchmark JSON 只能把问题从“没有指定 Harness”变成“指定的 Harness 无法连接或控制 Bot”。

## 非结构性因素

以下问题会阻碍实验，但不是根本原因，不能单独解释接入失败：

- Windows 不是 EviCraft 官方支持平台；
- 摄像头依赖 Xvfb；
- 当前缺少 Java 21；
- 当前缺少 Linux Node 环境。

这些问题可以修复或绕过。真正的结构性阻塞是 Bot 所有权、动作协议、观测权威、时间权威和评分证据链无法同时归属两个运行时。
