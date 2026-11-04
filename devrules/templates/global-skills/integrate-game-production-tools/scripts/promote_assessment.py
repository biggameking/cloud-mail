#!/usr/bin/env python3
"""Promote eligible capabilities into a copy of the curated catalog."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import (  # noqa: E402
    ALLOWED_ADAPTERS,
    DECISIONS,
    ValidationError,
    dump_json,
    load_catalog,
    load_json,
    load_pack_for_entry,
    stable_hash,
)
from evaluate_assessment import evaluate  # noqa: E402


EXECUTABLE_DECISIONS = {"direct", "adapt"}
PINNED_TREES = {
    "github:htdt/godogen": "fff34a233374d5cd4efcced3c3e76b3479d627fe",
    "github:leigest519/opengame": "b0f2980952f02b1fd7b35d54f46ae9c0e54542d3",
    "github:zonghaoyuan/infiplot": "4ab6e3e67ddc91b7dbfff1226d125165d755870b",
}
PINNED_LICENSES = {
    "github:htdt/godogen": "2a615e648f971a022d44d8aa4eb0f36123ff7adc82f62d5d276bee8b63e4ab1c",
    "github:leigest519/opengame": "c6ce1b0645f8183e274ba7f642b23b81a99c1f9090ba535adb72a900d2385f71",
    "github:zonghaoyuan/infiplot": "e0eedba615d5cd1b986afb6c5b3a4b1ae33713e7e9dc74d19daec5e3221f9d2e",
}


def _entry_from_capability(record: dict[str, Any], capability: dict[str, Any]) -> dict[str, Any]:
    decision = str(capability.get("decision", "reject"))
    if decision not in DECISIONS or decision == "reject":
        raise ValidationError(f"capability {capability.get('capability_id')} is not promotable: {decision}")
    adapter_id = capability.get("adapter_id")
    if decision in EXECUTABLE_DECISIONS and adapter_id not in ALLOWED_ADAPTERS:
        raise ValidationError(
            f"executable capability {capability.get('capability_id')} must use an allow-listed adapter"
        )
    tree_hash = str(record.get("tree_hash", ""))
    license_hash = str(record.get("license_evidence_hash", ""))
    if not re.fullmatch(r"[0-9a-fA-F]{40}", tree_hash) or not re.fullmatch(r"[0-9a-fA-F]{64}", license_hash):
        raise ValidationError("promotion requires real repository tree and license evidence fingerprints")
    integration_id = str(record.get("integration_id", ""))
    if integration_id in PINNED_TREES and tree_hash.lower() != PINNED_TREES[integration_id]:
        raise ValidationError("promotion repository tree does not match the audited snapshot")
    if integration_id in PINNED_LICENSES and license_hash.lower() != PINNED_LICENSES[integration_id]:
        raise ValidationError("promotion license evidence does not match the audited snapshot")
    if decision in EXECUTABLE_DECISIONS and (not capability.get("adapter_version") or not capability.get("adapter_digest")):
        raise ValidationError("promotion requires adapter version and source digest for executable capability")
    if decision in EXECUTABLE_DECISIONS:
        adapter_file = SCRIPT_DIR / "adapters" / ("godogen.py" if adapter_id == "godogen-runtime-publisher.v1" else "opengame.py")
        if not adapter_file.exists() or hashlib.sha256(adapter_file.read_bytes()).hexdigest() != str(capability.get("adapter_digest")).lower():
            raise ValidationError("promotion adapter digest does not match installed adapter source")
    status = str(capability.get("promotion_status", capability.get("status", "approved"))).lower()
    if status not in {"approved", "pilot"}:
        status = "approved"
    conditions = capability.get("conditions", capability.get("pilot_conditions", {}))
    required_approvals = capability.get("required_approvals", capability.get("approval_gates", ["stage-owner-review"]))
    if status == "pilot" and (not isinstance(conditions, dict) or not conditions or not isinstance(required_approvals, list) or not required_approvals):
        raise ValidationError("pilot promotion requires non-empty conditions and required_approvals")
    entry = {
        "capability_id": str(capability["capability_id"]),
        "integration_id": record.get("integration_id"),
        "repository_url": record.get("repository_url"),
        "reviewed_commit": record.get("reviewed_commit"),
        "reviewed_at": record.get("reviewed_at"),
        "tree_hash": tree_hash,
        "license_evidence_hash": license_hash,
        "license": record.get("license", {}),
        "repository_roles": record.get("repository_roles", []),
        "decision": decision,
        "status": status,
        "capability_mode": "adapter" if decision in EXECUTABLE_DECISIONS else "method" if decision == "absorb_method" else "conditional" if decision == "conditional_target" else "reference",
        "pack_id": capability.get("pack_id") if decision == "absorb_method" else None,
        "pack_version": capability.get("pack_version") if decision == "absorb_method" else None,
        "pack_digest": capability.get("pack_digest") if decision == "absorb_method" else None,
        "pack_path": capability.get("pack_path") if decision == "absorb_method" else None,
        "pack_lifecycle_status": capability.get("pack_lifecycle_status") if decision == "absorb_method" else None,
        "selectable": True,
        "default_selectable": status == "approved",
        "adapter_id": adapter_id,
        "adapter_version": capability.get("adapter_version"),
        "adapter_digest": capability.get("adapter_digest"),
        "production_lanes": capability.get("production_lanes", []),
        "inputs": capability.get("inputs", []),
        "outputs": capability.get("outputs", []),
        "side_effects": capability.get("side_effects", []),
        "approval_gates": capability.get("approval_gates", []),
        "conditions": conditions,
        "required_approvals": required_approvals,
        "provenance": capability.get("provenance", record.get("evidence", [])),
        "promotion_prerequisites": capability.get("promotion_prerequisites", []),
    }
    if decision == "absorb_method":
        try:
            _, pack = load_pack_for_entry(entry)
        except ValidationError as exc:
            raise ValidationError(f"absorb_method requires a materialized validated Capability Pack: {exc}") from exc
        if pack.get("lifecycle_status") not in {"pilot", "trusted"}:
            raise ValidationError("absorb_method pack must be pilot or trusted before catalog promotion")
        expected_status = "approved" if pack.get("lifecycle_status") == "trusted" else "pilot"
        if entry["status"] != expected_status:
            raise ValidationError(f"pack lifecycle {pack.get('lifecycle_status')} requires catalog status {expected_status}")
    return entry


def preview(record: dict[str, Any], catalog: dict[str, Any]) -> dict[str, Any]:
    if str(record.get("assessment_status", "")).lower() in {"rejected", "reviewed-rejected", "reviewed-rejected-default"}:
        raise ValidationError("assessment is explicitly rejected and cannot be promoted")
    if not str(record.get("repository_url", "")).startswith("https://github.com/"):
        raise ValidationError("promotion requires a canonical https GitHub repository URL")
    if not str(record.get("reviewed_at", "")).strip():
        raise ValidationError("promotion requires a non-empty reviewed_at date")
    license_data = record.get("license")
    if not isinstance(license_data, dict) or not str(license_data.get("spdx", "")).strip() or str(license_data.get("status", "")).lower() not in {"reviewed", "approved", "clear"}:
        raise ValidationError("promotion requires reviewed license evidence")
    evaluated = evaluate(record)
    if evaluated["decision"] != "approved":
        return {
            "decision": "rejected",
            "reasons": evaluated["hard_gate_failures"],
            "hard_gate_results": evaluated["hard_gate_results"],
            "entries": [],
        }
    entries: list[dict[str, Any]] = []
    existing = {str(entry.get("capability_id")) for entry in catalog.get("entries", []) if isinstance(entry, dict)}
    for capability in evaluated["capabilities"]:
        if not capability.get("eligible"):
            continue
        entry = _entry_from_capability(record, capability)
        if entry["capability_id"] in existing:
            raise ValidationError(f"capability already exists in formal catalog: {entry['capability_id']}")
        entries.append(entry)
    return {
        "decision": "approved" if entries else "rejected",
        "assessment_id": evaluated["assessment_id"],
        "entries": entries,
        "hard_gate_results": evaluated["hard_gate_results"],
        "hard_gate_failures": evaluated["hard_gate_failures"],
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", "-i", required=True, type=Path)
    parser.add_argument("--catalog-dir", type=Path)
    parser.add_argument("--output", type=Path, help="optional catalog path; requires --apply")
    parser.add_argument("--apply", action="store_true", help="write approved entries")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        record = load_json(args.input)
        catalog = load_catalog(args.catalog_dir) if args.catalog_dir else load_catalog()
        result = preview(record, catalog)
        print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
        if result["decision"] != "approved":
            print("promotion rejected: hard gates or evidence failed", file=sys.stderr)
            return 2
        if args.output and not args.apply:
            print("preview only; pass --apply to write output", file=sys.stderr)
        if args.apply:
            target = args.output
            if target is None:
                target = (args.catalog_dir or Path(__file__).resolve().parents[1] / "assets" / "catalog") / "integration-catalog.json"
            target.parent.mkdir(parents=True, exist_ok=True)
            updated = dict(catalog)
            updated["entries"] = list(catalog.get("entries", [])) + result["entries"]
            updated["catalog_hash"] = stable_hash(updated)
            dump_json(updated, target)
            print(f"promoted {len(result['entries'])} capability entr{'y' if len(result['entries']) == 1 else 'ies'} to {target}")
        return 0
    except ValidationError as exc:
        print(f"promotion invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
