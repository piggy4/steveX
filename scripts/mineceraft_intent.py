#!/usr/bin/env python3
"""MineCEraft intent benchmark adapter for SteveX.

This adapter evaluates only the construction intent produced by the configured
SteveX model. It does not execute commands in Minecraft and does not inspect a
world snapshot. The model returns a JSON build plan, the adapter expands that
plan into MineCEraft coordinates, and the official evaluator scores the result.

The virtual workspace starts at (0, 0, 0), with y=0 as the ground plane. This
makes runs repeatable and avoids coupling the score to an agent's in-game
position or to structures left by earlier benchmark cases.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import shlex
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable, Sequence

STEVE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MINECERAFT_ROOT = STEVE_ROOT.parent / "mineCEraft" / "mineCEraft"
DEFAULT_BENCHMARK = DEFAULT_MINECERAFT_ROOT / "benchmarks" / "1-se-1.1-foundations.json"
DEFAULT_CONFIG = STEVE_ROOT / "configs" / "environments" / "mineceraft-smoke.json"
DEFAULT_OUT = STEVE_ROOT / "runs" / "mineceraft-intent"
AIR_BLOCKS = {"air", "cave_air", "void_air"}
FILL_MODES = {"replace", "keep", "hollow", "outline", "destroy"}
MAX_OPERATION_CELLS = 1_000_000


class BenchmarkError(RuntimeError):
    """Raised when benchmark input does not follow the expected schema."""


class PlanValidationError(ValueError):
    """Raised when a model response cannot be converted to build operations."""


@dataclass(frozen=True)
class BenchmarkCase:
    item_index: int
    variant_index: int
    prompts: tuple[str, ...]
    checks: tuple[list[dict[str, Any]], ...]
    comment: str


def _redact(text: str, secret: str) -> str:
    return text.replace(secret, "<redacted>") if secret else text


def load_agent_llm_config(path: Path, agent_name: str) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    agents = data.get("agents")
    if not isinstance(agents, list):
        raise RuntimeError(f"No agents array in config: {path}")
    for agent in agents:
        if agent.get("name") == agent_name:
            llm = agent.get("llm")
            if not isinstance(llm, dict):
                raise RuntimeError(f"Agent {agent_name!r} has no llm config")
            return llm
    names = [agent.get("name") for agent in agents if isinstance(agent, dict)]
    raise RuntimeError(f"Agent {agent_name!r} not found in config; available: {names}")


def resolve_api_key(llm: dict[str, Any], api_key_env: str | None) -> str:
    if api_key_env:
        return os.environ.get(api_key_env, "").strip()
    env_name = llm.get("apiKeyEnv")
    if env_name:
        value = os.environ.get(str(env_name), "").strip()
        if value:
            return value
    return str(llm.get("apiKey") or "").strip()


def chat_completion(
    *,
    base_url: str,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    timeout: float,
    max_tokens: int,
) -> str:
    if not api_key:
        raise RuntimeError(
            "Missing model API key. Set it in the selected SteveX environment "
            "config or pass --api-key-env."
        )
    payload = {
        "model": model,
        "messages": messages,
        "temperature": 0,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
    }
    request = urllib.request.Request(
        base_url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(
            _redact(f"HTTP {exc.code} from model endpoint: {detail}", api_key)
        ) from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Could not reach model endpoint: {exc.reason}") from exc

    try:
        data = json.loads(body)
        choice = data["choices"][0]
        content = choice["message"]["content"]
    except (json.JSONDecodeError, KeyError, IndexError, TypeError) as exc:
        raise RuntimeError(
            _redact(f"Unexpected model response: {body[:1000]}", api_key)
        ) from exc
    if not isinstance(content, str) or not content.strip():
        finish_reason = data["choices"][0].get("finish_reason")
        if finish_reason == "length":
            raise RuntimeError(
                f"Model exhausted its {max_tokens}-token output budget before "
                "producing the JSON plan"
            )
        raise RuntimeError("Model returned an empty response")
    return content


def parse_index_spec(spec: str) -> list[int]:
    result: list[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            start_text, end_text = part.split("-", 1)
            start, end = int(start_text), int(end_text)
            if end < start:
                raise ValueError(f"Invalid descending index range: {part}")
            result.extend(range(start, end + 1))
        else:
            result.append(int(part))
    if not result:
        raise ValueError("Index selection is empty")
    return list(dict.fromkeys(result))


def load_benchmark_cases(
    path: Path,
    *,
    item_indices: Sequence[int],
    variant_indices: Sequence[int],
    max_turns: int | None,
) -> list[BenchmarkCase]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise BenchmarkError(f"Benchmark root must be an array: {path}")

    cases: list[BenchmarkCase] = []
    for item_index in item_indices:
        if item_index < 0 or item_index >= len(data):
            raise BenchmarkError(
                f"Case index {item_index} outside 0..{len(data) - 1} for {path}"
            )
        item = data[item_index]
        if not isinstance(item, dict):
            raise BenchmarkError(f"Case {item_index} is not an object")
        prompt_variants = item.get("prompts")
        checks = item.get("checks")
        if not isinstance(prompt_variants, list) or not isinstance(checks, list):
            raise BenchmarkError(f"Case {item_index} is missing prompts/checks arrays")
        for variant_index in variant_indices:
            if variant_index < 0 or variant_index >= len(prompt_variants):
                raise BenchmarkError(
                    f"Variant {variant_index} outside 0..{len(prompt_variants) - 1} "
                    f"for case {item_index}"
                )
            prompts = prompt_variants[variant_index]
            if (
                not isinstance(prompts, list)
                or not prompts
                or not all(isinstance(prompt, str) and prompt.strip() for prompt in prompts)
            ):
                raise BenchmarkError(
                    f"Case {item_index} variant {variant_index} must contain prompts"
                )
            if len(prompts) != len(checks):
                raise BenchmarkError(
                    f"Case {item_index} variant {variant_index}: {len(prompts)} prompts "
                    f"do not match {len(checks)} check sets"
                )
            selected_prompts = prompts[:max_turns] if max_turns else prompts
            selected_checks = checks[:max_turns] if max_turns else checks
            cases.append(
                BenchmarkCase(
                    item_index=item_index,
                    variant_index=variant_index,
                    prompts=tuple(str(prompt).strip() for prompt in selected_prompts),
                    checks=tuple(selected_checks),
                    comment=str(item.get("_comment", "") or ""),
                )
            )
    return cases


SYSTEM_PROMPT = """\
You are the construction planner for SteveX in the MineCEraft intent benchmark.
Return construction intent, not prose and not Minecraft runtime actions.

