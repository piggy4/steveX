from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mineceraft_intent as adapter
import run_mineceraft_baseline as baseline

MINECERAFT_ROOT = adapter.DEFAULT_MINECERAFT_ROOT


class PlanParsingTests(unittest.TestCase):
    def test_json_plan_and_contiguous_traversal(self) -> None:
        response = json.dumps(
            {
                "operations": [
                    {
                        "type": "fill",
                        "from": [0, 0, 0],
                        "to": [2, 1, 2],
                        "block": "minecraft:stone",
                    }
                ]
            }
        )
        _, operations = adapter.parse_plan(response)
        state = adapter.IntentState()
        state.apply(operations)
        coords = state.coords()
        self.assertEqual(len(coords), 18)
        self.assertTrue(all(coord["material"] == "stone" for coord in coords))
        for previous, current in zip(coords, coords[1:]):
            distance = (
                abs(previous["x"] - current["x"])
                + abs(previous["y"] - current["y"])
                + abs(previous["z"] - current["z"])
            )
            self.assertEqual(distance, 1)

    def test_hollow_outline_keep_and_destroy_semantics(self) -> None:
        solid_response = json.dumps(
            {
                "operations": [
                    {
                        "type": "fill",
                        "from": [0, 0, 0],
                        "to": [2, 2, 2],
                        "block": "stone",
                    }
                ]
            }
        )
        _, solid = adapter.parse_plan(solid_response)
        state = adapter.IntentState()
        state.apply(solid)
        self.assertEqual(len(state.coords()), 27)

        outline_state = adapter.IntentState()
        outline_state.apply(solid)
        outline_state.apply(
            adapter.parse_plan(
                json.dumps(
                    {
                        "operations": [
                            {
                                "type": "fill",
                                "from": [0, 0, 0],
                                "to": [2, 2, 2],
                                "block": "glass",
                                "mode": "outline",
                            }
                        ]
                    }
                )
            )[1]
        )
        self.assertEqual(len(outline_state.coords()), 27)
        center = next(
            coord
            for coord in outline_state.coords()
            if (coord["x"], coord["y"], coord["z"]) == (1, 1, 1)
        )
        self.assertEqual(center["material"], "stone")

        hollow_state = adapter.IntentState()
        hollow_state.apply(solid)
        hollow_state.apply(
            adapter.parse_plan(
                json.dumps(
                    {
                        "operations": [
                            {
                                "type": "fill",
                                "from": [0, 0, 0],
                                "to": [2, 2, 2],
                                "block": "stone_bricks",
                                "mode": "hollow",
                            }
                        ]
                    }
                )
            )[1]
        )
        self.assertEqual(len(hollow_state.coords()), 26)
        self.assertNotIn((1, 1, 1), {
            (coord["x"], coord["y"], coord["z"])
            for coord in hollow_state.coords()
        })

        keep_state = adapter.IntentState()
        keep_state.apply(
            adapter.parse_plan(
                '{"operations":[{"type":"set","at":[0,0,0],'
                '"block":"stone"}]}'
            )[1]
        )
        keep_state.apply(
            adapter.parse_plan(
                '{"operations":[{"type":"set","at":[0,0,0],'
                '"block":"dirt","mode":"keep"}]}'
            )[1]
        )
        self.assertEqual(keep_state.coords()[0]["material"], "stone")

        destroy_state = adapter.IntentState()
        destroy_state.apply(solid)
        destroy_state.apply(
            adapter.parse_plan(
                '{"operations":[{"type":"fill","from":[0,0,0],'
                '"to":[2,2,2],"block":"dirt","mode":"destroy"}]}'
            )[1]
        )
        self.assertEqual(len(destroy_state.coords()), 27)
        self.assertTrue(
            all(coord["material"] == "dirt" for coord in destroy_state.coords())
        )

    def test_commands_and_removals_are_cumulative(self) -> None:
        state = adapter.IntentState()
        response = json.dumps(
            {
                "commands": [
                    "say /fill ~0 ~0 ~0 ~2 ~0 ~2 minecraft:stone",
                    "say /fill ~1 ~0 ~1 ~1 ~0 ~1 minecraft:air",
                ]
            }
        )
        state.apply(adapter.parse_plan(response)[1])
        coords = state.coords()
        self.assertEqual(len(coords), 8)
        self.assertNotIn(
            (1, 0, 1),
            {(coord["x"], coord["y"], coord["z"]) for coord in coords},
        )

    def test_hollow_command_and_relative_floor(self) -> None:
        response = json.dumps(
            {"commands": ["/fill ~-1 ~0 ~-1 ~1 ~2 ~1 minecraft:oak_planks hollow"]}
        )
        state = adapter.IntentState()
        state.apply(adapter.parse_plan(response)[1])
        self.assertEqual(len(state.coords()), 26)
        self.assertEqual(min(coord["x"] for coord in state.coords()), -1)

    def test_fenced_json_is_accepted(self) -> None:
        response = """\
```json
{"operations":[{"type":"set","at":[0,0,0],"block":"dirt"}]}
```
"""
        plan, operations = adapter.parse_plan(response)
        self.assertIn("operations", plan)
        self.assertEqual(len(operations), 1)

    def test_generic_building_review_rejects_flat_plan_without_door(self) -> None:
        self.assertEqual(
            adapter.plan_quality_issues(
                prompt=(
                    "Lay the foundation for a 7x7 block rectangular building. "
                    "Use stone blocks and make it one block deep."
                ),
                state=adapter.IntentState(),
                operations=adapter.parse_plan(
                    '{"operations":[{"type":"fill","from":[-3,0,-3],'
                    '"to":[3,0,3],"block":"stone"}]}'
                )[1],
            ),
            [],
        )
        floor = adapter.parse_plan(
            '{"operations":[{"type":"fill","from":[0,0,0],'
            '"to":[4,0,4],"block":"oak_planks"}]}'
        )[1]
        issues = adapter.plan_quality_issues(
            prompt="Build a studio.",
            state=adapter.IntentState(),
            operations=floor,
        )
        self.assertTrue(any("flat" in issue for issue in issues))
        self.assertTrue(any("door" in issue for issue in issues))

        complete = adapter.parse_plan(
            json.dumps(
                {
                    "operations": [
                        {
                            "type": "fill",
                            "from": [0, 0, 0],
                            "to": [4, 0, 4],
                            "block": "oak_planks",
                        },
                        {
                            "type": "fill",
                            "from": [0, 1, 0],
                            "to": [4, 3, 4],
                            "block": "oak_planks",
                            "mode": "outline",
                        },
                        {
                            "type": "fill",
                            "from": [0, 4, 0],
                            "to": [4, 4, 4],
                            "block": "dark_oak_planks",
                        },
                        {
                            "type": "set",
                            "at": [2, 1, 0],
                            "block": "oak_door",
                        },
                    ]
                }
            )
        )[1]
        self.assertEqual(
            adapter.plan_quality_issues(
                prompt="Build a studio.",
                state=adapter.IntentState(),
                operations=complete,
            ),
            [],
        )


