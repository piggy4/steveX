# VillagerBench harness

外部适配脚本，用于在本地 1.19.2 服务端上复现 VillagerBench 判定。

## 依赖

- Node.js（与仓库一致）+ `mineflayer@4.39`（复用仓库依赖即可）
- Python 3 + VillagerAgent 仓库（`VILLAGER_DIR` 指向它）
- Paper/Bukkit 1.19.2 服务端（官方 judge 需要 OP 与关闭 `spam-limits`；原版服务端会因批量 `/setblock` 将 judge 判为 spam 踢出）

## 运行参数

| 变量 | 说明 |
|---|---|
| `MC_HOST` / `MC_PORT` | 游戏服务端地址 |
| `RCON_PORT` / `RCON_PASSWORD` | RCON（场景重置） |
| `PANEL_URL` | steveX 面板地址（默认 `http://127.0.0.1:8090`） |
| `VILLAGER_DIR` | VillagerAgent 仓库路径 |
| `VILLAGER_DATA` | `blueprint_description_all.json` 路径 |
| `PAPER_LOG` | Paper 服务端日志路径（官方 judge 就绪判定） |
| `PYTHON` | Python 解释器（默认 `python`） |
| `OUT` | 批跑输出 jsonl |

默认面板地址是本机；请显式配置游戏和 RCON 端口。使用隔离存档、已连接且配置模型的 `steveX-1`，并为每组设置不同的 `OUT`。脚本会清空物品、传送或重置方块，不能用于日常存档。

## 脚本

| 文件 | 用途 |
|---|---|
| `adapters/rcon.cjs` | RCON 客户端 |
| `adapters/referee.cjs`、`referee2.cjs` | 独立判定 bot（读方块） |
| `adapters/build_room.cjs` | 用 RCON 搭 3×3 房间 |
| `adapters/escape_runs.cjs` | 逃脱任务批跑 |
| `adapters/build_runs2.cjs` | 构建任务批跑（含 referee 读方块） |
| `adapters/build_smelt_runs.cjs` | 构建/熔炼批跑 |
| `adapters/villager_batch2.cjs` | 蓝图批跑（区间展开 + 逐格判定） |
| `adapters/official_720.cjs` | 官方 `build_judger` 批跑（720 秒预算） |
| `adapters/official_retry.cjs` | 单题重试（带就绪轮询与进程清理） |

## 数据

`data/official_scores.json` 保存四题长预算和四题短预算的最终分，不包含完整的官方 judge 逐次采样。

- 官方长预算：设 `VILLAGER_DIR`、`MC_HOST`、`MC_PORT`、`PANEL_URL`（以及可选的 `PYTHON`），让 judge 在隔离 Paper 中可登录且有 OP。运行 `node benchmarks/villagerbench/adapters/official_720.cjs`，输出 idx 0–3，任务上限 720 秒／200 次模型调用，使用 VillagerAgent 的 `data/score.json`。不要与其他 judge 同时跑；输出文件会被覆盖。
- 官方短预算：留下四题的最终评分，仓库没有专门复跑入口或完整启动记录，不应把长预算命令当成原样复跑。
- 自建裁判：另设 `VILLAGER_DATA`、`RCON_PORT`、`RCON_PASSWORD`，用新的输出路径运行 `node benchmarks/villagerbench/adapters/villager_batch2.cjs`。当前入口限制 180 秒／20 次调用；归档报告记为 150 秒，原始逐题记录没有独立的预算字段，不能据此认证两者配置相同。脚本从蓝图键按数字取前 24 个，并按已有输出 ID 续跑。

归档 `data/build_batch_24.jsonl` 的 24 个 ID 实际覆盖 `task_0..task_23`，文件顺序不是任务编号顺序。直接对账得到 4/24 整题通过、17/142 方块命中、1,664,816 tokens。官方分与自建裁判分不可合并计算。
