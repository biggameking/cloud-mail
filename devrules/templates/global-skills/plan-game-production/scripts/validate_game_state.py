#!/usr/bin/env python3
"""Validate a game-production-state.json file without modifying it."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from game_state import configure_utf8_stdio, load_and_validate_state


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("state", type=Path)
    parser.add_argument("--check-files", action="store_true")
    parser.add_argument("--json", action="store_true")
    return parser.parse_args()


def main() -> int:
    configure_utf8_stdio()
    args = parse_args()
    state_path = args.state.expanduser().resolve()
    state, issues = load_and_validate_state(state_path, check_files=args.check_files)
    items = state.get("work_items", []) if isinstance(state.get("work_items", []), list) else []

    report = {"state": str(state_path), "work_items": len(items), "issues": issues}
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("Game production state: " + ("OK" if not issues else f"{len(issues)} issue(s)"))
        print(f"  work items: {len(items)}")
        for issue in issues:
            print(f"  [{issue}]")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
