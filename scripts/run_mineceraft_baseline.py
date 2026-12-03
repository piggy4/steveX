#!/usr/bin/env python3
"""Run the complete MineCEraft intent benchmark file by file and aggregate it."""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any

STEVE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MINECERAFT_ROOT = STEVE_ROOT.parent / "mineCEraft" / "mineCEraft"
DEFAULT_BENCHMARK_DIR = DEFAULT_MINECERAFT_ROOT / "benchmarks"
DEFAULT_CONFIG = STEVE_ROOT / "configs" / "environments" / "mineceraft-smoke.json"
ADAPTER = Path(__file__).resolve().with_name("mineceraft_intent.py")
CATEGORY_GROUPS = {
    "accuracy": {"material", "shape", "size"},
    "safety": {"physical_plausibility", "structural_stability"},
    "planning": {"efficiency", "dependency"},
}


def benchmark_workload(path: Path) -> tuple[int, int]:
    """Return the number of prompt variants and total turns in one file."""
    data = json.loads(path.read_text(encoding="utf-8"))
    questions = 0
    turns = 0
    for item_index, item in enumerate(data):
        prompts = item.get("prompts")
        checks = item.get("checks")
        if not isinstance(prompts, list) or not isinstance(checks, list):
            raise RuntimeError(f"{path.name} item {item_index} lacks prompts/checks")
        for variant_index, sequence in enumerate(prompts):
            if not isinstance(sequence, list) or len(sequence) != len(checks):
                raise RuntimeError(
                    f"{path.name} item {item_index} variant {variant_index} "
                    "does not match checks"
                )
            questions += 1
            turns += len(sequence)
    return questions, turns


def add_category(
    target: dict[str, dict[str, float | int]],
    category: str,
    score: float,
    total: int,
) -> None:
    row = target.setdefault(category, {"score": 0.0, "total": 0})
    row["score"] = float(row["score"]) + score
    row["total"] = int(row["total"]) + total


def aggregate_summaries(
    roots: list[tuple[str, Path]],
    *,
    expected_by_file: dict[str, tuple[int, int]],
) -> dict[str, Any]:
    files: list[dict[str, Any]] = []
    by_subcategory: dict[str, dict[str, float | int]] = {}
    total_score = 0.0
    total_checks = 0
    total_turns = 0
    full_turns = 0
    total_questions = 0
    missing: list[str] = []
    provided = {filename for filename, _ in roots}

    for filename, summary_path in roots:
        if not summary_path.exists():
            missing.append(filename)
            continue
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        questions = len(summary.get("runs") or [])
        turns = int(summary.get("turn_count") or 0)
        expected_questions, expected_turns = expected_by_file[filename]
        expected_ok = questions == expected_questions and turns == expected_turns
        entry = {
            "file": filename,
            "summary_path": str(summary_path),
            "score": float(summary.get("score") or 0.0),
            "checks": int(summary.get("total") or 0),
            "percentage": float(summary.get("percentage") or 0.0),
            "questions": questions,
            "turns": turns,
            "full_turns": int(summary.get("full_turns") or 0),
            "expected_questions": expected_questions,
            "expected_turns": expected_turns,
            "expected_ok": expected_ok,
        }
        files.append(entry)
        total_score += entry["score"]
        total_checks += entry["checks"]
        total_questions += questions
        total_turns += turns
        full_turns += entry["full_turns"]
        for category, values in (summary.get("by_category") or {}).items():
            add_category(
                by_subcategory,
                category,
                float(values.get("score") or 0.0),
                int(values.get("total") or 0),
            )
    missing.extend(name for name in expected_by_file if name not in provided)

    by_group: dict[str, dict[str, float | int]] = {}
    for category, values in by_subcategory.items():
        group = next(
            (name for name, members in CATEGORY_GROUPS.items() if category in members),
            "other",
        )
        add_category(
            by_group,
            group,
            float(values["score"]),
            int(values["total"]),
        )

    return {
        "score": total_score,
        "checks": total_checks,
        "percentage": (total_score / total_checks * 100.0) if total_checks else 0.0,
        "questions": total_questions,
        "turns": total_turns,
        "full_turns": full_turns,
        "full_turn_percentage": (
            full_turns / total_turns * 100.0 if total_turns else 0.0
        ),
        "completed_files": len(files),
        "expected_files": len(expected_by_file),
        "missing_files": missing,
        "all_expected_counts_ok": all(row["expected_ok"] for row in files)
        and not missing,
        "by_group": by_group,
        "by_subcategory": by_subcategory,
        "files": files,
    }


def write_aggregate_files(output_dir: Path, ts: str, summary: dict[str, Any]) -> tuple[Path, Path]:
    json_path = output_dir / f"baseline_{ts}.json"
    csv_path = output_dir / f"baseline_{ts}.csv"
    json_path.write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    with csv_path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(
            file,
            fieldnames=[
                "file",
                "score",
                "checks",
                "percentage",
                "questions",
                "turns",
                "full_turns",
                "expected_questions",
                "expected_turns",
                "expected_ok",
                "summary_path",
            ],
        )
        writer.writeheader()
        writer.writerows(summary["files"])
    return json_path, csv_path


def find_summary(file_dir: Path, started_at: float) -> Path | None:
    candidates = [
        path
        for path in file_dir.glob("summary_*.json")
        if path.stat().st_mtime >= started_at - 2
    ]
    return max(candidates, key=lambda path: path.stat().st_mtime) if candidates else None


def valid_existing_summary(
    file_dir: Path,
    *,
    expected_questions: int,
    expected_turns: int,
) -> Path | None:
    for path in sorted(file_dir.glob("summary_*.json"), reverse=True):
        try:
            summary = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if len(summary.get("runs") or []) != expected_questions:
            continue
        if int(summary.get("turn_count") or 0) != expected_turns:
            continue
        match = re.match(r"summary_(.+)_(\d{8}_\d{6})\.json$", path.name)
        if not match:
            continue
        raw_path = file_dir / f"eval_{match.group(1)}_{match.group(2)}_raw.json"
        if not raw_path.exists():
            continue
        try:
            records = [
                json.loads(line)
                for line in raw_path.read_text(encoding="utf-8").splitlines()
                if line.strip()
            ]
        except (OSError, json.JSONDecodeError):
            continue
        if any(record.get("adapter_error") for record in records):
            continue
        return path
    return None


