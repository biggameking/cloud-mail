#!/usr/bin/env python3
"""Preview or apply an evidence-backed Capability Pack lifecycle transition."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import PACKS_DIR, ValidationError, canonical_pack_digest, dump_json, load_catalog, load_json, safe_child  # noqa: E402
from validate_capability_packs import validate_pack  # noqa: E402

ALLOWED = {
    "draft": {"validated"},
    "validated": {"pilot", "needs_review", "retired"},
    "pilot": {"trusted", "needs_review", "retired"},
    "trusted": {"needs_review", "retired"},
    "needs_review": {"validated", "retired"},
    "retired": set(),
}


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent), text=True)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(text)
        os.replace(temporary, path)
    except Exception:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise


def _catalog_transition(entry: dict[str, Any], target: str, digest: str) -> dict[str, Any]:
    updated = dict(entry)
    updated["pack_lifecycle_status"] = target
    updated["pack_digest"] = digest
    if target == "trusted":
        updated.update({"status": "approved", "selectable": True, "default_selectable": True})
    elif target == "pilot":
        if not isinstance(updated.get("conditions"), dict) or not updated["conditions"]:
            raise ValidationError("cataloged pilot transition requires non-empty conditions")
        if not isinstance(updated.get("required_approvals"), list) or not updated["required_approvals"]:
            raise ValidationError("cataloged pilot transition requires required_approvals")
        updated.update({"status": "pilot", "selectable": True, "default_selectable": False})
    elif target == "retired":
        updated.update({"status": "deprecated", "selectable": False, "default_selectable": False})
    else:
        updated.update({"status": "needs_review", "selectable": False, "default_selectable": False})
    return updated


def prepare(args: argparse.Namespace) -> dict[str, Any]:
    catalog = load_catalog(args.catalog_dir) if args.catalog_dir else load_catalog()
    entries = [entry for entry in catalog.get("entries", []) if isinstance(entry, dict) and entry.get("capability_id") == args.pack_id]
    if len(entries) > 1:
        raise ValidationError("catalog contains duplicate capability IDs")
    catalog_entry = entries[0] if entries else None
    relative = args.pack_path or (catalog_entry.get("pack_path") if catalog_entry else None)
    if not relative:
        relative = f"{args.pack_id.replace('.', '-')}/{args.pack_version}"
    pack_root = safe_child(relative, PACKS_DIR, allow_nonexistent=False)
    manifest = load_json(pack_root / "pack.json")
    if not isinstance(manifest, dict) or manifest.get("pack_id") != args.pack_id:
        raise ValidationError("pack identity does not match requested pack-id")
    if manifest.get("pack_version") != args.pack_version:
        raise ValidationError("pack version does not match requested pack-version")
    current = str(manifest.get("lifecycle_status", ""))
    if args.target not in ALLOWED.get(current, set()):
        raise ValidationError(f"lifecycle transition {current!r} -> {args.target!r} is not allowed")
    if not args.reason.strip() or not args.evidence or any(not item.strip() for item in args.evidence):
        raise ValidationError("transition requires a reason and at least one non-empty evidence reference")
    lifecycle_artifacts = [item for item in manifest.get("artifacts", []) if isinstance(item, dict) and item.get("role") == "lifecycle-ledger"]
    if len(lifecycle_artifacts) != 1:
        raise ValidationError("pack must declare exactly one lifecycle ledger")
    lifecycle_path = safe_child(lifecycle_artifacts[0]["path"], pack_root, allow_nonexistent=False)
    lifecycle = load_json(lifecycle_path)
    if not isinstance(lifecycle, dict) or not isinstance(lifecycle.get("transitions"), list):
        raise ValidationError("lifecycle ledger is malformed")
    changed_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    updated_lifecycle = dict(lifecycle)
    updated_lifecycle["transitions"] = list(lifecycle["transitions"]) + [{
        "transition_id": f"LIFE-{len(lifecycle['transitions']) + 1:03d}",
        "from": current,
        "to": args.target,
        "reason": args.reason.strip(),
        "evidence": [item.strip() for item in args.evidence],
        "changed_at": changed_at,
    }]
    updated_manifest = dict(manifest)
    updated_manifest["lifecycle_status"] = args.target
    with tempfile.TemporaryDirectory(prefix="capability-pack-transition-") as temporary:
        staged = Path(temporary) / "pack"
        shutil.copytree(pack_root, staged, symlinks=True)
        (staged / lifecycle_artifacts[0]["path"]).write_text(dump_json(updated_lifecycle), encoding="utf-8")
        (staged / "pack.json").write_text(dump_json(updated_manifest), encoding="utf-8")
        updated_manifest["pack_digest"] = canonical_pack_digest(staged, updated_manifest)
        (staged / "pack.json").write_text(dump_json(updated_manifest), encoding="utf-8")
        updated_catalog_entry = _catalog_transition(catalog_entry, args.target, updated_manifest["pack_digest"]) if catalog_entry else None
        _, issues = validate_pack(staged, updated_catalog_entry)
        if issues:
            raise ValidationError("prospective pack is invalid: " + "; ".join(issues))
    updated_catalog = None
    if catalog_entry:
        updated_catalog = dict(catalog)
        updated_catalog["entries"] = [updated_catalog_entry if entry is catalog_entry else entry for entry in catalog["entries"]]
    return {
        "pack_root": pack_root,
        "lifecycle_path": lifecycle_path,
        "manifest": updated_manifest,
        "lifecycle": updated_lifecycle,
        "catalog": updated_catalog,
        "catalog_path": (args.catalog_dir / "integration-catalog.json") if args.catalog_dir else (SCRIPT_DIR.parent / "assets" / "catalog" / "integration-catalog.json"),
        "from": current,
        "to": args.target,
        "cataloged": bool(catalog_entry),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack-id", required=True)
    parser.add_argument("--pack-version", required=True)
    parser.add_argument("--to", dest="target", required=True, choices=sorted(ALLOWED))
    parser.add_argument("--reason", required=True)
    parser.add_argument("--evidence", action="append", default=[])
    parser.add_argument("--pack-path")
    parser.add_argument("--catalog-dir", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    try:
        result = prepare(args)
        print(json.dumps({
            "preview": not args.apply, "pack_id": args.pack_id, "pack_version": args.pack_version,
            "from": result["from"], "to": result["to"], "pack_digest": result["manifest"]["pack_digest"],
            "cataloged": result["cataloged"], "project_locks": "will require review because the immutable digest changed",
        }, ensure_ascii=False, indent=2, sort_keys=True))
        if not args.apply:
            return 0
        _atomic_write(result["lifecycle_path"], dump_json(result["lifecycle"]))
        _atomic_write(result["pack_root"] / "pack.json", dump_json(result["manifest"]))
        if result["catalog"] is not None:
            _atomic_write(result["catalog_path"], dump_json(result["catalog"]))
        print("Capability Pack lifecycle transition applied; validate registry and review every bound project lock")
        return 0
    except (ValidationError, OSError, ValueError) as exc:
        print(f"transition invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
