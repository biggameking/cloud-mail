#!/usr/bin/env python3
"""Preview or bind an approved catalog capability to project-local integration facts."""

from __future__ import annotations

import argparse
import csv
import json
import re
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import (  # noqa: E402
    ALLOWED_ADAPTERS,
    ValidationError,
    dump_json,
    load_catalog,
    load_json,
    safe_child,
    stable_hash,
)
from select_capability import select  # noqa: E402

TOOLS_HEADERS = [
    "ToolID", "CapabilityID", "IntegrationID", "RepositoryURL", "ReviewedCommit",
    "AdapterID", "Decision", "LicenseStatus", "EnvironmentRef", "LockRef", "Notes",
]
BINDING_HEADERS = [
    "BindingID", "ToolID", "StateWorkItemID", "ExecutionPackageID", "WriteBoundary",
    "EvidenceDestination", "ApprovalBoundary", "BindingDecision", "Notes",
]


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent), text=True)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as handle:
            handle.write(text)
        os.replace(temp_name, path)
    except Exception:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def _append_csv(path: Path, fieldnames: list[str], row: dict[str, Any]) -> str:
    rows: list[dict[str, str]] = []
    if path.exists():
        with path.open("r", encoding="utf-8", newline="") as handle:
            reader = csv.DictReader(handle)
            rows = [dict(item) for item in reader]
            if reader.fieldnames and reader.fieldnames != fieldnames:
                raise ValidationError(f"unexpected CSV columns in {path}")
    for item in rows:
        if item.get(fieldnames[0]) == str(row[fieldnames[0]]):
            if all(item.get(key, "") == str(row.get(key, "")) for key in fieldnames):
                return path.read_text(encoding="utf-8")
            raise ValidationError(f"existing {fieldnames[0]} {row[fieldnames[0]]} disagrees with requested binding")
    rows.append({key: str(row.get(key, "")) for key in fieldnames})
    output = []
    from io import StringIO

    stream = StringIO()
    writer = csv.DictWriter(stream, fieldnames=fieldnames, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue()


def _discover_plan_ids(project_root: Path) -> tuple[str | None, str | None, str | None]:
    """Read existing plan contracts so bindings pass the plan validator."""
    project_id = state_work_item = execution_package = None
    state_path = project_root / "project-state" / "game-production-state.json"
    if state_path.exists():
        try:
            state = json.loads(state_path.read_text(encoding="utf-8"))
            if isinstance(state, dict):
                project_id = str(state.get("project_id")) if state.get("project_id") else None
                items = state.get("work_items", [])
                if isinstance(items, list) and items and isinstance(items[0], dict):
                    state_work_item = str(items[0].get("id")) if items[0].get("id") else None
        except (OSError, UnicodeError, json.JSONDecodeError):
            pass
    package_path = project_root / "docs" / "execution-plan" / "work-packages.csv"
    if package_path.exists():
        try:
            with package_path.open("r", encoding="utf-8", newline="") as handle:
                rows = list(csv.DictReader(handle))
            if rows:
                execution_package = rows[0].get("ExecutionPackageID") or None
                state_work_item = rows[0].get("StateWorkItemID") or state_work_item
        except (OSError, UnicodeError, csv.Error):
            pass
    return project_id, state_work_item, execution_package


def bind(args: argparse.Namespace) -> dict[str, Any]:
    if re.search(r"(?i)(?:api[_-]?key|token|password|secret|private[_-]?key)\s*[:=]", args.purpose):
        raise ValidationError("purpose/notes must not contain credentials or secrets")
    project_root = Path(args.project_root)
    if not project_root.exists() or not project_root.is_dir() or project_root.is_symlink():
        raise ValidationError("project-root must be a real existing directory")
    catalog = load_catalog(args.catalog_dir) if args.catalog_dir else load_catalog()
    conditions: dict[str, Any] = {}
    if args.conditions_json:
        loaded = load_json(args.conditions_json)
        if not isinstance(loaded, dict):
            raise ValidationError("conditions JSON must be an object")
        conditions.update(loaded)
    approvals = set(args.approval or [])
    result = select(catalog, args.capability_id, include_pilot=args.include_pilot, conditions=conditions, approvals=approvals)
    if not result["selected"]:
        raise ValidationError("capability is not routeable; rejected/needs_review entries cannot be bound")
    entry = result["selected"][0]
    if str(entry.get("status")).lower() == "pilot" and not args.include_pilot:
        raise ValidationError("pilot binding requires --include-pilot")
    adapter_id = entry.get("adapter_id")
    if entry.get("decision") in {"direct", "adapt"} and adapter_id not in ALLOWED_ADAPTERS:
        raise ValidationError("executable capability does not have an allow-listed adapter")
    if not entry.get("tree_hash") or not entry.get("license_evidence_hash"):
        raise ValidationError("catalog entry lacks audited tree/license evidence fingerprints")
    if entry.get("decision") in {"direct", "adapt"} and (not entry.get("adapter_digest") or not entry.get("adapter_version")):
        raise ValidationError("executable catalog entry lacks adapter digest/version")
    tool_id = args.tool_id or f"TOOL-{stable_hash(entry['capability_id'])[:8].upper()}"
    discovered_project_id, discovered_state_work_item, discovered_execution_package = _discover_plan_ids(project_root)
    execution_package_id = args.execution_package_id or discovered_execution_package
    if not execution_package_id:
        raise ValidationError("binding requires an existing --execution-package-id or discoverable work-packages.csv row")
    binding_id = args.binding_id or f"BIND-{stable_hash(execution_package_id + entry['capability_id'])[:8].upper()}"
    state_work_item_id = args.state_work_item_id or discovered_state_work_item
    if not state_work_item_id:
        raise ValidationError("binding requires an existing --state-work-item-id or discoverable project state item")
    write_boundary = args.write_boundary or "staging/external-tools"
    evidence_destination = args.evidence_destination or "docs/game/evidence/integrations"
    binding_decision = "pilot" if str(entry.get("status")).lower() == "pilot" else "allowed"
    approval_boundary = args.approval_boundary or ("explicit pilot approval" if binding_decision == "pilot" else "")
    project_id = args.project_id or discovered_project_id
    if not project_id:
        raise ValidationError("binding requires an existing --project-id or discoverable game-production-state project_id")
    capability_version = entry.get("pack_version") if entry.get("capability_mode") == "method" else entry.get("adapter_version")
    capability_digest = entry.get("pack_digest") if entry.get("capability_mode") == "method" else ("sha256:" + str(entry.get("adapter_digest")))
    if not capability_version or not capability_digest:
        raise ValidationError("catalog entry lacks immutable capability version/digest")
    fallback = args.fallback or "Suspend this binding and continue with the project-native workflow; do not substitute another capability implicitly."
    lock_entry = {
        "tool_id": tool_id,
        "capability_id": entry["capability_id"],
        "capability_mode": entry.get("capability_mode"),
        "capability_version": capability_version,
        "capability_digest": capability_digest,
        "integration_id": entry["integration_id"],
        "repository_url": entry["repository_url"],
        "reviewed_commit": entry["reviewed_commit"],
        "tree_hash": entry["tree_hash"],
        "license_evidence_hash": entry["license_evidence_hash"],
        "adapter_id": adapter_id or "method-only",
        "adapter_version": entry.get("adapter_version") or "method-1.0",
        "adapter_digest": entry.get("adapter_digest"),
        "pack_id": entry.get("pack_id"),
        "pack_version": entry.get("pack_version"),
        "pack_digest": entry.get("pack_digest"),
        "pack_path": entry.get("pack_path"),
        "pack_lifecycle_status": entry.get("pack_lifecycle_status"),
        "policy_hash": catalog.get("policy_hash") or stable_hash({"catalog_version": catalog.get("catalog_version"), "policy": catalog.get("policy")}),
        "schema_hash": catalog.get("schema_hash") or stable_hash({"run_manifest": "1.0", "project_binding": "1.0"}),
        "constraints": {
            "status": str(entry.get("status")),
            "decision": str(entry.get("decision")),
            "conditions": entry.get("conditions", {}),
            "network": "explicit approval required",
            "spend": "explicit approval required",
        },
        "binding": {
            "binding_id": binding_id,
            "project_id": project_id,
            "state_work_item_id": state_work_item_id,
            "execution_package_id": execution_package_id,
            "purpose": args.purpose,
            "write_boundary": write_boundary,
            "evidence_destination": evidence_destination,
            "fallback": fallback,
            "approval_boundary": approval_boundary,
            "status": "authorized",
        },
    }
    lock_entry["lock_fingerprint"] = stable_hash(lock_entry)
    register_path = safe_child("data/external-tools-register.csv", project_root)
    lock_path = safe_child("data/integrations.lock.json", project_root)
    binding_path = safe_child("docs/execution-plan/external-capability-bindings.csv", project_root)
    lock = {"schema_version": 1, "project_id": project_id, "integrations": []}
    if lock_path.exists():
        existing = load_json(lock_path)
        if not isinstance(existing, dict) or not isinstance(existing.get("integrations", []), list):
            raise ValidationError("existing integrations.lock.json is malformed")
        lock = existing
    register_row = {
        "ToolID": tool_id, "CapabilityID": entry["capability_id"], "IntegrationID": entry["integration_id"],
        "RepositoryURL": entry["repository_url"], "ReviewedCommit": entry["reviewed_commit"], "AdapterID": adapter_id or "method-only",
        "Decision": "pilot" if str(entry.get("status")).lower() == "pilot" else "approved", "LicenseStatus": entry.get("license", {}).get("status", "reviewed"),
        "EnvironmentRef": f"env:{adapter_id or 'method-only'}", "LockRef": "data/integrations.lock.json", "Notes": args.purpose,
    }
    binding_row = {
        "BindingID": binding_id, "ToolID": tool_id, "StateWorkItemID": state_work_item_id,
        "ExecutionPackageID": execution_package_id, "WriteBoundary": write_boundary,
        "EvidenceDestination": evidence_destination, "ApprovalBoundary": approval_boundary,
        "BindingDecision": binding_decision, "Notes": args.purpose,
    }
    register_text = _append_csv(register_path, TOOLS_HEADERS, register_row)
    binding_text = _append_csv(binding_path, BINDING_HEADERS, binding_row)
    lock = {
        "schema_version": 1,
        "project_id": project_id,
        "catalog_digest": stable_hash(catalog),
        "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "integrations": [item for item in lock.get("integrations", []) if item.get("capability_id") != entry["capability_id"]] + [lock_entry],
    }
    return {"capability": entry, "paths": [str(register_path), str(lock_path), str(binding_path)], "register": register_text, "lock": lock, "binding": binding_text, "tool_id": tool_id, "binding_id": binding_id}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", required=True, type=Path)
    parser.add_argument("--capability-id", required=True)
    parser.add_argument("--execution-package-id")
    parser.add_argument("--project-id")
    parser.add_argument("--purpose", required=True)
    parser.add_argument("--evidence-path")
    parser.add_argument("--tool-id")
    parser.add_argument("--binding-id")
    parser.add_argument("--state-work-item-id")
    parser.add_argument("--write-boundary")
    parser.add_argument("--evidence-destination")
    parser.add_argument("--approval-boundary")
    parser.add_argument("--fallback")
    parser.add_argument("--approval", action="append", default=[])
    parser.add_argument("--catalog-dir", type=Path)
    parser.add_argument("--include-pilot", action="store_true")
    parser.add_argument("--conditions-json", type=Path)
    parser.add_argument("--apply", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        result = bind(args)
        print(json.dumps({"preview": not args.apply, "capability_id": result["capability"]["capability_id"], "paths": result["paths"], "lock_entry": result["lock"]["integrations"][-1]}, ensure_ascii=False, indent=2, sort_keys=True))
        if not args.apply:
            print("preview only; pass --apply to write project register, lock, and binding")
            return 0
        _atomic_write(Path(result["paths"][0]), result["register"])
        _atomic_write(Path(result["paths"][1]), json.dumps(result["lock"], ensure_ascii=False, indent=2, sort_keys=True) + "\n")
        _atomic_write(Path(result["paths"][2]), result["binding"])
        print("project capability binding applied")
        return 0
    except (ValidationError, OSError, ValueError) as exc:
        print(f"binding invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
