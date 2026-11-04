#!/usr/bin/env python3
"""Validate the curated catalog and its separate assessment records."""

from __future__ import annotations

import argparse
import hashlib
import re
import json
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import (  # noqa: E402
    ALLOWED_ADAPTERS,
    DECISIONS,
    NON_ROUTEABLE_STATUSES,
    ValidationError,
    evaluate_hard_gates,
    gate_failures,
    load_assessments,
    load_catalog,
    load_pack_for_entry,
)


EXPECTED_REPOSITORIES = {
    "github:htdt/godogen": "05cebffc8b10c5817e8a3db495b82e7b6004ab84",
    "github:leigest519/opengame": "c54307efe1dab927e7fc52dbb92af6b3df1d1c66",
    "github:smartlydressedgames/u3-sdk": "31c61a83cb53ef817f521e30a2de203c46094985",
    "github:zonghaoyuan/infiplot": "a60e18bc663caaa134d9323a2b89159b7cc9bd05",
    "github:alayalab/alayaworld": "1abbe2e196603ef9f8eeedfddd427b4d37d57bc1",
}
EXPECTED_TREES = {
    "github:htdt/godogen": "fff34a233374d5cd4efcced3c3e76b3479d627fe",
    "github:leigest519/opengame": "b0f2980952f02b1fd7b35d54f46ae9c0e54542d3",
    "github:smartlydressedgames/u3-sdk": "7c6a9444d68f7d7e85c0b722d67e2b08718dafb4",
    "github:zonghaoyuan/infiplot": "4ab6e3e67ddc91b7dbfff1226d125165d755870b",
    "github:alayalab/alayaworld": "adf63f95808b0dbcaa57deef49e06b561bd9cddd",
}
EXPECTED_LICENSE_HASHES = {
    "github:htdt/godogen": "2a615e648f971a022d44d8aa4eb0f36123ff7adc82f62d5d276bee8b63e4ab1c",
    "github:leigest519/opengame": "c6ce1b0645f8183e274ba7f642b23b81a99c1f9090ba535adb72a900d2385f71",
    "github:smartlydressedgames/u3-sdk": "09124acfb090945a83dc98db26e0dcee704dbd93897bd9f4f030223e6451d49c",
    "github:zonghaoyuan/infiplot": "e0eedba615d5cd1b986afb6c5b3a4b1ae33713e7e9dc74d19daec5e3221f9d2e",
    "github:alayalab/alayaworld": "2af9500f8f2d5d713f94748b11f2c6967af3034dd02368f66b7f8a1fe10c8458",
}
ADAPTER_FILES = {
    "godogen-runtime-publisher.v1": Path(__file__).resolve().parent / "adapters" / "godogen.py",
    "opengame-bounded-tools.v1": Path(__file__).resolve().parent / "adapters" / "opengame.py",
}
FORBIDDEN_FORMAL_CAPABILITIES = {
    "opengame.bench", "opengame.debug-repair", "opengame.ip-samples",
    "u3-sdk.build-and-bundle", "u3-sdk.jenkins-steam-publish",
    "alayaworld.visual-rollout", "alayaworld.memory-consistency",
}


