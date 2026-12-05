# MineCEraft SteveX Intent Baseline Data Snapshot

This directory contains the reproducible input and result snapshot for the
2026-12-03 MineCEraft intent baseline.

- Source benchmark: <https://github.com/SewoongLee/mineCEraft>
- Source commit: `213fe05edb85ee88350907d516000f1e7aef9938`
- Model: `deepseek-v4-flash`
- Questions: 723
- Turns: 747
- Checks: 3530
- Weighted score: `2962.4101907005156 / 3530` (`83.92%`)

## Layout

- `benchmark-inputs/`: the 25 MineCEraft benchmark JSON files.
- `results/baseline-summary.json`: aggregate score, category totals and file totals.
- `results/baseline-summary.csv`: the same per-file totals in CSV form.
- `results/status.json`: completion status and timing qualification.
- `results/per-file/*.summary.json`: official evaluator totals for each file.
- `results/per-file/*.checks.csv`: per-check evaluator results for each file.
- `raw/*.jsonl`: prompts, raw model responses, parsed build plans, coordinate
  snapshots and checks for every benchmark variant and turn.
- `manifest.json`: SHA-256 and byte size for every file in this snapshot.
- `LICENSE-MineCEraft.txt`: the upstream MIT license.

The aggregate timing field records only the final resume invocation. The full
wall-clock interval includes manual pauses, API balance intervention and reruns;
see the report for details.

No model API key, local environment configuration or SteveX run log is included.
