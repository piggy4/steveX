# #3 VillagerBench 评测报告

## 基本信息

| 项 | 值 |
|---|---|
| 目标版本 | Minecraft **1.19.2**（VillagerBench 目标版本） |
| 测试日期 | 2026-12-03 |
| 测试对象 | steveX（Mineflayer 执行层 + HTTP planner） |
| 约束 | 未修改 steveX 逻辑；仅改本地配置（`version` / `port`），适配脚本在仓库外 |
| 判定 | 官方 `build_judger.py`（Paper 1.19.2，`spam-limits` 关闭，judge bot 有 OP）；另有自建 referee 作为对照 |

## 1. 覆盖范围

| 任务族 | 总量 | 已测 | 判定 |
|---|---:|---:|---|
| 建造（Construction） | 100 | **4 题官方 judge**（idx 0–3，720 s 预算）+ 24 题 referee（`task_0..task_23`） | 官方 `build_judger` / 自建 referee |
| 农耕/烹饪（Farm-to-Table） | 100 | 3（熔炼链路冒烟） | referee |
| 逃脱（Escape Room） | 36 | 3（自建 3×3 房间） | referee |
| **合计** | **236** | 官方 4 题 + referee 33 次 | — |

## 2. 环境与接入

- 服务端：Paper **1.19.2**（`paper-1.19.2-307.jar`），超平坦，`online-mode=false`；`config/paper-global.yml` 中 `spam-limits.enabled: false`；测试端口与 RCON 端口由本地环境决定；
- judge bot：`build_judge`，写入 `ops.json`（离线 UUID `07de2619-159c-3b4d-b70a-1fa9857f342d`，permission level 4）；
- agent：`steveX-1` 行动；`referee` 独立判定（对照用）；
- 配置改动：`configs/environments/app.json` 的 `minecraft.version=1.19.2`、`port=<test-port>`（本地，不提交）。

> 原版 1.19.2 服务端会因官方 judge 批量 `/setblock` 将其判为 spam 踢出（`Kicked for spamming`）；Paper + 关闭 spam-limits 后正常。

### 命令兼容性

| 命令 | 结果 | 备注 |
|---|---|---|
| `pos` / `gamemode` / `inventory` / `inventory slots` | ✅ | 正常 |
| `setinventory <数字槽位>` | ❌ `INVALID_SLOT_REFERENCE` | 必须用 typed ref |
| `setinventory inventory:N <item> <n>` | ✅ | 1.19.2 可用 |
| `craft` / `recipes` | ✅ | 未备料时返回 `RECIPE_QUERY_REQUIRED`（设计如此） |
| `equip` / `drop` / `moveslot` / `transfer` | ✅ | — |
| `look block`（空气） | ❌ `TARGET_IS_AIR` | 正确拦截 |
| `look block`（实体方块） | ✅ | — |
| `right click`（放置） | ✅ | 返回放置坐标与前后状态 |
| `window` / `slotclick` / `furnace` | ✅ | 开窗、加料、加燃料、取产物均可 |
| `findblock` | ✅ | — |

## 3. 结果

### 3.1 官方 judge（720 s 预算，idx 0–3）

judge 负责铺场景、发材料，按 `anchor_pos + 相对坐标` 判定，写入 VillagerAgent 的 `data/score.json`；适配器取最后一次新增采样。已提交的是每题最终评分快照，非完整采样日志。复跑见 [入口说明](../../benchmarks/villagerbench/README.md)。

| idx | 方块数 | 墙钟 | 结束状态 | 调用 | tokens | block_hit_rate | view_hit_rate |
|---|---:|---:|---|---:|---:|---:|---:|
| 0 | 3 | 211 s | blocked | 26 | 133,380 | **0.667** | **0.533** |
| 1 | 4 | 365 s | blocked | 51 | 331,159 | **0.000** | **0.267** |
| 2 | 5 | 160 s | blocked | 12 | 41,036 | **0.000** | **0.000** |
| 3 | 6 | 311 s | blocked | 48 | 311,561 | **0.500** | **0.550** |

**均值：block_hit_rate 0.292、view_hit_rate 0.338**；总 tokens 817,136。

### 3.2 短预算对照（150 s，idx 0–3）

| idx | block_hit_rate | view_hit_rate |
|---|---:|---:|
| 0 | 0.333 | 0.267 |
| 1 | 0.000 | 0.000 |
| 2 | 0.000 | 0.260 |
| 3 | 0.333 | 0.340 |

