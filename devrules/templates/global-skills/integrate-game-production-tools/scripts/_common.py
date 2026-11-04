"""Shared standard-library helpers for the integration skill."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable


SKILL_ROOT = Path(__file__).resolve().parents[1]
CATALOG_DIR = SKILL_ROOT / "assets" / "catalog"
ASSESSMENTS_DIR = SKILL_ROOT / "assets" / "assessments"
SCHEMAS_DIR = SKILL_ROOT / "assets" / "schemas"
PACKS_DIR = SKILL_ROOT / "assets" / "packs"
PACK_LIFECYCLE_STATUSES = {"draft", "validated", "pilot", "trusted", "needs_review", "retired"}
ALLOWED_ADAPTERS = {
    "godogen-runtime-publisher.v1",
    "opengame-bounded-tools.v1",
}
DECISIONS = {
    "absorb_method",
    "direct",
    "adapt",
    "conditional_target",
    "reference_only",
    "reject",
}
ROUTEABLE_STATUSES = {"approved"}
PILOT_STATUSES = {"pilot"}
NON_ROUTEABLE_STATUSES = {
    "candidate",
    "restricted",
    "needs_review",
    "rejected",
    "unavailable",
    "deprecated",
    "quarantined",
    "reference_only",
}
HARD_GATE_NAMES = (
    "license_clear",
    "commercial_terms_compatible",
    "platform_terms_compatible",
    "redistribution_terms_compatible",
    "notices_attribution_pass_through_trademark",
    "safe_code_loading",
    "safe_paths",
    "no_credential_or_data_exfiltration",
    "paid_calls_approved",
    "trusted_serialization",
    "implementation_evidence",
    "no_upstream_drift",
)
SECRET_KEY_RE = re.compile(
    r"(?:secret|token|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|credential(?:$|[_-])|authorization|cookie)",
    re.I,
)
TRAVERSAL_PARTS = {"..", "."}


class ValidationError(ValueError):
    """Raised for malformed or unsafe input at an integration boundary."""


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def load_json(path: Path | str) -> Any:
    path = Path(path)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise ValidationError(f"missing JSON file: {path}") from exc
    except json.JSONDecodeError as exc:
        raise ValidationError(f"invalid JSON in {path}: {exc}") from exc


def dump_json(value: Any, path: Path | str | None = None) -> str:
    text = json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    if path is not None:
        Path(path).write_text(text, encoding="utf-8")
    return text


def iter_json_files(directory: Path | str) -> Iterable[Path]:
    directory = Path(directory)
    if not directory.exists():
        return []
    return sorted(p for p in directory.glob("*.json") if p.is_file())


def load_catalog(catalog_dir: Path | str = CATALOG_DIR) -> dict[str, Any]:
    """Load the canonical catalog, accepting the historical index alias."""
    root = Path(catalog_dir)
    candidates = (root / "integration-catalog.json", root / "catalog.json", root / "index.json")
    for candidate in candidates:
        if candidate.exists():
            value = load_json(candidate)
            if isinstance(value, list):
                return {"catalog_version": "1", "entries": value}
            if isinstance(value, dict) and isinstance(value.get("entries"), list):
                return value
            raise ValidationError(f"catalog must contain an entries array: {candidate}")
    raise ValidationError(f"catalog not found in {root}")


def load_assessments(assessments_dir: Path | str = ASSESSMENTS_DIR) -> list[tuple[Path, dict[str, Any]]]:
    records: list[tuple[Path, dict[str, Any]]] = []
    for path in iter_json_files(assessments_dir):
        value = load_json(path)
        if isinstance(value, dict):
            records.append((path, value))
    return records


def boolish(value: Any) -> bool | None:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in {"true", "yes", "pass", "passed", "ok", "approved", "clear", "present"}:
            return True
        if lowered in {"false", "no", "fail", "failed", "blocked", "rejected", "unclear", "unknown"}:
            return False
    return None


def nested_value(record: dict[str, Any], *keys: str, default: Any = None) -> Any:
    """Find a value in top-level or common nested assessment locations."""
    for key in keys:
        if key in record:
            return record[key]
    for container_name in ("hard_gates", "gates", "license", "quality", "safety", "security", "evidence", "terms"):
        container = record.get(container_name)
        if isinstance(container, dict):
            for key in keys:
                if key in container:
                    return container[key]
    return default


def canonical_gate_value(record: dict[str, Any], gate: str) -> bool | None:
    """Return the explicit gate result, or infer a safe default from evidence."""
    if gate == "license_clear":
        license_data = record.get("license")
        if not isinstance(license_data, dict) or not str(license_data.get("spdx", "")).strip() or str(license_data.get("status", "")).lower() not in {"reviewed", "approved", "clear"}:
            return False
    if gate == "implementation_evidence":
        evidence = record.get("evidence")
        quality = record.get("quality")
        has_evidence = bool(evidence) or (isinstance(quality, dict) and bool(quality.get("evidence_of_implementation")))
        if not has_evidence:
            return None
    unsafe_aliases = {
        "safe_code_loading": ("unsafe_arbitrary_code_loading", "arbitrary_code_loading"),
        "safe_paths": ("unsafe_paths", "path_escape"),
        "no_credential_or_data_exfiltration": ("credential_exfiltration", "data_exfiltration"),
        "paid_calls_approved": ("paid_without_approval",),
        "trusted_serialization": ("untrusted_pickle", "unsafe_serialization"),
        "no_upstream_drift": ("upstream_drift", "drift_detected", "interface_drift"),
    }
    for alias in unsafe_aliases.get(gate, ()):
        if boolish(nested_value(record, alias)) is True:
            return False
    direct = nested_value(record, gate)
    if direct is not None:
        return boolish(direct)
    aliases: dict[str, tuple[str, ...]] = {
        "license_clear": ("license_reviewed", "license_approved", "license_status"),
        "commercial_terms_compatible": ("commercial_ok", "commercial_use_allowed"),
        "platform_terms_compatible": ("platform_ok", "target_platform_allowed"),
        "redistribution_terms_compatible": ("redistribution_ok", "redistribution_allowed"),
        "notices_attribution_pass_through_trademark": ("notices_ok", "attribution_ok", "required_notices_met"),
        "safe_code_loading": ("unsafe_arbitrary_code_loading", "arbitrary_code_loading"),
        "safe_paths": ("unsafe_paths", "path_escape", "paths_safe"),
        "no_credential_or_data_exfiltration": ("credential_exfiltration", "data_exfiltration", "exfiltration_safe"),
        "paid_calls_approved": ("paid_without_approval", "spend_approved", "paid_calls_allowed"),
        "trusted_serialization": ("untrusted_pickle", "unsafe_serialization", "serialization_safe"),
        "implementation_evidence": ("evidence_of_implementation", "actual_implementation", "has_source"),
        "no_upstream_drift": ("upstream_drift", "drift_detected", "interface_drift"),
    }
    for alias in aliases.get(gate, ()):
        value = nested_value(record, alias)
        if value is None:
            continue
        parsed = boolish(value)
        if parsed is None:
            continue
        # Safety aliases describe the unsafe condition and therefore invert it.
        if alias in {
            "unsafe_arbitrary_code_loading",
            "arbitrary_code_loading",
            "unsafe_paths",
            "path_escape",
            "credential_exfiltration",
            "data_exfiltration",
            "paid_without_approval",
            "untrusted_pickle",
            "unsafe_serialization",
            "upstream_drift",
            "drift_detected",
            "interface_drift",
        }:
            return not parsed
        return parsed
    if gate == "license_clear":
        license_data = record.get("license")
        if isinstance(license_data, dict):
            status = str(license_data.get("status", "")).lower()
            spdx = str(license_data.get("spdx", "")).strip()
            return bool(spdx) and status in {"reviewed", "approved", "clear"}
        return False
    # A missing gate is not a pass. This makes omitted evidence fail closed.
    return None


def evaluate_hard_gates(record: dict[str, Any]) -> dict[str, dict[str, Any]]:
    results: dict[str, dict[str, Any]] = {}
    for gate in HARD_GATE_NAMES:
        value = canonical_gate_value(record, gate)
        status = "pass" if value is True else "fail" if value is False else "unknown"
        results[gate] = {"status": status, "hard": True}
    return results


def gate_failures(results: dict[str, dict[str, Any]]) -> list[str]:
    return [name for name, result in results.items() if result.get("status") != "pass"]


def redact(value: Any) -> Any:
    """Recursively redact likely secrets while preserving deterministic shape."""
    if isinstance(value, dict):
        return {key: "[REDACTED]" if SECRET_KEY_RE.search(str(key)) else redact(item) for key, item in value.items()}
    if isinstance(value, list):
        return [redact(item) for item in value]
    if isinstance(value, tuple):
        return [redact(item) for item in value]
    return value


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def stable_hash(value: Any) -> str:
    return sha256_bytes(json.dumps(redact(value), ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8"))


def canonical_pack_digest(pack_root: Path | str, manifest: dict[str, Any]) -> str:
    """Hash the pack contract and every declared artifact without a circular digest."""
    root = Path(pack_root)
    if not root.exists() or not root.is_dir() or root.is_symlink():
        raise ValidationError(f"capability pack root must be a real directory: {root}")
    declared = manifest.get("artifacts")
    if not isinstance(declared, list) or not declared:
        raise ValidationError("capability pack must declare at least one artifact")
    files: list[dict[str, str]] = []
    seen: set[str] = set()
    for index, artifact in enumerate(declared):
        if not isinstance(artifact, dict):
            raise ValidationError(f"capability pack artifact {index} must be an object")
        relative = str(artifact.get("path", ""))
        if not relative or relative in seen:
            raise ValidationError(f"capability pack artifact path is missing or duplicated: {relative!r}")
        seen.add(relative)
        target = safe_child(relative, root, allow_nonexistent=False)
        if not target.is_file():
            raise ValidationError(f"capability pack artifact must be a file: {relative}")
        files.append({"path": relative, "sha256": sha256_bytes(target.read_bytes())})
    normalized = dict(manifest)
    normalized.pop("pack_digest", None)
    return "sha256:" + stable_hash({"manifest": normalized, "files": sorted(files, key=lambda item: item["path"])})


def load_pack_for_entry(entry: dict[str, Any], packs_dir: Path | str = PACKS_DIR) -> tuple[Path, dict[str, Any]]:
    """Resolve and validate the immutable pack identity declared by a method entry."""
    pack_path = str(entry.get("pack_path", ""))
    if not pack_path:
        raise ValidationError("method capability lacks pack_path")
    root = safe_child(pack_path, Path(packs_dir), allow_nonexistent=False)
    if not root.is_dir():
        raise ValidationError(f"capability pack path is not a directory: {pack_path}")
    manifest = load_json(root / "pack.json")
    if not isinstance(manifest, dict):
        raise ValidationError(f"capability pack manifest must be an object: {pack_path}")
    expected = {
        "pack_id": entry.get("pack_id"),
        "pack_version": entry.get("pack_version"),
        "pack_digest": entry.get("pack_digest"),
        "lifecycle_status": entry.get("pack_lifecycle_status"),
    }
    for field, value in expected.items():
        if not value or manifest.get(field) != value:
            raise ValidationError(f"capability pack {field} does not match catalog entry")
    actual = canonical_pack_digest(root, manifest)
    if manifest.get("pack_digest") != actual:
        raise ValidationError(f"capability pack digest drift: expected {manifest.get('pack_digest')}, actual {actual}")
    return root, manifest


def reject_symlink_components(path: Path, root: Path) -> None:
    """Reject symlink components between root and path, including a symlink leaf."""
    root = root.resolve(strict=True)
    try:
        relative = path.absolute().relative_to(root)
    except ValueError as exc:
        raise ValidationError(f"path escapes canonical root: {path}") from exc
    current = root
    for part in relative.parts:
        current = current / part
        if current.is_symlink():
            raise ValidationError(f"symlink path is not permitted: {current}")


def safe_child(candidate: Path | str, root: Path | str, *, allow_nonexistent: bool = True, allow_absolute: bool = False) -> Path:
    """Resolve a path below root and reject root, absolute traversal, and symlinks."""
    root_path = Path(root)
    if not root_path.exists() or not root_path.is_dir():
        raise ValidationError(f"canonical root must be an existing directory: {root_path}")
    root_real = root_path.resolve(strict=True)
    candidate_path = Path(candidate)
    # Explicitly reject traversal tokens even if they would normalize inside the root.
    if any(part in TRAVERSAL_PARTS for part in candidate_path.parts):
        raise ValidationError(f"absolute/traversal path is not permitted: {candidate_path}")
    if candidate_path.is_absolute() and not allow_absolute:
        raise ValidationError(f"absolute path is not permitted at this boundary: {candidate_path}")
    if not candidate_path.is_absolute():
        candidate_path = root_real / candidate_path
    try:
        resolved = candidate_path.resolve(strict=not allow_nonexistent)
        resolved.relative_to(root_real)
    except (OSError, ValueError) as exc:
        raise ValidationError(f"path outside canonical root: {candidate_path}") from exc
    if resolved == root_real:
        raise ValidationError("canonical root itself is not a writable target")
    reject_symlink_components(candidate_path, root_real)
    if not allow_nonexistent and not resolved.exists():
        raise ValidationError(f"path does not exist: {candidate_path}")
    return resolved


def make_staging(root: Path | str | None = None, prefix: str = "integration-") -> Path:
    if root is None:
        return Path(tempfile.mkdtemp(prefix=prefix))
    root_path = Path(root)
    root_path.mkdir(parents=True, exist_ok=True)
    # The caller owns root; create a child so the root itself is never mutated by an adapter.
    return Path(tempfile.mkdtemp(prefix=prefix, dir=str(root_path)))


def remove_owned(path: Path | str, root: Path | str) -> None:
    target = safe_child(path, root, allow_nonexistent=False, allow_absolute=True)
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()


def ensure_hex_commit(commit: str) -> str:
    commit = str(commit or "").strip()
    if not re.fullmatch(r"[0-9a-fA-F]{40}", commit):
        raise ValidationError("reviewed commit must be a full 40-character hexadecimal git commit")
    return commit.lower()


def parse_approval(value: Any) -> bool:
    parsed = boolish(value)
    if parsed is None:
        raise ValidationError(f"approval must be boolean, got {value!r}")
    return parsed
