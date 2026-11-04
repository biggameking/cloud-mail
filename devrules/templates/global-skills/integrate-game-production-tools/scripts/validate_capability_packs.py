#!/usr/bin/env python3
"""Validate materialized Capability Packs and their catalog bindings."""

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
    PACKS_DIR, PACK_LIFECYCLE_STATUSES, ValidationError,
    canonical_pack_digest, load_catalog, load_json, safe_child,
)

SEMVER_RE = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+$")
HEX40_RE = re.compile(r"^[a-f0-9]{40}$")
HEX64_RE = re.compile(r"^[a-f0-9]{64}$")
ALLOWED_ROLES = {"method-contract", "transformation-ledger", "lifecycle-ledger", "template", "schema", "validator", "fixture", "example", "reference"}
ALLOWED_SURFACES = {"workflow", "template", "validator", "adapter", "project-binding", "execution", "reference"}


def _strings(value: Any, label: str, issues: list[str], *, allow_empty: bool = False) -> None:
    if not isinstance(value, list) or (not value and not allow_empty) or any(not isinstance(item, str) or not item.strip() for item in value):
        issues.append(f"{label} must be {'an' if allow_empty else 'a non-empty'} array of non-empty strings")


def validate_pack(pack_root: Path, catalog_entry: dict[str, Any] | None = None) -> tuple[dict[str, Any] | None, list[str]]:
    issues: list[str] = []
    try:
        manifest = load_json(pack_root / "pack.json")
    except ValidationError as exc:
        return None, [str(exc)]
    if not isinstance(manifest, dict):
        return None, ["pack.json must be an object"]
    required = {
        "schema_version", "pack_id", "pack_version", "capability_id", "lifecycle_status",
        "summary", "source", "inputs", "outputs", "assumptions", "failure_modes",
        "required_approvals", "downstream_uses", "artifacts", "pack_digest",
    }
    extra = set(manifest) - required
    missing = required - set(manifest)
    if missing:
        issues.append("missing manifest keys: " + ", ".join(sorted(missing)))
    if extra:
        issues.append("unknown manifest keys: " + ", ".join(sorted(extra)))
    if manifest.get("schema_version") != 1:
        issues.append("schema_version must equal 1")
    if not isinstance(manifest.get("pack_id"), str) or not re.fullmatch(r"[a-z0-9][a-z0-9._-]{1,127}", manifest["pack_id"]):
        issues.append("pack_id is invalid")
    if manifest.get("capability_id") != manifest.get("pack_id"):
        issues.append("capability_id must equal pack_id")
    if not isinstance(manifest.get("pack_version"), str) or not SEMVER_RE.fullmatch(manifest["pack_version"]):
        issues.append("pack_version must be SemVer x.y.z")
    if manifest.get("lifecycle_status") not in PACK_LIFECYCLE_STATUSES:
        issues.append("lifecycle_status is invalid")
    if not isinstance(manifest.get("summary"), str) or len(manifest["summary"].strip()) < 20:
        issues.append("summary must explain the portable mechanism")
    for field in ("inputs", "outputs", "assumptions", "failure_modes", "required_approvals"):
        _strings(manifest.get(field), field, issues)
    source = manifest.get("source")
    source_keys = {"integration_id", "repository_url", "reviewed_commit", "tree_hash", "license_evidence_hash", "reviewed_at"}
    if not isinstance(source, dict) or set(source) != source_keys:
        issues.append("source must contain only the fixed identity fields")
        source = {}
    if not str(source.get("repository_url", "")).startswith("https://github.com/"):
        issues.append("source.repository_url must be canonical GitHub HTTPS")
    if not HEX40_RE.fullmatch(str(source.get("reviewed_commit", ""))):
        issues.append("source.reviewed_commit must be full 40-hex")
    if not HEX40_RE.fullmatch(str(source.get("tree_hash", ""))):
        issues.append("source.tree_hash must be full 40-hex")
    if not HEX64_RE.fullmatch(str(source.get("license_evidence_hash", ""))):
        issues.append("source.license_evidence_hash must be SHA-256")
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", str(source.get("reviewed_at", ""))):
        issues.append("source.reviewed_at must be YYYY-MM-DD")

    uses = manifest.get("downstream_uses")
    if not isinstance(uses, list) or not uses:
        issues.append("downstream_uses must be non-empty")
    else:
        for index, use in enumerate(uses):
            if not isinstance(use, dict) or set(use) != {"surface", "effect"} or use.get("surface") not in ALLOWED_SURFACES or not str(use.get("effect", "")).strip():
                issues.append(f"downstream_uses[{index}] is invalid")

    artifacts = manifest.get("artifacts")
    roles: list[str] = []
    destinations: set[str] = set()
    if not isinstance(artifacts, list) or len(artifacts) < 2:
        issues.append("artifacts must include at least method and transformation ledger")
    else:
        for index, artifact in enumerate(artifacts):
            if not isinstance(artifact, dict) or set(artifact) != {"path", "role", "media_type"}:
                issues.append(f"artifacts[{index}] has invalid keys")
                continue
            role = str(artifact.get("role", ""))
            if role not in ALLOWED_ROLES:
                issues.append(f"artifacts[{index}].role is invalid")
            roles.append(role)
            relative = str(artifact.get("path", ""))
            try:
                target = safe_child(relative, pack_root, allow_nonexistent=False)
                if not target.is_file():
                    issues.append(f"artifact is not a file: {relative}")
                destinations.add(relative)
            except ValidationError as exc:
                issues.append(str(exc))
        if roles.count("method-contract") != 1 or roles.count("transformation-ledger") != 1 or roles.count("lifecycle-ledger") != 1:
            issues.append("pack requires exactly one method-contract, transformation-ledger, and lifecycle-ledger")

    ledger_path = next((pack_root / item["path"] for item in artifacts or [] if isinstance(item, dict) and item.get("role") == "transformation-ledger" and item.get("path")), None)
    if ledger_path and ledger_path.exists():
        try:
            ledger = load_json(ledger_path)
        except ValidationError as exc:
            issues.append(str(exc)); ledger = {}
        ledger_keys = {"schema_version", "pack_id", "pack_version", "source", "transformations", "rejected_material"}
        if not isinstance(ledger, dict) or set(ledger) != ledger_keys:
            issues.append("transformation ledger has invalid top-level keys")
            ledger = {}
        if ledger.get("schema_version") != 1 or ledger.get("pack_id") != manifest.get("pack_id") or ledger.get("pack_version") != manifest.get("pack_version"):
            issues.append("transformation ledger identity does not match pack")
        ledger_source = ledger.get("source", {})
        for field in ("integration_id", "repository_url", "reviewed_commit", "tree_hash", "license_evidence_hash"):
            if ledger_source.get(field) != source.get(field):
                issues.append(f"transformation ledger source.{field} does not match pack")
        transformations = ledger.get("transformations")
        if not isinstance(transformations, list) or not transformations:
            issues.append("transformation ledger must contain transformations")
        else:
            seen_ids: set[str] = set()
            required_transform = {"id", "source_evidence", "extracted_mechanism", "transformed_into", "changes", "omissions", "verification"}
            for index, item in enumerate(transformations):
                if not isinstance(item, dict) or set(item) != required_transform:
                    issues.append(f"transformations[{index}] has invalid keys")
                    continue
                if not str(item.get("id", "")).strip() or item["id"] in seen_ids:
                    issues.append(f"transformations[{index}].id is missing or duplicate")
                seen_ids.add(str(item.get("id", "")))
                for field in ("source_evidence", "transformed_into", "changes", "omissions", "verification"):
                    _strings(item.get(field), f"transformations[{index}].{field}", issues)
                for destination in item.get("transformed_into", []):
                    if destination not in destinations:
                        issues.append(f"transformation destination is not a declared artifact: {destination}")
        rejected = ledger.get("rejected_material")
        if not isinstance(rejected, list):
            issues.append("rejected_material must be an array")
        else:
            for index, item in enumerate(rejected):
                if not isinstance(item, dict) or set(item) != {"source_evidence", "reason"} or not all(str(item.get(key, "")).strip() for key in ("source_evidence", "reason")):
                    issues.append(f"rejected_material[{index}] is invalid")

    lifecycle_path = next((pack_root / item["path"] for item in artifacts or [] if isinstance(item, dict) and item.get("role") == "lifecycle-ledger" and item.get("path")), None)
    if lifecycle_path and lifecycle_path.exists():
        try:
            lifecycle = load_json(lifecycle_path)
        except ValidationError as exc:
            issues.append(str(exc)); lifecycle = {}
        if not isinstance(lifecycle, dict) or set(lifecycle) != {"schema_version", "pack_id", "pack_version", "transitions"}:
            issues.append("lifecycle ledger has invalid top-level keys")
            lifecycle = {}
        if lifecycle.get("schema_version") != 1 or lifecycle.get("pack_id") != manifest.get("pack_id") or lifecycle.get("pack_version") != manifest.get("pack_version"):
            issues.append("lifecycle ledger identity does not match pack")
        transitions = lifecycle.get("transitions")
        allowed_transitions = {
            (None, "draft"), ("draft", "validated"), ("validated", "pilot"),
            ("validated", "needs_review"), ("validated", "retired"),
            ("pilot", "trusted"), ("pilot", "needs_review"), ("pilot", "retired"),
            ("trusted", "needs_review"), ("trusted", "retired"),
            ("needs_review", "validated"), ("needs_review", "retired"),
        }
        last_status = None
        seen_transitions: set[str] = set()
        if not isinstance(transitions, list) or not transitions:
            issues.append("lifecycle ledger must contain transitions")
        else:
            required_transition = {"transition_id", "from", "to", "reason", "evidence", "changed_at"}
            for index, item in enumerate(transitions):
                if not isinstance(item, dict) or set(item) != required_transition:
                    issues.append(f"lifecycle transitions[{index}] has invalid keys")
                    continue
                transition_id = str(item.get("transition_id", ""))
                if not transition_id or transition_id in seen_transitions:
                    issues.append(f"lifecycle transitions[{index}].transition_id is missing or duplicate")
                seen_transitions.add(transition_id)
                pair = (item.get("from"), item.get("to"))
                if pair not in allowed_transitions:
                    issues.append(f"lifecycle transitions[{index}] is not an allowed transition: {pair}")
                if item.get("from") != last_status:
                    issues.append(f"lifecycle transitions[{index}].from does not continue prior state")
                if not str(item.get("reason", "")).strip():
                    issues.append(f"lifecycle transitions[{index}].reason is required")
                _strings(item.get("evidence"), f"lifecycle transitions[{index}].evidence", issues)
                if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", str(item.get("changed_at", ""))):
                    issues.append(f"lifecycle transitions[{index}].changed_at is invalid")
                last_status = item.get("to")
        if last_status != manifest.get("lifecycle_status"):
            issues.append("lifecycle ledger terminal state does not match manifest")

    try:
        actual_digest = canonical_pack_digest(pack_root, manifest)
    except ValidationError as exc:
        issues.append(str(exc)); actual_digest = None
    if actual_digest and manifest.get("pack_digest") != actual_digest:
        issues.append(f"pack_digest mismatch: expected {manifest.get('pack_digest')}, actual {actual_digest}")

    if catalog_entry is not None:
        comparisons = {
            "pack_id": manifest.get("pack_id"), "pack_version": manifest.get("pack_version"),
            "pack_digest": manifest.get("pack_digest"), "pack_lifecycle_status": manifest.get("lifecycle_status"),
            "capability_id": manifest.get("capability_id"),
        }
        for field, value in comparisons.items():
            if catalog_entry.get(field) != value:
                issues.append(f"catalog {field} does not match pack")
        source_map = {
            "integration_id": "integration_id", "repository_url": "repository_url",
            "reviewed_commit": "reviewed_commit", "tree_hash": "tree_hash",
            "license_evidence_hash": "license_evidence_hash", "reviewed_at": "reviewed_at",
        }
        for catalog_field, source_field in source_map.items():
            if catalog_entry.get(catalog_field) != source.get(source_field):
                issues.append(f"catalog {catalog_field} does not match pack source")
        expected_path = str(pack_root.relative_to(PACKS_DIR)).replace("\\", "/") if pack_root.is_relative_to(PACKS_DIR) else None
        if expected_path and catalog_entry.get("pack_path") != expected_path:
            issues.append("catalog pack_path does not match pack location")
        if manifest.get("lifecycle_status") == "trusted" and catalog_entry.get("status") != "approved":
            issues.append("trusted pack must map to approved catalog status")
        if manifest.get("lifecycle_status") == "pilot" and catalog_entry.get("status") != "pilot":
            issues.append("pilot pack must map to pilot catalog status")
        if manifest.get("lifecycle_status") in {"draft", "validated", "needs_review", "retired"} and catalog_entry.get("status") in {"approved", "pilot"}:
            issues.append("non-routeable pack lifecycle cannot map to a routeable catalog status")
    return manifest, issues


def validate_all(catalog: dict[str, Any], packs_dir: Path = PACKS_DIR) -> dict[str, Any]:
    method_entries = {str(entry.get("pack_path")): entry for entry in catalog.get("entries", []) if isinstance(entry, dict) and entry.get("capability_mode") == "method"}
    reports: list[dict[str, Any]] = []
    observed: set[str] = set()
    if packs_dir.exists():
        for pack_file in sorted(packs_dir.glob("*/*/pack.json")):
            root = pack_file.parent
            relative = str(root.relative_to(packs_dir)).replace("\\", "/")
            observed.add(relative)
            manifest, issues = validate_pack(root, method_entries.get(relative))
            reports.append({"pack_path": relative, "pack_id": manifest.get("pack_id") if manifest else None, "valid": not issues, "issues": issues})
    for relative, entry in sorted(method_entries.items()):
        if not relative or relative not in observed:
            reports.append({"pack_path": relative, "pack_id": entry.get("capability_id"), "valid": False, "issues": ["catalog method entry has no materialized pack"]})
    return {"valid": bool(reports) and all(item["valid"] for item in reports), "pack_count": len(reports), "reports": reports}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog-dir", type=Path)
    parser.add_argument("--packs-dir", type=Path, default=PACKS_DIR)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    try:
        report = validate_all(load_catalog(args.catalog_dir) if args.catalog_dir else load_catalog(), args.packs_dir)
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True))
        elif report["valid"]:
            print(f"capability packs valid ({report['pack_count']})")
        else:
            print("capability packs invalid")
            for item in report["reports"]:
                for issue in item["issues"]:
                    print(f"- {item['pack_path']}: {issue}")
        return 0 if report["valid"] else 1
    except (ValidationError, OSError, ValueError) as exc:
        print(f"capability pack validation failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
