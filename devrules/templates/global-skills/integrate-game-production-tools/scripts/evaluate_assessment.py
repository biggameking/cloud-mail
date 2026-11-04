#!/usr/bin/env python3
"""Deterministically evaluate an assessment; hard gates always precede scores."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import (  # noqa: E402
    DECISIONS,
    ValidationError,
    dump_json,
    ensure_hex_commit,
    evaluate_hard_gates,
    gate_failures,
    load_json,
    nested_value,
    stable_hash,
)


def _score(capability: dict[str, Any], record: dict[str, Any]) -> float:
    score = capability.get("score", record.get("score", 0))
    if isinstance(score, dict):
        numbers = [float(v) for v in score.values() if isinstance(v, (int, float))]
        return sum(numbers) / len(numbers) if numbers else 0.0
    try:
        return float(score)
    except (TypeError, ValueError):
        return 0.0


def _is_junk(record: dict[str, Any], capability: dict[str, Any]) -> bool:
    flags = (
        record.get("junk"),
        record.get("readme_only"),
        record.get("fake_readme_only"),
        capability.get("junk"),
        capability.get("readme_only"),
    )
    if any(value is True for value in flags):
        return True
    kind = str(record.get("repository_type", record.get("type", ""))).lower()
    return kind in {"junk", "readme-only", "fake", "placeholder", "scaffold-only"}


def _capability_decision(capability: dict[str, Any]) -> str:
    decision = str(capability.get("decision", capability.get("action", "reject"))).strip().lower()
    return decision if decision in DECISIONS else "reject"


def evaluate(record: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(record, dict):
        raise ValidationError("assessment must be a JSON object")
    ensure_hex_commit(record.get("reviewed_commit", ""))
    tree_hash = str(record.get("tree_hash", ""))
    license_hash = str(record.get("license_evidence_hash", ""))
    if not re.fullmatch(r"[0-9a-fA-F]{40}", tree_hash):
        raise ValidationError("assessment requires a real 40-character repository tree hash")
    if not re.fullmatch(r"[0-9a-fA-F]{64}", license_hash):
        raise ValidationError("assessment requires a real 64-character license evidence SHA-256")
    gates = evaluate_hard_gates(record)
    failures = gate_failures(gates)
    capabilities = record.get("capabilities")
    if not isinstance(capabilities, list) or not capabilities:
        capabilities = [{
            "capability_id": record.get("capability_id", record.get("assessment_id", "unknown")),
            "decision": record.get("decision", "reject"),
            "score": record.get("score", 0),
        }]
    evaluated: list[dict[str, Any]] = []
    for original in capabilities:
        capability = original if isinstance(original, dict) else {"capability_id": str(original)}
        # A repository can contain both safe methods and blocked executable components.
        # Capability-level overrides are explicit and never relax a repository failure unless
        # the record itself marks the boundary and supplies evidence for that capability.
        capability_record = dict(record)
        if isinstance(capability.get("hard_gates"), dict):
            merged_gates = dict(record.get("hard_gates", {}))
            merged_gates.update(capability["hard_gates"])
            capability_record["hard_gates"] = merged_gates
        capability_gates = evaluate_hard_gates(capability_record)
        # Capability-specific evidence can add a failure but cannot clear a
        # repository-level hard gate. Hard gates are never overrideable.
        capability_failures = sorted(set(failures) | set(gate_failures(capability_gates)))
        decision = _capability_decision(capability)
        reasons = list(capability.get("rejection_reasons", capability.get("reasons", [])) or [])
        if not isinstance(reasons, list):
            reasons = [str(reasons)]
        if _is_junk(record, capability):
            reasons.append("no evidence of actual implementation (junk/readme-only)")
        hard_rejected = bool(capability_failures)
        if hard_rejected:
            reasons.extend(f"hard_gate:{name}" for name in capability_failures if f"hard_gate:{name}" not in reasons)
        eligible = not reasons and decision != "reject"
        if hard_rejected or decision == "reject" or _is_junk(record, capability):
            eligible = False
        evaluated.append({
            **capability,
            "capability_id": str(capability.get("capability_id", "unknown")),
            "decision": decision,
            "score": _score(capability, record),
            "eligible": eligible,
            "reasons": reasons,
            "hard_gate_failures": capability_failures,
            "hard_gate_results": capability_gates,
        })
    overall = "approved" if any(item["eligible"] for item in evaluated) else "rejected"
    return {
        "assessment_id": record.get("assessment_id", stable_hash(record)[:16]),
        "integration_id": record.get("integration_id"),
        "repository_url": record.get("repository_url"),
        "reviewed_commit": record.get("reviewed_commit"),
        "evaluated_at": record.get("evaluated_at"),
        "decision": overall,
        "hard_gate_results": gates,
        "hard_gate_failures": failures,
        "capabilities": evaluated,
        "source_record": record.get("assessment_id"),
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", "-i", required=True, type=Path)
    parser.add_argument("--output", "-o", type=Path, help="write only with --apply")
    parser.add_argument("--apply", action="store_true", help="allow writing --output")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        result = evaluate(load_json(args.input))
        if args.output:
            if not args.apply:
                print("preview only; pass --apply to write output", file=sys.stderr)
            else:
                args.output.parent.mkdir(parents=True, exist_ok=True)
                dump_json(result, args.output)
        print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
        return 0 if result["decision"] == "approved" else 2
    except ValidationError as exc:
        print(f"assessment invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
