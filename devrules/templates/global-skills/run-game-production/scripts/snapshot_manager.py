#!/usr/bin/env python3
"""Create and verify restorable runtime snapshots."""
from __future__ import annotations

from pathlib import Path
from typing import Any
import shutil
import tempfile
import zipfile

from agp_core import AGPError, RuntimeStore, atomic_write_json, safe_relpath, sha256_file, utc_now


def create_snapshot(store: RuntimeStore, *, actor: str, reason: str, include_evidence: bool = False) -> dict[str, Any]:
    timestamp = utc_now().replace(":", "").replace("-", "")
    snapshot_id = f"SNAP-{timestamp}"
    snapshot_dir = store.runtime_dir / "snapshots"
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    zip_path = snapshot_dir / f"{snapshot_id}.zip"
    manifest_path = snapshot_dir / f"{snapshot_id}.json"
    sources = [store.runtime_dir, store.memory_dir]
    if include_evidence:
        sources.append(store.evidence_dir)
    files: list[dict[str, Any]] = []
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for source_root in sources:
            if not source_root.exists():
                continue
            for source in sorted(path for path in source_root.rglob("*") if path.is_file() and path.name != ".runtime.lock"):
                if source_root == store.runtime_dir and store.runtime_dir / "snapshots" in source.parents:
                    continue
                relative = source.relative_to(store.project_root)
                archive.write(source, arcname=str(relative).replace("\\", "/"))
                files.append({"path": str(relative).replace("\\", "/"), "sha256": sha256_file(source), "bytes": source.stat().st_size})
    state = store.read("run-state.json")
    manifest = {
        "schema_version": "2.0.0", "snapshot_id": snapshot_id, "project_id": state.get("project_id", "unknown"),
        "created_at": utc_now(), "created_by": actor, "reason": reason, "run_state": state.get("state", "UNINITIALIZED"),
        "build": state.get("build", {}), "files": files, "audit_seq": int(state.get("last_event_seq", 0)),
        "restorable": True,
        "restore_instructions": [
            "Stop task claims and create a safety snapshot of the current state.",
            "Inspect the archive and obtain the separate authority required for any restore.",
            "Run validate, recover and the affected regression suite before resuming production.",
        ],
        "archive_path": safe_relpath(zip_path, store.project_root), "archive_sha256": sha256_file(zip_path),
    }
    atomic_write_json(manifest_path, manifest)
    state["last_snapshot_id"] = snapshot_id
    state["updated_at"] = utc_now()
    store.write("run-state.json", state)
    store.record_event("snapshot.created", actor, entity_type="snapshot", entity_id=snapshot_id,
                       after={"archive": manifest["archive_path"], "file_count": len(files), "reason": reason})
    return manifest


def verify_snapshot(store: RuntimeStore, snapshot_id: str) -> dict[str, Any]:
    manifest_path = store.runtime_dir / "snapshots" / f"{snapshot_id}.json"
    archive_path = store.runtime_dir / "snapshots" / f"{snapshot_id}.zip"
    if not manifest_path.exists() or not archive_path.exists():
        raise AGPError(f"Snapshot {snapshot_id} is incomplete")
    import json
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    reasons = []
    if sha256_file(archive_path) != manifest.get("archive_sha256"):
        reasons.append("archive_hash_mismatch")
    try:
        with zipfile.ZipFile(archive_path) as archive:
            bad = archive.testzip()
            if bad:
                reasons.append(f"zip_crc_failure:{bad}")
    except zipfile.BadZipFile:
        reasons.append("invalid_zip")
    return {"snapshot_id": snapshot_id, "valid": not reasons, "reasons": reasons,
            "archive_path": str(archive_path), "file_count": len(manifest.get("files", []))}
