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

官方 `task_checker.py` 依赖 `env/mineflayer` 桥写入的 `memory_dir`。本评测未运行官方判定器，仓库脚本用 RCON 背包物品计数作为适配判定。

## 复跑与记录映射

在隔离的 Java 1.19.2 服务端加载 Odyssey `MCsave` **副本**，准备 y=160 的可达平台，启用 RCON，并连接测试角色 `steveX-1`。Web Planner 需配置模型并可从 `PANEL_URL` 访问。脚本会清空测试角色背包、传送并放置原木，勿对日常存档运行。用进程环境提供上表连接参数（批跑实际使用 `MC_HOST` 和 `RCON_PORT` 连 RCON），并将 `OUT` 指向新的输出文件；已有同名文件会被覆盖。然后在仓库根目录运行：

```powershell
node benchmarks/odyssey/adapters/odyssey_batch.cjs
```

批跑有四个夹具：原木数量依次为 2、3、5、4；平台定位点分别为 (-8,-2)、(-2,6)、(4,-6)、(8,2)。每次最多 20 个模型请求，任务时限 180 秒；采集是否达标按适配判定独立记录，不要求模型宣告完成。复跑是重新执行，不保证重现模型输出。

| [报告](../../docs/benchmark/Odyssey评测报告.md) 行 | 原始记录 | 口径 |
| --- | --- | --- |
| 1 | [download-status.json](data/download-status.json) 的 `runs[0]` | 独立先导：4/4 根，57.4 秒，24 次调用，109,726 tokens；未记录完整启动命令、调用预算或逐步轨迹，不能从批跑脚本精确复跑 |
| 2–5 | [resource_batch_4.jsonl](data/resource_batch_4.jsonl) 的 trial 1–4 | 四次批跑，2/4 达标，379,841 tokens；与汇总中的 `runs` 数组一致 |

`runs_resource.json` 的 `resource` 汇总为先导加批跑（3/5、489,567 tokens），但 `runs` 数组仅含批跑。因此 3/5 是混合口径描述，不是固定 20 调用预算下的得分，也不是 Odyssey 官方成绩。
