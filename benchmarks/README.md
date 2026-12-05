# Minecraft benchmarks

| Benchmark | Entry point | Status |
| --- | --- | --- |
| MineCollab | [Run guide](../docs/benchmark/MineCollab使用流程.md) | SteveX and Mindcraft runners |
| PillagerBench | [Integration guide](../docs/benchmark/PillagerBench接入方案.md) | Runner and upstream patches |
| Odyssey | [README](odyssey/README.md) | Adapters and recorded runs |
| VillagerBench | [README](villagerbench/README.md) | Adapters and recorded runs |
| MARBLE | [Frozen results](marble/frozen-2026-12-04.json) | Offline verification only |
| MC-EvoBench | [Frozen results](mc-evobench/frozen-2026-12-04.json) | Offline verification only |
| MineCEraft | [Baseline report](../docs/mineceraft-stevex-intent-baseline-2026-12-03.md) | Baseline snapshot and script references |
| EviCraft | [README](evicraft/README.md) | Literature reference only |

From the repository root, run `node benchmarks/verify-frozen-results.cjs` to recompute the archived MARBLE and MC-EvoBench summaries without launching Minecraft.
