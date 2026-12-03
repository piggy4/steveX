# MineCEraft 意图匹配测试

`scripts/mineceraft_intent.py` 是独立于 Minecraft 实际执行的第一类测试入口。
它只评测 SteveX 配置模型给出的建筑意图：

```text
benchmark prompt
  -> configured LLM
  -> JSON build plan
  -> virtual block state
  -> MineCEraft official evaluator
```

该入口不需要启动 Minecraft 服务器或 SteveX Web 服务，也不会向服务器发送命令。
模型 API Key 从 SteveX 的本地环境配置读取，不会写入运行结果。
复杂多层任务会消耗较多推理 token，因此默认输出上限为 32768。

## 常用命令

运行一个题目：

```powershell
cd D:\mc\steveX
python -X utf8 scripts\mineceraft_intent.py --case 0
```

运行基础地基的前 5 个题目：

```powershell
python -X utf8 scripts\mineceraft_intent.py --cases 0-4
```

运行指定的不同基准文件：

```powershell
python -X utf8 scripts\mineceraft_intent.py `
  --benchmark D:\mc\mineCEraft\mineCEraft\benchmarks\1-se-2-walls.json `
  --cases 0-4
```

测试全部提示词变体：

```powershell
python -X utf8 scripts\mineceraft_intent.py --case 0 --all-variants
```

测试多轮修订，前 3 轮：

```powershell
python -X utf8 scripts\mineceraft_intent.py `
  --benchmark "D:\mc\mineCEraft\mineCEraft\benchmarks\4-cm-9-multi(5)-turn-revision.json" `
  --case 0 `
  --max-turns 3
```

运行全部 25 个文件的完整意图基线：

```powershell
python -X utf8 scripts\run_mineceraft_baseline.py `
  --out D:\mc\steveX\runs\mineceraft-baseline-20261203-full
```

中断后使用相同 `--out` 再运行即可跳过没有 `adapter_error` 的完整文件。
如果只想查看当前有效文件的汇总、不再请求模型：

```powershell
python -X utf8 scripts\run_mineceraft_baseline.py `
  --out D:\mc\steveX\runs\mineceraft-baseline-20261203-full `
  --summarize-existing
```

如果本地配置不是 `configs/environments/mineceraft-smoke.json`，通过
`--config` 指定，并通过 `--agent` 选择其中的 agent。

适配器默认对房屋和 studio 计划做一次通用完整性复核。如果模型只给出地面、
忘记门，或没有墙体高度，会自动要求模型修正一次。该复核不读取 benchmark 的
`checks`，只使用提示词和通用建筑常识。

## 题目索引

- `--case`（兼容旧参数 `--problem`）选择 benchmark JSON 顶层的题目。
- `--variant` 选择题目的提示词改写版本，默认 `0`。
- `--all-variants` 对选中题目的全部改写版本分别运行。
- `--cases 0,2-4` 批量选择题目。
- `--all-cases` 运行整个 benchmark 文件。
- `--max-turns` 可截断多轮任务，便于先做快速检查。

每个题目和提示词变体都会使用独立的 `run_idx` 和虚拟世界。

## 计划格式

模型必须返回一个 JSON 对象。典型格式：

```json
{
  "operations": [
    {
      "type": "fill",
      "from": [0, 0, 0],
      "to": [8, 0, 6],
      "block": "minecraft:stone",
      "mode": "replace"
    },
    {
      "type": "fill",
      "from": [0, 1, 0],
      "to": [8, 1, 6],
      "block": "minecraft:oak_planks",
      "mode": "outline"
    },
    {
      "type": "set",
      "at": [4, 1, 0],
      "block": "minecraft:oak_door"
    },
    {
      "type": "remove",
      "from": [4, 1, 4],
      "to": [4, 2, 4]
    }
  ]
}
```

支持 `fill`、`set`、`remove`、`clear`，以及 `replace`、`keep`、
`hollow`、`outline`、`destroy` 模式。为了兼容已有输出，也接受
`say /fill ...`、`/fill ...` 和 `/setblock ...` 命令字符串。

## 虚拟世界约定

- 原点为 `(0, 0, 0)`，`y=0` 是地面层；地下基础、桩等结构可使用负 `y`。
- 所有方块位置使用整数绝对坐标。
- 每个题目变体从空结构开始。
- 多轮任务保留当前虚拟结构，并允许通过放置、替换和删除进行修订。
- `/fill` 展开顺序使用连续蛇形路径，避免展开算法自身损失 efficiency 分数。

## 输出

默认输出目录：

```text
D:\mc\steveX\runs\mineceraft-intent
```

每次运行生成：

- `eval_*_raw.json`：含模型原始响应、解析后计划、累计坐标和任务检查。
- `run_*.json`：批量运行清单。
- `eval_*.log`：MineCEraft 官方 evaluator 日志。
- `eval_*.csv`：逐项检查结果。
- `summary_*.json`：按题目和类别汇总的分数。

## 与执行测试的边界

意图测试的分数只代表“模型计划是否正确表达建筑目标”，不代表 SteveX
一定能在服务器上实际建成。权限、命令长度、资源、路径、方块更新和真实世界状态
仍属于后续的 Agent Execution Benchmark。

原有 `scripts/mineceraft_minimal.py` 保留用于执行链冒烟验证；正式的意图测试应优先
使用本入口。
