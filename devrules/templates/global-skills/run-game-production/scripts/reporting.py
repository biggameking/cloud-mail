#!/usr/bin/env python3
"""Operational dashboard and compact cross-session handoff generation."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from agp_core import RuntimeStore, atomic_write_json, safe_relpath, utc_now
from cost_manager import cost_report
from doc_governance import check_documents
from evidence_manager import evidence_report
from runtime_engine import ACTIVE_TASK_STATES, build_status


def generate_dashboard(store: RuntimeStore) -> tuple[Path, dict[str, Any]]:
    status = build_status(store)
    evidence = evidence_report(store)
    costs = cost_report(store)
    product_progress = evidence.get("product_progress", {
        "player_visible": 0, "enabling": 0, "risk_reduction": 0,
        "maintenance": 0, "unknown": 0, "no_player_progress_ratio": None,
    })
    payload = {
        "generated_at": utc_now(),
        "authority": "operational_projection_only",
        "status": status,
        "costs": costs,
        "evidence": evidence,
        # Product progress is a separate observation from queue throughput.
        "product_progress": product_progress,
        "artifact_maturity": status.get("artifact_maturity", {
            "plan_authority": {}, "candidate_observations": [], "runner_can_promote": False,
        }),
        "evidence_maturity": evidence.get("artifact_maturity", {
            "observations": {}, "highest_observed": None, "is_observation_only": True,
        }),
        "documents": check_documents(store),
    }
    json_path = store.runtime_dir / "reports" / "production-dashboard.json"
    atomic_write_json(json_path, payload)
    queue = status.get("queue") or {}
    states = queue.get("states") or {}
    candidate_rate = queue.get("candidate_rate", 0.0) or 0.0
    outcomes = evidence.get("economics", {}).get("outcome_classes", {})
    economy = evidence.get("economics", {})
    cost_economy = costs.get("evidence_economics", {})
    lines = [
        "# Game Production Runtime Dashboard", "",
        "> Operational projection only. Project progress and gate acceptance remain plan-owned.", "",
        f"- Generated: {payload['generated_at']}",
        f"- Runtime state: **{status.get('state', 'unknown')}**",
        f"- Plan handoff: `{status.get('plan_handoff_id') or 'missing'}`",
        f"- Plan baseline: `{status.get('plan_baseline_hash') or 'missing'}`",
        f"- Projected stage / milestone: {status.get('projected_stage', '')} / {status.get('projected_milestone_id', '')}",
        f"- Production profile / max concurrency: `{status.get('production_profile', 'UNBOUND')}` / {status.get('max_concurrency', '')}",
        f"- Build observation: `{(status.get('build') or {}).get('git_sha') or 'unversioned'}`; dirty={(status.get('build') or {}).get('dirty')}",
        f"- Next safe action: {status.get('next_safe_action', 'Validate and reconcile the runtime.')}", "",
        "## Operational queue", "",
        "| Ready | Claimed | Running | Reconciling | Candidate-ready | Blocked | Candidate rate |",
        "|---:|---:|---:|---:|---:|---:|---:|",
        f"| {states.get('READY', 0)} | {states.get('CLAIMED', 0)} | {states.get('RUNNING', 0)} | {states.get('RECONCILING', 0)} | {states.get('CANDIDATE_READY', 0)} | {states.get('BLOCKED', 0)} | {candidate_rate:.1%} |",
        "", "## Product progress observations", "",
        "> These are candidate observations only. They do not promote plan maturity or accept a gate.", "",
        "| Outcome class | Count | Valid | Observed bytes | Duration seconds | Attempts |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for outcome in ("player_visible", "enabling", "risk_reduction", "maintenance", "unknown"):
        values = outcomes.get(outcome, {"count": 0, "valid": 0, "observed_bytes": 0, "duration_seconds": 0, "attempts": 0})
        lines.append(
            f"| {outcome} | {values.get('count', 0)} | {values.get('valid', 0)} | "
            f"{values.get('observed_bytes', 0)} | {values.get('duration_seconds', 0)} | {values.get('attempts', 0)} |"
        )
    lines += [
        "", f"- No-player-progress ratio (descriptive): {product_progress.get('no_player_progress_ratio', 'unknown')}",
        f"- Plan-owned artifact maturity: `{payload['artifact_maturity'].get('plan_authority', {}).get('current', 'unknown')}` -> `{payload['artifact_maturity'].get('plan_authority', {}).get('target', 'unknown')}`",
        f"- Highest evidence observation: `{payload['evidence_maturity'].get('highest_observed') or 'none'}` (not accepted)",
        f"- Runner can promote maturity: {payload['artifact_maturity'].get('runner_can_promote', False)}",
        "", "## Evidence economy", "",
        f"- Expected bytes (known): {economy.get('expected_bytes', 'unknown')}",
        f"- Observed bytes: {economy.get('observed_bytes', 0)}",
        f"- Deduplicated observed bytes: {economy.get('deduplicated_observed_bytes', 0)}",
        f"- Duration / attempts: {economy.get('duration_seconds', 0)} seconds / {economy.get('attempts', 0)}",
        f"- Cost ledger observed bytes: {cost_economy.get('observed_bytes', 0)}",
        "", "## Operational evidence and cost", "",
        f"- Evidence: {evidence.get('valid', 0)} valid / {evidence.get('total', 0)} total",
        f"- Cost entries: {costs.get('entry_count', 0)}",
        f"- Spend observations: `{costs.get('by_currency', {})}`",
        f"- Budget warning: {costs.get('over_budget')}",
        f"- Document projection: {'healthy' if payload['documents']['healthy'] else 'attention required'}",
    ]
    if status.get("next_task"):
        task = status["next_task"]
        lines += ["", "## Next accepted package", "",
                  f"- Runtime task: `{task.get('task_id', '')}`",
                  f"- State work item / execution package: `{task.get('state_work_item_id', '')}` / `{task.get('execution_package_id', '')}`",
                  f"- Outcome: {task.get('player_outcome', 'unspecified')}"]
    if status.get("convergence_signals"):
        lines += ["", "## Convergence review signals", "",
                  "> Signals request plan review; they are not automatic numeric gates.", ""]
        lines += [
            f"- `{signal.get('code')}`: {signal.get('reason')} Action: {signal.get('recommended_action')}"
            for signal in status["convergence_signals"]
        ]
    md_path = store.runtime_dir / "reports" / "production-dashboard.md"
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return md_path, payload


def generate_handoff(store: RuntimeStore, *, actor: str, note: str = "") -> Path:
    status = build_status(store)
    evidence = evidence_report(store)
    economy = evidence.get("economics", {})
    queue = store.read("work-orders.json", {"work_orders": []})
    active = [task for task in queue.get("work_orders", []) if task.get("state") in ACTIVE_TASK_STATES]
    attempted = [task for task in queue.get("work_orders", []) if int(task.get("attempt", 0)) > 0 and task.get("state") != "CANDIDATE_READY"]
    path = store.runtime_dir / "context" / "HANDOFF.md"
    lines = [
        "# Game Production Runtime Handoff", "",
        "> This handoff resumes operations; it cannot change the plan or accept a gate.", "",
        f"- Generated: {utc_now()}",
        f"- Generated by: {actor}",
        f"- Runtime state: {status.get('state', 'unknown')}",
        f"- Plan handoff / baseline: `{status.get('plan_handoff_id', '')}` / `{status.get('plan_baseline_hash', '')}`",
        f"- Projected stage / milestone: {status.get('projected_stage', '')} / {status.get('projected_milestone_id', '')}",
        f"- Production profile / max concurrency: `{status.get('production_profile', 'UNBOUND')}` / {status.get('max_concurrency', '')}",
        f"- Incident / snapshot: {status.get('incident_id')} / {status.get('last_snapshot_id')}",
        f"- Candidate rate: {(status.get('queue') or {}).get('candidate_rate', 0.0):.1%}",
        f"- Player-visible / no-progress ratio: {evidence.get('product_progress', {}).get('player_visible', 0)} / {evidence.get('product_progress', {}).get('no_player_progress_ratio', 'unknown')}",
        f"- Evidence bytes / duration / attempts: {economy.get('observed_bytes', 0)} / {economy.get('duration_seconds', 0)} / {economy.get('attempts', 0)}", "",
        "## Active leases", "",
    ]
    lines += [
        f"- `{task['task_id']}` `{task['state_work_item_id']}` / `{task['execution_package_id']}` — {task['state']} — agent={(task.get('lease') or {}).get('agent_id')} — generation={(task.get('lease') or {}).get('generation')} — expires={(task.get('lease') or {}).get('expires_at')}"
        for task in active
    ] or ["- none"]
    lines += ["", "## Attempts requiring attention", ""]
    lines += [f"- `{task['task_id']}` attempt={task.get('attempt')} state={task.get('state')}" for task in attempted] or ["- none"]
    lines += ["", "## Protected facts", "",
              "- The plan baseline, stage, package scope, write boundary, capability locks, and gate owner are upstream authority.",
              "- Candidate-ready is not accepted; return evidence to the owning plan/gate.",
              "- Do not commit, merge, push, spend, run providers, release, or mutate this Skill by implication.",
              "", "## Next safe action", "", status.get("next_safe_action") or "Validate and reconcile the runtime."]
    if status.get("next_task"):
        lines += [f"- Next package: `{status['next_task'].get('execution_package_id', '')}` via `$develop-game`."]
    if note:
        lines += ["", "## Operator note", "", note]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    store.record_event("context.handoff_generated", actor, entity_type="context", entity_id="HANDOFF", after={"path": safe_relpath(path, store.project_root)})
    return path
