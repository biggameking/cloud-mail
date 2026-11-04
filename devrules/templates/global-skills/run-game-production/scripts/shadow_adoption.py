#!/usr/bin/env python3
"""Read an existing game production state and emit a non-authoritative adoption report."""
from __future__ import annotations

from collections import Counter
from pathlib import Path
from typing import Any, Iterable
import argparse
import hashlib
import json
import os
import re


OUTCOME_CLASSES = ("player_visible", "enabling", "risk_reduction", "maintenance")
SHADOW_SCAN_POLICY = {
    "version": "1.1.0",
    "artifact_file_limit": 20000,
    "evidence_reference_limit": 64,
    "evidence_file_limit": 5000,
    "evidence_files_per_reference": 1000,
    "json_parse_limit": 16,
    "json_max_bytes": 5 * 1024 * 1024,
}
EVIDENCE_PRIORITY_TOKENS = ("smoke", "acceptance", "current", "runtime", "input", "play", "receipt")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return "sha256:" + digest.hexdigest()


def _item_id(item: dict[str, Any]) -> str:
    return str(item.get("id") or item.get("package_id") or item.get("work_item_id") or "unknown")


def _classify(item: dict[str, Any]) -> str:
    text = " ".join(str(item.get(key, "")) for key in ("lane", "title", "goal", "scope", "status_reason")).lower()
    if any(token in text for token in (
        "independentmaintenance", "evidence refresh", "condition view", "gate matrix",
        "continuity", "synchronize", "synchronise", "align the live", "governance maintenance",
    )):
        return "maintenance"
    if any(token in text for token in (
        "risk", "prove", "verify", "verification", "decision", "performance", "benchmark",
        "comparison", "recovery", "t0", "qa",
    )):
        return "risk_reduction"
    if any(token in text for token in (
        "player", "playable", "direct input", "tutorial", "hud", "vfx", "boss", "portrait",
        "presentation", "gameplay", "visual", "audio feedback",
    )):
        return "player_visible"
    return "enabling"


def _family(item_id: str) -> str:
    return re.sub(r"(?:[-_](?:attempt)?\d+)+$", "", item_id, flags=re.IGNORECASE)


def _walk_files(root: Path, *, limit: int) -> tuple[list[Path], bool]:
    files: list[Path] = []
    if not root.exists():
        return files, True
    for directory, names, filenames in os.walk(root):
        names[:] = sorted(name for name in names if name not in {".git", ".godot", "node_modules", "__pycache__"})
        for filename in sorted(filenames):
            files.append(Path(directory) / filename)
            if len(files) >= limit:
                return files, False
    return files, True


def _artifact_inventory(
    project_root: Path,
    *,
    limit: int = SHADOW_SCAN_POLICY["artifact_file_limit"],
) -> dict[str, Any]:
    candidates: list[dict[str, Any]] = []
    complete = True
    scanned = 0
    for relative in ("build", "dist", "artifacts"):
        files, root_complete = _walk_files(project_root / relative, limit=max(1, limit - scanned))
        complete = complete and root_complete
        scanned += len(files)
        for path in files:
            if path.suffix.lower() not in {".exe", ".pck", ".app", ".zip"}:
                continue
            candidates.append({
                "path": path.relative_to(project_root).as_posix(),
                "kind": path.suffix.lower().lstrip("."),
                "bytes": path.stat().st_size,
            })
        if scanned >= limit:
            complete = False
            break
    return {"scan_complete": complete, "scanned_files": scanned, "artifacts": candidates}


def _iter_scalars(value: Any, prefix: str = "") -> Iterable[tuple[str, Any]]:
    if isinstance(value, dict):
        for key, child in value.items():
            child_prefix = f"{prefix}.{key}" if prefix else str(key)
            yield from _iter_scalars(child, child_prefix)
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from _iter_scalars(child, f"{prefix}[{index}]")
    else:
        yield prefix, value


def _evidence_references(items: list[dict[str, Any]]) -> list[str]:
    refs: list[str] = []
    for item in items:
        for key in ("evidence", "evidence_paths"):
            value = item.get(key, [])
            if isinstance(value, str):
                refs.append(value)
            elif isinstance(value, list):
                refs.extend(str(entry) for entry in value if entry)
    return list(dict.fromkeys(refs))