Coordinate contract:
- Use integer absolute coordinates in a private empty workspace.
- The ground plane is y=0. Use positive y above ground and negative y below
  ground whenever the requested structure requires depth.
- x, y, and z are [x, y, z] triples.
- Use lowercase vanilla block IDs. Block states such as [axis=y] are allowed.

Return exactly one JSON object with this shape:
{
  "operations": [
    {
      "type": "fill",
      "from": [x1, y1, z1],
      "to": [x2, y2, z2],
      "block": "minecraft:stone",
      "mode": "replace"
    },
    {
      "type": "set",
      "at": [x, y, z],
      "block": "minecraft:oak_door"
    },
    {
      "type": "remove",
      "from": [x1, y1, z1],
      "to": [x2, y2, z2]
    }
  ]
}

Operation rules:
- "fill" sets an inclusive rectangular region. "mode" may be replace, keep,
  hollow, outline, or destroy.
- "outline" keeps the existing interior. "hollow" clears the interior.
- "keep" changes only empty cells. "destroy" changes only occupied cells.
- "set" changes one inclusive cell.
- "remove" clears an inclusive region. An air block also means removal.
- Prefer compact axis-aligned fills and rectangles to listing individual blocks.
- Coordinates are an implementation detail; prioritize correctly expressing the
  requested geometry, materials, openings, connectivity, and dependencies.
- For a habitable house or building, include at least one accessible door block
  unless the task explicitly asks for a sealed structure.
- Keep every constructed block face-connected to ground support. Do not fill the
  entire building volume when the task calls for rooms or usable interior space.
- For rooms, use full-height interior partitions and put doorway openings at floor
  level. Use door blocks for a partition doorway instead of a permanent empty gap;
  keep the partition occupied at eye height so the rooms remain distinct.
- For multiple stories, include a traversable connection such as stairs.
- For a later revision turn, return operations that transform the existing
  virtual structure into the requested revised structure. Include removals or
  replacements when needed.