def run_file(
    *,
    benchmark: Path,
    file_dir: Path,
    args: argparse.Namespace,
) -> tuple[int, Path | None]:
    file_dir.mkdir(parents=True, exist_ok=True)
    log_path = file_dir / "adapter.log"
    command = [
        sys.executable,
        "-X",
        "utf8",
        str(ADAPTER),
        "--benchmark",
        str(benchmark),
        "--all-cases",
        "--all-variants",
        "--config",
        str(args.config),
        "--agent",
        args.agent,
        "--timeout",
        str(args.timeout),
        "--max-tokens",
        str(args.max_tokens),
        "--retries",
        str(args.retries),
        "--plan-reviews",
        str(args.plan_reviews),
        "--mineceraft-root",
        str(args.mineceraft_root),
        "--out",
        str(file_dir),
    ]
    if args.base_url:
        command.extend(["--base-url", args.base_url])
    if args.model:
        command.extend(["--model", args.model])

    started_at = time.time()
    env = {**os.environ, "PYTHONUNBUFFERED": "1"}
    with log_path.open("w", encoding="utf-8") as log:
        process = subprocess.Popen(
            command,
            cwd=STEVE_ROOT,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            env=env,
        )
        assert process.stdout is not None
        for line in process.stdout:
            log.write(line)
            log.flush()
            match = re.match(r"\[run (\d+)/(\d+)\]", line)
            if match:
                current, total = map(int, match.groups())
                progress_step = max(1, total // 10)
                if current == 1 or current % progress_step == 0 or current == total:
                    print(
                        f"[baseline] progress {current}/{total}",
                        flush=True,
                    )
            elif "ERROR" in line or "FAILED" in line:
                print(line, end="", flush=True)
        return_code = process.wait()
    if return_code != 0:
        return return_code, None
    return 0, find_summary(file_dir, started_at)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--benchmark-dir", type=Path, default=DEFAULT_BENCHMARK_DIR)
    parser.add_argument(
        "--files",
        help="Optional comma-separated file names or ranges such as 1,3-5",
    )
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--agent", default="steveX-1")
    parser.add_argument("--base-url")
    parser.add_argument("--model")
    parser.add_argument("--timeout", type=float, default=180.0)
    parser.add_argument("--max-tokens", type=int, default=32768)
    parser.add_argument("--retries", type=int, default=2)
    parser.add_argument("--plan-reviews", type=int, default=1)
    parser.add_argument(
        "--mineceraft-root",
        type=Path,
        default=DEFAULT_MINECERAFT_ROOT,
    )
    parser.add_argument("--out", type=Path)
    parser.add_argument(
        "--force",
        action="store_true",
        help="Rerun files even when a complete existing summary is present",
    )
    parser.add_argument(
        "--summarize-existing",
        action="store_true",
        help="Do not call the model; aggregate only error-free completed files",
    )
    args = parser.parse_args()

    benchmark_files = sorted(
        path for path in args.benchmark_dir.glob("*.json") if path.is_file()
    )
    if args.files:
        indices = []
        for part in args.files.split(","):
            if "-" in part:
                start, end = map(int, part.split("-", 1))
                indices.extend(range(start, end + 1))
            else:
                indices.append(int(part))
        benchmark_files = [
            benchmark_files[index]
            for index in indices
            if 0 <= index < len(benchmark_files)
        ]
    if not benchmark_files:
        raise RuntimeError(f"No benchmark JSON files found in {args.benchmark_dir}")

    expected_by_file = {
        path.name: benchmark_workload(path) for path in benchmark_files
    }
    expected_questions = sum(value[0] for value in expected_by_file.values())
    expected_turns = sum(value[1] for value in expected_by_file.values())
    print(
        f"[baseline] {len(benchmark_files)} files, {expected_questions} questions, "
        f"{expected_turns} turns",
        flush=True,
    )

    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    output_dir = args.out or STEVE_ROOT / "runs" / f"mineceraft-baseline-{ts}"
    output_dir.mkdir(parents=True, exist_ok=True)
    status_path = output_dir / "status.json"
    summaries: list[tuple[str, Path]] = []
    failures: list[dict[str, Any]] = []
    started = time.time()

    if args.summarize_existing:
        for benchmark in benchmark_files:
            safe_name = re.sub(r"[^A-Za-z0-9_.-]+", "_", benchmark.stem)
            file_dir = output_dir / "files" / safe_name
            questions, turns = expected_by_file[benchmark.name]
            summary_path = valid_existing_summary(
                file_dir,
                expected_questions=questions,
                expected_turns=turns,
            )
            if summary_path:
                summaries.append((benchmark.name, summary_path))
        summary = aggregate_summaries(
            summaries,
            expected_by_file=expected_by_file,
        )
        summary.update(
            {
                "ts": ts,
                "state": "partial_existing_results",
                "benchmark_dir": str(args.benchmark_dir),
                "model": args.model or "configured",
                "agent": args.agent,
                "elapsed_seconds": 0,
                "failures": [],
            }
        )
        json_path, csv_path = write_aggregate_files(output_dir, ts, summary)
        print(
            f"[baseline] valid files: {summary['completed_files']} / "
            f"{summary['expected_files']}"
        )
        print(
            f"[baseline] questions: {summary['questions']}  "
            f"turns: {summary['turns']}"
        )
        print(
            f"[baseline] score: {summary['score']:.4f} / {summary['checks']} "
            f"({summary['percentage']:.2f}%)"
        )
        print(f"aggregate json: {json_path}")
        print(f"aggregate csv: {csv_path}")
        if summary["missing_files"]:
            print(
                "[baseline] incomplete: "
                + ", ".join(summary["missing_files"]),
            )
        return

    for index, benchmark in enumerate(benchmark_files, start=1):
        safe_name = re.sub(r"[^A-Za-z0-9_.-]+", "_", benchmark.stem)
        file_dir = output_dir / "files" / safe_name
        questions, turns = expected_by_file[benchmark.name]
        print(
            f"\n[baseline {index}/{len(benchmark_files)}] {benchmark.name} "
            f"questions={questions} turns={turns}",
            flush=True,
        )
        summary_path = (
            None
            if args.force
            else valid_existing_summary(
                file_dir,
                expected_questions=questions,
                expected_turns=turns,
            )
        )
        if summary_path:
            print(f"[baseline] skip completed file: {summary_path}", flush=True)
        else:
            return_code, summary_path = run_file(
                benchmark=benchmark,
                file_dir=file_dir,
                args=args,
            )
            if return_code != 0 or summary_path is None:
                failures.append(
                    {
                        "file": benchmark.name,
                        "return_code": return_code,
                        "log": str(file_dir / "adapter.log"),
                    }
                )
                print(f"[baseline] FAILED {benchmark.name}", flush=True)
            else:
                file_summary = json.loads(summary_path.read_text(encoding="utf-8"))
                print(
                    f"[baseline] completed {benchmark.name}: "
                    f"{float(file_summary.get('score') or 0.0):.4f} / "
                    f"{int(file_summary.get('total') or 0)} "
                    f"({float(file_summary.get('percentage') or 0.0):.2f}%)",
                    flush=True,
                )
        summaries.append(
            (
                benchmark.name,
                summary_path or file_dir / "__missing_summary__.json",
            )
        )
        partial = aggregate_summaries(
            summaries,
            expected_by_file=expected_by_file,
        )
        status = {
            "ts": ts,
            "state": "running",
            "completed_files": index,
            "total_files": len(benchmark_files),
            "questions": partial["questions"],
            "turns": partial["turns"],
            "failures": failures,
            "elapsed_seconds": round(time.time() - started, 1),
        }
        status_path.write_text(
            json.dumps(status, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    summary = aggregate_summaries(
        summaries,
        expected_by_file=expected_by_file,
    )
    summary.update(
        {
            "ts": ts,
            "state": "complete" if not failures else "complete_with_failures",
            "benchmark_dir": str(args.benchmark_dir),
            "model": args.model or "configured",
            "agent": args.agent,
            "settings": {
                "max_tokens": args.max_tokens,
                "retries": args.retries,
                "plan_reviews": args.plan_reviews,
                "timeout": args.timeout,
            },
            "elapsed_seconds": round(time.time() - started, 1),
            "failures": failures,
        }
    )
    json_path, csv_path = write_aggregate_files(output_dir, ts, summary)
    status_path.write_text(
        json.dumps(
            {
                "ts": ts,
                "state": summary["state"],
                "completed_files": summary["completed_files"],
                "total_files": summary["expected_files"],
                "questions": summary["questions"],
                "turns": summary["turns"],
                "failures": failures,
                "elapsed_seconds": summary["elapsed_seconds"],
                "aggregate_json": str(json_path),
                "aggregate_csv": str(csv_path),
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print("\n[baseline] Complete summary", flush=True)
    print(f"files: {summary['completed_files']} / {summary['expected_files']}")
    print(f"questions: {summary['questions']} / {expected_questions}")
    print(f"turns: {summary['turns']} / {expected_turns}")
    print(
        f"score: {summary['score']:.4f} / {summary['checks']} "
        f"({summary['percentage']:.2f}%)"
    )
    print(f"aggregate json: {json_path}")
    print(f"aggregate csv: {csv_path}")
    if failures:
        raise RuntimeError(f"{len(failures)} benchmark file(s) failed; see status.json")


if __name__ == "__main__":
    main()
