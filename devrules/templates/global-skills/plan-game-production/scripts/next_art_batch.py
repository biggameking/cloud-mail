#!/usr/bin/env python3
"""Select the next art batch without skipping blocking board review states."""

from __future__ import annotations

import argparse
import csv
import json
from collections import OrderedDict
from pathlib import Path


ALLOWED = {
    "Planned",
    "BriefReady",
    "InProgress",
    "ReviewNeeded",
    "NeedsRework",
    "Accepted",
    "Imported",
    "Rejected",
    "Archived",
}
BLOCKING = {"BriefReady", "InProgress", "ReviewNeeded", "NeedsRework"}
TERMINAL = {"Accepted", "Imported", "Rejected", "Archived"}
REQUIRED = {"BatchID", "BoardID", "Status", "OutputPath", "QAStatus", "Reviewer", "Evidence", "BlockedReason"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ledger", type=Path, help="CSV based on art-batch-status.csv")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    path = args.ledger.expanduser().resolve()
    issues: list[str] = []
    rows: list[dict[str, str]] = []
    try:
        with path.open(newline="", encoding="utf-8-sig") as handle:
            reader = csv.DictReader(handle)
            missing = REQUIRED - set(reader.fieldnames or [])
            if missing:
                issues.append("missing columns: " + ", ".join(sorted(missing)))
            rows = list(reader)
    except Exception as error:
        issues.append(f"cannot read ledger: {error}")

    seen_boards: set[str] = set()
    batches: OrderedDict[str, list[dict[str, str]]] = OrderedDict()
    for index, row in enumerate(rows, start=2):
        batch_id = (row.get("BatchID") or "").strip()
        board_id = (row.get("BoardID") or "").strip()
        status = (row.get("Status") or "").strip()
        if not batch_id or not board_id:
            issues.append(f"row {index} requires BatchID and BoardID")
        if board_id in seen_boards:
            issues.append(f"duplicate BoardID: {board_id}")
        seen_boards.add(board_id)
        if status not in ALLOWED:
            issues.append(f"row {index} has invalid Status: {status}")
        evidence = {value.strip() for value in (row.get("Evidence") or "").split(";") if value.strip()}
        output_path = (row.get("OutputPath") or "").strip()
        reviewer = (row.get("Reviewer") or "").strip()
        if status == "ReviewNeeded" and not output_path:
            issues.append(f"row {index} ReviewNeeded requires OutputPath")
        if status in {"Accepted", "Imported"} and (not output_path or not reviewer or not any(value.startswith("review:") for value in evidence)):
            issues.append(f"row {index} {status} requires OutputPath, Reviewer and typed review evidence")
        if status == "Imported" and ((row.get("QAStatus") or "").strip() != "Passed" or not any(value.startswith("in-engine:") for value in evidence)):
            issues.append(f"row {index} Imported requires QAStatus=Passed and typed in-engine evidence")
        if status == "NeedsRework" and not (row.get("BlockedReason") or "").strip():
            issues.append(f"row {index} NeedsRework requires BlockedReason")
        batches.setdefault(batch_id, []).append(row)

    selected: dict[str, object] | None = None
    reason = "no_pending_batch"
    if not issues:
        for batch_id, batch_rows in batches.items():
            blocked = [row for row in batch_rows if (row.get("BlockedReason") or "").strip()]
            if blocked:
                selected = {
                    "batch_id": batch_id,
                    "board_ids": [row.get("BoardID") for row in blocked],
                    "blocked_reasons": [row.get("BlockedReason") for row in blocked],
                    "next_actions": [row.get("NextAction") for row in blocked if row.get("NextAction")],
                }
                reason = "unresolved_blocked_reason"
                break
            blocking = [row for row in batch_rows if row.get("Status") in BLOCKING]
            if blocking:
                selected = {
                    "batch_id": batch_id,
                    "board_ids": [row.get("BoardID") for row in blocking],
                    "statuses": sorted({row.get("Status") for row in blocking}),
                    "next_actions": [row.get("NextAction") for row in blocking if row.get("NextAction")],
                }
                reason = "blocking_review_or_active_work"
                break
            planned = [row for row in batch_rows if row.get("Status") == "Planned"]
            if planned:
                selected = {
                    "batch_id": batch_id,
                    "board_ids": [row.get("BoardID") for row in planned],
                    "planned_filenames": [row.get("PlannedFilename") for row in planned],
                }
                reason = "first_planned_batch"
                break
            if any(row.get("Status") not in TERMINAL for row in batch_rows):
                issues.append(f"batch {batch_id} has an unhandled non-terminal status")
                break

    report = {
        "ledger": str(path),
        "rows": len(rows),
        "batches": len(batches),
        "reason": reason,
        "selection": selected,
        "issues": issues,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    elif issues:
        print(f"Art batch selection: {len(issues)} issue(s)")
        for issue in issues:
            print(f"  issue: {issue}")
    elif selected:
        print(f"BATCH={selected['batch_id']}")
        print("BOARD_IDS=" + ",".join(str(value) for value in selected.get("board_ids", [])))
        print(f"REASON={reason}")
    else:
        print("NO_PENDING_BATCH")
    if issues:
        return 1
    if reason in {"blocking_review_or_active_work", "unresolved_blocked_reason"}:
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
