#!/usr/bin/env python3
"""Minimal MineCEraft adapter for SteveX.

This is intentionally small: it asks the SteveX planner for one `say /fill`
command, executes that command through SteveX, converts the intended Minecraft
command into MineCEraft coordinates, and runs the official evaluator.

It is not a general MineCEraft agent. Complex tasks should use a richer adapter.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

STEVE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MINECERAFT_ROOT = STEVE_ROOT.parent / "mineCEraft" / "mineCEraft"
DEFAULT_BENCHMARK = DEFAULT_MINECERAFT_ROOT / "benchmarks" / "1-se-1.1-foundations.json"


def http_json(method: str, url: str, payload: dict[str, Any] | None = None, timeout: float = 180.0) -> Any:
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8")
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        try:
            detail = json.loads(body)
        except json.JSONDecodeError:
            detail = body
        raise RuntimeError(f"HTTP {exc.code} from {url}: {detail}") from exc


def agent_status(base_url: str, agent: str) -> dict[str, Any]:
    query = urllib.parse.urlencode({"agent": agent})
    result = http_json("GET", f"{base_url}/api/status?{query}", timeout=15)
    agents = result.get("agents") or []
    for row in agents:
        if row.get("name") == agent:
            return row
    raise RuntimeError(f"Agent {agent!r} is not visible in SteveX status")


def current_position(base_url: str, agent: str) -> tuple[float, float, float]:
    result = http_json(
        "POST",
        f"{base_url}/api/agents/{urllib.parse.quote(agent, safe='')}/command",
        {"command": "pos"},
        timeout=30,
    )
    if not result.get("ok"):
        raise RuntimeError(f"Position query failed: {result}")
    match = re.search(
        r"Position:\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)",
        str(result.get("output", "")),
    )
    if not match:
        raise RuntimeError(f"Could not parse position output: {result}")
    return tuple(float(match.group(i)) for i in (1, 2, 3))


def load_benchmark_problem(path: Path, problem_index: int) -> tuple[list[str], list[list[dict[str, Any]]], str]:
    data = json.loads(path.read_text(encoding="utf-8"))
    runs: list[tuple[list[str], list[list[dict[str, Any]]], str]] = []
    for item in data:
        comment = item.get("_comment", "")
        for prompt_sequence in item["prompts"]:
            runs.append((prompt_sequence, item["checks"], comment))
    if not runs:
        raise RuntimeError(f"No benchmark problems in {path}")
    if problem_index < 0 or problem_index >= len(runs):
        raise RuntimeError(f"Problem index {problem_index} outside 0..{len(runs) - 1}")
    prompts, checks, comment = runs[problem_index]
    if len(prompts) != len(checks):
        raise RuntimeError("Benchmark prompt/check length mismatch")
    return prompts, checks, comment


def build_task_message(prompt: str, position: tuple[float, float, float]) -> str:
    x, y, z = position
    return (
        "MineCEraft construction task. Current SteveX feet position: "
        f"x={x:g}, y={y:g}, z={z:g}. "
        "Translate this task into exactly one rectangular Minecraft /fill command. "
        "Reply with exactly one SteveX command and no prose. "
        "Use relative coordinates with ~ and a Minecraft block ID. "
        "The command must have this shape: "
        "say /fill ~x1 ~y1 ~z1 ~x2 ~y2 ~z2 minecraft:block. "
        "Use inclusive corners and make the rectangle exactly satisfy the requested dimensions. "
        "Do not query state, move, place one block at a time, or explain. "
        f"Benchmark prompt: {prompt}"
    )


def request_planner_command(base_url: str, agent: str, message: str) -> dict[str, Any]:
    return http_json(
        "POST",
        f"{base_url}/api/agents/{urllib.parse.quote(agent, safe='')}/planner/message",
        {"message": message, "mode": "once", "operation": "new"},
        timeout=180,
    )


def parse_relative_value(token: str, base: float) -> int:
    token = token.strip()
    if token.startswith("~"):
        offset = token[1:] or "0"
        value = base + float(offset)
    elif token.startswith("^"):
        raise ValueError("Caret local coordinates are not supported by this minimal adapter")
    else:
        value = float(token)
    return math.floor(value)


def clean_material(token: str) -> str:
    material = token.strip().split("[", 1)[0]
    if material.startswith("minecraft:"):
        material = material[len("minecraft:"):]
    return material


def fill_coords(
    command: str,
    origin: tuple[float, float, float],
) -> list[dict[str, Any]]:
    text = command.strip()
    if not text.lower().startswith("say "):
        raise ValueError("Expected a SteveX `say` command")
    minecraft_command = text[4:].strip()
    if minecraft_command.startswith("/"):
        minecraft_command = minecraft_command[1:]
    parts = minecraft_command.split()
    if not parts or parts[0].lower() not in {"fill", "setblock"}:
        raise ValueError("Expected /fill or /setblock after `say`")

    if parts[0].lower() == "setblock":
        if len(parts) < 5:
            raise ValueError("Incomplete /setblock command")
        x = parse_relative_value(parts[1], origin[0])
        y = parse_relative_value(parts[2], origin[1])
        z = parse_relative_value(parts[3], origin[2])
        material = clean_material(parts[4])
        if material in {"air", "cave_air", "void_air"}:
            return []
        return [{"x": x - int(origin[0] // 1), "y": y - int(origin[1] // 1), "z": z - int(origin[2] // 1), "material": material}]

    if len(parts) < 8:
        raise ValueError("Incomplete /fill command")
    x1 = parse_relative_value(parts[1], origin[0])
    y1 = parse_relative_value(parts[2], origin[1])
    z1 = parse_relative_value(parts[3], origin[2])
    x2 = parse_relative_value(parts[4], origin[0])
    y2 = parse_relative_value(parts[5], origin[1])
    z2 = parse_relative_value(parts[6], origin[2])
    material = clean_material(parts[7])
    if material in {"air", "cave_air", "void_air"}:
        return []

    xs = range(min(x1, x2), max(x1, x2) + 1)
    ys = range(min(y1, y2), max(y1, y2) + 1)
    zs = range(min(z1, z2), max(z1, z2) + 1)
    ox, oy, oz = (int(value // 1) for value in origin)
    coords: list[dict[str, Any]] = []
    # Serpentine order gives a contiguous traversal for one layer and keeps
    # MineCEraft's path-efficiency check meaningful for /fill-derived plans.
    for y in ys:
        for z_index, z in enumerate(zs):
            x_order = xs if z_index % 2 == 0 else reversed(xs)
            for x in x_order:
                coords.append({"x": x - ox, "y": y - oy, "z": z - oz, "material": material})
    return coords


def run_evaluator(mineceraft_root: Path, raw_path: Path, results_dir: Path):
    old_cwd = Path.cwd()
    sys.path.insert(0, str(mineceraft_root))
    try:
        os.chdir(mineceraft_root)
        from eval_from_raw import evaluate_from_raw
        return evaluate_from_raw([raw_path], results_dir=results_dir)
    finally:
        os.chdir(old_cwd)
        try:
            sys.path.remove(str(mineceraft_root))
        except ValueError:
            pass


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", default="http://127.0.0.1:8091")
    parser.add_argument("--agent", default="steveX-1")
    parser.add_argument("--benchmark", type=Path, default=DEFAULT_BENCHMARK)
    parser.add_argument("--problem", type=int, default=0)
    parser.add_argument("--mineceraft-root", type=Path, default=DEFAULT_MINECERAFT_ROOT)
    parser.add_argument("--out", type=Path, default=STEVE_ROOT / "runs" / "mineceraft-minimal")
    args = parser.parse_args()

    status = agent_status(args.api, args.agent)
    if not status.get("online"):
        raise RuntimeError(f"Agent {args.agent!r} is offline")

    prompts, checks, comment = load_benchmark_problem(args.benchmark, args.problem)
    args.out.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    model = str(status.get("model") or "unknown")
    model_safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", model)
    raw_path = args.out / f"eval_{model_safe}_{ts}_raw.json"
    run_path = args.out / f"run_{model_safe}_{ts}.json"

    cumulative: list[dict[str, Any]] = []
    turn_records: list[dict[str, Any]] = []
    for turn_index, prompt in enumerate(prompts, start=1):
        position = current_position(args.api, args.agent)
        task_message = build_task_message(prompt, position)
        planner_result = request_planner_command(args.api, args.agent, task_message)
        command = planner_result.get("command")
        execution = planner_result.get("result")
        try:
            coords = fill_coords(command, position) if command else []
            parse_error = None
        except Exception as exc:
            coords = []
            parse_error = str(exc)

        by_key = {(item["x"], item["y"], item["z"]): item for item in cumulative}
        for item in coords:
            by_key[(item["x"], item["y"], item["z"])] = item
        cumulative = list(by_key.values())

        record = {
            "run_idx": 1,
            "turn_idx": turn_index,
            "n_turns": len(prompts),
            "prompt": prompt,
            "checks": checks[turn_index - 1],
            "coords": cumulative,
            "_comment": comment,
            "builder_model": model,
            "model_safe": model_safe,
            "ts": ts,
            "action_file": None,
            "adapter": "stevex-minimal-say-fill",
            "steve_command": command,
            "steve_execution": execution,
        }
        if parse_error:
            record["adapter_error"] = parse_error
        turn_records.append(record)
        with raw_path.open("w", encoding="utf-8") as file:
            for row in turn_records:
                file.write(json.dumps(row, ensure_ascii=False) + "\n")

        print(f"[turn {turn_index}/{len(prompts)}]")
        print(f"prompt: {prompt}")
        print(f"command: {command!r}")
        print(f"parsed coords: {len(coords)}")

    run_manifest = {
        "ok": all(row.get("steve_execution", {}).get("ok") is not False for row in turn_records),
        "benchmark": str(args.benchmark),
        "problem": args.problem,
        "agent": args.agent,
        "model": model,
        "raw_path": str(raw_path),
        "turns": turn_records,
    }
    run_path.write_text(json.dumps(run_manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    if not any(turn_records):
        raise RuntimeError("No benchmark turns were processed")

    _, log_path, csv_path = run_evaluator(args.mineceraft_root, raw_path, args.out)
    print(f"raw: {raw_path}")
    print(f"manifest: {run_path}")
    print(f"log: {log_path}")
    print(f"csv: {csv_path}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise