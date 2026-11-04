#!/usr/bin/env python3
"""Validate a develop-game v3 execution receipt without third-party packages."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path, PurePosixPath
from typing import Any

ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
DIGEST_RE = re.compile(r"^sha256:[a-f0-9]{64}$")
TIME_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$")
MODES = {"implement", "repair", "experiment", "asset", "verify"}
OUTCOME_CLASSES = {"player_visible", "enabling", "risk_reduction", "maintenance"}
RESULTS = {"candidate", "failed", "blocked"}
CHECK_STATES = {"pass", "fail", "blocked", "not_run"}
CHECK_KINDS = {"structural", "logic", "integration", "visual", "performance", "save", "build", "device", "provenance", "other"}
MATURITY_ORDER = {
    "NO_RUNNABLE_ARTIFACT": 0,
    "MACHINE_RUNNABLE": 1,
    "DEVELOPER_PLAYABLE": 2,
    "OWNER_ONE_CLICK_PLAYABLE": 3,
    "EXTERNAL_PLAYTEST_READY": 4,
    "VERTICAL_SLICE_CANDIDATE": 5,
    "RELEASE_CANDIDATE": 6,
}
RETENTION_CLASSES = {"hot", "cold", "archive", "ephemeral"}
TOP_KEYS = {
    "schema_version", "receipt_id", "project_id", "state_work_item_id",
    "execution_package_id", "mode", "source_revision", "dispatch_context", "write_boundary",
    "reproduction_context", "changed_paths", "capability_bindings", "outcome_class",
    "playable_delta_id", "product_outcome", "artifact_maturity_observation",
    "player_visible_proof", "style_preflight", "authority_scope", "evidence_economy",
    "checks", "playable_evidence", "artifacts", "limitations", "result", "created_at",
}


def safe_path(value: Any, label: str, issues: list[str]) -> str | None:
    """Require a portable, project-relative POSIX path."""
    if not isinstance(value, str) or not value or len(value) > 500:
        issues.append(f"{label} must be a non-empty project-relative path")
        return None
    if "\\" in value or value.startswith(("/", "~")) or "://" in value:
        issues.append(f"{label} must be a portable project-relative POSIX path: {value!r}")
        return None
    parsed = PurePosixPath(value)
    if parsed.is_absolute() or any(part in {"", ".", ".."} for part in parsed.parts):
        issues.append(f"{label} contains an unsafe path segment: {value!r}")
        return None
    return value


def require_id(value: Any, label: str, issues: list[str]) -> None:
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        issues.append(f"{label} must be a stable identifier")


def require_string(value: Any, label: str, issues: list[str], limit: int = 1000) -> None:
    if not isinstance(value, str) or not value or len(value) > limit:
        issues.append(f"{label} must be a non-empty string up to {limit} characters")


def nullable_string(value: Any, label: str, issues: list[str], limit: int = 1000) -> None:
    if value is not None and (not isinstance(value, str) or len(value) > limit):
        issues.append(f"{label} must be null or a string up to {limit} characters")


def unique(values: list[str], label: str, issues: list[str]) -> None:
    if len(values) != len(set(values)):
        issues.append(f"{label} contains duplicates")


def exact_keys(item: Any, expected: set[str], label: str, issues: list[str]) -> bool:
    if not isinstance(item, dict) or set(item) != expected:
        issues.append(f"{label} must contain exactly: {', '.join(sorted(expected))}")
        return False
    return True


def validate(receipt: Any) -> list[str]:
    issues: list[str] = []
    if not isinstance(receipt, dict):
        return ["receipt must be a JSON object"]

    missing = TOP_KEYS - set(receipt)
    extra = set(receipt) - TOP_KEYS
    if missing:
        issues.append("missing keys: " + ", ".join(sorted(missing)))
    if extra:
        issues.append("unknown keys: " + ", ".join(sorted(extra)))
    if receipt.get("schema_version") != 3:
        issues.append("schema_version must equal 3 (v2 receipts are not accepted)")

    for key in ("receipt_id", "project_id", "state_work_item_id", "execution_package_id"):
        require_id(receipt.get(key), key, issues)
    if receipt.get("mode") not in MODES:
        issues.append("mode is invalid")
    source_revision = receipt.get("source_revision")
    if not isinstance(source_revision, str) or not source_revision or len(source_revision) > 160:
        issues.append("source_revision must be non-empty and at most 160 characters")
    if receipt.get("result") not in RESULTS:
        issues.append("result is invalid")
    if not isinstance(receipt.get("created_at"), str) or not TIME_RE.fullmatch(receipt["created_at"]):
        issues.append("created_at must be UTC YYYY-MM-DDTHH:MM:SSZ")

    dispatch = receipt.get("dispatch_context")
    dispatch_keys = {"mode", "runtime_task_id", "lease_generation", "plan_handoff_id"}
    if not exact_keys(dispatch, dispatch_keys, "dispatch_context", issues):
        dispatch = None
    if isinstance(dispatch, dict):
        if dispatch.get("mode") == "direct":
            if any(dispatch.get(key) is not None for key in ("runtime_task_id", "lease_generation", "plan_handoff_id")):
                issues.append("direct dispatch_context must use null runtime identities")
        elif dispatch.get("mode") == "run-game-production":
            require_id(dispatch.get("runtime_task_id"), "dispatch_context.runtime_task_id", issues)
            require_id(dispatch.get("plan_handoff_id"), "dispatch_context.plan_handoff_id", issues)
            generation = dispatch.get("lease_generation")
            if isinstance(generation, bool) or not isinstance(generation, int) or generation < 1:
                issues.append("dispatch_context.lease_generation must be a positive integer")
        else:
            issues.append("dispatch_context.mode is invalid")

    context = receipt.get("reproduction_context")
    context_build_identity: str | None = None
    if not isinstance(context, dict):
        issues.append("reproduction_context must be an object")
    else:
        common = {"applicability", "environment", "build_identity", "engine", "engine_version", "tools"}
        applicability = context.get("applicability")
        expected = set(common)
        if applicability == "deterministic":
            expected.update({"seed", "scene_or_fixture", "camera", "state_predicate", "state_reached"})
        elif applicability == "not_applicable":
            expected.add("not_applicable_reason")
        else:
            issues.append("reproduction_context.applicability is invalid")
        if set(context) != expected:
            issues.append("reproduction_context has invalid keys for its applicability")
        for field, limit in (("environment", 300), ("build_identity", 200), ("engine", 120), ("engine_version", 120)):
            require_string(context.get(field), f"reproduction_context.{field}", issues, limit)
        context_build_identity = context.get("build_identity") if isinstance(context.get("build_identity"), str) else None
        tools = context.get("tools")
        if not isinstance(tools, list):
            issues.append("reproduction_context.tools must be an array")
        else:
            tool_names: list[str] = []
            for index, tool in enumerate(tools):
                if not exact_keys(tool, {"name", "version", "configuration_identity"}, f"reproduction_context.tools[{index}]", issues):
                    continue
                for field, limit in (("name", 120), ("version", 120), ("configuration_identity", 300)):
                    require_string(tool.get(field), f"reproduction_context.tools[{index}].{field}", issues, limit)
                tool_names.append(str(tool.get("name", "")))
            unique(tool_names, "reproduction_context.tools names", issues)
        if applicability == "deterministic":
            seed = context.get("seed")
            if isinstance(seed, bool) or not isinstance(seed, (int, str)) or (isinstance(seed, str) and not seed):
                issues.append("reproduction_context.seed must be a fixed integer or non-empty identity")
            for field, limit in (("scene_or_fixture", 500), ("camera", 300), ("state_predicate", 500)):
                require_string(context.get(field), f"reproduction_context.{field}", issues, limit)
            if not isinstance(context.get("state_reached"), bool):
                issues.append("reproduction_context.state_reached must be boolean")
        elif applicability == "not_applicable":
            require_string(context.get("not_applicable_reason"), "reproduction_context.not_applicable_reason", issues)

    boundaries: list[str] = []
    raw_boundaries = receipt.get("write_boundary")
    if not isinstance(raw_boundaries, list) or not raw_boundaries:
        issues.append("write_boundary must be a non-empty array")
    else:
        for index, value in enumerate(raw_boundaries):
            checked = safe_path(value, f"write_boundary[{index}]", issues)
            if checked:
                boundaries.append(checked.rstrip("/"))
        unique(boundaries, "write_boundary", issues)

    changed: list[str] = []
    raw_changed = receipt.get("changed_paths")
    if not isinstance(raw_changed, list):
        issues.append("changed_paths must be an array")
    else:
        for index, value in enumerate(raw_changed):
            checked = safe_path(value, f"changed_paths[{index}]", issues)
            if checked:
                changed.append(checked)
        unique(changed, "changed_paths", issues)
    for value in changed:
        if boundaries and not any(value == root or value.startswith(root + "/") for root in boundaries):
            issues.append(f"changed path is outside write_boundary: {value}")

    bindings = receipt.get("capability_bindings")
    binding_ids: list[str] = []
    if not isinstance(bindings, list):
        issues.append("capability_bindings must be an array")
    else:
        for index, item in enumerate(bindings):
            if not exact_keys(item, {"capability_id", "version", "digest"}, f"capability_bindings[{index}]", issues):
                continue
            require_id(item.get("capability_id"), f"capability_bindings[{index}].capability_id", issues)
            binding_ids.append(str(item.get("capability_id", "")))
            require_string(item.get("version"), f"capability_bindings[{index}].version", issues, 80)
            if not isinstance(item.get("digest"), str) or not DIGEST_RE.fullmatch(item["digest"]):
                issues.append(f"capability_bindings[{index}].digest is invalid")
        unique(binding_ids, "capability_bindings", issues)

    outcome_class = receipt.get("outcome_class")
    if outcome_class not in OUTCOME_CLASSES:
        issues.append("outcome_class must be one of player_visible, enabling, risk_reduction, maintenance")

    playable_delta_id = receipt.get("playable_delta_id")
    if playable_delta_id not in (None, "none"):
        require_id(playable_delta_id, "playable_delta_id", issues)
    if outcome_class == "player_visible" and (playable_delta_id is None or playable_delta_id == "none"):
        issues.append("player_visible outcome requires playable_delta_id")
    if outcome_class in OUTCOME_CLASSES - {"player_visible"} and playable_delta_id not in (None, "none"):
        issues.append("non-player outcome must set playable_delta_id to null or 'none'")

    product = receipt.get("product_outcome")
    if exact_keys(product, {"player_visible_delta", "summary", "no_player_delta_reason", "integration_checkpoint"}, "product_outcome", issues):
        if not isinstance(product.get("player_visible_delta"), bool):
            issues.append("product_outcome.player_visible_delta must be boolean")
        require_string(product.get("summary"), "product_outcome.summary", issues)
        nullable_string(product.get("no_player_delta_reason"), "product_outcome.no_player_delta_reason", issues)
        nullable_string(product.get("integration_checkpoint"), "product_outcome.integration_checkpoint", issues)
        if outcome_class == "player_visible":
            if product.get("player_visible_delta") is not True:
                issues.append("player_visible outcome must set product_outcome.player_visible_delta=true")
            if product.get("no_player_delta_reason") is not None:
                issues.append("player_visible outcome must set no_player_delta_reason=null")
        elif outcome_class in OUTCOME_CLASSES:
            if product.get("player_visible_delta") is not False:
                issues.append("non-player outcome must set product_outcome.player_visible_delta=false")
            require_string(product.get("no_player_delta_reason"), "product_outcome.no_player_delta_reason", issues)
            require_string(product.get("integration_checkpoint"), "product_outcome.integration_checkpoint", issues)

    maturity = receipt.get("artifact_maturity_observation")
    maturity_artifact_id: str | None = None
    maturity_build_identity: str | None = None
    if exact_keys(maturity, {"authority", "current", "candidate", "artifact_id", "build_identity"}, "artifact_maturity_observation", issues):
        if maturity.get("authority") != "candidate_observation_only":
            issues.append("artifact_maturity_observation.authority must be candidate_observation_only; develop/run cannot promote maturity")
        current = maturity.get("current")
        candidate = maturity.get("candidate")
        if current not in MATURITY_ORDER:
            issues.append("artifact_maturity_observation.current is invalid")
        if candidate not in MATURITY_ORDER:
            issues.append("artifact_maturity_observation.candidate is invalid")
        if current in MATURITY_ORDER and candidate in MATURITY_ORDER and MATURITY_ORDER[candidate] > MATURITY_ORDER[current]:
            issues.append("artifact_maturity_observation.candidate cannot exceed current; run/develop only observes")
        require_id(maturity.get("artifact_id"), "artifact_maturity_observation.artifact_id", issues)
        require_string(maturity.get("build_identity"), "artifact_maturity_observation.build_identity", issues, 200)
        maturity_artifact_id = maturity.get("artifact_id") if isinstance(maturity.get("artifact_id"), str) else None
        maturity_build_identity = maturity.get("build_identity") if isinstance(maturity.get("build_identity"), str) else None
        if context_build_identity and maturity_build_identity and maturity_build_identity != context_build_identity:
            issues.append("artifact_maturity_observation.build_identity must match reproduction_context.build_identity")

    proof = receipt.get("player_visible_proof")
    proof_artifact_id: str | None = None
    proof_build_identity: str | None = None
    proof_fields = {"applicability", "launch_command", "direct_input", "start_state", "play_peak", "terminal_state", "representative_capture", "artifact_id", "build_identity"}
    if exact_keys(proof, proof_fields, "player_visible_proof", issues):
        proof_applicability = proof.get("applicability")
        if proof_applicability not in {"required", "not_applicable"}:
            issues.append("player_visible_proof.applicability is invalid")
        for field, limit in (("launch_command", 1000), ("direct_input", 1000), ("start_state", 1000), ("play_peak", 1000), ("terminal_state", 1000), ("representative_capture", 500), ("build_identity", 200)):
            nullable_string(proof.get(field), f"player_visible_proof.{field}", issues, limit)
        if proof.get("representative_capture") is not None:
            safe_path(proof.get("representative_capture"), "player_visible_proof.representative_capture", issues)
        if proof.get("artifact_id") is not None:
            require_id(proof.get("artifact_id"), "player_visible_proof.artifact_id", issues)
        proof_artifact_id = proof.get("artifact_id") if isinstance(proof.get("artifact_id"), str) else None
        proof_build_identity = proof.get("build_identity") if isinstance(proof.get("build_identity"), str) else None
        if proof_applicability == "not_applicable":
            for field in proof_fields - {"applicability"}:
                if proof.get(field) is not None:
                    issues.append(f"non-player-visible proof field {field} must be null when applicability=not_applicable")
        elif outcome_class == "player_visible" and proof_applicability != "required":
            issues.append("player_visible outcome requires player_visible_proof.applicability=required")
        if context_build_identity and proof_build_identity and proof_build_identity != context_build_identity:
            issues.append("player_visible_proof.build_identity must match reproduction_context.build_identity")
        if maturity_artifact_id and proof_artifact_id and proof_artifact_id != maturity_artifact_id:
            issues.append("player_visible_proof.artifact_id must match artifact_maturity_observation.artifact_id")
        if maturity_build_identity and proof_build_identity and proof_build_identity != maturity_build_identity:
            issues.append("player_visible_proof.build_identity must match artifact_maturity_observation.build_identity")
        if receipt.get("result") == "candidate" and outcome_class == "player_visible" and proof_applicability == "required":
            for field in ("launch_command", "direct_input", "start_state", "play_peak", "terminal_state", "representative_capture", "build_identity"):
                require_string(proof.get(field), f"player_visible_proof.{field}", issues, 1000 if field != "representative_capture" else 500)
            require_id(proof.get("artifact_id"), "player_visible_proof.artifact_id", issues)

    style = receipt.get("style_preflight")
    style_fields = {"applicability", "style_bible_id", "style_bible_hash", "canary_evidence_path", "fixed_state_review_path", "lock_status", "feedback_revision", "supersedes_refs"}
    if exact_keys(style, style_fields, "style_preflight", issues):
        style_applicability = style.get("applicability")
        if style_applicability not in {"required", "not_applicable"}:
            issues.append("style_preflight.applicability is invalid")
        style_id = style.get("style_bible_id")
        if style_id is not None:
            require_id(style_id, "style_preflight.style_bible_id", issues)
        style_hash = style.get("style_bible_hash")
        if style_hash is not None and not DIGEST_RE.fullmatch(str(style_hash)):
            issues.append("style_preflight.style_bible_hash must be a sha256 digest")
        nullable_string(style.get("feedback_revision"), "style_preflight.feedback_revision", issues, 200)
        supersedes_refs = style.get("supersedes_refs")
        if not isinstance(supersedes_refs, list) or any(not isinstance(value, str) or not ID_RE.fullmatch(value) for value in supersedes_refs):
            issues.append("style_preflight.supersedes_refs must be an array of stable identifiers")
        else:
            unique(supersedes_refs, "style_preflight.supersedes_refs", issues)
        if style_applicability == "required":
            require_id(style_id, "style_preflight.style_bible_id", issues)
            if style_hash is None or not DIGEST_RE.fullmatch(str(style_hash)):
                issues.append("style_preflight required for this package: style_bible_hash must be a sha256 digest")
            safe_path(style.get("canary_evidence_path"), "style_preflight.canary_evidence_path", issues)
            safe_path(style.get("fixed_state_review_path"), "style_preflight.fixed_state_review_path", issues)
            if style.get("lock_status") not in {"locked", "pending", "unlocked"}:
                issues.append("style_preflight.lock_status must be locked, pending, or unlocked when applicable")
            if supersedes_refs and not style.get("feedback_revision"):
                issues.append("style_preflight.feedback_revision is required when supersedes_refs is non-empty")
            if receipt.get("result") == "candidate" and style.get("lock_status") != "locked":
                issues.append("candidate art/content package requires style_preflight.lock_status=locked")
        elif style_applicability == "not_applicable":
            for field in ("style_bible_id", "style_bible_hash", "canary_evidence_path", "fixed_state_review_path", "feedback_revision"):
                if style.get(field) is not None:
                    issues.append(f"style_preflight.{field} must be null when applicability=not_applicable")
            if supersedes_refs != []:
                issues.append("style_preflight.supersedes_refs must be [] when applicability=not_applicable")
            if style.get("lock_status") != "not_applicable":
                issues.append("style_preflight.lock_status must be not_applicable when applicability=not_applicable")

    authority = receipt.get("authority_scope")
    if exact_keys(authority, {"scope_id", "source", "digest", "allowed_actions", "protected_actions"}, "authority_scope", issues):
        require_id(authority.get("scope_id"), "authority_scope.scope_id", issues)
        require_string(authority.get("source"), "authority_scope.source", issues, 500)
        if not isinstance(authority.get("digest"), str) or not DIGEST_RE.fullmatch(authority["digest"]):
            issues.append("authority_scope.digest must be a sha256 digest")
        for field in ("allowed_actions", "protected_actions"):
            values = authority.get(field)
            if not isinstance(values, list) or not values:
                issues.append(f"authority_scope.{field} must be a non-empty array")
            elif any(not isinstance(value, str) or not value or len(value) > 300 for value in values):
                issues.append(f"authority_scope.{field} must contain non-empty strings up to 300 characters")
            else:
                unique(values, f"authority_scope.{field}", issues)

    economy = receipt.get("evidence_economy")
    if exact_keys(economy, {"expected_bytes", "observed_bytes", "elapsed_seconds", "attempts", "retention_class", "dedup_key", "raw_evidence_policy", "reproduction_recipe"}, "evidence_economy", issues):
        for field in ("expected_bytes", "observed_bytes"):
            value = economy.get(field)
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                issues.append(f"evidence_economy.{field} must be a non-negative integer")
        elapsed = economy.get("elapsed_seconds")
        if isinstance(elapsed, bool) or not isinstance(elapsed, (int, float)) or elapsed < 0:
            issues.append("evidence_economy.elapsed_seconds must be a non-negative number")
        attempts = economy.get("attempts")
        if isinstance(attempts, bool) or not isinstance(attempts, int) or attempts < 1:
            issues.append("evidence_economy.attempts must be a positive integer")
        if economy.get("retention_class") not in RETENTION_CLASSES:
            issues.append("evidence_economy.retention_class is invalid")
        require_string(economy.get("dedup_key"), "evidence_economy.dedup_key", issues, 200)
        require_string(economy.get("raw_evidence_policy"), "evidence_economy.raw_evidence_policy", issues, 500)
        require_string(economy.get("reproduction_recipe"), "evidence_economy.reproduction_recipe", issues, 1500)

    checks = receipt.get("checks")
    check_ids: list[str] = []
    check_states: list[str] = []
    if not isinstance(checks, list) or not checks:
        issues.append("checks must be a non-empty array")
    else:
        allowed = {"id", "kind", "status", "command", "evidence_path", "limitation"}
        required = {"id", "kind", "status", "evidence_path", "limitation"}
        for index, item in enumerate(checks):
            if not isinstance(item, dict) or set(item) - allowed or required - set(item):
                issues.append(f"checks[{index}] has invalid keys")
                continue
            require_id(item.get("id"), f"checks[{index}].id", issues)
            check_ids.append(str(item.get("id", "")))
            if item.get("kind") not in CHECK_KINDS:
                issues.append(f"checks[{index}].kind is invalid")
            if item.get("status") not in CHECK_STATES:
                issues.append(f"checks[{index}].status is invalid")
            else:
                check_states.append(item["status"])
            safe_path(item.get("evidence_path"), f"checks[{index}].evidence_path", issues)
            for field, limit in (("command", 1000), ("limitation", 1000)):
                if field in item and (not isinstance(item[field], str) or len(item[field]) > limit):
                    issues.append(f"checks[{index}].{field} is invalid")
        unique(check_ids, "checks", issues)

    playable = receipt.get("playable_evidence")
    playable_states: list[str] = []
    if not isinstance(playable, list):
        issues.append("playable_evidence must be an array")
    else:
        expected = {"scenario", "build_identity", "platform", "status", "evidence_path", "limitation"}
        for index, item in enumerate(playable):
            if not exact_keys(item, expected, f"playable_evidence[{index}]", issues):
                continue
            for field, limit in (("scenario", 500), ("build_identity", 200), ("platform", 120)):
                require_string(item.get(field), f"playable_evidence[{index}].{field}", issues, limit)
            if item.get("status") not in CHECK_STATES:
                issues.append(f"playable_evidence[{index}].status is invalid")
            else:
                playable_states.append(item["status"])
                if item["status"] == "pass" and context_build_identity and item.get("build_identity") != context_build_identity:
                    issues.append(f"playable_evidence[{index}].build_identity must match reproduction_context")
            safe_path(item.get("evidence_path"), f"playable_evidence[{index}].evidence_path", issues)
            if not isinstance(item.get("limitation"), str) or len(item["limitation"]) > 1000:
                issues.append(f"playable_evidence[{index}].limitation is invalid")

    artifacts = receipt.get("artifacts")
    artifact_ids: list[str] = []
    if not isinstance(artifacts, list) or not artifacts:
        issues.append("artifacts must be a non-empty array")
    else:
        expected = {"id", "kind", "path", "status"}
        for index, item in enumerate(artifacts):
            if not exact_keys(item, expected, f"artifacts[{index}]", issues):
                continue
            require_id(item.get("id"), f"artifacts[{index}].id", issues)
            artifact_ids.append(str(item.get("id", "")))
            require_string(item.get("kind"), f"artifacts[{index}].kind", issues, 80)
            safe_path(item.get("path"), f"artifacts[{index}].path", issues)
            if item.get("status") != "candidate":
                issues.append(f"artifacts[{index}].status must be candidate; acceptance belongs to the plan owner")
        unique(artifact_ids, "artifacts", issues)
    if maturity_artifact_id and artifact_ids and maturity_artifact_id not in artifact_ids:
        issues.append("artifact_maturity_observation.artifact_id must identify one of artifacts")
    if proof_artifact_id and artifact_ids and proof_artifact_id not in artifact_ids:
        issues.append("player_visible_proof.artifact_id must identify one of artifacts")

    limitations = receipt.get("limitations")
    if not isinstance(limitations, list) or any(not isinstance(value, str) or not value or len(value) > 1000 for value in limitations):
        issues.append("limitations must contain non-empty strings up to 1000 characters")

    result = receipt.get("result")
    all_states = check_states + playable_states
    if result == "candidate":
        if any(state != "pass" for state in all_states) or not check_states:
            issues.append("candidate result requires every declared check and playable path to pass; fail/blocked/not_run cannot masquerade as pass")
        if outcome_class == "player_visible":
            if "pass" not in playable_states:
                issues.append("player_visible candidate requires at least one passed representative playable/build/runtime path")
            if isinstance(context, dict) and context.get("applicability") == "deterministic" and context.get("state_reached") is not True:
                issues.append("candidate deterministic context requires state_reached=true")
    elif result == "failed" and "fail" not in all_states:
        issues.append("failed result requires at least one failed check or playable path (a blocked-only result must be blocked)")
    elif result == "blocked" and "blocked" not in all_states:
        issues.append("blocked result requires at least one blocked check or playable path (a failed-only result must be failed)")
    return issues


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    try:
        data = json.loads(args.receipt.read_text(encoding="utf-8"))
        issues = validate(data)
    except (OSError, json.JSONDecodeError) as exc:
        issues = [str(exc)]
    report = {"status": "pass" if not issues else "fail", "receipt": str(args.receipt), "issues": issues}
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("PASS" if not issues else "FAIL")
        for issue in issues:
            print(f"- {issue}")
    return 0 if not issues else 1


if __name__ == "__main__":
    sys.exit(main())
