#!/usr/bin/env python3
"""Preview or atomically apply a validated work-item status transition."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

sys.dont_write_bytecode = True
from game_state import configure_utf8_stdio, load_and_validate_state, validate_state


ALLOWED = {
    "proposed": {"ready", "rejected", "blocked"},
    "ready": {"in_progress", "blocked", "rejected"},
    "in_progress": {"review", "blocked", "rejected"},
    "review": {"accepted", "in_progress", "blocked", "rejected"},
    "blocked": {"ready", "in_progress", "rejected"},
    "accepted": {"superseded"},
    "rejected": set(),
    "superseded": set(),
}


def atomic_write(path: Path, state: dict) -> None:
    content = json.dumps(state, ensure_ascii=False, indent=2) + "\n"
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="\n", dir=path.parent, delete=False) as handle:
        handle.write(content)
        temp_path = Path(handle.name)
    os.replace(temp_path, path)


def main() -> int:
    configure_utf8_stdio()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("state", type=Path)
    parser.add_argument("work_item_id")
    parser.add_argument("new_status", choices=sorted(ALLOWED))
    parser.add_argument("--evidence", action="append", default=[])
    parser.add_argument("--change-decision-evidence", action="append", default=[])
    parser.add_argument("--blocked-reason")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    path = args.state.expanduser().resolve()
    state, issues = load_and_validate_state(path)
    if issues:
        report = {
            "mode": "apply" if args.apply else "dry-run",
            "work_item_id": args.work_item_id,
            "from": None,
            "to": args.new_status,
            "written": False,
            "issues": [f"invalid state: {issue}" for issue in issues],
        }
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2))
        else:
            print(f"{report['mode']}: invalid game-production state")
            for issue in report["issues"]:
                print(f"  issue: {issue}")
        return 1
    item = next((candidate for candidate in state.get("work_items", []) if candidate.get("id") == args.work_item_id), None)
    issues = []
    if not item:
        issues.append(f"unknown work item: {args.work_item_id}")
        old_status = None
    else:
        old_status = item.get("status")
        if args.new_status not in ALLOWED.get(old_status, set()):
            issues.append(f"invalid transition: {old_status} -> {args.new_status}")
        evidence = list(dict.fromkeys([*item.get("evidence", []), *args.evidence]))
        if args.new_status == "accepted" and not evidence:
            issues.append("accepted requires at least one evidence path")
        if args.new_status == "blocked" and not args.blocked_reason:
            issues.append("blocked requires --blocked-reason")
        if args.new_status == "in_progress":
            items_by_id = {candidate.get("id"): candidate for candidate in state.get("work_items", [])}
            unmet = [dependency for dependency in item.get("dependencies", []) if items_by_id[dependency].get("status") != "accepted"]
            if unmet:
                issues.append("in_progress requires accepted dependencies: " + ", ".join(unmet))
        change_evidence = list(dict.fromkeys(args.change_decision_evidence))
        if args.new_status == "superseded":
            if not change_evidence:
                issues.append("superseded requires --change-decision-evidence")
            elif not any(entry not in item.get("evidence", []) for entry in change_evidence):
                issues.append("superseded requires new change-decision evidence")
        if not issues:
            item["status"] = args.new_status
            item["evidence"] = list(dict.fromkeys([*evidence, *change_evidence]))
            if args.new_status == "superseded":
                item["change_decision_evidence"] = change_evidence
            if args.blocked_reason:
                item["blocked_reason"] = args.blocked_reason
            elif args.new_status != "blocked":
                item.pop("blocked_reason", None)
            state["updated_at"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            issues.extend(validate_state(state))
    if args.apply and not issues:
        atomic_write(path, state)
    report = {
        "mode": "apply" if args.apply else "dry-run",
        "work_item_id": args.work_item_id,
        "from": old_status,
        "to": args.new_status,
        "written": args.apply and not issues,
        "issues": issues,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"{report['mode']}: {args.work_item_id} {old_status} -> {args.new_status}")
        for issue in issues:
            print(f"  issue: {issue}")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