class BenchmarkLoadingTests(unittest.TestCase):
    def test_variant_selection_matches_checks(self) -> None:
        benchmark = MINECERAFT_ROOT / "benchmarks" / "1-se-1.1-foundations.json"
        first = adapter.load_benchmark_cases(
            benchmark,
            item_indices=[0],
            variant_indices=[0],
            max_turns=None,
        )
        second = adapter.load_benchmark_cases(
            benchmark,
            item_indices=[0],
            variant_indices=[1],
            max_turns=None,
        )
        self.assertEqual(first[0].item_index, 0)
        self.assertEqual(first[0].variant_index, 0)
        self.assertNotEqual(first[0].prompts[0], second[0].prompts[0])
        self.assertEqual(len(first[0].checks), 1)

    def test_multi_turn_case_preserves_turn_checks(self) -> None:
        benchmark = (
            MINECERAFT_ROOT
            / "benchmarks"
            / "4-cm-9-multi(5)-turn-revision.json"
        )
        cases = adapter.load_benchmark_cases(
            benchmark,
            item_indices=[0],
            variant_indices=[0],
            max_turns=3,
        )
        self.assertEqual(len(cases[0].prompts), 3)
        self.assertEqual(len(cases[0].checks), 3)


class EvaluatorIntegrationTests(unittest.TestCase):
    def test_foundation_plan_passes_official_evaluator(self) -> None:
        benchmark = MINECERAFT_ROOT / "benchmarks" / "1-se-1.1-foundations.json"
        case = adapter.load_benchmark_cases(
            benchmark,
            item_indices=[0],
            variant_indices=[0],
            max_turns=None,
        )[0]
        state = adapter.IntentState()
        state.apply(
            adapter.parse_plan(
                '{"operations":[{"type":"fill","from":[-3,0,-3],'
                '"to":[3,0,3],"block":"stone"}]}'
            )[1]
        )
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            raw_path = output / "eval_fixture_20261203_120000_raw.json"
            record = {
                "run_idx": 1,
                "turn_idx": 1,
                "n_turns": 1,
                "prompt": case.prompts[0],
                "checks": case.checks[0],
                "coords": state.coords(),
                "_comment": "",
                "builder_model": "fixture",
                "model_safe": "fixture",
                "ts": "20261203_120000",
                "action_file": None,
                "adapter": "stevex-mineceraft-intent-v2",
                "item_index": 0,
                "variant_index": 0,
            }
            raw_path.write_text(
                json.dumps(record, ensure_ascii=False) + "\n",
                encoding="utf-8",
            )
            _, log_path, csv_path = adapter.run_evaluator(
                MINECERAFT_ROOT, raw_path, output
            )
            self.assertTrue(log_path.exists())
            self.assertIn("4.0 / 4", log_path.read_text(encoding="utf-8"))
            summary_path = output / "summary.json"
            summary = adapter.write_eval_summary(
                csv_path, summary_path, [record]
            )
            self.assertAlmostEqual(summary["score"], 4.0)
            self.assertEqual(summary["total"], 4)
            self.assertEqual(summary["full_turns"], 1)
            self.assertEqual(
                set(summary["by_category"]),
                {"efficiency", "material", "physical_plausibility", "size"},
            )