def _select_evidence_references(refs: list[str], *, limit: int) -> tuple[list[str], bool]:
    ranked = sorted(
        enumerate(refs),
        key=lambda entry: (
            0 if any(token in entry[1].lower() for token in EVIDENCE_PRIORITY_TOKENS) else 1,
            -entry[0],
        ),
    )
    return [ref for _, ref in ranked[:limit]], len(refs) <= limit


def _evidence_footprint(
    project_root: Path,
    refs: list[str],
    *,
    reference_limit: int = SHADOW_SCAN_POLICY["evidence_reference_limit"],
    limit: int = SHADOW_SCAN_POLICY["evidence_file_limit"],
    per_reference_limit: int = SHADOW_SCAN_POLICY["evidence_files_per_reference"],
    json_parse_limit: int = SHADOW_SCAN_POLICY["json_parse_limit"],
) -> dict[str, Any]:
    total_bytes = 0
    file_count = 0
    selected_refs, reference_scan_complete = _select_evidence_references(refs, limit=reference_limit)
    complete = reference_scan_complete
    observations: list[dict[str, Any]] = []
    smoke_pass = False
    direct_input_proof = False
    seen_files: set[Path] = set()
    json_files_attempted = 0
    json_files_parsed = 0
    json_parse_failures = 0
    json_candidates_seen = 0
    json_parse_complete = True
    for ref in selected_refs:
        remaining = limit - file_count
        if remaining <= 0:
            complete = False
            break
        path = (project_root / ref).resolve()
        try:
            path.relative_to(project_root)
        except ValueError:
            observations.append({"path": ref, "status": "outside_project"})
            continue
        files: list[Path]
        ref_complete = True
        if path.is_file():
            raw_files = [path]
        elif path.is_dir():
            raw_files, ref_complete = _walk_files(
                path,
                limit=max(1, min(remaining, per_reference_limit)),
            )
        else:
            observations.append({"path": ref, "status": "missing"})
            continue
        files = []
        deduplicated_files = 0
        for file in raw_files:
            resolved = file.resolve()
            if resolved in seen_files:
                deduplicated_files += 1
                continue
            seen_files.add(resolved)
            files.append(file)
        complete = complete and ref_complete
        sizes = {file: file.stat().st_size for file in files}
        ref_bytes = sum(sizes.values())
        total_bytes += ref_bytes
        file_count += len(files)
        observations.append({
            "path": ref,
            "status": "observed",
            "bytes": ref_bytes,
            "files": len(files),
            "deduplicated_files": deduplicated_files,
            "scan_complete": ref_complete,
        })
        parse_candidates = sorted(
            files,
            key=lambda file: (
                0 if any(token in file.name.lower() for token in EVIDENCE_PRIORITY_TOKENS) else 1,
                file.as_posix(),
            ),
        )
        for file in parse_candidates:
            if file.suffix.lower() != ".json" or sizes[file] > SHADOW_SCAN_POLICY["json_max_bytes"]:
                continue
            json_candidates_seen += 1
            if json_files_attempted >= json_parse_limit:
                json_parse_complete = False
                continue
            json_files_attempted += 1
            try:
                payload = json.loads(file.read_text(encoding="utf-8"))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                json_parse_failures += 1
                continue
            json_files_parsed += 1
            scalars = dict(_iter_scalars(payload))
            smoke_pass = smoke_pass or any(
                (key.endswith("fresh_executable_smoke") and value is True)
                or (key.endswith("smoke_status") and str(value).upper() == "PASS")
                for key, value in scalars.items()
            )
            direct_input_proof = direct_input_proof or any(
                ("direct_input" in key or "physical_input" in key) and value is True
                for key, value in scalars.items()
            )
        if file_count >= limit:
            complete = False
            break
    return {
        "referenced_paths": len(refs),
        "references_considered": len(selected_refs),
        "reference_scan_complete": reference_scan_complete,
        "references": observations,
        "observed_bytes": total_bytes,
        "observed_files": file_count,
        "deduplicated_unique_files": len(seen_files),
        "json_files_attempted": json_files_attempted,
        "json_files_parsed": json_files_parsed,
        "json_parse_failures": json_parse_failures,
        "json_candidates_seen": json_candidates_seen,
        "json_parse_complete": json_parse_complete,
        "scan_complete": complete and json_parse_complete,
        "fresh_executable_smoke_observed": smoke_pass,
        "direct_input_proof_observed": direct_input_proof,
    }


