#!/usr/bin/env python3
"""Evidence registration, verification and reporting."""
from __future__ import annotations

from collections import Counter, defaultdict
from pathlib import Path
from typing import Any
import json
import math

from agp_core import AGPError, RuntimeStore, atomic_write_json, git_info, load_json, safe_relpath, sha256_file, utc_now


# These are observations, not gate thresholds.  They deliberately live in the
# evidence boundary so old runtimes can report the new economics without
# changing queue or acceptance authority.
RETENTION_CLASSES = {"hot", "cold", "archive", "ephemeral"}
OUTCOME_CLASSES = {"player_visible", "enabling", "risk_reduction", "maintenance", "unknown"}
ARTIFACT_MATURITY_ORDER = (
    "NO_RUNNABLE_ARTIFACT",
    "MACHINE_RUNNABLE",
    "DEVELOPER_PLAYABLE",
    "OWNER_ONE_CLICK_PLAYABLE",
    "EXTERNAL_PLAYTEST_READY",
    "VERTICAL_SLICE_CANDIDATE",
    "RELEASE_CANDIDATE",
)

# A log/cache/bytecode file can be useful while debugging, but it is not a
# minimal proof bundle.  Keep this guard intentionally narrow so legitimate
# game captures and build outputs remain usable.
_FORBIDDEN_EVIDENCE_PARTS = {
    ".cache", "cache", "caches", "__pycache__", "logs", "log", "tmp", "temp",
    "node_modules", ".git",
}
_FORBIDDEN_EVIDENCE_SUFFIXES = {".log", ".pyc", ".pyo", ".tmp", ".cache", ".dmp", ".swp"}


def _number(value: Any, *, integer: bool = False, minimum: float = 0.0) -> int | float | None:
    """Return a finite non-negative number, or ``None`` for legacy/malformed data."""
    if isinstance(value, bool):
        return None
    try:
        converted = int(value) if integer else float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(float(converted)) or converted < minimum:
        return None
    return converted


def _normalise_outcome_class(value: Any, *, claim_scope: str = "", evidence_type: str = "") -> str:
    candidate = str(value or "").strip().lower()
    if candidate in OUTCOME_CLASSES:
        return candidate
    # An experiential candidate is the only legacy signal strong enough to
    # infer a player-facing observation.  Everything else remains explicit as
    # enabling work, so an old record cannot silently claim product progress.
    if claim_scope == "experiential_candidate" and evidence_type.lower() in {
        "play-path", "play_path", "playable", "player-visible", "player_visible",
    }:
        return "player_visible"
    return "enabling"


def _normalise_product_delta(
    value: Any,
    *,
    outcome_class: str,
    product_delta_id: str = "",
    risk_reduction: Any = None,
    artifact_maturity_observation: str = "",
) -> dict[str, Any]:
    """Keep product/risk linkage structured while accepting legacy strings."""
    if isinstance(value, dict):
        delta = dict(value)
    elif value:
        delta = {"description": str(value)}
    else:
        delta = {}
    delta.setdefault("outcome_class", outcome_class)
    if product_delta_id and not delta.get("playable_delta_id"):
        delta["playable_delta_id"] = product_delta_id
    if risk_reduction is not None and not delta.get("risk_reduction"):
        delta["risk_reduction"] = risk_reduction
    if artifact_maturity_observation and not delta.get("artifact_maturity_observation"):
        delta["artifact_maturity_observation"] = artifact_maturity_observation
    delta["outcome_class"] = _normalise_outcome_class(delta.get("outcome_class"), evidence_type="")
    if delta.get("artifact_maturity_observation"):
        delta["artifact_maturity_observation"] = str(delta["artifact_maturity_observation"])
    return delta