class BaselineRunnerTests(unittest.TestCase):
    def test_workload_and_aggregation(self) -> None:
        benchmark = MINECERAFT_ROOT / "benchmarks" / "1-se-1.1-foundations.json"
        questions, turns = baseline.benchmark_workload(benchmark)
        self.assertEqual((questions, turns), (64, 64))

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            summary_path = root / "summary_fixture.json"
            summary_path.write_text(
                json.dumps(
                    {
                        "score": 3.0,
                        "total": 4,
                        "percentage": 75.0,
                        "full_turns": 0,
                        "turn_count": 1,
                        "runs": [{"run_idx": 1, "turns": [{"turn_idx": 1}]}],
                        "by_category": {
                            "material": {"score": 1.0, "total": 1},
                            "size": {"score": 1.0, "total": 1},
                            "physical_plausibility": {"score": 1.0, "total": 1},
                            "efficiency": {"score": 0.0, "total": 1},
                        },
                    }
                ),
                encoding="utf-8",
            )
            aggregate = baseline.aggregate_summaries(
                [("fixture.json", summary_path)],
                expected_by_file={"fixture.json": (1, 1)},
            )
            self.assertEqual(aggregate["score"], 3.0)
            self.assertEqual(aggregate["checks"], 4)
            self.assertEqual(aggregate["questions"], 1)
            self.assertEqual(aggregate["turns"], 1)
            self.assertEqual(aggregate["by_group"]["accuracy"]["score"], 2.0)
            self.assertEqual(
                aggregate["by_group"]["planning"]["score"],
                0.0,
            )
            self.assertTrue(aggregate["all_expected_counts_ok"])


if __name__ == "__main__":
    unittest.main()