def build_shadow_report(project_root: Path, state_path: Path | None = None) -> dict[str, Any]:
    project_root = project_root.resolve()
    state_path = (state_path or project_root / "project-state" / "game-production-state.json").resolve()
    state_path.relative_to(project_root)
    before = _sha256(state_path)
    state = json.loads(state_path.read_text(encoding="utf-8"))
    items = list(state.get("work_items") or [])
    project_id = state.get("project_id") or (state.get("project") or {}).get("project_id") or project_root.name
    statuses = Counter(str(item.get("status", "unknown")) for item in items)
    outcomes = Counter(_classify(item) for item in items)
    active = [item for item in items if item.get("status") in {"in_progress", "active", "claimed", "running"}]
    active_outcomes = Counter(_classify(item) for item in active)
    families = Counter(_family(_item_id(item)) for item in items if item.get("status") == "accepted")
    repeated = [
        {"family": family, "accepted_count": count}
        for family, count in families.most_common()
        if count > 1
    ][:20]
    relevant_items = active + [item for item in items[-30:] if item.get("status") == "accepted"]
    refs = _evidence_references(relevant_items)
    artifacts = _artifact_inventory(project_root)
    evidence = _evidence_footprint(project_root, refs)
    maturity = "NO_RUNNABLE_ARTIFACT"
    if artifacts["artifacts"]:
        maturity = "MACHINE_RUNNABLE"
    if artifacts["artifacts"] and evidence["fresh_executable_smoke_observed"]:
        maturity = "DEVELOPER_PLAYABLE"
    if maturity == "DEVELOPER_PLAYABLE" and evidence["direct_input_proof_observed"]:
        maturity = "OWNER_ONE_CLICK_PLAYABLE"

    signals: list[dict[str, Any]] = []
    if active and not active_outcomes.get("player_visible"):
        signals.append({
            "code": "ACTIVE_WAVE_NO_PLAYER_DELTA",
            "severity": "review",
            "reason": "The active legacy wave is classified as enabling/risk/maintenance only.",
            "recommendation": "Name the accepted player-visible integration checkpoint before projecting a run queue.",
        })
    if repeated:
        signals.append({
            "code": "REPEATED_ACCEPTED_FAMILIES",
            "severity": "review",
            "reason": "Accepted work contains repeated lineage families; counts are observations, not universal gates.",
            "families": repeated,
            "recommendation": "Require changed hypothesis, new evidence and product delta on any successor wave.",
        })
    if refs and evidence["observed_bytes"] and not any("EvidenceBudget" in item or "evidence_budget" in item for item in relevant_items):
        signals.append({
            "code": "UNBUDGETED_EVIDENCE_FOOTPRINT",
            "severity": "review",
            "reason": "Referenced evidence has a measurable footprint but the legacy state carries no explicit EvidenceBudget.",
            "observed_bytes": evidence["observed_bytes"],
            "recommendation": "Return a signal-mode evidence budget and retention/dedup policy to plan authority.",
        })
    if not evidence["reference_scan_complete"]:
        signals.append({
            "code": "EVIDENCE_REFERENCE_LIMIT_REACHED",
            "severity": "review",
            "reason": (
                f"The legacy state exposes {evidence['referenced_paths']} evidence references; "
                f"the bounded shadow scan considered {evidence['references_considered']}."
            ),
            "recommendation": "Compact legacy evidence references and register an explicit evidence budget before runtime adoption.",
        })
    if not evidence["json_parse_complete"]:
        signals.append({
            "code": "EVIDENCE_JSON_PARSE_LIMIT_REACHED",
            "severity": "review",
            "reason": (
                f"The bounded shadow scan attempted {evidence['json_files_attempted']} of "
                f"{evidence['json_candidates_seen']} eligible JSON evidence files and parsed "
                f"{evidence['json_files_parsed']}."
            ),
            "recommendation": "Name a smaller current proof bundle before using shadow evidence for operational adoption.",
        })
    if "artifact_maturity" not in state:
        signals.append({
            "code": "MATURITY_AUTHORITY_MISSING",
            "severity": "replan",
            "reason": f"The legacy state has no plan-owned maturity ladder; shadow observation is {maturity} only.",
            "recommendation": "Have plan-game-production declare current and target maturity before operational adoption.",
        })

    after = _sha256(state_path)
    return {
        "schema_version": "1.0.0",
        "authority": "read_only_shadow_observation",
        "project_root": str(project_root),
        "project_id": project_id,
        "state_path": state_path.relative_to(project_root).as_posix(),
        "state_sha256_before": before,
        "state_sha256_after": after,
        "state_unchanged": before == after,
        "state_authority_mutated": False,
        "stage": state.get("current_stage"),
        "gate_status": state.get("gate_status"),
        "status_counts": dict(sorted(statuses.items())),
        "heuristic_outcome_counts": dict(sorted(outcomes.items())),
        "classification_authority": "shadow_heuristic_only",
        "scan_policy": dict(SHADOW_SCAN_POLICY),
        "active_items": [{"id": _item_id(item), "outcome_class": _classify(item), "status": item.get("status")} for item in active],
        "artifact_maturity_observation": {"authority": "candidate_observation_only", "candidate": maturity, "promotion_allowed": False},
        "artifact_inventory": artifacts,
        "evidence_footprint": evidence,
        "signals": signals,
        "adoption_ready": not any(signal["severity"] == "replan" for signal in signals),
    }


def shadow_summary(report: dict[str, Any]) -> dict[str, Any]:
    evidence = report["evidence_footprint"]
    artifacts = report["artifact_inventory"]
    return {
        "schema_version": report["schema_version"],
        "authority": report["authority"],
        "project_root": report["project_root"],
        "project_id": report["project_id"],
        "state_path": report["state_path"],
        "state_sha256_before": report["state_sha256_before"],
        "state_sha256_after": report["state_sha256_after"],
        "state_unchanged": report["state_unchanged"],
        "state_authority_mutated": report["state_authority_mutated"],
        "stage": report["stage"],
        "gate_status": report["gate_status"],
        "status_counts": report["status_counts"],
        "heuristic_outcome_counts": report["heuristic_outcome_counts"],
        "classification_authority": report["classification_authority"],
        "artifact_maturity_observation": report["artifact_maturity_observation"],
        "artifact_inventory": {
            "scan_complete": artifacts["scan_complete"],
            "scanned_files": artifacts["scanned_files"],
            "artifact_count": len(artifacts["artifacts"]),
        },
        "evidence_footprint": {
            "referenced_paths": evidence["referenced_paths"],
            "references_considered": evidence["references_considered"],
            "reference_scan_complete": evidence["reference_scan_complete"],
            "observed_bytes": evidence["observed_bytes"],
            "observed_files": evidence["observed_files"],
            "json_files_attempted": evidence["json_files_attempted"],
            "json_files_parsed": evidence["json_files_parsed"],
            "json_parse_failures": evidence["json_parse_failures"],
            "json_candidates_seen": evidence["json_candidates_seen"],
            "json_parse_complete": evidence["json_parse_complete"],
            "scan_complete": evidence["scan_complete"],
            "fresh_executable_smoke_observed": evidence["fresh_executable_smoke_observed"],
            "direct_input_proof_observed": evidence["direct_input_proof_observed"],
        },
        "scan_policy": report["scan_policy"],
        "signal_codes": [signal["code"] for signal in report["signals"]],
        "adoption_ready": report["adoption_ready"],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", type=Path, required=True)
    parser.add_argument("--state", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--summary", action="store_true", help="Print a compact evidence-economy summary; --output still receives the full report")
    args = parser.parse_args()
    report = build_shadow_report(args.project_root, args.state)
    rendered = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        output = args.output.resolve()
        project_root = args.project_root.resolve()
        try:
            output.relative_to(project_root)
        except ValueError:
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(rendered, encoding="utf-8")
        else:
            raise SystemExit("Shadow reports must be written outside the project root")
    stdout_value = shadow_summary(report) if args.summary else report
    print(json.dumps(stdout_value, ensure_ascii=False, indent=2))
    return 0 if report["state_unchanged"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
