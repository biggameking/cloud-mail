#!/usr/bin/env python3
"""Planner change requests and operational incident lifecycle operations."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from agp_core import AGPError, RuntimeStore, atomic_write_json, load_json, utc_now


def create_project_observation(store: RuntimeStore, *, actor: str, problem: str, context: str,
                               root_cause: str, pattern: str, counterexample: str,
                               evidence_ids: list[str], regression_guard: str,
                               confidence: str = "medium", ttl_days: int = 90) -> dict[str, Any]:
    """Record a project-only learning candidate; never mutate the global Skill."""
    required_text = {
        "problem": problem, "context": context, "root_cause": root_cause,
        "pattern": pattern, "counterexample": counterexample, "regression_guard": regression_guard,
    }
    missing = [name for name, value in required_text.items() if not value.strip()]
    if missing:
        raise AGPError("Project observation is missing: " + ", ".join(missing))
    if not evidence_ids:
        raise AGPError("Project observation requires at least one registered evidence identity")
    if confidence not in {"low", "medium", "high"}:
        raise AGPError("Observation confidence must be low, medium, or high")
    if ttl_days < 1:
        raise AGPError("Observation expiry must be at least one day in the future")
    config = store.read("runtime-config.json")
    timestamp = utc_now()
    observation_id = f"OBS-{timestamp.replace(':', '').replace('-', '')}"
    expires_at = (datetime.now(timezone.utc) + timedelta(days=ttl_days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    observation = {
        "schema_version": "1.0.0",
        "observation_id": observation_id,
        "project_id": config.get("project", {}).get("id", "unknown"),
        **required_text,
        "evidence_ids": list(dict.fromkeys(evidence_ids)),
        "confidence": confidence,
        "expires_at": expires_at,
        "promotion_status": "project_only",
        "global_skill_mutation_allowed": False,
        "created_at": timestamp,
    }
    destination = store.memory_dir / "observations" / f"{observation_id}.json"
    atomic_write_json(destination, observation)
    store.record_event(
        "observation.project_recorded", actor, entity_type="project-observation",
        entity_id=observation_id,
        after={"path": str(destination), "confidence": confidence, "expires_at": expires_at},
        details={"global_skill_mutation_allowed": False},
    )
    return observation


def create_change_request(store: RuntimeStore, *, actor: str, domain: str, authority: str,
                          problem: str, recommended_option: str, options: list[dict[str, Any]] | None = None,
                          evidence_ids: list[str] | None = None, impact: dict[str, Any] | None = None,
                          trigger: dict[str, Any] | None = None) -> dict[str, Any]:
    config = store.read("runtime-config.json")
    timestamp = utc_now().replace(":", "").replace("-", "")
    request_id = f"CR-{timestamp}"
    normalized_options = options or [{
        "option_id": "A", "description": recommended_option,
        "pros": [], "cons": [], "cost": {}, "risk": [],
    }]
    request = {
        "schema_version": "1.0.0", "request_id": request_id, "status": "DRAFT",
        "project_id": config.get("project", {}).get("id", "unknown"), "requested_by": actor,
        "domain": domain, "current_authority": authority, "problem": problem,
        "trigger": trigger or {"kind": "manual", "signals": [], "automatic_threshold_used": False},
        "evidence_ids": list(dict.fromkeys(evidence_ids or [])),
        "options": normalized_options, "recommended_option": normalized_options[0]["option_id"],
        "impact": impact or {}, "approval_required": True, "decision": {}, "created_at": utc_now(), "updated_at": None,
    }
    path = store.runtime_dir / "change-requests" / f"{request_id}.json"
    atomic_write_json(path, request)
    state = store.read("run-state.json")
    state["previous_state"] = state.get("state")
    state["state"] = "CHANGE_REQUESTED"
    state["next_safe_action"] = f"Resolve {request_id} through $plan-game-production before affected work continues."
    state["updated_at"] = utc_now()
    store.write("run-state.json", state)
    store.record_event("change_request.created", actor, entity_type="change-request", entity_id=request_id,
                       after={"domain": domain, "authority": authority, "path": str(path)})
    return request


def open_incident(store: RuntimeStore, *, actor: str, severity: str, title: str, impact: str,
                  reproduction: list[str] | None = None) -> dict[str, Any]:
    severity = severity.upper()
    if severity not in {"SEV0", "SEV1", "SEV2", "SEV3"}:
        raise AGPError("Severity must be SEV0, SEV1, SEV2, or SEV3")
    state = store.read("run-state.json")
    timestamp = utc_now().replace(":", "").replace("-", "")
    incident_id = f"INC-{timestamp}"
    incident = {
        "schema_version": "1.0.0", "incident_id": incident_id, "project_id": state.get("project_id", "unknown"),
        "severity": severity, "status": "OPEN", "title": title, "impact": impact, "commander": actor,
        "build": state.get("build", {}), "reproduction": reproduction or [],
        "timeline": [{"at": utc_now(), "actor": actor, "event": "Incident opened; new task claims paused."}],
        "containment": ["Pause new task claims and preserve runtime/build evidence."],
        "root_cause": "", "rejected_hypotheses": [], "recovery_decision": "",
        "verification_evidence_ids": [], "lesson_ids": [], "created_at": utc_now(), "updated_at": utc_now(),
    }
    path = store.runtime_dir / "incidents" / f"{incident_id}.json"
    atomic_write_json(path, incident)
    state["previous_state"] = state.get("state")
    state["state"] = "INCIDENT"
    state["incident_id"] = incident_id
    state["next_safe_action"] = f"Contain and reproduce {incident_id}; do not claim new work."
    state["updated_at"] = utc_now()
    store.write("run-state.json", state)
    store.record_event("incident.opened", actor, entity_type="incident", entity_id=incident_id,
                       after={"severity": severity, "title": title, "impact": impact})
    return incident


def update_incident(store: RuntimeStore, incident_id: str, *, actor: str, status: str,
                    note: str, root_cause: str = "", recovery_decision: str = "") -> dict[str, Any]:
    path = store.runtime_dir / "incidents" / f"{incident_id}.json"
    if not path.exists():
        raise AGPError(f"Unknown incident: {incident_id}")
    incident = load_json(path)
    status = status.upper()
    if status not in {"OPEN", "CONTAINED", "RECOVERING", "RESOLVED", "CLOSED"}:
        raise AGPError("Invalid incident status")
    before = incident.get("status")
    incident["status"] = status
    incident.setdefault("timeline", []).append({"at": utc_now(), "actor": actor, "event": note})
    if root_cause:
        incident["root_cause"] = root_cause
    if recovery_decision:
        incident["recovery_decision"] = recovery_decision
    incident["updated_at"] = utc_now()
    atomic_write_json(path, incident)
    state = store.read("run-state.json")
    if status in {"RESOLVED", "CLOSED"} and state.get("incident_id") == incident_id:
        state["previous_state"] = "INCIDENT"
        state["state"] = "PAUSED"
        state["incident_id"] = None
        state["next_safe_action"] = "Run recover, validate and affected regressions before resuming task claims."
        state["updated_at"] = utc_now()
        store.write("run-state.json", state)
    store.record_event("incident.updated", actor, entity_type="incident", entity_id=incident_id,
                       before=before, after=status, details={"note": note})
    return incident
