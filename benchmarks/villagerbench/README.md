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

脚本不内置主机、端口与密码。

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

`data/` 下为本次实测的汇总与逐题记录；官方分与 referee 分分开存放。