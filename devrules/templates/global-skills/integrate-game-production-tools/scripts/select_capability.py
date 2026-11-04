#!/usr/bin/env python3
"""Select capabilities from the curated catalog without routing excluded statuses."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import (  # noqa: E402
    ALLOWED_ADAPTERS,
    PILOT_STATUSES,
    ROUTEABLE_STATUSES,
    ValidationError,
    load_catalog,
    load_json,
    load_pack_for_entry,
    ensure_hex_commit,
)

AUDITED_TREES = {
    "github:htdt/godogen": "fff34a233374d5cd4efcced3c3e76b3479d627fe",
    "github:leigest519/opengame": "b0f2980952f02b1fd7b35d54f46ae9c0e54542d3",
    "github:zonghaoyuan/infiplot": "4ab6e3e67ddc91b7dbfff1226d125165d755870b",
}
AUDITED_LICENSES = {
    "github:htdt/godogen": "2a615e648f971a022d44d8aa4eb0f36123ff7adc82f62d5d276bee8b63e4ab1c",
    "github:leigest519/opengame": "c6ce1b0645f8183e274ba7f642b23b81a99c1f9090ba535adb72a900d2385f71",
    "github:zonghaoyuan/infiplot": "e0eedba615d5cd1b986afb6c5b3a4b1ae33713e7e9dc74d19daec5e3221f9d2e",
}


def _conditions_match(entry: dict[str, Any], requested: dict[str, Any]) -> tuple[bool, list[str]]:
    conditions = entry.get("conditions", entry.get("pilot_conditions", {})) or {}
    if not isinstance(conditions, dict):
        return True, []
    missing: list[str] = []
    for key, required in conditions.items():
        if key not in requested:
            missing.append(f"{key}={required}")
            continue
        actual = requested[key]
        allowed = required if isinstance(required, list) else [required]
        if actual not in allowed and str(actual) not in {str(item) for item in allowed}:
            missing.append(f"{key}={required} (got {actual})")
    return not missing, missing


def _entry_fingerprint_ok(entry: dict[str, Any]) -> tuple[bool, str]:
    try:
        ensure_hex_commit(entry.get("reviewed_commit", ""))
    except ValidationError:
        return False, "reviewed_commit must be a full 40-hex commit"
    import re
    if not re.fullmatch(r"[0-9a-fA-F]{40}", str(entry.get("tree_hash", ""))):
        return False, "tree_hash must be a real 40-hex Git tree"
    if not re.fullmatch(r"[0-9a-fA-F]{64}", str(entry.get("license_evidence_hash", ""))):
        return False, "license_evidence_hash must be a real SHA-256"
    integration_id = str(entry.get("integration_id", ""))
    if integration_id in AUDITED_TREES and entry.get("tree_hash") != AUDITED_TREES[integration_id]:
        return False, "repository tree hash drifted from audited commit"
    if integration_id in AUDITED_LICENSES and entry.get("license_evidence_hash") != AUDITED_LICENSES[integration_id]:
        return False, "license evidence hash drifted from audited snapshot"
    license_data = entry.get("license")
    if not isinstance(license_data, dict) or not license_data.get("spdx") or str(license_data.get("status", "")).lower() not in {"reviewed", "approved", "clear"}:
        return False, "license evidence is missing or unclear"
    decision = str(entry.get("decision", "")).lower()
    if entry.get("capability_mode") == "method":
        try:
            _, pack = load_pack_for_entry(entry)
        except ValidationError as exc:
            return False, str(exc)
        lifecycle = str(pack.get("lifecycle_status", ""))
        if lifecycle not in {"trusted", "pilot"}:
            return False, f"Capability Pack lifecycle is {lifecycle!r} and not routeable"
        if lifecycle == "trusted" and str(entry.get("status", "")).lower() != "approved":
            return False, "trusted Capability Pack is not approved in catalog"
        if lifecycle == "pilot" and str(entry.get("status", "")).lower() != "pilot":
            return False, "pilot Capability Pack is not marked pilot in catalog"
    if decision in {"direct", "adapt"}:
        if entry.get("adapter_id") not in ALLOWED_ADAPTERS or not entry.get("adapter_version") or not entry.get("adapter_digest"):
            return False, "executable entry lacks allow-listed adapter fingerprint"
        adapter_file = SCRIPT_DIR / "adapters" / ("godogen.py" if entry.get("adapter_id") == "godogen-runtime-publisher.v1" else "opengame.py")
        if not adapter_file.exists() or hashlib.sha256(adapter_file.read_bytes()).hexdigest() != str(entry.get("adapter_digest")).lower():
            return False, "adapter_digest does not match installed adapter source"
    return True, ""


def select(catalog: dict[str, Any], capability_id: str | None, *, include_pilot: bool, conditions: dict[str, Any], approvals: set[str] | None = None) -> dict[str, Any]:
    approvals = approvals or set()
    selected: list[dict[str, Any]] = []
    excluded: list[dict[str, Any]] = []
    for entry in catalog.get("entries", []):
        if not isinstance(entry, dict):
            continue
        if capability_id and entry.get("capability_id") != capability_id:
            continue
        fingerprint_ok, fingerprint_reason = _entry_fingerprint_ok(entry)
        if not fingerprint_ok:
            excluded.append({"capability_id": entry.get("capability_id"), "status": entry.get("status"), "reason": fingerprint_reason})
            continue
        status = str(entry.get("status", "")).lower()
        decision = str(entry.get("decision", "")).lower()
        if decision in {"reject", "reference_only"} or not decision:
            excluded.append({"capability_id": entry.get("capability_id"), "status": status, "reason": "decision is not executable/approved"})
            continue
        if status in ROUTEABLE_STATUSES:
            if entry.get("default_selectable") is not True:
                excluded.append({"capability_id": entry.get("capability_id"), "status": status, "reason": "approved entry is not marked default-selectable"})
                continue
            selected.append(entry)
            continue
        if status in PILOT_STATUSES:
            pilot_conditions = entry.get("conditions", entry.get("pilot_conditions", {}))
            if not isinstance(pilot_conditions, dict) or not pilot_conditions:
                excluded.append({"capability_id": entry.get("capability_id"), "status": status, "reason": "pilot requires non-empty conditions"})
                continue
            if not include_pilot:
                excluded.append({"capability_id": entry.get("capability_id"), "status": status, "reason": "pilot requires --include-pilot and matching conditions"})
                continue
            required_approvals = entry.get("required_approvals", entry.get("approval_gates", []))
            if not isinstance(required_approvals, list) or not required_approvals:
                excluded.append({"capability_id": entry.get("capability_id"), "status": status, "reason": "pilot requires explicit required_approvals"})
                continue
            missing_approvals = [str(item) for item in required_approvals if str(item) not in approvals]
            if missing_approvals:
                excluded.append({"capability_id": entry.get("capability_id"), "status": status, "reason": "pilot approvals did not match", "details": missing_approvals})
                continue
            matched, reasons = _conditions_match(entry, conditions)
            if matched:
                selected.append(entry)
            else:
                excluded.append({"capability_id": entry.get("capability_id"), "status": status, "reason": "pilot conditions did not match", "details": reasons})
            continue
        excluded.append({"capability_id": entry.get("capability_id"), "status": status, "reason": "status is not routeable by default"})
    explanation = "approved capabilities selected by default"
    if include_pilot:
        explanation = "approved capabilities plus pilots whose explicit project conditions matched"
    if not selected:
        explanation = "no routeable capability; rejected, needs_review, and unapproved statuses are excluded"
    return {"selected": selected, "excluded": excluded, "explanation": explanation, "include_pilot": include_pilot}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capability-id", "--id")
    parser.add_argument("--catalog-dir", type=Path)
    parser.add_argument("--include-pilot", action="store_true")
    parser.add_argument("--engine")
    parser.add_argument("--lane")
    parser.add_argument("--project-type")
    parser.add_argument("--conditions-json", type=Path)
    parser.add_argument("--approval", "--approvals", action="append", default=[])
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        conditions: dict[str, Any] = {}
        for key in ("engine", "lane", "project_type"):
            value = getattr(args, key)
            if value is not None:
                conditions[key] = value
        if args.conditions_json:
            loaded = load_json(args.conditions_json)
            if not isinstance(loaded, dict):
                raise ValidationError("--conditions-json must contain an object")
            conditions.update(loaded)
        catalog = load_catalog(args.catalog_dir) if args.catalog_dir else load_catalog()
        result = select(catalog, args.capability_id, include_pilot=args.include_pilot, conditions=conditions, approvals=set(args.approval))
        print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
        return 0
    except ValidationError as exc:
        print(f"selection invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
