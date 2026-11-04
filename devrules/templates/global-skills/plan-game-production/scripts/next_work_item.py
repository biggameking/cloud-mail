#!/usr/bin/env python3
"""Select the active, blocked, or next dependency-ready work item."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from game_state import configure_utf8_stdio, load_and_validate_state


def main() -> int:
    configure_utf8_stdio()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("state", type=Path)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    state_path = args.state.expanduser().resolve()
    state, issues = load_and_validate_state(state_path)
    if issues:
        report = {"state": str(state_path), "reason": "invalid_state", "work_item": None, "issues": issues}
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=2))
        else:
            print("INVALID_GAME_PRODUCTION_STATE")
            for issue in issues:
                print(f"  issue: {issue}")
        return 1
    items = state.get("work_items", [])
    accepted = {item.get("id") for item in items if item.get("status") == "accepted"}
    selected = None
    reason = ""
    for status in ("in_progress", "review", "blocked"):
        selected = next((item for item in items if item.get("status") == status), None)
        if selected:
            reason = f"existing_{status}"
            break
    if not selected:
        selected = next(
            (item for item in items if item.get("status") == "ready" and set(item.get("dependencies", [])) <= accepted),
            None,
        )
        if selected:
            reason = "first_dependency_ready"
    report = {
        "current_stage": state.get("current_stage"),
        "gate_status": state.get("gate_status"),
        "reason": reason or "no_actionable_item",
        "work_item": selected,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    elif selected:
        print(f"NEXT_WORK_ITEM={selected.get('id')}")
        print(f"STATUS={selected.get('status')}")
        print(f"LANE={selected.get('lane')}")
        print(f"GOAL={selected.get('goal')}")
        print(f"REASON={reason}")
    else:
        print("NO_ACTIONABLE_WORK_ITEM")
    return 0 if selected else 2


if __name__ == "__main__":
    raise SystemExit(main())
