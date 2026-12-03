# Odyssey harness

外部适配脚本，用于在本地 1.19.2 服务端加载 Odyssey 的 `MCsave` 世界并复现 resource 判定。

## 依赖

- Node.js + `mineflayer`（复用仓库依赖）
- Odyssey 仓库的 `Multi-Agent/` 子目录（`MCsave`、`MCskill`）
- 1.19.2 服务端

## 运行参数

| 变量 | 说明 |
|---|---|
| `MC_HOST` / `MC_PORT` | 游戏服务端地址 |
| `RCON_PORT` / `RCON_PASSWORD` | RCON |
| `PANEL_URL` | steveX 面板地址 |
| `OUT` | 批跑输出 jsonl |

## 脚本

| 文件 | 用途 |
|---|---|
| `adapters/rcon.cjs` | RCON 客户端 |
| `adapters/odyssey_setup.cjs` | 在 Odyssey 世界搭建平台与目标物 |
| `adapters/odyssey_batch.cjs` | resource 任务批跑 |
| `adapters/odyssey_check.cjs` | 读 `Inventory` 判定采集结果 |

## 说明

官方 `task_checker.py` 依赖其 `env/mineflayer` 桥写入的 `memory_dir`，当前使用等价的 RCON 判定。