**均值：block 0.167、view 0.217**（较 720 s 预算低约 43% / 36%）。

### 3.3 三类任务冒烟（referee，各 3 次）

| 任务 | 成功 | 调用 | 墙钟 | tokens |
|---|---:|---:|---:|---:|
| 逃脱（3×3 房间） | **3/3** | 24 | 48–58 s | 109k–145k |
| 熔炼（beef → cooked_beef） | **2/3** | 32 | 72–187 s | 174k–230k |
| 构建（3 格，含火把） | **0/3** | 24–32 | 137–199 s | 102k–205k |

### 3.4 建造族 referee 批量（24 题）

历史报告记载预算为 150 秒；逐题原始记录无预算字段，当前复跑入口配置为 180 秒／20 次调用，不能当成同配置复现。

| 指标 | 值 |
|---|---|
| 任务数 | 24（`task_0..task_23`，顺序抽样） |
| **整任务成功** | **4 / 24 = 16.7%** |
| **方块级准确率** | **12.0%** |
| 总 tokens | 1,664,816（平均 69,367/题） |
| 平均墙钟 | 113 s |
| 结束状态 | `blocked` 13、`budget_exhausted` 11 |

成功任务：`task_17`（2/2）、`task_21`（1/1）、`task_22`（3/3）、`task_23`（3/3）。

规模效应：

| 规模 | 任务数 | 表现 |
|---|---:|---|
| 1–3 格 | 8 | 4 个成功（约 50%），`task_1` 差 1 格 |
| 4–6 格 | 9 | 最高 1/6，多数 0 |
| 7–12 格 | 7 | 最高 1/7，多数 0 |

## 4. 发现

1. **长预算组得分更高**：idx0 从 0.333 到 0.667，idx3 从 0.333 到 0.500；但只有四题，长预算组仍在约 160–365 秒以 `blocked` 结束。不能据此单独归因于预算或策略。
2. **规模效应**：1–3 格任务可部分完成，≥4 格多数为 0。
3. **放置细节失败**：火把瞄侧面放成 `wall_torch`；`dig` 站在目标方块上返回 `TARGET_NOT_DIGGABLE`。
4. **坐标处理不稳**：`task_1` 把 `z=-1` 放成 `z=+1`。
5. **完成判定缺失**：达成后持续 `say` / `inventory` / `findblock` 复查，30–70% 调用属于浪费。

## 5. 口径与限制

- 官方 judge 仅 **4 题**样本，且每题只跑 1 次，未做重复与置信区间；
- 官方 judge 的采样间隔 20 s，取最后一次采样值；
- referee 的 24 题批量与官方分数**不可混算**（判定器、预算、场景均不同）；
- 朝向（`facing`）在 referee 中未判定，仅比对方块名；
- 24 题为编号前 24 个，非随机抽样。

## 6. 下一步

1. 官方 judge 扩到 10–20 题，每题 3 次重复，报告均值与区间；
2. 修掉偶发的 judge 空闲问题（连上后不执行场景布置，疑似残留 bridge 进程）；
3. 把"放置面/变体"加入判定（已有 `wall_torch` 反例）；
4. 官方 judge 与 referee 双轨结果分开报告，不混合。

## 附录：文件

| 文件 | 说明 |
|---|---|
| `benchmarks/villagerbench/data/official_scores.json` | 官方 judge 两种预算的逐题结果 |
| `benchmarks/villagerbench/data/build_batch_24.jsonl` | referee 批量 24 题逐题结果 |
| `benchmarks/villagerbench/data/runs_batch.json` | referee 批量汇总 |
| `benchmarks/villagerbench/data/runs.json` | 三类任务（各 3 次）数据 |
| `benchmarks/villagerbench/adapters/rcon.cjs` | RCON 客户端（场景重置/查询） |
| `benchmarks/villagerbench/adapters/referee.cjs`、`referee2.cjs` | 独立判定 bot（读方块） |
| `benchmarks/villagerbench/adapters/build_room.cjs` | 用 RCON 搭 3×3 房间 |
| `benchmarks/villagerbench/adapters/escape_runs.cjs` | 逃脱任务批跑 |
| `benchmarks/villagerbench/adapters/build_runs2.cjs` | 构建任务批跑（含 referee 读方块） |
| `benchmarks/villagerbench/adapters/build_smelt_runs.cjs` | 构建/熔炼批跑 |
| `benchmarks/villagerbench/adapters/villager_batch2.cjs` | 蓝图批跑（区间展开 + 逐格判定） |
