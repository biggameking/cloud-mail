#!/usr/bin/env python3
"""Record project-local observed Capability Pack effects without mutating pack maturity or game state."""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import ValidationError, load_json, safe_child  # noqa: E402

ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
SECRET_TEXT_RE = re.compile(r"(?i)(?:api[_-]?key|token|password|secret|private[_-]?key|credential)\s*[:=]")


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


def prepare(args: argparse.Namespace) -> tuple[dict[str, Any], Path, str]:
    project_root = Path(args.project_root)
    if not project_root.exists() or not project_root.is_dir() or project_root.is_symlink():
        raise ValidationError("project-root must be a real existing directory")
    if not ID_RE.fullmatch(args.feedback_id):
        raise ValidationError("feedback-id must be a stable identifier")
    if SECRET_TEXT_RE.search(args.observed_effect) or any(SECRET_TEXT_RE.search(item) for item in args.limitation):
        raise ValidationError("feedback must not contain credentials or secrets")
    lock_path = safe_child("data/integrations.lock.json", project_root, allow_nonexistent=False)
    lock = load_json(lock_path)
    if not isinstance(lock, dict) or not isinstance(lock.get("integrations"), list):
        raise ValidationError("project integration lock is malformed")
    matches = [item for item in lock["integrations"] if isinstance(item, dict) and item.get("capability_id") == args.capability_id]
    if len(matches) != 1:
        raise ValidationError("feedback requires exactly one matching locked capability")
    item = matches[0]
    binding = item.get("binding")
    if not isinstance(binding, dict) or binding.get("status") != "authorized":
        raise ValidationError("feedback requires an authorized project binding")
    if args.binding_id and binding.get("binding_id") != args.binding_id:
        raise ValidationError("binding-id does not match the project lock")
    if item.get("capability_mode") != "method" or not item.get("pack_id") or not item.get("pack_version") or not item.get("pack_digest"):
        raise ValidationError("feedback target is not a locked Capability Pack")
    evidence = safe_child(args.evidence_path, project_root, allow_nonexistent=False)
    if not evidence.exists():
        raise ValidationError("evidence path does not exist")
    record = {
        "schema_version": 1,
        "feedback_id": args.feedback_id,
        "project_id": str(lock.get("project_id") or binding.get("project_id")),
        "pack_id": item["pack_id"],
        "pack_version": item["pack_version"],
        "pack_digest": item["pack_digest"],
        "binding_id": binding["binding_id"],
        "state_work_item_id": binding["state_work_item_id"],
        "execution_package_id": binding["execution_package_id"],
        "outcome": args.outcome,
        "observed_effect": args.observed_effect.strip(),
        "limitations": [value.strip() for value in args.limitation if value.strip()],
        "evidence_path": str(evidence.relative_to(project_root.resolve(strict=True))).replace("\\", "/"),
        "recorded_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
    }
    target = safe_child("data/capability-feedback.jsonl", project_root)
    records: list[dict[str, Any]] = []
    if target.exists():
        for number, line in enumerate(target.read_text(encoding="utf-8").splitlines(), 1):
            if not line.strip():
                continue
            try:
                existing = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValidationError(f"existing feedback line {number} is invalid JSON") from exc
            if not isinstance(existing, dict):
                raise ValidationError(f"existing feedback line {number} must be an object")
            if existing.get("feedback_id") == args.feedback_id:
                comparable = dict(record); comparable["recorded_at"] = existing.get("recorded_at")
                if existing == comparable:
                    return existing, target, target.read_text(encoding="utf-8")
                raise ValidationError("feedback-id already exists with different content")
            records.append(existing)
    output = "\n".join(json.dumps(value, ensure_ascii=False, sort_keys=True) for value in [*records, record]) + "\n"
    return record, target, output


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", required=True, type=Path)
    parser.add_argument("--feedback-id", required=True)
    parser.add_argument("--capability-id", required=True)
    parser.add_argument("--binding-id")
    parser.add_argument("--outcome", required=True, choices=["accepted", "rejected", "failed", "suspended"])
    parser.add_argument("--observed-effect", required=True)
    parser.add_argument("--limitation", action="append", default=[])
    parser.add_argument("--evidence-path", required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    try:
        record, target, output = prepare(args)
        print(json.dumps({"preview": not args.apply, "target": str(target), "record": record, "pack_state_changed": False, "game_state_changed": False}, ensure_ascii=False, indent=2, sort_keys=True))
        if args.apply:
            _atomic_write(target, output)
            print("project-local capability feedback recorded; reusable pack maturity remains unchanged pending separate review")
        return 0
    except (ValidationError, OSError, ValueError) as exc:
        print(f"feedback invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