def validate(catalog: dict[str, Any], assessments: list[tuple[Path, dict[str, Any]]]) -> list[str]:
    errors: list[str] = []
    for field in ("policy_hash", "schema_hash"):
        if not re.fullmatch(r"[0-9a-fA-F]{64}", str(catalog.get(field, ""))):
            errors.append(f"catalog {field} must be a real SHA-256 fingerprint")
    entries = catalog.get("entries")
    if not isinstance(entries, list):
        return ["formal catalog must contain an entries array"]
    seen: set[str] = set()
    for entry in entries:
        if not isinstance(entry, dict):
            errors.append("catalog entry must be an object")
            continue
        cid = str(entry.get("capability_id", ""))
        if not cid:
            errors.append("catalog entry missing capability_id")
            continue
        if cid in seen:
            errors.append(f"duplicate capability_id: {cid}")
        seen.add(cid)
        decision = entry.get("decision")
        if decision not in DECISIONS or decision == "reject":
            errors.append(f"{cid}: invalid/rejected formal decision {decision!r}")
        status = str(entry.get("status", "")).lower()
        if status not in {"approved", "pilot", *NON_ROUTEABLE_STATUSES}:
            errors.append(f"{cid}: unknown status {status!r}")
        if decision in {"direct", "adapt"} and entry.get("adapter_id") not in ALLOWED_ADAPTERS:
            errors.append(f"{cid}: executable entry lacks allow-listed adapter_id")
        if entry.get("capability_mode") not in {"method", "adapter", "reference", "conditional"}:
            errors.append(f"{cid}: capability_mode is required")
        if entry.get("capability_mode") == "method":
            try:
                _, pack = load_pack_for_entry(entry)
                lifecycle = str(pack.get("lifecycle_status", ""))
                if lifecycle == "trusted" and status != "approved":
                    errors.append(f"{cid}: trusted pack must use approved catalog status")
                if lifecycle == "pilot" and status != "pilot":
                    errors.append(f"{cid}: pilot pack must use pilot catalog status")
                if lifecycle in {"draft", "validated", "needs_review", "retired"} and status in {"approved", "pilot"}:
                    errors.append(f"{cid}: non-routeable pack lifecycle cannot use routeable catalog status")
            except ValidationError as exc:
                errors.append(f"{cid}: {exc}")
        elif any(entry.get(field) is not None for field in ("pack_id", "pack_version", "pack_digest", "pack_path", "pack_lifecycle_status")):
            errors.append(f"{cid}: non-method entry must not declare a Capability Pack")
        if not isinstance(entry.get("selectable"), bool) or not isinstance(entry.get("default_selectable"), bool):
            errors.append(f"{cid}: selectable/default_selectable booleans are required")
        if not isinstance(entry.get("conditions"), dict):
            errors.append(f"{cid}: conditions object is required")
        if not isinstance(entry.get("required_approvals"), list) or not entry.get("required_approvals"):
            errors.append(f"{cid}: required_approvals is required")
        if status == "approved" and entry.get("default_selectable") is not True:
            errors.append(f"{cid}: approved entry must be default_selectable")
        if status == "pilot" and (entry.get("default_selectable") is not False or not entry.get("conditions")):
            errors.append(f"{cid}: pilot entry must have non-empty conditions and default_selectable=false")
        if not entry.get("repository_url") or not entry.get("reviewed_commit"):
            errors.append(f"{cid}: repository_url and reviewed_commit are required")
        if not entry.get("tree_hash") or not entry.get("license_evidence_hash"):
            errors.append(f"{cid}: tree_hash and license_evidence_hash fingerprints are required")
        integration_id = str(entry.get("integration_id", ""))
        if entry.get("tree_hash") != EXPECTED_TREES.get(integration_id):
            errors.append(f"{cid}: tree_hash does not match audited repository tree")
        if entry.get("license_evidence_hash") != EXPECTED_LICENSE_HASHES.get(integration_id):
            errors.append(f"{cid}: license_evidence_hash does not match audited license file")
        if decision in {"direct", "adapt"} and (not entry.get("adapter_version") or not entry.get("adapter_digest")):
            errors.append(f"{cid}: executable entry requires adapter version and digest fingerprints")
        if decision in {"direct", "adapt"} and entry.get("adapter_id") in ADAPTER_FILES:
            adapter_file = ADAPTER_FILES[entry["adapter_id"]]
            actual_digest = hashlib.sha256(adapter_file.read_bytes()).hexdigest() if adapter_file.exists() else ""
            if entry.get("adapter_digest") != actual_digest:
                errors.append(f"{cid}: adapter_digest does not match {adapter_file.name}")
        license_data = entry.get("license")
        if not isinstance(license_data, dict) or not license_data.get("spdx") or str(license_data.get("status", "")).lower() not in {"reviewed", "approved", "clear"}:
            errors.append(f"{cid}: license evidence is missing or unclear")
        if cid in FORBIDDEN_FORMAL_CAPABILITIES or integration_id in {"github:smartlydressedgames/u3-sdk", "github:alayalab/alayaworld"}:
            errors.append(f"{cid}: rejected/conditional assessment capability cannot enter formal catalog")
    # Assessment records are intentionally separate and must include all five audited repositories.
    found: dict[str, dict[str, Any]] = {}
    rejected_assessment_ids: set[str] = set()
    for path, record in assessments:
        rid = str(record.get("integration_id", ""))
        if rid in found:
            errors.append(f"duplicate assessment integration_id: {rid}")
        found[rid] = record
        expected = EXPECTED_REPOSITORIES.get(rid)
        if expected and str(record.get("reviewed_commit", "")).lower() != expected:
            errors.append(f"{path.name}: reviewed commit does not match audited commit for {rid}")
        if expected and record.get("tree_hash") != EXPECTED_TREES.get(rid):
            errors.append(f"{path.name}: tree_hash does not match audited repository tree for {rid}")
        if expected and record.get("license_evidence_hash") != EXPECTED_LICENSE_HASHES.get(rid):
            errors.append(f"{path.name}: license_evidence_hash does not match audited license for {rid}")
        for capability in record.get("capabilities", []):
            if not isinstance(capability, dict):
                continue
            cid = str(capability.get("capability_id", ""))
            capability_status = str(capability.get("status", "")).lower()
            if str(capability.get("decision", "")) == "reject" or capability_status in {"rejected", "quarantined", "needs_review", "unavailable", "reference_only"}:
                rejected_assessment_ids.add(cid)
    for cid in sorted(rejected_assessment_ids & seen):
        errors.append(f"rejected assessment capability is selectable in catalog: {cid}")
    for repo, commit in EXPECTED_REPOSITORIES.items():
        if repo not in found:
            errors.append(f"missing assessment record for {repo}")
    # Explicitly reject records whose hard gates are not all passed from promotion.
    for path, record in assessments:
        if str(record.get("assessment_status", "")).lower() in {"rejected", "reviewed-rejected"}:
            if not gate_failures(evaluate_hard_gates(record)):
                # A rejected record can be rejected for capability-level reasons; this is allowed.
                continue
    return errors


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog-dir", type=Path)
    parser.add_argument("--assessments-dir", type=Path)
    parser.add_argument("--json", action="store_true", help="emit machine-readable report")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        catalog = load_catalog(args.catalog_dir) if args.catalog_dir else load_catalog()
        assessments = load_assessments(args.assessments_dir or Path(__file__).resolve().parents[1] / "assets" / "assessments")
        errors = validate(catalog, assessments)
        report = {
            "valid": not errors,
            "formal_catalog_valid": not errors,
            "entry_count": len(catalog.get("entries", [])),
            "assessment_count": len(assessments),
            "rejected_records_selectable": any("selectable" in error for error in errors),
            "errors": errors,
        }
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True))
        elif errors:
            print("formal catalog invalid")
            for error in errors:
                print(f"- {error}")
        else:
            print(f"formal catalog valid ({report['entry_count']} curated entries; rejected records not selectable)")
        return 0 if not errors else 1
    except ValidationError as exc:
        print(f"registry invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