- Do not include benchmark checks, explanations, markdown, or code fences.
"""


def _format_bbox(bbox: tuple[int, int, int, int, int, int] | None) -> str:
    if bbox is None:
        return "empty"
    x1, y1, z1, x2, y2, z2 = bbox
    return f"({x1},{y1},{z1})..({x2},{y2},{z2})"


def state_summary(state: "IntentState") -> str:
    coords = state.coords()
    if not coords:
        return "The virtual structure is empty."
    material_counts: dict[str, int] = {}
    layer_counts: dict[int, int] = {}
    for coord in coords:
        material = str(coord.get("material") or "unknown")
        material_counts[material] = material_counts.get(material, 0) + 1
        y = int(coord["y"])
        layer_counts[y] = layer_counts.get(y, 0) + 1
    materials = ", ".join(
        f"{name}={count}"
        for name, count in sorted(material_counts.items(), key=lambda row: (-row[1], row[0]))
    )
    layers = ", ".join(f"y={y}:{count}" for y, count in sorted(layer_counts.items()))
    return (
        f"Occupied blocks={len(coords)}; bounding box={_format_bbox(state.bbox())}; "
        f"materials=[{materials}]; layers=[{layers}]."
    )


def build_turn_messages(
    history: Sequence[dict[str, str]],
    *,
    prompt: str,
    turn_index: int,
    n_turns: int,
    summary: str,
) -> list[dict[str, str]]:
    user = (
        f"TURN {turn_index}/{n_turns}\n"
        f"CURRENT VIRTUAL STATE: {summary}\n\n"
        f"MINECERAFT TASK:\n{prompt}\n\n"
        "Return the operations for this turn as one strict JSON object."
    )
    return [{"role": "system", "content": SYSTEM_PROMPT}, *history, {"role": "user", "content": user}]


def extract_json_object(text: str) -> dict[str, Any]:
    stripped = text.strip()
    stripped = re.sub(r"^```(?:json)?\s*", "", stripped, flags=re.IGNORECASE)
    stripped = re.sub(r"\s*```$", "", stripped)
    candidates = [stripped]
    first = stripped.find("{")
    if first >= 0:
        candidates.append(stripped[first:])
    decoder = json.JSONDecoder()
    last_error: Exception | None = None
    for candidate in candidates:
        try:
            value = json.loads(candidate)
            if isinstance(value, dict):
                return value
        except json.JSONDecodeError as exc:
            last_error = exc
        for match in re.finditer(r"\{", candidate):
            try:
                value, _ = decoder.raw_decode(candidate[match.start():])
            except json.JSONDecodeError as exc:
                last_error = exc
                continue
            if isinstance(value, dict):
                return value
    raise PlanValidationError(f"Response does not contain a JSON object: {last_error}")


def _as_int(value: Any, field: str) -> int:
    if isinstance(value, bool):
        raise PlanValidationError(f"{field} must be an integer")
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and re.fullmatch(r"[+-]?\d+", value.strip()):
        return int(value)
    raise PlanValidationError(f"{field} must be an integer, got {value!r}")


def parse_coordinate(value: Any, field: str, origin: tuple[int, int, int]) -> tuple[int, int, int]:
    if isinstance(value, dict):
        if not all(axis in value for axis in ("x", "y", "z")):
            raise PlanValidationError(f"{field} must contain x, y, and z")
        value = [value["x"], value["y"], value["z"]]
    if not isinstance(value, (list, tuple)) or len(value) != 3:
        raise PlanValidationError(f"{field} must be a three-element coordinate")
    result: list[int] = []
    for axis, raw, base in zip("xyz", value, origin):
        if isinstance(raw, str) and raw.strip().startswith("~"):
            offset_text = raw.strip()[1:] or "0"
            try:
                offset = float(offset_text)
            except ValueError as exc:
                raise PlanValidationError(f"{field}.{axis} has an invalid ~ offset") from exc
            result.append(math.floor(base + offset))
        else:
            result.append(_as_int(raw, f"{field}.{axis}"))
    return result[0], result[1], result[2]


def clean_block(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise PlanValidationError("block/material must be a nonempty string")
    token = value.strip().lower()
    if token.startswith("minecraft:"):
        token = token[len("minecraft:") :]
    if re.search(r"\s", token.split("[", 1)[0]):
        raise PlanValidationError(f"Invalid block id: {value!r}")
    return token


def material_name(block: str) -> str:
    return block.split("[", 1)[0]


def _volume(a: tuple[int, int, int], b: tuple[int, int, int]) -> int:
    return (
        (abs(a[0] - b[0]) + 1)
        * (abs(a[1] - b[1]) + 1)
        * (abs(a[2] - b[2]) + 1)
    )


def _rect_from_fields(
    value: dict[str, Any],
    *,
    origin: tuple[int, int, int],
) -> tuple[tuple[int, int, int], tuple[int, int, int]]:
    starts = ("from", "start", "pos1", "min")
    ends = ("to", "end", "pos2", "max")
    start = next((value[key] for key in starts if key in value), None)
    end = next((value[key] for key in ends if key in value), None)
    if start is None and all(key in value for key in ("x1", "y1", "z1")):
        start = [value["x1"], value["y1"], value["z1"]]
    if end is None and all(key in value for key in ("x2", "y2", "z2")):
        end = [value["x2"], value["y2"], value["z2"]]
    if start is None or end is None:
        raise PlanValidationError("Region operation needs from/to or x1..z2 coordinates")
    a = parse_coordinate(start, "from", origin)
    b = parse_coordinate(end, "to", origin)
    if _volume(a, b) > MAX_OPERATION_CELLS:
        raise PlanValidationError(f"Operation volume exceeds {MAX_OPERATION_CELLS} cells")
    return a, b


def parse_minecraft_command(
    command: str,
    *,
    origin: tuple[int, int, int],
) -> dict[str, Any]:
    text = command.strip()
    if text.lower().startswith("say "):
        text = text[4:].strip()
    if text.startswith("/"):
        text = text[1:]
    try:
        parts = shlex.split(text)
    except ValueError as exc:
        raise PlanValidationError(f"Could not tokenize command: {command!r}") from exc
    if not parts:
        raise PlanValidationError("Empty command")
    name = parts[0].lower()
    if name not in {"fill", "setblock"}:
        raise PlanValidationError(f"Unsupported command {name!r}")

    if name == "setblock":
        if len(parts) < 5:
            raise PlanValidationError(f"Incomplete /setblock: {command!r}")
        values = [
            parse_coordinate([parts[1], parts[2], parts[3]], "setblock position", origin)
        ]
        block = clean_block(parts[4])
        if material_name(block) in AIR_BLOCKS:
            return {
                "kind": "remove",
                "a": values[0],
                "b": values[0],
                "block": None,
                "mode": "replace",
                "filter": None,
                "source": command,
            }
        mode = parts[5].lower() if len(parts) >= 6 else "replace"
        if mode not in FILL_MODES:
            mode = "replace"
        return {
            "kind": "set",
            "a": values[0],
            "b": values[0],
            "block": block,
            "mode": mode,
            "filter": None,
            "source": command,
        }

    if len(parts) < 8:
        raise PlanValidationError(f"Incomplete /fill: {command!r}")
    a = parse_coordinate([parts[1], parts[2], parts[3]], "fill from", origin)
    b = parse_coordinate([parts[4], parts[5], parts[6]], "fill to", origin)
    if _volume(a, b) > MAX_OPERATION_CELLS:
        raise PlanValidationError(f"Operation volume exceeds {MAX_OPERATION_CELLS} cells")
    block = clean_block(parts[7])
    if material_name(block) in AIR_BLOCKS:
        return {
            "kind": "remove",
            "a": a,
            "b": b,
            "block": None,
            "mode": "replace",
            "filter": None,
            "source": command,
        }
    mode = parts[8].lower() if len(parts) >= 9 else "replace"
    if mode not in FILL_MODES:
        mode = "replace"
    filter_block = None
    if mode == "replace" and len(parts) >= 11 and parts[9].lower() == "replace":
        filter_block = clean_block(parts[10])
    return {
        "kind": "fill",
        "a": a,
        "b": b,
        "block": block,
        "mode": mode,
        "filter": filter_block,
        "source": command,
    }


def parse_plan_operation(value: Any, *, origin: tuple[int, int, int]) -> dict[str, Any]:
    if isinstance(value, str):
        return parse_minecraft_command(value, origin=origin)
    if not isinstance(value, dict):
        raise PlanValidationError(f"Operation must be an object or command: {value!r}")
    kind = str(value.get("type") or value.get("op") or value.get("action") or "").lower()
    if not kind:
        if "at" in value or "position" in value or "pos" in value:
            kind = "set"
        elif "from" in value or "start" in value or "pos1" in value:
            kind = "fill"
        else:
            raise PlanValidationError("Operation is missing type/op")
    if kind in {"break", "dig", "delete"}:
        kind = "remove"
    if kind in {"place", "setblock"}:
        has_region = any(key in value for key in ("from", "start", "pos1", "min", "x1"))
        kind = "fill" if has_region else "set"

    if kind == "clear":
        if "from" not in value and "start" not in value and "x1" not in value:
            return {"kind": "clear", "source": value}
        a, b = _rect_from_fields(value, origin=origin)
        return {
            "kind": "remove",
            "a": a,
            "b": b,
            "block": None,
            "mode": "replace",
            "filter": None,
            "source": value,
        }

    if kind == "remove":
        a, b = _rect_from_fields(value, origin=origin)
        return {
            "kind": "remove",
            "a": a,
            "b": b,
            "block": None,
            "mode": "replace",
            "filter": None,
            "source": value,
        }

    if kind == "set":
        position = next(
            (value[key] for key in ("at", "position", "pos") if key in value),
            None,
        )
        if position is None:
            raise PlanValidationError("set operation requires at/position/pos")
        point = parse_coordinate(position, "at", origin)
        block = clean_block(value.get("block") or value.get("material"))
        if material_name(block) in AIR_BLOCKS:
            return {
                "kind": "remove",
                "a": point,
                "b": point,
                "block": None,
                "mode": "replace",
                "filter": None,
                "source": value,
            }
        mode = str(value.get("mode") or "replace").lower()
        if mode not in FILL_MODES:
            mode = "replace"
        return {
            "kind": "set",
            "a": point,
            "b": point,
            "block": block,
            "mode": mode,
            "filter": None,
            "source": value,
        }

    if kind == "fill":
        a, b = _rect_from_fields(value, origin=origin)
        block = clean_block(value.get("block") or value.get("material"))
        if material_name(block) in AIR_BLOCKS:
            return {
                "kind": "remove",
                "a": a,
                "b": b,
                "block": None,
                "mode": "replace",
                "filter": None,
                "source": value,
            }
        mode = str(value.get("mode") or "replace").lower()
        if mode not in FILL_MODES:
            raise PlanValidationError(f"Unsupported fill mode: {mode!r}")
        filter_block = value.get("replace") or value.get("filter")
        return {
            "kind": "fill",
            "a": a,
            "b": b,
            "block": block,
            "mode": mode,
            "filter": clean_block(filter_block) if filter_block else None,
            "source": value,
        }
    raise PlanValidationError(f"Unsupported operation type: {kind!r}")


def parse_plan(
    response: str,
    *,
    origin: tuple[int, int, int] = (0, 0, 0),
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    obj = extract_json_object(response)
    plan_origin = (
        parse_coordinate(obj["origin"], "origin", (0, 0, 0))
        if obj.get("origin") is not None
        else origin
    )
    raw_operations = obj.get("operations", obj.get("commands"))
    if isinstance(raw_operations, str):
        raw_operations = [line for line in raw_operations.splitlines() if line.strip()]
    if raw_operations is None and ("type" in obj or "op" in obj):
        raw_operations = [obj]
    if not isinstance(raw_operations, list):
        raise PlanValidationError("Plan must contain an operations or commands array")
    operations = [
        parse_plan_operation(value, origin=plan_origin) for value in raw_operations
    ]
    if not operations:
        raise PlanValidationError("Plan contains no operations")
    return obj, operations


def _range_values(a: int, b: int) -> list[int]:
    return list(range(min(a, b), max(a, b) + 1))


def serpentine_cells(
    a: tuple[int, int, int],
    b: tuple[int, int, int],
) -> list[tuple[int, int, int]]:
    """Return a face-connected traversal for a rectangular solid."""
    xs = _range_values(a[0], b[0])
    ys = _range_values(a[1], b[1])
    zs = _range_values(a[2], b[2])
    cells: list[tuple[int, int, int]] = []
    last: tuple[int, int, int] | None = None
    for y_index, y in enumerate(ys):
        z_order = zs if y_index % 2 == 0 else list(reversed(zs))
        best: list[tuple[int, int, int]] | None = None
        best_distance: int | None = None
        for initial_direction in (1, -1):
            layer: list[tuple[int, int, int]] = []
            for z_index, z in enumerate(z_order):
                reverse = (initial_direction < 0) ^ (z_index % 2 == 1)
                x_order = list(reversed(xs)) if reverse else xs
                layer.extend((x, y, z) for x in x_order)
            distance = (
                0
                if last is None or layer[0] == last
                else abs(last[0] - layer[0][0])
                + abs(last[1] - layer[0][1])
                + abs(last[2] - layer[0][2])
            )
            if best_distance is None or distance < best_distance:
                best = layer
                best_distance = distance
        assert best is not None
        cells.extend(best)
        last = best[-1]
    return cells


def _surface_cells(a: tuple[int, int, int], b: tuple[int, int, int]) -> set[tuple[int, int, int]]:
    x1, x2 = sorted((a[0], b[0]))
    y1, y2 = sorted((a[1], b[1]))
    z1, z2 = sorted((a[2], b[2]))
    result: set[tuple[int, int, int]] = set()
    for x in range(x1, x2 + 1):
        for y in range(y1, y2 + 1):
            for z in range(z1, z2 + 1):
                if x in (x1, x2) or y in (y1, y2) or z in (z1, z2):
                    result.add((x, y, z))
    return result


class IntentState:
    """Ordered virtual block state used to build evaluator coordinates."""

    def __init__(self) -> None:
        self._blocks: dict[tuple[int, int, int], dict[str, Any]] = {}
        self.operation_count = 0

    def clone(self) -> "IntentState":
        cloned = IntentState()
        cloned._blocks = {key: dict(value) for key, value in self._blocks.items()}
        cloned.operation_count = self.operation_count
        return cloned

    def coords(self) -> list[dict[str, Any]]:
        return [dict(value) for value in self._blocks.values()]

    def bbox(self) -> tuple[int, int, int, int, int, int] | None:
        if not self._blocks:
            return None
        keys = self._blocks.keys()
        return (
            min(key[0] for key in keys),
            min(key[1] for key in keys),
            min(key[2] for key in keys),
            max(key[0] for key in keys),
            max(key[1] for key in keys),
            max(key[2] for key in keys),
        )

    def apply(
        self,
        operations: Iterable[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        events: list[dict[str, Any]] = []
        for operation in operations:
            self.operation_count += 1
            changed = self._apply_one(operation)
            events.append(
                {
                    "operation_index": self.operation_count,
                    "kind": operation["kind"],
                    "mode": operation.get("mode"),
                    "block": operation.get("block"),
                    "changed": changed,
                }
            )
        return events

    def _apply_one(self, operation: dict[str, Any]) -> int:
        kind = operation["kind"]
        if kind == "clear":
            changed = len(self._blocks)
            self._blocks.clear()
            return changed
        if kind == "remove":
            return self._remove(operation["a"], operation["b"])
        if kind not in {"fill", "set"}:
            raise PlanValidationError(f"Unsupported operation kind: {kind!r}")
        return self._place(operation)

    def _remove(self, a: tuple[int, int, int], b: tuple[int, int, int]) -> int:
        changed = 0
        for key in serpentine_cells(a, b):
            if self._blocks.pop(key, None) is not None:
                changed += 1
        return changed

    def _place(self, operation: dict[str, Any]) -> int:
        a = operation["a"]
        b = operation["b"]
        block = operation["block"]
        block_state = clean_block(block)
        block_name = material_name(block_state)
        mode = operation.get("mode") or "replace"
        filter_block = operation.get("filter")
        cells = serpentine_cells(a, b)

        if mode in {"hollow", "outline"}:
            surface = _surface_cells(a, b)
            cells = [cell for cell in cells if cell in surface]

        changed = 0
        for key in cells:
            current = self._blocks.get(key)
            if filter_block and (
                current is None
                or material_name(str(current.get("material") or "")) != filter_block
            ):
                continue
            if mode == "keep" and current is not None:
                continue
            if mode == "destroy" and current is None:
                continue
            next_value = {
                "x": key[0],
                "y": key[1],
                "z": key[2],
                "material": block_name,
            }
            if current != next_value:
                self._blocks[key] = next_value
                changed += 1

        if mode == "hollow":
            x1, x2 = sorted((a[0], b[0]))
            y1, y2 = sorted((a[1], b[1]))
            z1, z2 = sorted((a[2], b[2]))
            if x1 < x2 and y1 < y2 and z1 < z2:
                for key in list(self._blocks):
                    if x1 < key[0] < x2 and y1 < key[1] < y2 and z1 < key[2] < z2:
                        self._blocks.pop(key)
                        changed += 1
        return changed


def plan_quality_issues(
    *,
    prompt: str,
    state: IntentState,
    operations: Sequence[dict[str, Any]],
) -> list[str]:
    """Catch obviously incomplete plans without exposing evaluator checks."""
    whole_building = re.search(
        r"\b(house|home|studio|cabin|theater|theatre)\b",
        prompt,
        flags=re.IGNORECASE,
    )
    partial_structure = re.search(
        r"\b(foundation|floor|wall|roof|ceiling|pillar|column|frame|"
        r"bridge|dome|stair|window|door)\b",
        prompt,
        flags=re.IGNORECASE,
    )
    if not whole_building and (
        partial_structure
        or not re.search(r"\bbuilding\b", prompt, flags=re.IGNORECASE)
    ):
        return []
    trial = state.clone()
    trial.apply(operations)
    coords = trial.coords()
    if not coords:
        return ["A habitable building plan must contain blocks."]
    issues: list[str] = []
    height = max(int(coord["y"]) for coord in coords) - min(
        int(coord["y"]) for coord in coords
    )
    if height < 2:
        issues.append(
            "The habitable building is still flat; include walls and a roof above the floor."
        )
    if not re.search(r"\b(sealed|windowless|doorless)\b", prompt, re.IGNORECASE):
        if not any("door" in str(coord.get("material") or "") for coord in coords):
            issues.append(
                "The habitable building has no door; add at least one accessible door block."
            )
    return issues


def request_valid_plan(
    *,
    messages: list[dict[str, str]],
    base_url: str,
    api_key: str,
    model: str,
    timeout: float,
    max_tokens: int,
    retries: int,
) -> tuple[str, dict[str, Any], list[dict[str, Any]], list[str]]:
    working = list(messages)
    errors: list[str] = []
    for attempt in range(retries + 1):
        try:
            raw = chat_completion(
                base_url=base_url,
                api_key=api_key,
                model=model,
                messages=working,
                timeout=timeout,
                max_tokens=max_tokens,
            )
        except RuntimeError as exc:
            errors.append(str(exc))
            if attempt >= retries:
                raise RuntimeError(
                    "Model request failed after "
                    f"{attempt + 1} attempt(s): " + "; ".join(errors)
                ) from exc
            working.append(
                {
                    "role": "user",
                    "content": (
                        "The previous model request did not produce a usable response. "
                        "Return the required strict JSON build plan now, with no prose "
                        "or markdown."
                    ),
                }
            )
            continue
        try:
            plan, operations = parse_plan(raw)
            return raw, plan, operations, errors
        except PlanValidationError as exc:
            errors.append(str(exc))
            if attempt >= retries:
                raise PlanValidationError(
                    "Model did not return a valid build plan: " + "; ".join(errors)
                ) from exc
            working.extend(
                [
                    {"role": "assistant", "content": raw},
                    {
                        "role": "user",
                        "content": (
                            "The previous response was invalid: "
                            f"{exc}. Return one corrected strict JSON object with an "
                            "operations array. Do not add prose or markdown."
                        ),
                    },
                ]
            )
    raise AssertionError("unreachable")


def run_evaluator(
    mineceraft_root: Path,
    raw_path: Path,
    results_dir: Path,
) -> tuple[Any, Path, Path]:
    old_cwd = Path.cwd()
    root_text = str(mineceraft_root)
    sys.path.insert(0, root_text)
    try:
        os.chdir(mineceraft_root)
        from eval_from_raw import evaluate_from_raw

        coords, log_path, csv_path = evaluate_from_raw([raw_path], results_dir=results_dir)
        return coords, log_path, csv_path
    finally:
        os.chdir(old_cwd)
        try:
            sys.path.remove(root_text)
        except ValueError:
            pass


def write_eval_summary(
    csv_path: Path,
    output_path: Path,
    turn_records: Sequence[dict[str, Any]],
) -> dict[str, Any]:
    rows: list[dict[str, str]] = []
    with csv_path.open(newline="", encoding="utf-8") as file:
        rows = list(csv.DictReader(file))
    by_category: dict[str, dict[str, float | int]] = {}
    by_run: dict[int, dict[str, Any]] = {}
    total_score = 0.0
    for row in rows:
        passed = float(row["passed"])
        run_idx = int(row["run_idx"])
        turn_idx = int(row["turn_idx"])
        check_name = row["check_fn"]
        if check_name.startswith("eval_code."):
            check_name = check_name[len("eval_code.") :]
        category = check_name.split(".", 1)[0]
        total_score += passed
        category_entry = by_category.setdefault(
            category, {"score": 0.0, "total": 0}
        )
        category_entry["score"] = float(category_entry["score"]) + passed
        category_entry["total"] = int(category_entry["total"]) + 1
        run = by_run.setdefault(
            run_idx,
            {
                "run_idx": run_idx,
                "turns": {},
            },
        )
        turn = run["turns"].setdefault(
            turn_idx, {"score": 0.0, "total": 0, "full": True}
        )
        turn["score"] = float(turn["score"]) + passed
        turn["total"] = int(turn["total"]) + 1
        if passed < 1:
            turn["full"] = False

    metadata = {
        (int(record["run_idx"]), int(record["turn_idx"])): record
        for record in turn_records
    }
    runs_summary: list[dict[str, Any]] = []
    full_turns = 0
    for run_idx, run in sorted(by_run.items()):
        turns: list[dict[str, Any]] = []
        for turn_idx, values in sorted(run["turns"].items()):
            full_turns += int(values["full"])
            record = metadata.get((run_idx, turn_idx), {})
            turns.append(
                {
                    "turn_idx": turn_idx,
                    "case": record.get("item_index"),
                    "variant": record.get("variant_index"),
                    "prompt": record.get("prompt"),
                    "score": values["score"],
                    "total": values["total"],
                    "full": values["full"],
                    "adapter_error": record.get("adapter_error"),
                }
            )
        runs_summary.append({"run_idx": run_idx, "turns": turns})
    total = len(rows)
    summary = {
        "score": total_score,
        "total": total,
        "percentage": (total_score / total * 100.0) if total else 0.0,
        "full_turns": full_turns,
        "turn_count": len(metadata),
        "by_category": by_category,
        "runs": runs_summary,
    }
    output_path.write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--benchmark", type=Path, default=DEFAULT_BENCHMARK)
    parser.add_argument("--case", "--problem", dest="case", type=int, default=0)
    parser.add_argument("--variant", type=int, default=0)
    parser.add_argument("--cases", help="Comma-separated case indices and ranges, e.g. 0,2-4")
    parser.add_argument(
        "--all-cases",
        action="store_true",
        help="Run every top-level benchmark case using --variant",
    )
    parser.add_argument(
        "--all-variants",
        action="store_true",
        help="Run every prompt variant for each selected case",
    )
    parser.add_argument("--limit", type=int, help="Limit the number of selected runs")
    parser.add_argument(
        "--max-turns",
        type=int,
        help="Stop a multi-turn case after this many turns",
    )
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--agent", default="steveX-1")
    parser.add_argument("--api-key-env")
    parser.add_argument("--base-url")
    parser.add_argument("--model")
    parser.add_argument("--timeout", type=float, default=180.0)
    parser.add_argument("--max-tokens", type=int, default=32768)
    parser.add_argument("--retries", type=int, default=2)
    parser.add_argument(
        "--plan-reviews",
        type=int,
        default=1,
        help="Maximum generic completeness reviews for each plan",
    )
    parser.add_argument("--mineceraft-root", type=Path, default=DEFAULT_MINECERAFT_ROOT)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument(
        "--no-evaluate",
        action="store_true",
        help="Write raw intent records without running the official evaluator",
    )
    args = parser.parse_args()

    if args.max_turns is not None and args.max_turns < 1:
        parser.error("--max-turns must be at least 1")
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be at least 1")
    if not args.config.exists():
        raise RuntimeError(f"SteveX config not found: {args.config}")

    benchmark_data = json.loads(args.benchmark.read_text(encoding="utf-8"))
    if not isinstance(benchmark_data, list):
        raise BenchmarkError("Benchmark root must be an array")
    if args.cases:
        item_indices = parse_index_spec(args.cases)
    elif args.all_cases:
        item_indices = list(range(len(benchmark_data)))
    else:
        item_indices = [args.case]

    case_indices = item_indices
    variant_indices: list[int] = []
    if args.all_variants:
        for item_index in item_indices:
            variants = benchmark_data[item_index].get("prompts", [])
            variant_indices.extend(range(len(variants)))
    else:
        variant_indices = [args.variant]

    if args.all_variants:
        cases: list[BenchmarkCase] = []
        for item_index in case_indices:
            available = len(benchmark_data[item_index].get("prompts", []))
            cases.extend(
                load_benchmark_cases(
                    args.benchmark,
                    item_indices=[item_index],
                    variant_indices=list(range(available)),
                    max_turns=args.max_turns,
                )
            )
    else:
        cases = load_benchmark_cases(
            args.benchmark,
            item_indices=case_indices,
            variant_indices=variant_indices,
            max_turns=args.max_turns,
        )
    if args.limit:
        cases = cases[: args.limit]
    if not cases:
        raise RuntimeError("No benchmark cases selected")

    llm = load_agent_llm_config(args.config, args.agent)
    api_key = resolve_api_key(llm, args.api_key_env)
    base_url = args.base_url or str(
        llm.get("baseUrl") or "https://api.deepseek.com/v1/chat/completions"
    )
    model = args.model or str(llm.get("model") or "unknown")

    args.out.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    model_safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", model)
    raw_path = args.out / f"eval_{model_safe}_{ts}_raw.json"
    manifest_path = args.out / f"run_{model_safe}_{ts}.json"

    turn_records: list[dict[str, Any]] = []
    manifest_runs: list[dict[str, Any]] = []
    for run_idx, case in enumerate(cases, start=1):
        state = IntentState()
        history: list[dict[str, str]] = []
        run_record: dict[str, Any] = {
            "run_idx": run_idx,
            "item_index": case.item_index,
            "variant_index": case.variant_index,
            "comment": case.comment,
            "turns": [],
        }
        print(
            f"[run {run_idx}/{len(cases)}] case={case.item_index} "
            f"variant={case.variant_index} turns={len(case.prompts)}"
        )
        for turn_index, (prompt, checks) in enumerate(
            zip(case.prompts, case.checks),
            start=1,
        ):
            messages = build_turn_messages(
                history,
                prompt=prompt,
                turn_index=turn_index,
                n_turns=len(case.prompts),
                summary=state_summary(state),
            )
            record: dict[str, Any] = {
                "run_idx": run_idx,
                "turn_idx": turn_index,
                "n_turns": len(case.prompts),
                "prompt": prompt,
                "checks": checks,
                "coords": state.coords(),
                "_comment": case.comment,
                "builder_model": model,
                "model_safe": model_safe,
                "ts": ts,
                "action_file": None,
                "adapter": "stevex-mineceraft-intent-v2",
                "item_index": case.item_index,
                "variant_index": case.variant_index,
            }
            try:
                raw, plan, operations, retry_errors = request_valid_plan(
                    messages=messages,
                    base_url=base_url,
                    api_key=api_key,
                    model=model,
                    timeout=args.timeout,
                    max_tokens=args.max_tokens,
                    retries=max(args.retries, 0),
                )
                quality_errors: list[str] = []
                for _ in range(max(args.plan_reviews, 0)):
                    issues = plan_quality_issues(
                        prompt=prompt,
                        state=state,
                        operations=operations,
                    )
                    if not issues:
                        break
                    quality_errors.extend(issues)
                    review_messages = [
                        *messages,
                        {"role": "assistant", "content": raw},
                        {
                            "role": "user",
                            "content": (
                                "Revise the plan before it is accepted. "
                                + " ".join(issues)
                                + " Return the complete corrected strict JSON object "
                                "for this turn."
                            ),
                        },
                    ]
                    raw, plan, operations, parse_errors = request_valid_plan(
                        messages=review_messages,
                        base_url=base_url,
                        api_key=api_key,
                        model=model,
                        timeout=args.timeout,
                        max_tokens=args.max_tokens,
                        retries=max(args.retries, 0),
                    )
                    retry_errors.extend(parse_errors)
                quality_warnings = plan_quality_issues(
                    prompt=prompt,
                    state=state,
                    operations=operations,
                )
                history.extend(
                    [
                        {"role": "user", "content": messages[-1]["content"]},
                        {"role": "assistant", "content": raw},
                    ]
                )
                events = state.apply(operations)
                record.update(
                    {
                        "coords": state.coords(),
                        "model_response": raw,
                        "plan": plan,
                        "operation_events": events,
                        "operation_count": len(operations),
                        "state_summary": state_summary(state),
                        "plan_retry_errors": retry_errors,
                        "plan_quality_errors": quality_errors,
                        "plan_quality_warnings": quality_warnings,
                    }
                )
                print(
                    f"  turn {turn_index}: operations={len(operations)} "
                    f"coords={len(record['coords'])}"
                )
            except Exception as exc:
                record["adapter_error"] = _redact(str(exc), api_key)
                record["coords"] = state.coords()
                print(f"  turn {turn_index}: ERROR {record['adapter_error']}")

            turn_records.append(record)
            run_record["turns"].append(record)
            with raw_path.open("w", encoding="utf-8") as file:
                for row in turn_records:
                    file.write(json.dumps(row, ensure_ascii=False) + "\n")
        manifest_runs.append(run_record)

    manifest = {
        "ok": all("adapter_error" not in record for record in turn_records),
        "mode": "intent-only",
        "benchmark": str(args.benchmark),
        "agent": args.agent,
        "model": model,
        "raw_path": str(raw_path),
        "case_count": len(cases),
        "turn_count": len(turn_records),
        "runs": manifest_runs,
    }
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"raw: {raw_path}")
    print(f"manifest: {manifest_path}")

    if not args.no_evaluate:
        _, log_path, csv_path = run_evaluator(
            args.mineceraft_root, raw_path, args.out
        )
        summary_path = args.out / f"summary_{model_safe}_{ts}.json"
        summary = write_eval_summary(csv_path, summary_path, turn_records)
        print(f"log: {log_path}")
        print(f"csv: {csv_path}")
        print(f"summary: {summary_path}")
        print(
            f"score: {summary['score']:.4f} / {summary['total']} "
            f"({summary['percentage']:.2f}%)"
        )


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise
