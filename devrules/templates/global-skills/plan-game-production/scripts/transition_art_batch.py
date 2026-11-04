#!/usr/bin/env python3
"""Preview or atomically apply one validated art-board ledger transition."""

from __future__ import annotations

import argparse
import csv
import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path


ALLOWED = {
    "Planned": {"BriefReady", "Rejected", "Archived"},
    "BriefReady": {"InProgress", "NeedsRework", "Rejected", "Archived"},
    "InProgress": {"ReviewNeeded", "NeedsRework", "Rejected"},
    "ReviewNeeded": {"Accepted", "NeedsRework", "Rejected"},
    "NeedsRework": {"BriefReady", "InProgress", "Rejected", "Archived"},
    "Accepted": {"Imported", "Archived"},
    "Imported": {"Archived"},
    "Rejected": {"Archived"},
    "Archived": set(),
}
REQUIRED_COLUMNS = {
    "BatchID",
    "BoardID",
    "Status",
    "OutputPath",
    "QAStatus",
    "Reviewer",
    "Evidence",
    "BlockedReason",
    "NextAction",
    "UpdatedAt",
}


def atomic_write(path: Path, fieldnames: list[str], rows: list[dict[str, str]]) -> None:
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="", dir=path.parent, delete=False) as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
        temp_path = Path(handle.name)
    os.replace(temp_path, path)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ledger", type=Path)
    parser.add_argument("board_id")
    parser.add_argument("new_status", choices=sorted(ALLOWED))
    parser.add_argument("--output-path")
    parser.add_argument("--qa-status")
    parser.add_argument("--reviewer")
    parser.add_argument("--evidence", action="append", default=[])
    parser.add_argument("--review-evidence", action="append", default=[])
    parser.add_argument("--engine-evidence", action="append", default=[])
    parser.add_argument("--blocked-reason")
    parser.add_argument("--next-action")
    parser.add_argument("--notes")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    path = args.ledger.expanduser().resolve()
    issues: list[str] = []
    rows: list[dict[str, str]] = []
    fieldnames: list[str] = []
    try:
        with path.open(newline="", encoding="utf-8-sig") as handle:
            reader = csv.DictReader(handle)
            fieldnames = list(reader.fieldnames or [])
            missing = REQUIRED_COLUMNS - set(fieldnames)
            if missing:
                issues.append("missing columns: " + ", ".join(sorted(missing)))
            rows = list(reader)
    except Exception as error:
        issues.append(f"cannot read ledger: {error}")

    matches = [row for row in rows if row.get("BoardID") == args.board_id]
    row = matches[0] if len(matches) == 1 else None
    if len(matches) != 1:
        issues.append(f"BoardID must match exactly one row: {args.board_id} ({len(matches)} found)")
    old_status = row.get("Status") if row else None
    if row and args.new_status not in ALLOWED.get(old_status, set()):
        issues.append(f"invalid transition: {old_status} -> {args.new_status}")

    existing_evidence = [value.strip() for value in (row.get("Evidence", "").split(";") if row else []) if value.strip()]
    generic_evidence = [value.strip() for value in args.evidence if value.strip()]
    review_evidence = [value.strip() for value in args.review_evidence if value.strip()]
    engine_evidence = [value.strip() for value in args.engine_evidence if value.strip()]
    typed_review_evidence = [f"review:{value}" for value in review_evidence]
    typed_engine_evidence = [f"in-engine:{value}" for value in engine_evidence]
    new_typed_review_evidence = [value for value in typed_review_evidence if value not in existing_evidence]
    new_typed_engine_evidence = [value for value in typed_engine_evidence if value not in existing_evidence]
    evidence = list(dict.fromkeys([*existing_evidence, *generic_evidence, *typed_review_evidence, *typed_engine_evidence]))
    output_path = (args.output_path or (row.get("OutputPath") if row else "") or "").strip()
    reviewer = (args.reviewer or (row.get("Reviewer") if row else "") or "").strip()
    blocked_reason = (args.blocked_reason or "").strip()
    qa_status = (args.qa_status or (row.get("QAStatus") if row else "") or "").strip()
    if args.new_status in {"ReviewNeeded", "Accepted", "Imported"} and not output_path:
        issues.append(f"{args.new_status} requires --output-path or an existing OutputPath")
    if args.new_status in {"Accepted", "Imported"} and not reviewer:
        issues.append(f"{args.new_status} requires --reviewer or an existing Reviewer")
    if args.new_status == "Accepted" and not new_typed_review_evidence:
        issues.append("Accepted requires at least one newly added --review-evidence value")
    if args.new_status == "Imported" and not new_typed_engine_evidence:
        issues.append("Imported requires at least one newly added --engine-evidence value")
    if args.new_status == "Imported" and not any(value.startswith("review:") for value in existing_evidence):
        issues.append("Imported requires existing typed review evidence from Accepted")
    if args.new_status == "Imported" and qa_status != "Passed":
        issues.append("Imported requires --qa-status Passed for representative in-engine QA")
    if args.new_status == "NeedsRework" and not blocked_reason:
        issues.append("NeedsRework requires --blocked-reason")
    if blocked_reason and args.new_status != "NeedsRework":
        issues.append("--blocked-reason is only valid when transitioning to NeedsRework")

    if row and not issues:
        row["Status"] = args.new_status
        row["OutputPath"] = output_path or ""
        row["QAStatus"] = qa_status
        row["Reviewer"] = reviewer or ""
        row["Evidence"] = ";".join(evidence)
        row["BlockedReason"] = blocked_reason if args.new_status == "NeedsRework" else ""
        row["NextAction"] = args.next_action or row.get("NextAction", "")
        if args.notes and "Notes" in row:
            row["Notes"] = args.notes
        row["UpdatedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    if args.apply and not issues:
        atomic_write(path, fieldnames, rows)

    report = {
        "mode": "apply" if args.apply else "dry-run",
        "ledger": str(path),
        "board_id": args.board_id,
        "from": old_status,
        "to": args.new_status,
        "written": args.apply and not issues,
        "issues": issues,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"{report['mode']}: {args.board_id} {old_status} -> {args.new_status}")
        for issue in issues:
            print(f"  issue: {issue}")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
