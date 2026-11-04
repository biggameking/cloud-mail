#!/usr/bin/env python3
"""Document authority, staleness and generated-source checks."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from agp_core import AGPError, RuntimeStore, atomic_write_json, parse_timestamp, safe_relpath, sha256_file, utc_now

UTC = timezone.utc


def snapshot_documents(store: RuntimeStore, actor: str) -> dict[str, Any]:
    registry = store.read("document-registry.json")
    updated = 0
    missing: list[str] = []
    for entry in registry.get("documents", []):
        path = Path(entry.get("path", ""))
        if not path.is_absolute():
            path = store.project_root / path
        if not path.exists() or not path.is_file():
            missing.append(entry.get("document_id", entry.get("path", "?")))
            continue
        entry["content_hash"] = sha256_file(path)
        entry["validated_at"] = utc_now()
        updated += 1
    registry["updated_at"] = utc_now()
    store.write("document-registry.json", registry)
    store.record_event("documents.snapshotted", actor, entity_type="document-registry", entity_id="registry",
                       after={"updated": updated, "missing": missing})
    return {"updated": updated, "missing": missing, "generated_at": utc_now()}


def check_documents(store: RuntimeStore) -> dict[str, Any]:
    registry = store.read("document-registry.json", {"documents": []})
    now = datetime.now(UTC)
    errors: list[str] = []
    warnings: list[str] = []
    entries = registry.get("documents", [])
    active_canonical = defaultdict(list)
    by_id = {entry.get("document_id"): entry for entry in entries}
    details: list[dict[str, Any]] = []

    for entry in entries:
        doc_id = entry.get("document_id", "<missing>")
        path = Path(entry.get("path", ""))
        if not path.is_absolute():
            path = store.project_root / path
        status = entry.get("status")
        item = {"document_id": doc_id, "path": safe_relpath(path, store.project_root), "status": status, "checks": []}
        if status == "active" and entry.get("authority") == "external-canonical":
            active_canonical[entry.get("domain", "unknown")].append(doc_id)
        if not path.exists() or not path.is_file():
            errors.append(f"{doc_id}: missing file {path}")
            item["checks"].append("missing")
            details.append(item)
            continue
        actual_hash = sha256_file(path)
        expected_hash = entry.get("content_hash", "")
        if expected_hash and actual_hash != expected_hash:
            warnings.append(f"{doc_id}: content changed since registry snapshot")
            item["checks"].append("hash-drift")
        else:
            item["checks"].append("hash-ok" if expected_hash else "hash-unregistered")
        validated = parse_timestamp(entry.get("validated_at"))
        policy_days = int(entry.get("staleness_policy_days", 0))
        if status in {"active", "provisional"} and policy_days > 0:
            if validated is None or validated + timedelta(days=policy_days) < now:
                warnings.append(f"{doc_id}: validation is stale or missing")
                item["checks"].append("stale")
        if entry.get("generated"):
            if not entry.get("source_document_ids"):
                errors.append(f"{doc_id}: generated document has no source_document_ids")
            if not entry.get("generator_command"):
                warnings.append(f"{doc_id}: generated document has no generator command")
            for source_id in entry.get("source_document_ids", []):
                if source_id not in by_id:
                    errors.append(f"{doc_id}: missing registered source {source_id}")
        details.append(item)

    for domain, ids in sorted(active_canonical.items()):
        if len(ids) > 1:
            errors.append(f"Domain {domain!r} has multiple active canonical documents: {', '.join(ids)}")

    report = {
        "generated_at": utc_now(),
        "document_count": len(entries),
        "errors": errors,
        "warnings": warnings,
        "healthy": not errors,
        "details": details,
    }
    json_path = store.runtime_dir / "reports" / "document-check.json"
    atomic_write_json(json_path, report)
    md_path = store.runtime_dir / "reports" / "document-check.md"
    lines = ["# Document Governance Check", "", f"- Healthy: {report['healthy']}", f"- Documents: {len(entries)}", ""]
    if errors:
        lines += ["## Errors", ""] + [f"- {message}" for message in errors] + [""]
    if warnings:
        lines += ["## Warnings", ""] + [f"- {message}" for message in warnings] + [""]
    if not errors and not warnings:
        lines.append("No drift or staleness was detected.")
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return report