def _normalise_recipe(value: Any, *, scene_or_fixture: str, state_predicate: str, seed: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        recipe = dict(value)
    elif isinstance(value, list):
        recipe = {"steps": list(value)}
    elif value:
        recipe = {"command": str(value)}
    else:
        recipe = {}
    # These fields make an old call reproducible enough to inspect without
    # inventing a launch command that the runner never observed.
    recipe.setdefault("scene_or_fixture", scene_or_fixture)
    recipe.setdefault("state_predicate", state_predicate)
    if seed is not None:
        recipe.setdefault("seed", seed)
    return recipe


def _artifact_guard(artifact: Path, project_root: Path | None = None) -> None:
    inspected = artifact
    if project_root is not None:
        try:
            inspected = artifact.resolve().relative_to(project_root.resolve())
        except ValueError:
            inspected = artifact
    parts = {part.lower() for part in inspected.parts}
    if parts & _FORBIDDEN_EVIDENCE_PARTS:
        raise AGPError(
            "Evidence artifact is inside a cache/log/temporary path; store a minimal proof bundle instead: "
            f"{artifact}"
        )
    if artifact.suffix.lower() in _FORBIDDEN_EVIDENCE_SUFFIXES:
        raise AGPError(
            "Cache/log/bytecode artifacts cannot be registered as minimal evidence: "
            f"{artifact}"
        )


def _next_id(items: list[dict[str, Any]]) -> str:
    numeric = []
    for item in items:
        value = str(item.get("evidence_id", ""))
        if value.startswith("EVD-") and value[4:].isdigit():
            numeric.append(int(value[4:]))
    return f"EVD-{(max(numeric, default=0) + 1):06d}"


def register_evidence(
    store: RuntimeStore,
    *,
    claim: str,
    evidence_type: str,
    artifact: Path,
    actor: str,
    task_id: str | None = None,
    platform: str = "unknown",
    hardware: str = "",
    os_name: str = "",
    engine: str = "",
    engine_version: str = "",
    tool: str = "manual",
    tool_version: str = "",
    seed: int | str | None = None,
    scene_or_fixture: str = "",
    camera: str = "",
    state_predicate: str = "",
    state_reached: bool = True,
    claim_scope: str = "agent_observable",
    metrics: dict[str, Any] | None = None,
    valid: bool | None = None,
    expected_bytes: int | float | None = None,
    duration_seconds: int | float | None = None,
    attempts: int | None = None,
    retention_class: str = "hot",
    dedup_key: str = "",
    raw_evidence_policy: str = "minimal-proof",
    reproduction_recipe: dict[str, Any] | list[Any] | str | None = None,
    product_delta: dict[str, Any] | str | None = None,
    product_delta_id: str = "",
    outcome_class: str | None = None,
    risk_reduction: Any = None,
    artifact_maturity_observation: str = "",
) -> dict[str, Any]:
    artifact = artifact.resolve()
    try:
        artifact.relative_to(store.project_root)
    except ValueError as exc:
        raise AGPError(f"Evidence artifact escapes the project root: {artifact}") from exc
    if not artifact.exists() or not artifact.is_file():
        raise AGPError(f"Evidence artifact does not exist or is not a file: {artifact}")
    _artifact_guard(artifact, store.project_root)
    if claim_scope not in {"agent_observable", "experiential_candidate"}:
        raise AGPError("claim_scope must be agent_observable or experiential_candidate")
    if retention_class not in RETENTION_CLASSES:
        raise AGPError(f"retention_class must be one of {sorted(RETENTION_CLASSES)}")
    if not str(raw_evidence_policy or "").strip():
        raise AGPError("raw_evidence_policy must be a non-empty policy identifier")
    supplied_metrics = dict(metrics or {})
    observed_bytes = artifact.stat().st_size
    expected_bytes_value = _number(
        expected_bytes if expected_bytes is not None else supplied_metrics.get("expected_bytes"),
        integer=True,
    )
    duration_value = _number(
        duration_seconds if duration_seconds is not None else supplied_metrics.get("duration_seconds"),
    )
    attempts_value = _number(
        attempts if attempts is not None else supplied_metrics.get("attempts", 1),
        integer=True,
        minimum=1,
    ) or 1
    retention_value = str(supplied_metrics.get("retention_class", retention_class) or retention_class)
    if retention_value not in RETENTION_CLASSES:
        raise AGPError(f"retention_class must be one of {sorted(RETENTION_CLASSES)}")
    policy_value = str(supplied_metrics.get("raw_evidence_policy", raw_evidence_policy) or raw_evidence_policy)
    outcome_value = _normalise_outcome_class(
        outcome_class if outcome_class is not None else supplied_metrics.get("outcome_class"),
        claim_scope=claim_scope,
        evidence_type=evidence_type,
    )
    maturity_value = str(
        artifact_maturity_observation
        or supplied_metrics.get("artifact_maturity_observation", "")
        or ""
    )
    product_delta_value = _normalise_product_delta(
        product_delta if product_delta is not None else supplied_metrics.get("product_delta"),
        outcome_class=outcome_value,
        product_delta_id=product_delta_id or str(supplied_metrics.get("product_delta_id", "") or ""),
        risk_reduction=risk_reduction if risk_reduction is not None else supplied_metrics.get("risk_reduction"),
        artifact_maturity_observation=maturity_value,
    )
    manifest = store.read("evidence-manifest.json")
    evidence_id = _next_id(manifest.get("evidence", []))
    build = git_info(store.project_root)
    artifact_hash = sha256_file(artifact)
    recipe_value = _normalise_recipe(
        reproduction_recipe if reproduction_recipe is not None else supplied_metrics.get("reproduction_recipe"),
        scene_or_fixture=scene_or_fixture,
        state_predicate=state_predicate,
        seed=seed,
    )
    record = {
        "evidence_id": evidence_id,
        "claim": claim,
        "evidence_type": evidence_type,
        "task_id": task_id,
        "build": {
            "git_sha": build.get("git_sha", "") or "unversioned",
            "branch": build.get("branch", ""),
            "artifact_id": "",
            "dirty": bool(build.get("dirty", False)),
        },
        "environment": {
            "platform": platform,
            "hardware": hardware,
            "os": os_name,
            "engine": engine,
            "engine_version": engine_version,
            "tool": tool,
            "tool_version": tool_version,
            "configuration": {},
        },
        "seed": seed,
        "scene_or_fixture": scene_or_fixture,
        "camera": camera,
        "state_predicate": state_predicate,
        "state_reached": bool(state_reached),
        "artifact_path": safe_relpath(artifact, store.project_root),
        "artifact_sha256": artifact_hash,
        "metrics": supplied_metrics,
        "valid": bool(state_reached) if valid is None else bool(valid),
        "invalid_reason": "" if (bool(state_reached) if valid is None else bool(valid)) else "Marked invalid at registration.",
        "claim_scope": claim_scope,
        "captured_at": utc_now(),
        "captured_by": actor,
        # Evidence economics are observations, never acceptance thresholds.
        "expected_bytes": expected_bytes_value,
        "observed_bytes": observed_bytes,
        "duration_seconds": duration_value,
        "attempts": attempts_value,
        "retention_class": retention_value,
        "dedup_key": str(dedup_key or supplied_metrics.get("dedup_key") or f"sha256:{artifact_hash}"),
        "raw_evidence_policy": policy_value,
        "reproduction_recipe": recipe_value,
        "product_delta": product_delta_value,
        "risk_reduction": risk_reduction if risk_reduction is not None else supplied_metrics.get("risk_reduction"),
        "artifact_maturity_observation": maturity_value,
    }
    manifest.setdefault("evidence", []).append(record)
    manifest["updated_at"] = utc_now()
    store.write("evidence-manifest.json", manifest)
    store.record_event("evidence.registered", actor, entity_type="evidence", entity_id=evidence_id,
                       after={"type": evidence_type, "valid": record["valid"], "artifact": record["artifact_path"]})
    return record


def verify_evidence(store: RuntimeStore, evidence_id: str, actor: str) -> dict[str, Any]:
    manifest = store.read("evidence-manifest.json")
    record = next((item for item in manifest.get("evidence", []) if item.get("evidence_id") == evidence_id), None)
    if record is None:
        raise AGPError(f"Unknown evidence ID: {evidence_id}")
    artifact = Path(record.get("artifact_path", ""))
    if not artifact.is_absolute():
        artifact = store.project_root / artifact
    reasons: list[str] = []
    if not artifact.exists() or not artifact.is_file():
        reasons.append("artifact_missing")
    else:
        actual_hash = sha256_file(artifact)
        if actual_hash != record.get("artifact_sha256"):
            reasons.append("hash_mismatch")
        try:
            _artifact_guard(artifact, store.project_root)
        except AGPError:
            reasons.append("forbidden_minimal_proof_path")
        # Backfill observations for manifests written by v2.0 runtimes.  This
        # is deliberately derived from the file and does not alter product or
        # gate state.
        record.setdefault("observed_bytes", artifact.stat().st_size)
        record.setdefault("expected_bytes", None)
        record.setdefault("duration_seconds", None)
        record.setdefault("attempts", 1)
        record.setdefault("retention_class", "hot")
        record.setdefault("dedup_key", f"sha256:{actual_hash}")
        record.setdefault("raw_evidence_policy", "legacy-unspecified")
        record.setdefault(
            "reproduction_recipe",
            _normalise_recipe(
                None,
                scene_or_fixture=str(record.get("scene_or_fixture", "")),
                state_predicate=str(record.get("state_predicate", "")),
                seed=record.get("seed"),
            ),
        )
        outcome = _normalise_outcome_class(
            (record.get("product_delta") or {}).get("outcome_class")
            if isinstance(record.get("product_delta"), dict)
            else "",
            claim_scope=str(record.get("claim_scope", "")),
            evidence_type=str(record.get("evidence_type", "")),
        )
        record.setdefault("product_delta", {"outcome_class": outcome})
        record.setdefault("risk_reduction", None)
        record.setdefault("artifact_maturity_observation", "")
    if not record.get("state_reached", False):
        reasons.append("target_state_not_reached")
    if not record.get("build", {}).get("git_sha"):
        reasons.append("build_identity_missing")
    before = bool(record.get("valid"))
    record["valid"] = not reasons
    record["invalid_reason"] = ", ".join(reasons)
    record.setdefault("metrics", {})["last_verified_at"] = utc_now()
    record["metrics"]["last_verified_by"] = actor
    manifest["updated_at"] = utc_now()
    store.write("evidence-manifest.json", manifest)
    store.record_event("evidence.verified", actor, entity_type="evidence", entity_id=evidence_id,
                       before={"valid": before}, after={"valid": record["valid"], "reasons": reasons})
    return record


def verify_all_evidence(store: RuntimeStore, actor: str) -> dict[str, Any]:
    manifest = store.read("evidence-manifest.json")
    results = []
    # Use the public operation so every mutation is auditable.
    for item in list(manifest.get("evidence", [])):
        results.append(verify_evidence(store, item["evidence_id"], actor))
    return evidence_report(store, include_items=True)


def _record_economics(item: dict[str, Any]) -> dict[str, Any]:
    """Read economics from a new or legacy record without mutating it."""
    metrics = item.get("metrics") if isinstance(item.get("metrics"), dict) else {}
    observed = _number(item.get("observed_bytes", metrics.get("observed_bytes")), integer=True)
    expected = _number(item.get("expected_bytes", metrics.get("expected_bytes")), integer=True)
    duration = _number(item.get("duration_seconds", metrics.get("duration_seconds")))
    attempts = _number(item.get("attempts", metrics.get("attempts", 1)), integer=True, minimum=1) or 1
    retention = str(item.get("retention_class", metrics.get("retention_class", "hot")) or "hot")
    if retention not in RETENTION_CLASSES:
        retention = "hot"
    dedup_key = str(item.get("dedup_key", metrics.get("dedup_key", "")) or "")
    if not dedup_key and item.get("artifact_sha256"):
        dedup_key = f"sha256:{item['artifact_sha256']}"
    product_delta = item.get("product_delta")
    if not isinstance(product_delta, dict):
        product_delta = {}
    outcome = _normalise_outcome_class(
        product_delta.get("outcome_class", item.get("outcome_class", metrics.get("outcome_class"))),
        claim_scope=str(item.get("claim_scope", "")),
        evidence_type=str(item.get("evidence_type", "")),
    )
    maturity = str(
        item.get("artifact_maturity_observation")
        or product_delta.get("artifact_maturity_observation", "")
        or metrics.get("artifact_maturity_observation", "")
        or ""
    )
    return {
        "expected_bytes": expected,
        "observed_bytes": observed,
        "duration_seconds": duration,
        "attempts": attempts,
        "retention_class": retention,
        "dedup_key": dedup_key,
        "raw_evidence_policy": str(item.get("raw_evidence_policy", metrics.get("raw_evidence_policy", "legacy-unspecified")) or "legacy-unspecified"),
        "outcome_class": outcome,
        "product_delta_id": str(product_delta.get("playable_delta_id", item.get("product_delta_id", "")) or ""),
        "risk_reduction": item.get("risk_reduction", product_delta.get("risk_reduction")),
        "artifact_maturity_observation": maturity,
    }


def _economics_report(items: list[dict[str, Any]]) -> dict[str, Any]:
    expected_values: list[float] = []
    observed_values: list[float] = []
    durations: list[float] = []
    attempts_total = 0
    by_retention: dict[str, dict[str, Any]] = defaultdict(lambda: {"count": 0, "observed_bytes": 0, "duration_seconds": 0.0, "attempts": 0})
    by_outcome: dict[str, dict[str, Any]] = defaultdict(lambda: {
        "count": 0, "valid": 0, "observed_bytes": 0, "duration_seconds": 0.0, "attempts": 0,
        "player_progress_count": 0,
    })
    dedup_sizes: dict[str, int] = {}
    for item in items:
        economics = _record_economics(item)
        if economics["expected_bytes"] is not None:
            expected_values.append(float(economics["expected_bytes"]))
        if economics["observed_bytes"] is not None:
            observed = int(economics["observed_bytes"])
            observed_values.append(float(observed))
            key = economics["dedup_key"]
            if key:
                # Keep the largest observation for a repeated key, avoiding
                # double-counting the same raw proof in the dashboard.
                dedup_sizes[key] = max(dedup_sizes.get(key, 0), observed)
        if economics["duration_seconds"] is not None:
            durations.append(float(economics["duration_seconds"]))
        attempts_total += int(economics["attempts"])
        retention = economics["retention_class"]
        retention_row = by_retention[retention]
        retention_row["count"] += 1
        retention_row["observed_bytes"] += int(economics["observed_bytes"] or 0)
        retention_row["duration_seconds"] += float(economics["duration_seconds"] or 0)
        retention_row["attempts"] += int(economics["attempts"])
        outcome = economics["outcome_class"]
        outcome_row = by_outcome[outcome]
        outcome_row["count"] += 1
        outcome_row["valid"] += int(item.get("valid") is True)
        outcome_row["observed_bytes"] += int(economics["observed_bytes"] or 0)
        outcome_row["duration_seconds"] += float(economics["duration_seconds"] or 0)
        outcome_row["attempts"] += int(economics["attempts"])
        outcome_row["player_progress_count"] += int(outcome == "player_visible")
    total = len(items)
    player_visible = sum(row["count"] for key, row in by_outcome.items() if key == "player_visible")
    no_player_progress = total - player_visible
    return {
        "expected_bytes": int(sum(expected_values)) if expected_values else None,
        "expected_bytes_known_count": len(expected_values),
        "observed_bytes": int(sum(observed_values)) if observed_values else 0,
        "deduplicated_observed_bytes": sum(dedup_sizes.values()),
        "dedup_savings_bytes": int(sum(observed_values) - sum(dedup_sizes.values())) if observed_values else 0,
        "duration_seconds": sum(durations) if durations else 0.0,
        "duration_known_count": len(durations),
        "attempts": attempts_total,
        "by_retention_class": dict(sorted(by_retention.items())),
        "by_outcome_class": dict(sorted(by_outcome.items())),
        "outcome_classes": {
            key: by_outcome.get(key, {"count": 0, "valid": 0, "observed_bytes": 0, "duration_seconds": 0.0, "attempts": 0, "player_progress_count": 0})
            for key in ("player_visible", "enabling", "risk_reduction", "maintenance", "unknown")
        },
        "player_visible_count": player_visible,
        "no_player_progress_count": no_player_progress,
        # This is descriptive only.  It is intentionally not a gate or a
        # universal threshold: a maintenance-heavy wave can be correct.
        "no_player_progress_ratio": (no_player_progress / total) if total else None,
    }


def _maturity_report(items: list[dict[str, Any]]) -> dict[str, Any]:
    counts = Counter()
    observations = []
    for item in items:
        economics = _record_economics(item)
        maturity = economics["artifact_maturity_observation"]
        if not maturity:
            continue
        counts[maturity] += 1
        observations.append({
            "evidence_id": item.get("evidence_id", ""),
            "task_id": item.get("task_id"),
            "observation": maturity,
            "valid": item.get("valid") is True,
            "captured_at": item.get("captured_at", ""),
        })
    ranked = [value for value in ARTIFACT_MATURITY_ORDER if value in counts]
    unknown = sorted(set(counts) - set(ARTIFACT_MATURITY_ORDER))
    return {
        "observations": dict(sorted(counts.items())),
        "latest_observations": sorted(observations, key=lambda row: row.get("captured_at", ""), reverse=True)[:20],
        "highest_observed": ranked[-1] if ranked else (unknown[-1] if unknown else None),
        "is_observation_only": True,
    }


def evidence_report(store: RuntimeStore, include_items: bool = False) -> dict[str, Any]:
    manifest = store.read("evidence-manifest.json", {"evidence": []})
    items = manifest.get("evidence", [])
    by_type = Counter(item.get("evidence_type", "unknown") for item in items)
    valid_by_type = Counter(item.get("evidence_type", "unknown") for item in items if item.get("valid") is True)
    invalid_reasons = Counter(item.get("invalid_reason", "") or "unspecified" for item in items if item.get("valid") is not True)
    claims = defaultdict(list)
    for item in items:
        claims[item.get("claim", "")].append(item.get("evidence_id"))
    economics = _economics_report(items)
    report = {
        "generated_at": utc_now(),
        "total": len(items),
        "valid": sum(1 for item in items if item.get("valid") is True),
        "invalid": sum(1 for item in items if item.get("valid") is not True),
        "by_type": dict(sorted(by_type.items())),
        "valid_by_type": dict(sorted(valid_by_type.items())),
        "invalid_reasons": dict(sorted(invalid_reasons.items())),
        "claims": {claim: ids for claim, ids in sorted(claims.items()) if claim},
        "economics": economics,
        "outcomes": economics["outcome_classes"],
        "product_progress": {
            "player_visible": economics["player_visible_count"],
            "enabling": economics["outcome_classes"]["enabling"]["count"],
            "risk_reduction": economics["outcome_classes"]["risk_reduction"]["count"],
            "maintenance": economics["outcome_classes"]["maintenance"]["count"],
            "unknown": economics["outcome_classes"]["unknown"]["count"],
            "no_player_progress_ratio": economics["no_player_progress_ratio"],
        },
        "artifact_maturity": _maturity_report(items),
    }
    if include_items:
        report["items"] = items
    return report


def write_evidence_report(store: RuntimeStore) -> tuple[Path, Path, dict[str, Any]]:
    report = evidence_report(store, include_items=False)
    json_path = store.runtime_dir / "reports" / "evidence-report.json"
    md_path = store.runtime_dir / "reports" / "evidence-report.md"
    atomic_write_json(json_path, report)
    lines = [
        "# Evidence Report", "",
        f"- Generated: {report['generated_at']}",
        f"- Total: {report['total']}",
        f"- Valid: {report['valid']}",
        f"- Invalid: {report['invalid']}", "",
        "## Valid evidence by type", "",
        "| Type | Valid | Total |", "|---|---:|---:|",
    ]
    for kind in sorted(set(report["by_type"]) | set(report["valid_by_type"])):
        lines.append(f"| {kind} | {report['valid_by_type'].get(kind, 0)} | {report['by_type'].get(kind, 0)} |")
    economics = report["economics"]
    lines += [
        "", "## Evidence economy", "",
        f"- Expected bytes (known records): {economics['expected_bytes'] if economics['expected_bytes'] is not None else 'unknown'}",
        f"- Observed bytes: {economics['observed_bytes']}",
        f"- Deduplicated observed bytes: {economics['deduplicated_observed_bytes']}",
        f"- Duration (known records): {economics['duration_seconds']} seconds",
        f"- Attempts: {economics['attempts']}",
        f"- No-player-progress ratio (descriptive): {economics['no_player_progress_ratio'] if economics['no_player_progress_ratio'] is not None else 'unknown'}",
        "", "### Outcomes", "",
        "| Outcome class | Count | Valid | Observed bytes | Duration seconds | Attempts |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for outcome, values in economics["outcome_classes"].items():
        lines.append(
            f"| {outcome} | {values['count']} | {values['valid']} | {values['observed_bytes']} | "
            f"{values['duration_seconds']} | {values['attempts']} |"
        )
    maturity = report["artifact_maturity"]
    lines += [
        "", "### Artifact maturity observations", "",
        f"- Highest observed (not accepted): `{maturity['highest_observed'] or 'none'}`",
        f"- Observations: `{maturity['observations']}`",
    ]
    if report["invalid_reasons"]:
        lines += ["", "## Invalid reasons", ""]
        for reason, count in report["invalid_reasons"].items():
            lines.append(f"- {reason}: {count}")
    md_path.parent.mkdir(parents=True, exist_ok=True)
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return json_path, md_path, report
