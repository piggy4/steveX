# #7 Odyssey 评测报告

## 基本信息

| 项 | 值 |
|---|---|
| 目标版本 | Minecraft **1.19.x**（Odyssey 目标版本） |
| 测试日期 | 2026-12-03 |
| 测试对象 | steveX（Mineflayer 执行层 + HTTP planner） |
| 约束 | 未修改 steveX 运行逻辑；适配脚本位于 `benchmarks/odyssey/adapters/` |
| 判定 | RCON 读 `Inventory` / 世界状态，不使用 agent 自述 |

## 1. 仓库与环境

### 1.1 仓库结构（`Multi-Agent/`）

```
Multi-Agent/
├─ odyssey/                   多 agent 主程序与判定器
│  ├─ odyssey.py
│  ├─ agents/task_checker.py  任务判定
│  └─ env/                    minecraft_launcher.py、bridge.py、mineflayer/
├─ MCsave/                    预置世界存档（含 DIM-1 / DIM1 region）
├─ MCskill/                   技能库（795 个函数、20 张地图）
├─ conf/config.json.keep.this 配置模板
└─ requirements.txt
```

### 1.2 启动方式

- 官方 launcher 用 `minecraft_launcher_lib` 启动**游戏客户端**（需微软账号与图形会话），headless 不可用；
- 因此改用**自有 1.19.2 服务端 + `MCsave` 世界**：

| 项 | 结果 |
|---|---|
| 世界加载 | ✅ `Done`，无区块/世界错误 |
| steveX 连接 | ✅ `steveX-1` / `steveX-2` 均加入，生存模式 |
| 存档出生点 | 空中平台（`y=160`），周边 24m 无资源；任务区需另行搭建 |

## 2. resource 任务结果

在 `MCsave` 世界中用 RCON 搭建平台与目标物，任务为"采集 N 根 oak_log"：

| trial | 目标 | 实际采集 | 结果 | 墙钟 | 调用 | tokens |
|---|---:|---:|---|---:|---:|---:|
| 1 | 4 | 4 | ✅ | 57.4 s | 24 | 109,726 |
| 2 | 2 | 2 | ✅ | 36.2 s | 20 | 84,604 |
| 3 | 3 | 3 | ✅ | 40.2 s | 20 | 87,375 |
| 4 | 5 | 1 | ❌ | 34.2 s | 20 | 98,970 |
| 5 | 4 | 3 | ❌ | 38.2 s | 20 | 108,892 |

**四次固定预算批跑：2/4 达标，379,841 tokens。** 表中第 1 行是独立先导，原始记录位于 `download-status.json` 的 `runs[0]`，发生了 24 次调用，完整启动命令和预算未随记录保存。合计 **3/5、489,567 tokens** 仅为混合口径描述，不等同固定预算结果或官方成绩。四次批跑对应 `resource_batch_4.jsonl` 的 trial 1–4；复跑条件见 [Odyssey harness](../../benchmarks/odyssey/README.md)。

## 3. 发现

1. **批跑的场景结果**：2 根和 3 根两题达标，5 根和 4 根两题未达标（1/5、3/4）；每种数量只试一次，且位置也不同，不能据此推断稳定性或单独归因于数量。
2. **结束行为**：四次批跑全部用尽 20 次调用；先导是独立的 24 次调用，不计入此结论。
3. **一次典型失败**：`dig` 站在目标原木上 → `TARGET_NOT_DIGGABLE`，随后自行换目标恢复。
4. **判定与 agent 解耦**：官方 `task_checker.py` 读的是其 bridge 写入的 `memory_dir`（队伍背包/日志），不是纯世界读取——复用它需要同时运行 `env/mineflayer/index.js` 桥，或按其口径复刻判定。

## 4. 口径与限制

- **adapted 测试**：任务区由 RCON 自建（存档出生点为空中），非官方场景坐标；
- 官方 `task_checker` 未启用：依赖 `env/mineflayer` 桥写入的 `memory_dir`，需先运行其桥进程；
- 只覆盖 resource 场景（4 类场景中的 1 类）；
- 仓库无固定任务清单，任务数由 `item_dict` / `combat_scene` 参数决定。

## 5. 下一步

1. 搭建并运行 `env/mineflayer/index.js` 桥，接入官方 `task_checker` 做交叉验证；
2. 覆盖 combat / explore / pvp 场景各 1 次；
3. 固定任务清单（item_dict × 地图），使结果可比、可复现。

## 附录：文件

| 文件 | 说明 |
|---|---|
| `benchmarks/odyssey/data/download-status.json` | 仓库下载与验证状态 |
| `benchmarks/odyssey/data/resource_batch_4.jsonl` | resource 4 次批跑原始数据 |
| `benchmarks/odyssey/data/runs_resource.json` | resource 汇总 |
| `benchmarks/odyssey/adapters/rcon.cjs` | RCON 客户端 |
| `benchmarks/odyssey/adapters/odyssey_setup.cjs` | 在 Odyssey 世界搭建平台与目标物 |
| `benchmarks/odyssey/adapters/odyssey_batch.cjs` | resource 任务批跑 |
| `benchmarks/odyssey/adapters/odyssey_check.cjs` | 读 `Inventory` 判定采集结果 |
