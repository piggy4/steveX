"""Export the hash path of dynamics-v4 into the original v2 runtime schema.

The runtime contract is unchanged: schema `stevex-shared-jepa-pilot-v2`, one
`encoder`/`target`/`predict`/`score`/`readout`, and `predict()` returning
`score` + `latent`.  The explicit item path and per-domain readout heads are
experimental and are not part of this export.
"""
from __future__ import annotations

import argparse
import hashlib
from pathlib import Path
import sys

import torch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "jepa-runtime"))

from multitask_model import RESIDUAL_VERSION, SharedJEPA  # noqa: E402


def mapping(source: dict, fallback: dict) -> dict:
    exported = {}
    for key, value in source.items():
        if key.startswith("hash_encoder."):
            exported["encoder." + key[len("hash_encoder."):]] = value
        elif key.startswith("target_hash."):
            exported["target." + key[len("target_hash."):]] = value
        elif key.startswith(("goal.", "action.", "predict.", "score.")):
            exported[key] = value
    # The v4 readout is per-domain; the original runtime has one readout and does
    # not use it for score/latent.  Keep the v2 readout so strict loading works.
    exported["readout.weight"] = fallback["readout.weight"]
    exported["readout.bias"] = fallback["readout.bias"]
    return exported


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("fallback", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    source = torch.load(args.source, map_location="cpu", weights_only=True)["model"]
    fallback = torch.load(args.fallback, map_location="cpu", weights_only=True)["model"]
    state = mapping(source, fallback)
    model = SharedJEPA(residual=True)
    missing, unexpected = model.load_state_dict(state, strict=False)
    if missing or unexpected:
        raise ValueError(f"v2 export mismatch: missing={missing} unexpected={unexpected}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    torch.save({"schema": RESIDUAL_VERSION, "model": state}, args.output)
    print(f"wrote {args.output} sha256={hashlib.sha256(args.output.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
