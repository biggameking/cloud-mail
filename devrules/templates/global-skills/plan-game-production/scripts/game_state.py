"""Shared loading and validation for game-production state commands."""

from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path


GATE_STATUSES = {"not_ready", "candidate", "accepted", "blocked"}
WORK_STATUSES = {"proposed", "ready", "in_progress", "review", "accepted", "blocked", "rejected", "superseded"}
REQUIRED_STATE = {"schema_version", "project_id", "project_name", "current_stage", "gate_status", "canonical_registry", "work_items", "next_actions", "updated_at"}
REQUIRED_ITEM = {"id", "lane", "status", "goal", "scope", "out_of_scope", "acceptance", "evidence", "dependencies", "owner"}


def configure_utf8_stdio() -> None:
    """Make CLI JSON/text deterministic on Windows legacy console encodings."""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8", errors="strict")


def load_state(state_path: Path) -> tuple[dict, list[str]]:
    try:
        state = json.loads(state_path.read_text(encoding="utf-8"))
    except Exception as error:
        return {}, [f"cannot read valid JSON: {error}"]
    if not isinstance(state, dict):
        return {}, ["state root must be an object"]
    return state, []


def validate_state(state: dict, state_path: Path | None = None, check_files: bool = False) -> list[str]:
    issues: list[str] = []
    missing = sorted(REQUIRED_STATE - set(state))
    if missing:
        issues.append("missing state fields: " + ", ".join(missing))
    if state.get("schema_version") != 1:
        issues.append("schema_version must be 1")
    if state.get("gate_status") not in GATE_STATUSES:
        issues.append(f"invalid gate_status: {state.get('gate_status')}")
    try:
        datetime.fromisoformat(str(state.get("updated_at", "")).replace("Z", "+00:00"))
    except ValueError:
        issues.append("updated_at must be an ISO-8601 date-time")

    items = state.get("work_items", [])
    if not isinstance(items, list):
        issues.append("work_items must be an array")
        items = []
    ids = [item.get("id") for item in items if isinstance(item, dict)]
    if len(ids) != len(set(ids)):
        issues.append("work item IDs must be unique")
    known_ids = set(ids)
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            issues.append(f"work_items[{index}] must be an object")
            continue
        item_id = item.get("id", f"index-{index}")
        missing_item = sorted(REQUIRED_ITEM - set(item))
        if missing_item:
            issues.append(f"{item_id} missing fields: {', '.join(missing_item)}")
        if item.get("status") not in WORK_STATUSES:
            issues.append(f"{item_id} invalid status: {item.get('status')}")
        dependencies = item.get("dependencies", [])
        if not isinstance(dependencies, list):
            issues.append(f"{item_id} dependencies must be an array")
        else:
            unknown = sorted(set(dependencies) - known_ids)
            if unknown:
                issues.append(f"{item_id} unknown dependencies: {', '.join(unknown)}")
        if item.get("status") in {"accepted", "superseded"} and not item.get("evidence"):
            issues.append(f"{item_id} is {item.get('status')} without evidence")
        if item.get("status") == "blocked" and not item.get("blocked_reason"):
            issues.append(f"{item_id} is blocked without blocked_reason")
        if item.get("status") == "superseded" and not item.get("change_decision_evidence"):
            issues.append(f"{item_id} is superseded without change_decision_evidence")

    if check_files and state_path is not None:
        project_root = state_path.parent.parent if state_path.parent.name == "project-state" else state_path.parent
        registry = project_root / str(state.get("canonical_registry", ""))
        if not registry.is_file():
            issues.append(f"canonical registry does not exist: {registry}")
        for item in items:
            for evidence in item.get("evidence", []) if isinstance(item, dict) else []:
                evidence_path = project_root / evidence
                if evidence and not evidence_path.exists():
                    issues.append(f"evidence path does not exist: {evidence}")
    return issues


def load_and_validate_state(state_path: Path, check_files: bool = False) -> tuple[dict, list[str]]:
    state, issues = load_state(state_path)
    if not issues:
        issues.extend(validate_state(state, state_path=state_path, check_files=check_files))
    return state, issues
