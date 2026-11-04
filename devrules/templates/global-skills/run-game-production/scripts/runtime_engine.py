#!/usr/bin/env python3
"""Durable operational queue, lease, receipt, and recovery operations."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from fnmatch import fnmatch
from pathlib import Path, PurePosixPath
from typing import Any
import secrets

from agp_core import AGPError, RuntimeStore, add_seconds, atomic_write_json, load_json, parse_timestamp, safe_relpath, sha256_file, utc_now

UTC = timezone.utc
RUN_STATES = {
    "UNINITIALIZED", "WAITING_FOR_PLAN", "READY", "DISPATCHING", "RECONCILING",
    "PAUSED", "BLOCKED", "INCIDENT", "CHANGE_REQUESTED", "ABORTED",
}
TASK_STATES = {
    "DRAFT", "READY", "CLAIMED", "RUNNING", "RECONCILING", "CANDIDATE_READY",
    "BLOCKED", "CANCELLED", "SUPERSEDED",
}
TERMINAL_TASK_STATES = {"CANDIDATE_READY", "CANCELLED", "SUPERSEDED"}
ACTIVE_TASK_STATES = {"CLAIMED", "RUNNING", "RECONCILING"}
OUTCOME_CLASSES = {"player_visible", "enabling", "risk_reduction", "maintenance"}
MATURITY_ORDER = {
    "NO_RUNNABLE_ARTIFACT": 0,
    "MACHINE_RUNNABLE": 1,
    "DEVELOPER_PLAYABLE": 2,
    "OWNER_ONE_CLICK_PLAYABLE": 3,
    "EXTERNAL_PLAYTEST_READY": 4,
    "VERTICAL_SLICE_CANDIDATE": 5,
    "RELEASE_CANDIDATE": 6,
}


def queue_file(store: RuntimeStore) -> dict[str, Any]:
    return store.read("work-orders.json")


def task_index(queue: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {task["task_id"]: task for task in queue.get("work_orders", [])}


def get_task(queue: dict[str, Any], task_id: str) -> dict[str, Any]:
    task = task_index(queue).get(task_id)
    if task is None:
        raise AGPError(f"Unknown task: {task_id}")
    return task


def dependencies_done(task: dict[str, Any], idx: dict[str, dict[str, Any]]) -> tuple[bool, list[str]]:
    missing = [dependency for dependency in task.get("dependencies", [])
               if idx.get(dependency, {}).get("state") != "CANDIDATE_READY"]
    return not missing, missing


def refresh_blocked_by(queue: dict[str, Any]) -> None:
    idx = task_index(queue)
    for task in queue.get("work_orders", []):
        _, task["blocked_by"] = dependencies_done(task, idx)


def queue_summary(queue: dict[str, Any]) -> dict[str, Any]:
    tasks = queue.get("work_orders", [])
    states = Counter(task.get("state", "UNKNOWN") for task in tasks)
    ready = states.get("CANDIDATE_READY", 0)
    outcomes = Counter(task.get("outcome_class", "unknown") for task in tasks)
    player_candidates = sum(
        1 for task in tasks
        if task.get("outcome_class") == "player_visible" and task.get("state") == "CANDIDATE_READY"
    )
    return {
        "milestone_id": queue.get("milestone_id", ""),
        "total": len(tasks),
        "states": dict(sorted(states.items())),
        "candidate_rate": ready / len(tasks) if tasks else 1.0,
        "outcome_classes": dict(sorted(outcomes.items())),
        "player_visible_candidate_count": player_candidates,
        "player_visible_progress": player_candidates / max(1, outcomes.get("player_visible", 0)),
        "queue_revision": queue.get("queue_revision", 0),
    }


def convergence_signals(queue: dict[str, Any]) -> list[dict[str, Any]]:
    """Return review signals without inventing a universal numeric gate."""
    tasks = queue.get("work_orders", [])
    signals: list[dict[str, Any]] = []
    player_tasks = [task for task in tasks if task.get("outcome_class") == "player_visible"]
    if not player_tasks:
        signals.append({
            "code": "NO_PLAYER_VISIBLE_PACKAGE",
            "severity": "replan",
            "reason": "The operational queue contains no package that can change the player-facing artifact.",
            "recommended_action": "Request a plan-owned player-visible integration package.",
        })
    elif all(task.get("state") in TERMINAL_TASK_STATES for task in tasks) and not any(
        task.get("state") == "CANDIDATE_READY" for task in player_tasks
    ):
        signals.append({
            "code": "NO_PLAYER_VISIBLE_CANDIDATE",
            "severity": "replan",
            "reason": "The wave is exhausted without a reconciled player-visible candidate.",
            "recommended_action": "Return the outcome gap to plan-game-production instead of extending maintenance work.",
        })
    executable = [task for task in tasks if task.get("state") == "READY"]
    if executable and all(task.get("outcome_class") == "maintenance" for task in executable):
        signals.append({
            "code": "MAINTENANCE_ONLY_READY_QUEUE",
            "severity": "review",
            "reason": "Every currently executable package is maintenance work.",
            "recommended_action": "Confirm the named player-visible integration checkpoint before dispatching another wave.",
        })
    by_package = {task.get("execution_package_id"): task for task in tasks}
    for task in tasks:
        lineage = task.get("successor_lineage") or {}
        parent = by_package.get(lineage.get("parent_execution_package_id"))
        if not parent:
            continue
        if (task.get("outcome_class") == parent.get("outcome_class") != "player_visible"
                and lineage.get("player_visible_delta") is False):
            signals.append({
                "code": "NON_PLAYER_SUCCESSOR_CHAIN",
                "severity": "review",
                "task_id": task.get("task_id"),
                "parent_task_id": parent.get("task_id"),
                "reason": "A successor repeats the same non-player outcome class; changed hypothesis and new evidence require upstream review.",
                "recommended_action": "Compare the declared hypothesis/evidence delta and emit a change request if it does not reduce the named risk.",
            })
    return signals


def next_task(queue: dict[str, Any]) -> dict[str, Any] | None:
    idx = task_index(queue)
    candidates = [task for task in queue.get("work_orders", [])
                  if task.get("state") == "READY" and dependencies_done(task, idx)[0]]
    if not candidates:
        return None
    candidates.sort(key=lambda task: (
        -float(task.get("priority", 0)),
        -float(task.get("risk_score", 0)),
        int(task.get("attempt", 0)),
        task.get("task_id", ""),
    ))
    return candidates[0]


def _lease_duration(store: RuntimeStore) -> int:
    return int(store.read("runtime-config.json").get("lease", {}).get("duration_seconds", 1800))


def _lease_valid(task: dict[str, Any]) -> bool:
    lease = task.get("lease")
    expiry = parse_timestamp((lease or {}).get("expires_at"))
    return bool(expiry and expiry > datetime.now(UTC))


def _require_authorization_active(store: RuntimeStore) -> dict[str, Any]:
    scope = store.read("runtime-config.json").get("authority", {}).get("authorization_scope") or {}
    required = ("scope_id", "source", "digest", "delegated_actions", "protected_actions")
    missing = [field for field in required if not scope.get(field)]
    if missing:
        raise AGPError("Persistent owner authorization is incomplete: " + ", ".join(missing))
    expiry = parse_timestamp(scope.get("expires_at"))
    if expiry is not None and expiry <= datetime.now(UTC):
        raise AGPError(
            f"Persistent owner authorization {scope['scope_id']} expired at {scope['expires_at']}; "
            "stop new work and return the authority gap to the plan owner"
        )
    return scope


def _require_agent_lease(task: dict[str, Any], agent_id: str, lease_token: str | None = None) -> dict[str, Any]:
    lease = task.get("lease")
    if not lease:
        raise AGPError(f"Task {task['task_id']} has no active lease")
    if lease.get("agent_id") != agent_id:
        raise AGPError(f"Task {task['task_id']} is leased to {lease.get('agent_id')}, not {agent_id}")
    if lease_token and lease.get("lease_token") != lease_token:
        raise AGPError("Lease token mismatch")
    if not _lease_valid(task):
        raise AGPError(f"Task {task['task_id']} lease expired; reconcile ownership with recover")
    return lease


def _sync_run_state(store: RuntimeStore, queue: dict[str, Any]) -> None:
    state = store.read("run-state.json")
    active = sorted(task["task_id"] for task in queue.get("work_orders", []) if task.get("state") in ACTIVE_TASK_STATES)
    blocked = sorted(task["task_id"] for task in queue.get("work_orders", []) if task.get("state") == "BLOCKED")
    state["active_task_ids"] = active
    state["blocked_task_ids"] = blocked
    if active:
        target = "RECONCILING" if any(task.get("state") == "RECONCILING" for task in queue["work_orders"]) else "DISPATCHING"
        if state.get("state") not in {"INCIDENT", "PAUSED", "BLOCKED", "CHANGE_REQUESTED", "ABORTED"}:
            state["previous_state"] = state.get("state")
            state["state"] = target
    elif state.get("state") in {"DISPATCHING", "RECONCILING", "BLOCKED"}:
        state["previous_state"] = state.get("state")
        state["state"] = "BLOCKED" if blocked else "READY"
    if state.get("state") not in {"INCIDENT", "PAUSED", "CHANGE_REQUESTED", "ABORTED"}:
        state["next_safe_action"] = (
            f"Reconcile blocked operational tasks: {', '.join(blocked)}" if blocked
            else "Select the next READY accepted package." if next_task(queue)
            else "Return candidate bundles to the owning plan/gate; no executable READY package remains."
        )
    state["updated_at"] = utc_now()
    store.write("run-state.json", state)


def _save_queue(store: RuntimeStore, queue: dict[str, Any]) -> None:
    queue["queue_revision"] = int(queue.get("queue_revision", 0)) + 1
    queue["updated_at"] = utc_now()
    refresh_blocked_by(queue)
    store.write("work-orders.json", queue)
    _sync_run_state(store, queue)


def replace_queue_projection(store: RuntimeStore, queue: dict[str, Any], actor: str) -> None:
    """Persist an already-validated compatible queue revision and resync state."""
    refresh_blocked_by(queue)
    store.write("work-orders.json", queue)
    _sync_run_state(store, queue)
    store.record_event(
        "queue.loaded", actor, entity_type="queue", entity_id=queue["handoff_id"],
        after={"task_count": len(queue["work_orders"]), "revision": queue["queue_revision"]},
    )


def claim_task(store: RuntimeStore, task_id: str, agent_id: str) -> dict[str, Any]:
    _require_authorization_active(store)
    queue = queue_file(store)
    run_state = store.read("run-state.json")
    if run_state.get("state") not in {"READY", "DISPATCHING", "RECONCILING"}:
        raise AGPError(f"Runtime state {run_state.get('state')} forbids new task claims")
    active_count = sum(1 for item in queue.get("work_orders", []) if item.get("state") in ACTIVE_TASK_STATES)
    max_concurrency = int(store.read("runtime-config.json").get("dispatch", {}).get("max_concurrency", 1))
    if active_count >= max_concurrency:
        raise AGPError(f"Runtime max_concurrency={max_concurrency} is already reached")
    task = get_task(queue, task_id)
    if task.get("state") != "READY":
        raise AGPError(f"Task {task_id} is {task.get('state')}, expected READY")
    ready, blockers = dependencies_done(task, task_index(queue))
    if not ready:
        raise AGPError(f"Task {task_id} dependencies lack candidate results: {', '.join(blockers)}")
    now = utc_now()
    task["lease"] = {
        "agent_id": agent_id,
        "claimed_at": now,
        "heartbeat_at": now,
        "expires_at": add_seconds(now, _lease_duration(store)),
        "lease_token": secrets.token_hex(16),
        "generation": int(task.get("attempt", 0)) + 1,
    }
    task["state"] = "CLAIMED"
    task["updated_at"] = now
    _save_queue(store, queue)
    store.record_event("task.claimed", agent_id, entity_type="task", entity_id=task_id,
                       after={"state": "CLAIMED", "generation": task["lease"]["generation"]})
    return task


def start_task(store: RuntimeStore, task_id: str, agent_id: str, lease_token: str | None = None) -> dict[str, Any]:
    _require_authorization_active(store)
    queue = queue_file(store)
    task = get_task(queue, task_id)
    _require_agent_lease(task, agent_id, lease_token)
    if task.get("state") != "CLAIMED":
        raise AGPError(f"Task {task_id} is {task.get('state')}, expected CLAIMED")
    task["state"] = "RUNNING"
    task["attempt"] = int(task.get("attempt", 0)) + 1
    task["updated_at"] = utc_now()
    _save_queue(store, queue)
    store.record_event("task.started", agent_id, entity_type="task", entity_id=task_id,
                       after={"state": "RUNNING", "attempt": task["attempt"]})
    return task


def heartbeat_task(store: RuntimeStore, task_id: str, agent_id: str, lease_token: str | None = None) -> dict[str, Any]:
    _require_authorization_active(store)
    queue = queue_file(store)
    task = get_task(queue, task_id)
    lease = _require_agent_lease(task, agent_id, lease_token)
    if task.get("state") not in ACTIVE_TASK_STATES:
        raise AGPError(f"Task {task_id} is not active")
    now = utc_now()
    lease["heartbeat_at"] = now
    lease["expires_at"] = add_seconds(now, _lease_duration(store))
    task["updated_at"] = now
    _save_queue(store, queue)
    store.record_event("task.heartbeat", agent_id, entity_type="task", entity_id=task_id,
                       after={"expires_at": lease["expires_at"], "generation": lease["generation"]})
    return task


def _resolve_project_file(store: RuntimeStore, value: str | Path) -> Path:
    path = Path(value)
    if not path.is_absolute():
        path = store.project_root / path
    resolved = path.resolve()
    try:
        resolved.relative_to(store.project_root)
    except ValueError as exc:
        raise AGPError(f"Path escapes project root: {value}") from exc
    if not resolved.exists() or not resolved.is_file():
        raise AGPError(f"Required project file is missing: {resolved}")
    return resolved


def _path_is_allowed(path_value: str, boundaries: list[str]) -> bool:
    path = PurePosixPath(path_value)
    for raw in boundaries:
        boundary = raw.replace("\\", "/").rstrip("/")
        if fnmatch(path_value, boundary) or fnmatch(path_value, f"{boundary}/**"):
            return True
        base = boundary[:-3] if boundary.endswith("/**") else boundary
        if path_value == base or path_value.startswith(base + "/"):
            return True
        if path.match(boundary):
            return True
    return False


def _validate_develop_receipt(store: RuntimeStore, task: dict[str, Any], receipt_path: Path) -> dict[str, Any]:
    receipt = load_json(receipt_path)
    required = {
        "schema_version", "receipt_id", "project_id", "state_work_item_id", "execution_package_id",
        "source_revision", "dispatch_context", "reproduction_context", "write_boundary", "changed_paths",
        "capability_bindings", "outcome_class", "playable_delta_id", "product_outcome",
        "artifact_maturity_observation", "player_visible_proof", "style_preflight",
        "authority_scope", "evidence_economy", "checks", "playable_evidence", "artifacts",
        "limitations", "result", "created_at",
    }
    missing = sorted(required - set(receipt))
    if missing:
        raise AGPError("Develop-game receipt is missing fields: " + ", ".join(missing))
    state = store.read("run-state.json")
    expected = {
        "project_id": state["project_id"],
        "state_work_item_id": task["state_work_item_id"],
        "execution_package_id": task["execution_package_id"],
    }
    for key, value in expected.items():
        if receipt.get(key) != value:
            raise AGPError(f"Develop-game receipt {key} mismatch: expected {value}, got {receipt.get(key)}")
    dispatch = receipt.get("dispatch_context")
    lease = task.get("lease") or {}
    expected_dispatch = {
        "mode": "run-game-production",
        "runtime_task_id": task["task_id"],
        "lease_generation": lease.get("generation"),
        "plan_handoff_id": state["plan_handoff_id"],
    }
    if dispatch != expected_dispatch:
        raise AGPError("Develop-game receipt dispatch_context does not match the active runtime lease and handoff")
    if sorted(receipt.get("write_boundary", [])) != sorted(task["write_boundary"]):
        raise AGPError("Develop-game receipt write_boundary does not match the accepted package")
    outside = [path for path in receipt.get("changed_paths", []) if not _path_is_allowed(path, task["write_boundary"])]
    if outside:
        raise AGPError("Develop-game receipt changed paths outside the package boundary: " + ", ".join(outside))
    expected_bindings = sorted((item["capability_id"], item["version"], item["digest"]) for item in task.get("capability_bindings", []))
    actual_bindings = sorted((item.get("capability_id"), item.get("version"), item.get("digest")) for item in receipt.get("capability_bindings", []))
    if actual_bindings != expected_bindings:
        raise AGPError("Develop-game receipt capability bindings do not match the accepted package lock")
    if receipt.get("schema_version") != 3:
        raise AGPError("Develop-game receipt schema_version must equal 3")
    if receipt.get("result") not in {"candidate", "failed", "blocked"}:
        raise AGPError("Develop-game receipt result must remain candidate, failed, or blocked")
    reproduction = receipt.get("reproduction_context")
    if not isinstance(reproduction, dict) or reproduction.get("applicability") not in {"deterministic", "not_applicable"}:
        raise AGPError("Develop-game receipt has no governed reproduction_context")
    for field in ("environment", "build_identity", "engine", "engine_version", "tools"):
        if field not in reproduction:
            raise AGPError(f"Develop-game reproduction_context is missing {field}")
    if reproduction.get("applicability") == "deterministic":
        for field in ("seed", "scene_or_fixture", "camera", "state_predicate", "state_reached"):
            if field not in reproduction:
                raise AGPError(f"Deterministic reproduction_context is missing {field}")
    elif not reproduction.get("not_applicable_reason"):
        raise AGPError("Non-applicable reproduction_context requires a reason")
    outcome_class = receipt.get("outcome_class")
    if outcome_class != task.get("outcome_class") or outcome_class not in OUTCOME_CLASSES:
        raise AGPError("Develop-game receipt outcome_class does not match the accepted package")
    if receipt.get("playable_delta_id") != task.get("playable_delta_id"):
        raise AGPError("Develop-game receipt playable_delta_id does not match the accepted package")
    handoff = store.read("plan-handoff.json")
    plan_maturity = handoff["artifact_maturity"]
    maturity = receipt.get("artifact_maturity_observation") or {}
    expected_maturity = {
        "authority": "candidate_observation_only",
        "current": plan_maturity["current"],
        "candidate": task["artifact_maturity_candidate"],
        "artifact_id": plan_maturity["artifact_id"],
        "build_identity": reproduction.get("build_identity"),
    }
    if maturity != expected_maturity:
        raise AGPError("Develop-game artifact maturity observation drifted from the plan-owned artifact and package candidate")
    product_outcome = receipt.get("product_outcome") or {}
    player_proof = receipt.get("player_visible_proof") or {}
    if outcome_class == "player_visible":
        if product_outcome.get("player_visible_delta") is not True:
            raise AGPError("Player-visible receipt must explicitly declare its player-visible delta")
        if product_outcome.get("no_player_delta_reason") is not None:
            raise AGPError("Player-visible receipt cannot declare a no-player-delta reason")
        if reproduction.get("applicability") != "deterministic" or reproduction.get("state_reached") is not True:
            raise AGPError("Player-visible candidate requires a deterministic state-reaching reproduction context")
        if player_proof.get("applicability") != "required":
            raise AGPError("Player-visible candidate requires the structured representative proof bundle")
        proof_fields = ("launch_command", "direct_input", "start_state", "play_peak", "terminal_state", "representative_capture", "artifact_id", "build_identity")
        missing_proof = [field for field in proof_fields if not player_proof.get(field)]
        if missing_proof:
            raise AGPError("Player-visible proof is incomplete: " + ", ".join(missing_proof))
        if player_proof["artifact_id"] != plan_maturity["artifact_id"]:
            raise AGPError("Player-visible proof artifact identity does not match the plan-owned artifact")
        if player_proof["build_identity"] != reproduction.get("build_identity"):
            raise AGPError("Player-visible proof build identity does not match reproduction_context")
        capture_path = _resolve_project_file(store, player_proof["representative_capture"])
        if capture_path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".webm"}:
            raise AGPError("Player-visible representative capture must be direct image or video evidence")
    else:
        if product_outcome.get("player_visible_delta") is not False:
            raise AGPError("Non-player receipt must explicitly declare no player-visible delta")
        if not (product_outcome.get("no_player_delta_reason") or "").strip():
            raise AGPError("Non-player receipt requires a plain-language no-player-delta reason")
        if product_outcome.get("integration_checkpoint") != task.get("integration_checkpoint"):
            raise AGPError("Non-player receipt integration checkpoint does not match the accepted package")
        if player_proof.get("applicability") != "not_applicable":
            raise AGPError("Non-player receipt cannot claim a player-visible proof bundle")
        if maturity.get("candidate") != maturity.get("current"):
            raise AGPError("Non-player receipt cannot claim artifact maturity advancement")

    scope = store.read("runtime-config.json").get("authority", {}).get("authorization_scope") or {}
    receipt_scope = receipt.get("authority_scope") or {}
    scope_comparison = {
        "scope_id": scope.get("scope_id"),
        "source": scope.get("source"),
        "digest": scope.get("digest"),
        "allowed_actions": sorted(scope.get("delegated_actions", [])),
        "protected_actions": sorted(scope.get("protected_actions", [])),
    }
    actual_scope = {
        "scope_id": receipt_scope.get("scope_id"),
        "source": receipt_scope.get("source"),
        "digest": receipt_scope.get("digest"),
        "allowed_actions": sorted(receipt_scope.get("allowed_actions", [])),
        "protected_actions": sorted(receipt_scope.get("protected_actions", [])),
    }
    if actual_scope != scope_comparison:
        raise AGPError("Develop-game receipt authority scope does not match the persistent plan-owned authorization")

    economy = receipt.get("evidence_economy") or {}
    budget = task.get("evidence_budget") or {}
    for receipt_key, budget_key in (
        ("retention_class", "retention_class"), ("dedup_key", "dedup_key"),
        ("raw_evidence_policy", "raw_evidence_policy"), ("reproduction_recipe", "reproduction_recipe"),
    ):
        if economy.get(receipt_key) != budget.get(budget_key):
            raise AGPError(f"Develop-game evidence economy {receipt_key} drifted from the accepted package budget")
    if budget.get("expected_bytes") is not None and economy.get("expected_bytes") != budget["expected_bytes"]:
        raise AGPError("Develop-game expected evidence bytes drifted from the accepted package budget")
    if budget.get("mode") == "hard":
        governed_limits = (
            ("observed_bytes", budget.get("expected_bytes"), 1),
            ("elapsed_seconds", budget.get("expected_minutes"), 60),
            ("attempts", budget.get("expected_attempts"), 1),
        )
        exceeded = [name for name, limit, multiplier in governed_limits if limit is not None and float(economy.get(name, 0)) > float(limit) * multiplier]
        if exceeded:
            raise AGPError("Develop-game evidence exceeded a plan-hardened budget: " + ", ".join(exceeded))

    expected_style = task.get("style_preflight") or {}
    actual_style = receipt.get("style_preflight") or {}
    phase = expected_style.get("phase")
    if phase == "not_applicable":
        if actual_style.get("applicability") != "not_applicable" or actual_style.get("lock_status") != "not_applicable":
            raise AGPError("Receipt claims style evidence for a package where style preflight is not applicable")
    else:
        if actual_style.get("applicability") != "required":
            raise AGPError("Art/content receipt is missing required style preflight evidence")
        if actual_style.get("style_bible_id") != expected_style.get("style_bible_id") or actual_style.get("style_bible_hash") != expected_style.get("style_bible_hash"):
            raise AGPError("Receipt style identity does not match the accepted Style Bible lock")
        if (actual_style.get("feedback_revision") != expected_style.get("feedback_revision")
                or sorted(actual_style.get("supersedes_refs", [])) != sorted(expected_style.get("supersedes_refs", []))):
            raise AGPError("Receipt style feedback revision does not match the accepted supersession chain")
        for field in ("canary_evidence_path", "fixed_state_review_path"):
            if not actual_style.get(field):
                raise AGPError(f"Style preflight is missing {field}")
            _resolve_project_file(store, actual_style[field])
        if phase == "batch":
            if actual_style.get("lock_status") != "locked":
                raise AGPError("Art/content batch receipt must preserve the accepted locked style")
            if actual_style.get("canary_evidence_path") != expected_style.get("canary_evidence_ref") or actual_style.get("fixed_state_review_path") != expected_style.get("fixed_state_review_ref"):
                raise AGPError("Art/content batch receipt changed the accepted style review evidence")
        elif actual_style.get("lock_status") not in {"pending", "unlocked"}:
            raise AGPError("Style canary receipt cannot promote its own Style Bible lock")

    if receipt.get("result") == "candidate":
        if not any(item.get("status") == "pass" for item in receipt.get("checks", [])):
            raise AGPError("Candidate receipt has no passed check")
        if any(item.get("status") in {"fail", "blocked"} for item in receipt.get("checks", [])):
            raise AGPError("Candidate receipt contains a failed or blocked check")
        passed_playable = [item for item in receipt.get("playable_evidence", []) if item.get("status") == "pass"]
        if outcome_class == "player_visible" and not passed_playable:
            raise AGPError("Player-visible candidate has no passed representative playable path")
        if any(item.get("status") in {"fail", "blocked"} for item in receipt.get("playable_evidence", [])):
            raise AGPError("Candidate receipt contains failed or blocked playable evidence")
        mismatched_builds = [
            item.get("build_identity") for item in receipt.get("playable_evidence", [])
            if item.get("status") == "pass" and item.get("build_identity") != reproduction.get("build_identity")
        ]
        if mismatched_builds:
            raise AGPError("Passed playable evidence build identity does not match reproduction_context")
    evidence_paths = []
    for item in receipt.get("checks", []) + receipt.get("playable_evidence", []):
        if item.get("evidence_path"):
            evidence_paths.append(item["evidence_path"])
    evidence_paths.extend(item.get("path", "") for item in receipt.get("artifacts", []) if item.get("path"))
    artifact_ids = {item.get("id") for item in receipt.get("artifacts", [])}
    if maturity.get("artifact_id") not in artifact_ids:
        raise AGPError("Receipt artifacts do not include the artifact maturity observation target")
    for evidence_path in evidence_paths:
        _resolve_project_file(store, evidence_path)
    return receipt


def submit_task(store: RuntimeStore, task_id: str, agent_id: str, *, summary: str,
                receipt_path: Path, evidence_ids: list[str] | None = None,
                lease_token: str | None = None) -> tuple[dict[str, Any], dict[str, Any]]:
    _require_authorization_active(store)
    queue = queue_file(store)
    task = get_task(queue, task_id)
    _require_agent_lease(task, agent_id, lease_token)
    if task.get("state") != "RUNNING":
        raise AGPError(f"Task {task_id} is {task.get('state')}, expected RUNNING")
    receipt_file = _resolve_project_file(store, receipt_path)
    receipt = _validate_develop_receipt(store, task, receipt_file)
    selected_ids = list(dict.fromkeys(evidence_ids or []))
    manifest = store.read("evidence-manifest.json")
    manifest_index = {item.get("evidence_id"): item for item in manifest.get("evidence", [])}
    unknown_evidence = sorted(set(selected_ids) - set(manifest_index))
    if unknown_evidence:
        raise AGPError("Submitted evidence IDs are not registered: " + ", ".join(unknown_evidence))
    selected_evidence = [manifest_index[evidence_id] for evidence_id in selected_ids]
    invalid_evidence = [
        item.get("evidence_id", "<missing>") for item in selected_evidence
        if item.get("valid") is not True or not item.get("metrics", {}).get("last_verified_at")
    ]
    if invalid_evidence:
        raise AGPError("Submitted evidence must be independently hash-verified: " + ", ".join(invalid_evidence))
    wrong_task = [
        item.get("evidence_id", "<missing>") for item in selected_evidence
        if item.get("task_id") != task_id
    ]
    if wrong_task:
        raise AGPError("Submitted evidence belongs to another operational task: " + ", ".join(wrong_task))
    missing_requirements = []
    requirements = list(task.get("evidence_requirements", []))
    requirements.extend(
        requirement for requirement in task.get("profile_evidence_requirements", [])
        if task.get("outcome_class") in requirement.get("applies_to", [])
    )
    for requirement in requirements:
        if not requirement.get("required", False):
            continue
        matched = any(
            item.get("claim") == requirement.get("claim")
            and item.get("evidence_type") == requirement.get("type")
            and (
                not requirement.get("state_predicate")
                or item.get("state_predicate") == requirement.get("state_predicate")
            )
            for item in selected_evidence
        )
        if not matched:
            missing_requirements.append(f"{requirement.get('type')}:{requirement.get('claim')}")
    if missing_requirements:
        raise AGPError("Required package/profile evidence is missing: " + "; ".join(missing_requirements))
    artifact_ids = [item.get("id") for item in receipt.get("artifacts", []) if item.get("id")]
    result = {
        "schema_version": "3.0.0",
        "task_id": task_id,
        "project_id": receipt["project_id"],
        "state_work_item_id": receipt["state_work_item_id"],
        "execution_package_id": receipt["execution_package_id"],
        "agent_id": agent_id,
        "status": "submitted",
        "summary": summary,
        "execution_receipt_path": safe_relpath(receipt_file, store.project_root),
        "execution_receipt_sha256": "sha256:" + sha256_file(receipt_file),
        "changed_paths": receipt.get("changed_paths", []),
        "evidence_ids": selected_ids,
        "artifact_ids": artifact_ids,
        "outcome_class": receipt["outcome_class"],
        "playable_delta_id": receipt["playable_delta_id"],
        "product_outcome": receipt["product_outcome"],
        "artifact_maturity_observation": receipt["artifact_maturity_observation"],
        "style_preflight": receipt["style_preflight"],
        "evidence_economy": receipt["evidence_economy"],
        "limitations": receipt.get("limitations", []),
        "reconciliation": {"reviewer_id": None, "decision": "pending", "reason": "", "checked_at": None},
        "submitted_at": utc_now(),
    }
    result_file = store.runtime_dir / "task-results" / f"{task_id}.json"
    atomic_write_json(result_file, result)
    task["state"] = "RECONCILING"
    task["updated_at"] = utc_now()
    task["lease"]["heartbeat_at"] = task["updated_at"]
    task["lease"]["expires_at"] = add_seconds(task["updated_at"], _lease_duration(store))
    _save_queue(store, queue)
    store.record_event("task.candidate_submitted", agent_id, entity_type="task", entity_id=task_id,
                       after={"state": "RECONCILING", "receipt": result["execution_receipt_path"], "receipt_sha256": result["execution_receipt_sha256"]})
    return task, result


def _retry_available(task: dict[str, Any]) -> bool:
    limit = task.get("retry_policy", {}).get("max_attempts")
    return limit is None or int(task.get("attempt", 0)) < int(limit)


def reconcile_task(store: RuntimeStore, task_id: str, reviewer_id: str, decision: str,
                   *, reason: str) -> tuple[dict[str, Any], dict[str, Any]]:
    if decision not in {"candidate", "retry", "block"}:
        raise AGPError("Reconciliation decision must be candidate, retry, or block")
    if not reason.strip():
        raise AGPError("Reconciliation requires an evidence-based reason")
    queue = queue_file(store)
    task = get_task(queue, task_id)
    if task.get("state") != "RECONCILING":
        raise AGPError(f"Task {task_id} is {task.get('state')}, expected RECONCILING")
    config = store.read("runtime-config.json")
    owner_agent = (task.get("lease") or {}).get("agent_id")
    if config.get("evidence", {}).get("independent_reconciliation_required", True) and owner_agent == reviewer_id:
        raise AGPError("Independent reconciliation is required; reviewer cannot be the implementing Agent")
    result_file = store.runtime_dir / "task-results" / f"{task_id}.json"
    result = load_json(result_file)
    receipt_file = _resolve_project_file(store, result["execution_receipt_path"])
    if "sha256:" + sha256_file(receipt_file) != result["execution_receipt_sha256"]:
        raise AGPError("Develop-game receipt changed after submission")
    receipt = _validate_develop_receipt(store, task, receipt_file)
    if decision == "candidate":
        if receipt["result"] != "candidate":
            raise AGPError(f"Cannot mark candidate-ready from develop-game result {receipt['result']}")
        task["state"] = "CANDIDATE_READY"
        result["status"] = "reconciled_candidate"
    elif decision == "retry":
        if not _retry_available(task):
            raise AGPError("Declared retry budget is exhausted; return the decision upstream")
        task["state"] = "READY"
        result["status"] = "retry_requested"
    else:
        task["state"] = "BLOCKED"
        result["status"] = "blocked"
    task["lease"] = None
    task["updated_at"] = utc_now()
    result["reconciliation"] = {"reviewer_id": reviewer_id, "decision": decision, "reason": reason, "checked_at": utc_now()}
    atomic_write_json(result_file, result)
    _save_queue(store, queue)
    store.record_event(f"task.reconciled.{decision}", reviewer_id, entity_type="task", entity_id=task_id,
                       after={"state": task["state"], "candidate_only": decision == "candidate"}, details={"reason": reason})
    return task, result


def fail_task(store: RuntimeStore, task_id: str, agent_id: str, reason: str, *,
              effect_state: str, lease_token: str | None = None) -> dict[str, Any]:
    if effect_state not in {"absent", "idempotent", "candidate_recorded", "uncertain"}:
        raise AGPError("effect_state must be absent, idempotent, candidate_recorded, or uncertain")
    queue = queue_file(store)
    task = get_task(queue, task_id)
    _require_agent_lease(task, agent_id, lease_token)
    if task.get("state") not in {"CLAIMED", "RUNNING"}:
        raise AGPError(f"Task {task_id} cannot fail from {task.get('state')}")
    can_retry = effect_state in {"absent", "idempotent"} and _retry_available(task)
    task["state"] = "READY" if can_retry else "BLOCKED"
    task["lease"] = None
    task["updated_at"] = utc_now()
    _save_queue(store, queue)
    store.record_event("task.failed", agent_id, entity_type="task", entity_id=task_id,
                       after={"state": task["state"], "effect_state": effect_state}, details={"reason": reason})
    return task


def block_task(store: RuntimeStore, task_id: str, actor: str, reason: str) -> dict[str, Any]:
    if not reason.strip():
        raise AGPError("Blocking a task requires a reason")
    queue = queue_file(store)
    task = get_task(queue, task_id)
    if task.get("state") in TERMINAL_TASK_STATES:
        raise AGPError(f"Cannot block terminal task {task_id}")
    task["state"] = "BLOCKED"
    task["lease"] = None
    task["updated_at"] = utc_now()
    _save_queue(store, queue)
    store.record_event("task.blocked", actor, entity_type="task", entity_id=task_id, after="BLOCKED", details={"reason": reason})
    return task


def unblock_task(store: RuntimeStore, task_id: str, actor: str, reason: str) -> dict[str, Any]:
    if not reason.strip():
        raise AGPError("Unblocking a task requires a reconciliation reason")
    queue = queue_file(store)
    task = get_task(queue, task_id)
    if task.get("state") != "BLOCKED":
        raise AGPError(f"Task {task_id} is {task.get('state')}, expected BLOCKED")
    ready, blockers = dependencies_done(task, task_index(queue))
    if not ready:
        raise AGPError("Task dependencies still lack candidate results: " + ", ".join(blockers))
    task["state"] = "READY"
    task["updated_at"] = utc_now()
    _save_queue(store, queue)
    store.record_event("task.unblocked", actor, entity_type="task", entity_id=task_id, after="READY", details={"reason": reason})
    return task


def recover_expired_leases(store: RuntimeStore, actor: str = "runtime-recovery") -> dict[str, Any]:
    queue = queue_file(store)
    now = datetime.now(UTC)
    stale_grace = int(store.read("runtime-config.json").get("lease", {}).get("stale_grace_seconds", 0))
    recovered = []
    for task in queue.get("work_orders", []):
        if task.get("state") not in ACTIVE_TASK_STATES:
            continue
        expiry = parse_timestamp((task.get("lease") or {}).get("expires_at"))
        if expiry and expiry + timedelta(seconds=stale_grace) > now:
            continue
        before = task["state"]
        if before == "CLAIMED":
            task["state"] = "READY"
            reason = "expired_before_start_no_effect_admitted"
        else:
            task["state"] = "BLOCKED"
            reason = "expired_after_start_requires_effect_reconciliation"
        task["lease"] = None
        task["updated_at"] = utc_now()
        recovered.append({"task_id": task["task_id"], "from": before, "to": task["state"], "reason": reason})
    if recovered:
        _save_queue(store, queue)
        for item in recovered:
            store.record_event("task.lease_reconciled", actor, entity_type="task", entity_id=item["task_id"], after=item["to"], details=item)
    report = {"generated_at": utc_now(), "recovered_count": len(recovered), "recovered": recovered, "next_task": (next_task(queue) or {}).get("task_id")}
    atomic_write_json(store.runtime_dir / "reports" / f"recovery-{report['generated_at'].replace(':', '').replace('-', '')}.json", report)
    return report


def resume_runtime(store: RuntimeStore, *, actor: str, reason: str) -> dict[str, Any]:
    """Explicitly resume claims after a resolved incident and successful checks."""
    if not reason.strip():
        raise AGPError("Resuming production requires a validation and recovery reason")
    state = store.read("run-state.json")
    if state.get("state") != "PAUSED":
        raise AGPError(f"Runtime is {state.get('state')}, expected PAUSED")
    if state.get("incident_id") is not None:
        raise AGPError("The active incident must be resolved or closed before resuming")
    queue = queue_file(store)
    validation = validate_queue(queue)
    if validation["errors"]:
        raise AGPError("Runtime queue is invalid: " + "; ".join(validation["errors"]))
    config = store.read("runtime-config.json")
    if int(config.get("dispatch", {}).get("max_concurrency", 1)) > 1 and validation["warnings"]:
        raise AGPError("Parallel production cannot resume with queue warnings: " + "; ".join(validation["warnings"]))
    active = sorted(task["task_id"] for task in queue.get("work_orders", []) if task.get("state") in ACTIVE_TASK_STATES)
    blocked = sorted(task["task_id"] for task in queue.get("work_orders", []) if task.get("state") == "BLOCKED")
    if active:
        raise AGPError("Recover active leases before resuming: " + ", ".join(active))
    if blocked:
        raise AGPError("Reconcile blocked tasks before resuming: " + ", ".join(blocked))
    state["previous_state"] = "PAUSED"
    state["state"] = "READY"
    state["pause_reason"] = ""
    state["next_safe_action"] = (
        "Select the next READY accepted package."
        if next_task(queue)
        else "Return candidate bundles to the owning plan/gate; no executable READY package remains."
    )
    state["updated_at"] = utc_now()
    store.write("run-state.json", state)
    store.record_event(
        "runtime.resumed", actor, before="PAUSED", after="READY",
        details={"reason": reason, "queue_revision": queue.get("queue_revision")},
    )
    return {
        "state": "READY",
        "reason": reason,
        "queue_revision": queue.get("queue_revision"),
        "next_task": (next_task(queue) or {}).get("task_id"),
    }


def validate_queue(queue: dict[str, Any]) -> dict[str, list[str]]:
    errors, warnings = [], []
    tasks = queue.get("work_orders", [])
    ids = [task.get("task_id") for task in tasks]
    duplicates = sorted(task_id for task_id, count in Counter(ids).items() if task_id and count > 1)
    if duplicates:
        errors.append("Duplicate task IDs: " + ", ".join(duplicates))
    package_ids = [task.get("execution_package_id") for task in tasks]
    duplicate_packages = sorted(value for value, count in Counter(package_ids).items() if value and count > 1)
    if duplicate_packages:
        errors.append("Duplicate execution package IDs: " + ", ".join(duplicate_packages))
    idx = task_index(queue)
    for task in tasks:
        task_id = task.get("task_id", "<missing>")
        if task.get("state") not in TASK_STATES:
            errors.append(f"{task_id}: invalid state {task.get('state')}")
        for key in (
            "state_work_item_id", "execution_package_id", "package_digest", "package_path",
            "evidence_destination", "outcome_class", "content_domain", "artifact_maturity_candidate",
        ):
            if not task.get(key):
                errors.append(f"{task_id}: missing plan-owned foreign key {key}")
        for dependency in task.get("dependencies", []):
            if dependency not in idx:
                errors.append(f"{task_id}: missing dependency {dependency}")
            if dependency == task_id:
                errors.append(f"{task_id}: task depends on itself")
        if task.get("owner_role") == task.get("reconciler_role"):
            warnings.append(f"{task_id}: owner_role and reconciler_role are identical")
        if task.get("state") in ACTIVE_TASK_STATES and not task.get("lease"):
            errors.append(f"{task_id}: active task has no lease")
        if task.get("state") not in ACTIVE_TASK_STATES and task.get("lease"):
            errors.append(f"{task_id}: inactive task retains a lease")
        if not task.get("acceptance_criteria") or not task.get("evidence_requirements"):
            errors.append(f"{task_id}: acceptance/evidence contract is incomplete")
        outcome_class = task.get("outcome_class")
        if outcome_class not in OUTCOME_CLASSES:
            errors.append(f"{task_id}: invalid outcome_class {outcome_class}")
        applicable_profile = [
            item for item in task.get("profile_evidence_requirements", [])
            if outcome_class in item.get("applies_to", []) and item.get("required", False)
        ]
        if not applicable_profile:
            errors.append(f"{task_id}: no required profile evidence applies to {outcome_class}")
        lineage = task.get("successor_lineage") or {}
        if lineage.get("parent_execution_package_id") == task.get("execution_package_id"):
            errors.append(f"{task_id}: successor lineage points to itself")
        if lineage.get("parent_execution_package_id") and (
            not (lineage.get("changed_hypothesis") or "").strip() or not lineage.get("new_evidence_claims")
        ):
            errors.append(f"{task_id}: successor lacks a changed hypothesis or new evidence")
        if outcome_class == "player_visible":
            if not task.get("playable_delta_id") or lineage.get("player_visible_delta") is not True:
                errors.append(f"{task_id}: player-visible work lacks its playable delta identity")
        else:
            if task.get("playable_delta_id") is not None or lineage.get("player_visible_delta") is not False:
                errors.append(f"{task_id}: non-player work claims a playable delta")
            if not (task.get("integration_checkpoint") or "").strip():
                errors.append(f"{task_id}: non-player work lacks an integration checkpoint")
        style = task.get("style_preflight") or {}
        if task.get("content_domain") in {"art", "content"} and style.get("phase") == "not_applicable":
            errors.append(f"{task_id}: art/content work lacks style preflight")
        if style.get("phase") == "batch" and (
            style.get("lock_status") != "locked" or not style.get("canary_evidence_ref") or not style.get("fixed_state_review_ref")
        ):
            errors.append(f"{task_id}: art/content batch lacks a locked Style Bible proof")
        budget = task.get("evidence_budget") or {}
        if budget.get("mode") not in {"signal", "hard"} or not budget.get("dedup_key") or not budget.get("reproduction_recipe"):
            errors.append(f"{task_id}: evidence budget contract is incomplete")
    cycle = dependency_cycle(tasks)
    if cycle:
        errors.append("Dependency cycle: " + " -> ".join(cycle))
    warnings.extend(path_ownership_warnings(tasks))
    return {"errors": errors, "warnings": warnings}


def dependency_cycle(tasks: list[dict[str, Any]]) -> list[str]:
    graph = {task.get("task_id"): list(task.get("dependencies", [])) for task in tasks if task.get("task_id")}
    visiting, visited, stack = set(), set(), []

    def visit(node: str) -> list[str]:
        if node in visiting:
            start = stack.index(node) if node in stack else 0
            return stack[start:] + [node]
        if node in visited:
            return []
        visiting.add(node)
        stack.append(node)
        for dependency in graph.get(node, []):
            if dependency in graph:
                found = visit(dependency)
                if found:
                    return found
        stack.pop()
        visiting.remove(node)
        visited.add(node)
        return []

    for node in graph:
        found = visit(node)
        if found:
            return found
    return []


def _boundary_base(value: str) -> str:
    normalized = value.replace("\\", "/").rstrip("/")
    wildcard = min([index for index in (normalized.find("*"), normalized.find("?"), normalized.find("[")) if index >= 0], default=len(normalized))
    return normalized[:wildcard].rstrip("/")


def path_ownership_warnings(tasks: list[dict[str, Any]]) -> list[str]:
    active = [task for task in tasks if task.get("state") in {"READY", *ACTIVE_TASK_STATES}]
    warnings = []
    for index, left in enumerate(active):
        for right in active[index + 1:]:
            overlaps = []
            for first in left.get("write_boundary", []):
                for second in right.get("write_boundary", []):
                    first_base, second_base = _boundary_base(first), _boundary_base(second)
                    if first_base and second_base and (first_base == second_base or first_base.startswith(second_base + "/") or second_base.startswith(first_base + "/")):
                        overlaps.append(f"{first} <> {second}")
            if overlaps:
                warnings.append(f"Concurrent write-boundary overlap {left['task_id']} / {right['task_id']}: " + ", ".join(overlaps))
    return warnings


def build_status(store: RuntimeStore) -> dict[str, Any]:
    state = store.read("run-state.json")
    queue = queue_file(store)
    config = store.read("runtime-config.json")
    dispatch = config.get("dispatch", {})
    handoff = store.read("plan-handoff.json", {})
    observations = []
    results_dir = store.runtime_dir / "task-results"
    if results_dir.exists():
        for path in sorted(results_dir.glob("*.json")):
            result = load_json(path)
            observation = result.get("artifact_maturity_observation")
            if observation:
                observations.append({
                    "task_id": result.get("task_id"),
                    "status": result.get("status"),
                    **observation,
                })
    return {
        "project_id": state.get("project_id"),
        "authority": state.get("authority"),
        "state": state.get("state"),
        "projected_stage": state.get("projected_stage"),
        "projected_milestone_id": state.get("projected_milestone_id"),
        "plan_handoff_id": state.get("plan_handoff_id"),
        "plan_baseline_hash": state.get("plan_baseline_hash"),
        "build": state.get("build", {}),
        "next_safe_action": state.get("next_safe_action", ""),
        "queue": queue_summary(queue),
        "convergence_signals": convergence_signals(queue),
        "artifact_maturity": {
            "plan_authority": handoff.get("artifact_maturity", {}),
            "candidate_observations": observations,
            "runner_can_promote": False,
        },
        "production_profile": dispatch.get("profile", "UNBOUND"),
        "profile_evidence_requirements": dispatch.get("profile_evidence_requirements", []),
        "max_concurrency": dispatch.get("max_concurrency", 1),
        "authorization_scope": config.get("authority", {}).get("authorization_scope"),
        "next_task": next_task(queue),
        "incident_id": state.get("incident_id"),
        "last_snapshot_id": state.get("last_snapshot_id"),
        "updated_at": state.get("updated_at"),
    }
