#!/usr/bin/env python3
"""Detect project lock drift against the curated catalog without changing project state by default."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import ValidationError, load_catalog, load_json, load_pack_for_entry, safe_child, stable_hash  # noqa: E402


def _atomic_write(path: Path, value: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent), text=True)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(value, handle, ensure_ascii=False, indent=2, sort_keys=True)
            handle.write("\n")
        os.replace(temp_name, path)
    except Exception:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def validate(project_root: Path, catalog: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    if not project_root.exists() or not project_root.is_dir() or project_root.is_symlink():
        raise ValidationError("project-root must be a real existing directory")
    lock_path = safe_child("data/integrations.lock.json", project_root, allow_nonexistent=False)
    lock = load_json(lock_path)
    if not isinstance(lock, dict) or not isinstance(lock.get("integrations"), list):
        raise ValidationError("integrations.lock.json must contain an integrations array")
    by_id = {str(entry.get("capability_id")): entry for entry in catalog.get("entries", []) if isinstance(entry, dict)}
    drift: list[dict[str, Any]] = []
    for item in lock["integrations"]:
        if not isinstance(item, dict):
            drift.append({"capability_id": None, "reason": "malformed lock entry"})
            continue
        cid = str(item.get("capability_id", ""))
        catalog_entry = by_id.get(cid)
        reasons: list[str] = []
        if catalog_entry is None:
            reasons.append("capability missing from formal catalog")
        else:
            for field in ("integration_id", "reviewed_commit", "tree_hash", "license_evidence_hash"):
                if item.get(field) != catalog_entry.get(field):
                    reasons.append(f"{field} drift")
            lock_adapter = None if item.get("adapter_id") in {None, "", "method-only"} else item.get("adapter_id")
            catalog_adapter = catalog_entry.get("adapter_id") or None
            if lock_adapter != catalog_adapter:
                reasons.append("adapter_id drift")
            if catalog_entry.get("adapter_id") and item.get("adapter_version") != catalog_entry.get("adapter_version"):
                reasons.append("adapter_version drift")
            if catalog_entry.get("adapter_id") and item.get("adapter_digest") != catalog_entry.get("adapter_digest"):
                reasons.append("adapter_digest drift")
            expected_version = catalog_entry.get("pack_version") if catalog_entry.get("capability_mode") == "method" else catalog_entry.get("adapter_version")
            expected_digest = catalog_entry.get("pack_digest") if catalog_entry.get("capability_mode") == "method" else ("sha256:" + str(catalog_entry.get("adapter_digest")))
            for field, expected in (("capability_mode", catalog_entry.get("capability_mode")), ("capability_version", expected_version), ("capability_digest", expected_digest)):
                if item.get(field) != expected:
                    reasons.append(f"{field} drift")
            if catalog_entry.get("capability_mode") == "method":
                try:
                    load_pack_for_entry(catalog_entry)
                except ValidationError as exc:
                    reasons.append(str(exc))
                for field in ("pack_id", "pack_version", "pack_digest", "pack_path", "pack_lifecycle_status"):
                    if item.get(field) != catalog_entry.get(field):
                        reasons.append(f"{field} drift")
            if str(catalog_entry.get("status", "")).lower() not in {"approved", "pilot"}:
                reasons.append(f"catalog status is {catalog_entry.get('status')!r}; entry is not routeable")
        binding = item.get("binding")
        if not isinstance(binding, dict):
            reasons.append("binding contract missing")
        else:
            for field in ("binding_id", "project_id", "state_work_item_id", "execution_package_id", "purpose", "write_boundary", "evidence_destination", "fallback", "status"):
                if not str(binding.get(field, "")).strip():
                    reasons.append(f"binding.{field} missing")
            if binding.get("status") != "authorized":
                reasons.append(f"binding status is {binding.get('status')!r}")
        fingerprint = item.get("lock_fingerprint")
        fingerprint_source = dict(item)
        fingerprint_source.pop("lock_fingerprint", None)
        if fingerprint != stable_hash(fingerprint_source):
            reasons.append("lock_fingerprint drift")
        if reasons:
            drift.append({"capability_id": cid, "reason": reasons})
    return lock, drift


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", required=True, type=Path)
    parser.add_argument("--catalog-dir", type=Path)
    parser.add_argument("--apply", action="store_true", help="mark drifted entries needs_review")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        catalog = load_catalog(args.catalog_dir) if args.catalog_dir else load_catalog()
        lock_path = safe_child("data/integrations.lock.json", args.project_root, allow_nonexistent=False)
        lock, drift = validate(args.project_root, catalog)
        result = {"valid": not drift, "drift": drift, "lock_path": str(lock_path), "status": "needs_review" if drift else "bound"}
        print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
        if drift and args.apply:
            ids = {item.get("capability_id") for item in drift}
            for item in lock["integrations"]:
                if item.get("capability_id") in ids:
                    item["status"] = "needs_review"
            _atomic_write(lock_path, lock)
            print("drift marked needs_review")
        return 0 if not drift else 2
    except (ValidationError, OSError, ValueError) as exc:
        print(f"lock invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
