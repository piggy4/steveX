# MARBLE 与 MC-EvoBench 冻结评测（2026-12-04）

这是 SteveX `cdd35da8dc4f58e230fbf81837b6602f2df1450e` 与 `deepseek-flash` 的单次实机基线，不是当前 `main` 的成绩。本次只归档结果，不引入运行器、游戏依赖或 CI 作业。

| 评测 | 有效终态 | 本批结果 | 模型请求 |
| --- | ---: | --- | ---: |
| MARBLE Minecraft | 100/100 题 | 平均方块命中 **15.71%**，平均视图命中 **23.07%**；2 题满分（#6、#10），74 题部分命中，24 题零命中 | 6,020 |
| MC-EvoBench 正式计分 | 12/12 条 | **0/12** 整链通过；实际到达的 28 个阶段中通过 16 个，7 条止于首阶段 | 863 |
| MC-EvoBench 校准与探针 | 7/7 条 | **3/7** 整链通过：`collect_log_smoke`、`wooden_tools_smoke`、`wood_crafting_basics` | 716 |

## 口径与发现

- **MARBLE**：[固定上游版本](https://github.com/ulab-uiuc/MARBLE/tree/eae9f15e5b9f1e808f8ff61800b129d5538c1b47) 的 100 道公开题，在 Java 1.19.2 专服由三个 SteveX 生存 Bot 协调执行，每个 Bot 每轮最多执行一条规划指令，共最多 20 轮。沿用上游几何裁判，命中率按题等权平均；没有运行原生 `Engine` 或计算论文协作总分。
- **MC-EvoBench**：[固定上游版本](https://github.com/xzw-ustc/mc-bench-open-source/tree/913d2ada914546ef97961f8004b7b5ab1cacbd8f) 的 19 条公开链，在 MineRL / Minecraft 1.16.5 使用官方 `external` policy 接口和裁判；策略以画面、可见背包、基础生存状态、公开目标和动作反馈驱动普通键鼠，不读取裁判快照。冻结批次设 `per_stage_profiles: false`，首个失败阶段停止。未到达阶段不记作已运行，校准不混入正式成绩。默认 CLI 的分阶段 profile 是独立口径。
- **零命中不等于没放置。** 24 道零命中题中，18 道至少有一次服务端确认的放置，6 道尝试但未获确认。#63 曾命中 4/39，随后队友显式挖掉四个正确方块；#86 确认放置的四格均不在蓝图；#33 的四根原木位置和物品正确，但落成 y 轴而非所需 z 轴。确认放置和满足蓝图是两件事。
- **Evo 的不同首败要分开看。** `cross_domain_safe_night` 和 `full_mixed_progression` 在单世界森林初态未找到煤，无模型对照在默认固定煤矿初态第 0 步就满足找煤判定，不能用前者推断默认协议下的成绩。`smelting_transformations` 通过前五段后在采圆石的 700 步上限失败，174 个执行决策中 166 个只推进两步；199 次请求均返回 HTTP 200，但没有采到圆石。
- **运行时例外仅一条校准链。** `night_combat_probe` 原尝试因 MineRL 日志管道阻塞退出，没有裁判终态，不计零分。修补日志线程启动顺序并让传输异常向上抛出后，只补跑这条链；原种子、profile、策略、预算和裁判不变。有效补跑通过 1,800 步存活阶段，击杀僵尸用完 1,200 步而未完成。补丁前后哈希留在本地证据包的对照归档。

## 离线核对

[MARBLE 逐题数据](../../benchmarks/marble/frozen-2026-12-04.json)和 [MC-EvoBench 逐链数据](../../benchmarks/mc-evobench/frozen-2026-12-04.json)记录有效终态、Evo 实际到达阶段与步数及请求计数。从仓库根执行，使用 Node 内置模块，无需安装依赖、启动游戏或调用模型：

```sh
node benchmarks/verify-frozen-results.cjs
```

该命令检查覆盖、终态结构并重算上表；它不替代原始裁判重放。归档时另从原始裁判和日志重算 100 题与 19 条链，并核对 ZIP 内 587 个索引文件的 SHA-256。原始 ZIP 保留在本地，不随公开 PR 发布：`stevex-external-full-2026-12-04T02-17-09-535Z.zip`，SHA-256 `30a108b1a8d36903b580e4da45bfac88d45e389b5d1d587abf458c4ce5502a7e`。公开数据不含请求正文、截图、世界、配置或凭据。
