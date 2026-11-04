#!/usr/bin/env python3
"""AGP v3 — project-local operational runner for accepted game packages."""
from __future__ import annotations

from pathlib import Path
from typing import Any
import argparse
import json
import sys

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from agp_core import AGPError, RuntimeStore, json_print, load_json, utc_now
from bootstrap_runtime import handoff_queue_projection_errors, ingest_handoff, init_runtime
from cost_manager import add_cost, cost_report
from doc_governance import check_documents, snapshot_documents
from evidence_manager import evidence_report, register_evidence, verify_all_evidence, verify_evidence
from governance_ops import create_change_request, create_project_observation, open_incident, update_incident
from reporting import generate_dashboard, generate_handoff
from runtime_engine import (block_task, build_status, claim_task, convergence_signals, fail_task, get_task,
                            heartbeat_task, next_task, queue_file, reconcile_task,
                            recover_expired_leases, replace_queue_projection,
                            resume_runtime, start_task, submit_task, unblock_task,
                            validate_queue)
from snapshot_manager import create_snapshot, verify_snapshot
from validate_package import validate_instance, validate_runtime, validate_skill

VERSION = "3.0.0"


def _store(args: argparse.Namespace) -> RuntimeStore:
    return RuntimeStore(Path(args.project_root), Path(__file__).resolve().parents[1])


def _json_arg(value: str | None) -> dict[str, Any]:
    if not value:
        return {}
    path = Path(value)
    if path.exists():
        data = load_json(path)
    else:
        try:
            data = json.loads(value)
        except json.JSONDecodeError as exc:
            raise AGPError(f"Expected a JSON object or file path: {value}") from exc
    if not isinstance(data, dict):
        raise AGPError("Expected a JSON object")
    return data


def _seed(value: str | None) -> int | str | None:
    if value is None:
        return None
    try:
        return int(value)
    except ValueError:
        return value


def _structured_arg(value: str | None) -> Any:
    if value is None:
        return None
    path = Path(value)
    try:
        if path.exists() and path.is_file():
            return load_json(path)
    except OSError:
        pass
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return value


def cmd_init(args: argparse.Namespace) -> Any:
    return init_runtime(
        _store(args), project_name=args.project_name, project_id=args.project_id,
        engine=args.engine, platform=args.platform,
        handoff_path=Path(args.handoff) if args.handoff else None,
        actor=args.actor, force=False,
    )


def cmd_validate(args: argparse.Namespace) -> Any:
    store = _store(args)
    runtime = validate_runtime(store)
    skill = validate_skill(store.skill_root)
    return {"valid": runtime["valid"] and skill["valid"], "runtime": runtime, "skill": skill}


def cmd_status(args: argparse.Namespace) -> Any:
    store = _store(args)
    if args.refresh_build:
        with store.locked():
            store.refresh_build_identity()
    return build_status(store)


def cmd_next(args: argparse.Namespace) -> Any:
    store = _store(args)
    queue = queue_file(store)
    validation = validate_queue(queue)
    if validation["errors"]:
        raise AGPError("Queue is invalid: " + "; ".join(validation["errors"]))
    task = next_task(queue)
    return {
        "next_task": task,
        "reason": "declared priority, declared risk signal, attempt, then stable task ID" if task else "no executable READY package",
        "warnings": validation["warnings"],
    }


def cmd_recover(args: argparse.Namespace) -> Any:
    store = _store(args)
    with store.locked():
        return recover_expired_leases(store, actor=args.actor)


def cmd_resume(args: argparse.Namespace) -> Any:
    store = _store(args)
    with store.locked():
        return resume_runtime(store, actor=args.actor, reason=args.reason)


def cmd_plan(args: argparse.Namespace) -> Any:
    if args.plan_action != "ingest":
        raise AGPError("Unknown plan action")
    return ingest_handoff(_store(args), Path(args.handoff), actor=args.actor)


def _validate_queue_authority(store: RuntimeStore, incoming: dict[str, Any]) -> None:
    handoff = store.read("plan-handoff.json")
    errors = handoff_queue_projection_errors(handoff, incoming)
    if errors:
        raise AGPError("Queue changes the accepted plan projection: " + "; ".join(errors))


def cmd_queue(args: argparse.Namespace) -> Any:
    store = _store(args)
    if args.queue_action == "show":
        queue = queue_file(store)
        return {"validation": validate_queue(queue), "queue": queue}
    incoming = load_json(Path(args.file).resolve())
    schema_errors = validate_instance(incoming, load_json(store.schemas_dir / "work-orders.schema.json"))
    queue_errors = validate_queue(incoming)
    if schema_errors or queue_errors["errors"]:
        raise AGPError("Invalid queue: " + "; ".join(schema_errors + queue_errors["errors"]))
    _validate_queue_authority(store, incoming)
    config = store.read("runtime-config.json")
    if int(config.get("dispatch", {}).get("max_concurrency", 1)) > 1 and queue_errors["warnings"]:
        raise AGPError("Parallel queue has unresolved warnings: " + "; ".join(queue_errors["warnings"]))
    with store.locked():
        existing = queue_file(store)
        active = sorted(item["task_id"] for item in existing.get("work_orders", [])
                        if item.get("state") in {"CLAIMED", "RUNNING", "RECONCILING"})
        if active:
            raise AGPError("Queue load cannot rewrite active leases: " + ", ".join(active))
        terminals = {item["task_id"]: item["state"] for item in existing.get("work_orders", [])
                     if item.get("state") in {"CANDIDATE_READY", "CANCELLED", "SUPERSEDED"}}
        incoming_index = {item["task_id"]: item for item in incoming.get("work_orders", [])}
        conflicts = [task_id for task_id, state in terminals.items()
                     if task_id not in incoming_index or incoming_index[task_id].get("state") != state]
        if conflicts:
            raise AGPError("Queue load would rewrite terminal history: " + ", ".join(sorted(conflicts)))
        if existing.get("work_orders") and not args.replace:
            raise AGPError("Queue already exists; review a snapshot and pass --replace for a compatible operational revision")
        replace_queue_projection(store, incoming, args.actor)
    return {"loaded": True, "task_count": len(incoming["work_orders"]), "warnings": queue_errors["warnings"]}


def cmd_task(args: argparse.Namespace) -> Any:
    store = _store(args)
    if args.task_action == "show":
        return get_task(queue_file(store), args.task_id)
    with store.locked():
        if args.task_action == "claim":
            return claim_task(store, args.task_id, args.agent)
        if args.task_action == "start":
            return start_task(store, args.task_id, args.agent, args.lease_token)
        if args.task_action == "heartbeat":
            return heartbeat_task(store, args.task_id, args.agent, args.lease_token)
        if args.task_action == "submit":
            task, result = submit_task(store, args.task_id, args.agent, summary=args.summary,
                                       receipt_path=Path(args.receipt), evidence_ids=args.evidence or [],
                                       lease_token=args.lease_token)
            return {"task": task, "result": result}
        if args.task_action == "reconcile":
            task, result = reconcile_task(store, args.task_id, args.reviewer, args.decision, reason=args.reason)
            return {"task": task, "result": result}
        if args.task_action == "fail":
            return fail_task(store, args.task_id, args.agent, args.reason,
                             effect_state=args.effect_state, lease_token=args.lease_token)
        if args.task_action == "block":
            return block_task(store, args.task_id, args.actor, args.reason)
        if args.task_action == "unblock":
            return unblock_task(store, args.task_id, args.actor, args.reason)
    raise AGPError(f"Unknown task action: {args.task_action}")


def cmd_docs(args: argparse.Namespace) -> Any:
    store = _store(args)
    if args.docs_action == "check":
        return check_documents(store)
    with store.locked():
        return snapshot_documents(store, args.actor)


def cmd_evidence(args: argparse.Namespace) -> Any:
    store = _store(args)
    if args.evidence_action == "report":
        return evidence_report(store)
    with store.locked():
        if args.evidence_action == "register":
            return register_evidence(
                store, claim=args.claim, evidence_type=args.type, artifact=Path(args.artifact), actor=args.actor,
                task_id=args.task, platform=args.platform, hardware=args.hardware, os_name=args.os,
                engine=args.engine, engine_version=args.engine_version, tool=args.tool, tool_version=args.tool_version,
                seed=_seed(args.seed), scene_or_fixture=args.scene_or_fixture, camera=args.camera,
                state_predicate=args.state_predicate, state_reached=not args.state_not_reached,
                claim_scope=args.claim_scope, metrics=_json_arg(args.metrics), valid=None,
                expected_bytes=args.expected_bytes, duration_seconds=args.duration_seconds,
                attempts=args.attempts, retention_class=args.retention_class,
                dedup_key=args.dedup_key, raw_evidence_policy=args.raw_evidence_policy,
                reproduction_recipe=_structured_arg(args.reproduction_recipe),
                product_delta=_structured_arg(args.product_delta),
                product_delta_id=args.playable_delta_id, outcome_class=args.outcome_class,
                risk_reduction=_structured_arg(args.risk_reduction),
                artifact_maturity_observation=args.artifact_maturity_observation,
            )
        if args.all:
            return verify_all_evidence(store, args.actor)
        return verify_evidence(store, args.evidence_id, args.actor)


def cmd_snapshot(args: argparse.Namespace) -> Any:
    store = _store(args)
    if args.snapshot_action == "verify":
        return verify_snapshot(store, args.snapshot_id)
    with store.locked(ttl_seconds=600):
        return create_snapshot(store, actor=args.actor, reason=args.reason, include_evidence=args.include_evidence)


def cmd_cost(args: argparse.Namespace) -> Any:
    store = _store(args)
    if args.cost_action == "report":
        return cost_report(store)
    with store.locked():
        return add_cost(store, actor=args.actor, category=args.category, description=args.description,
                        quantity=args.quantity, unit=args.unit, unit_cost=args.unit_cost, currency=args.currency,
                        milestone_id=args.milestone, task_id=args.task, asset_id=args.asset,
                        source=args.source, notes=args.notes,
                        expected_bytes=args.expected_bytes, observed_bytes=args.observed_bytes,
                        duration_seconds=args.duration_seconds, attempts=args.attempts,
                        retention_class=args.retention_class, dedup_key=args.dedup_key,
                        raw_evidence_policy=args.raw_evidence_policy,
                        reproduction_recipe=_structured_arg(args.reproduction_recipe),
                        product_delta_id=args.playable_delta_id, outcome_class=args.outcome_class,
                        risk_reduction=_structured_arg(args.risk_reduction),
                        artifact_maturity_observation=args.artifact_maturity_observation)


def cmd_dashboard(args: argparse.Namespace) -> Any:
    path, payload = generate_dashboard(_store(args))
    return {"path": str(path), "payload": payload}


def cmd_handoff(args: argparse.Namespace) -> Any:
    return {"path": str(generate_handoff(_store(args), actor=args.actor, note=args.note))}


def cmd_change_request(args: argparse.Namespace) -> Any:
    store = _store(args)
    with store.locked():
        return create_change_request(store, actor=args.actor, domain=args.domain, authority=args.authority,
                                     problem=args.problem, recommended_option=args.recommendation)


def cmd_observe(args: argparse.Namespace) -> Any:
    store = _store(args)
    with store.locked():
        return create_project_observation(
            store, actor=args.actor, problem=args.problem, context=args.context,
            root_cause=args.root_cause, pattern=args.pattern, counterexample=args.counterexample,
            evidence_ids=args.evidence, regression_guard=args.regression_guard,
            confidence=args.confidence, ttl_days=args.ttl_days,
        )


def cmd_replan(args: argparse.Namespace) -> Any:
    store = _store(args)
    with store.locked():
        signals = convergence_signals(queue_file(store))
        if not signals:
            raise AGPError("No current convergence signal justifies a plan change request")
        handoff = store.read("plan-handoff.json")
        codes = ", ".join(item["code"] for item in signals)
        return create_change_request(
            store,
            actor=args.actor,
            domain="production-convergence",
            authority=handoff.get("plan_baseline", {}).get("source", "plan-game-production"),
            problem=f"The operational queue emitted convergence signals: {codes}.",
            recommended_option="Return the evidence and outcome gap to plan-game-production; do not synthesize another successor package inside the runner.",
            impact={"queue_revision": queue_file(store).get("queue_revision"), "signal_count": len(signals)},
            trigger={"kind": "convergence-review", "signals": signals, "automatic_threshold_used": False},
        )


def cmd_incident(args: argparse.Namespace) -> Any:
    store = _store(args)
    with store.locked():
        if args.incident_action == "open":
            return open_incident(store, actor=args.actor, severity=args.severity, title=args.title,
                                 impact=args.impact, reproduction=args.reproduction or [])
        return update_incident(store, args.incident_id, actor=args.actor, status=args.status, note=args.note,
                               root_cause=args.root_cause, recovery_decision=args.recovery_decision)


def cmd_selftest(args: argparse.Namespace) -> Any:
    from selftest import run_selftest
    return run_selftest(keep=args.keep)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", default=".")
    parser.add_argument("--version", action="version", version=VERSION)
    sub = parser.add_subparsers(dest="command", required=True)

    item = sub.add_parser("init"); item.add_argument("--project-name", required=True); item.add_argument("--project-id"); item.add_argument("--engine", default="unknown"); item.add_argument("--platform", default="unknown"); item.add_argument("--handoff"); item.add_argument("--actor", default="production-runner"); item.set_defaults(func=cmd_init)
    item = sub.add_parser("validate"); item.set_defaults(func=cmd_validate)
    item = sub.add_parser("status"); item.add_argument("--refresh-build", action="store_true"); item.set_defaults(func=cmd_status)
    item = sub.add_parser("next"); item.set_defaults(func=cmd_next)
    item = sub.add_parser("recover"); item.add_argument("--actor", default="runtime-recovery"); item.set_defaults(func=cmd_recover)
    item = sub.add_parser("resume"); item.add_argument("--reason", required=True); item.add_argument("--actor", default="production-runner"); item.set_defaults(func=cmd_resume)

    item = sub.add_parser("plan"); actions = item.add_subparsers(dest="plan_action", required=True)
    action = actions.add_parser("ingest"); action.add_argument("--handoff", required=True); action.add_argument("--actor", default="production-runner"); action.set_defaults(func=cmd_plan)

    item = sub.add_parser("queue"); actions = item.add_subparsers(dest="queue_action", required=True)
    action = actions.add_parser("show"); action.set_defaults(func=cmd_queue)
    action = actions.add_parser("load"); action.add_argument("--file", required=True); action.add_argument("--replace", action="store_true"); action.add_argument("--actor", default="production-runner"); action.set_defaults(func=cmd_queue)

    item = sub.add_parser("task"); actions = item.add_subparsers(dest="task_action", required=True)
    action = actions.add_parser("show"); action.add_argument("task_id"); action.set_defaults(func=cmd_task)
    action = actions.add_parser("claim"); action.add_argument("task_id"); action.add_argument("--agent", required=True); action.set_defaults(func=cmd_task)
    action = actions.add_parser("start"); action.add_argument("task_id"); action.add_argument("--agent", required=True); action.add_argument("--lease-token"); action.set_defaults(func=cmd_task)
    action = actions.add_parser("heartbeat"); action.add_argument("task_id"); action.add_argument("--agent", required=True); action.add_argument("--lease-token"); action.set_defaults(func=cmd_task)
    action = actions.add_parser("submit"); action.add_argument("task_id"); action.add_argument("--agent", required=True); action.add_argument("--summary", required=True); action.add_argument("--receipt", required=True); action.add_argument("--evidence", action="append"); action.add_argument("--lease-token"); action.set_defaults(func=cmd_task)
    action = actions.add_parser("reconcile"); action.add_argument("task_id"); action.add_argument("--reviewer", required=True); action.add_argument("--decision", choices=["candidate", "retry", "block"], required=True); action.add_argument("--reason", required=True); action.set_defaults(func=cmd_task)
    action = actions.add_parser("fail"); action.add_argument("task_id"); action.add_argument("--agent", required=True); action.add_argument("--reason", required=True); action.add_argument("--effect-state", choices=["absent", "idempotent", "candidate_recorded", "uncertain"], required=True); action.add_argument("--lease-token"); action.set_defaults(func=cmd_task)
    for name in ("block", "unblock"):
        action = actions.add_parser(name); action.add_argument("task_id"); action.add_argument("--actor", required=True); action.add_argument("--reason", required=True); action.set_defaults(func=cmd_task)

    item = sub.add_parser("docs"); actions = item.add_subparsers(dest="docs_action", required=True)
    action = actions.add_parser("check"); action.set_defaults(func=cmd_docs)
    action = actions.add_parser("snapshot"); action.add_argument("--actor", default="production-runner"); action.set_defaults(func=cmd_docs)

    item = sub.add_parser("evidence"); actions = item.add_subparsers(dest="evidence_action", required=True)
    action = actions.add_parser("register"); action.add_argument("--claim", required=True); action.add_argument("--type", required=True); action.add_argument("--artifact", required=True); action.add_argument("--task"); action.add_argument("--platform", default="unknown"); action.add_argument("--hardware", default=""); action.add_argument("--os", default=""); action.add_argument("--engine", default=""); action.add_argument("--engine-version", default=""); action.add_argument("--tool", default="manual"); action.add_argument("--tool-version", default=""); action.add_argument("--seed"); action.add_argument("--scene-or-fixture", default=""); action.add_argument("--camera", default=""); action.add_argument("--state-predicate", default=""); action.add_argument("--state-not-reached", action="store_true"); action.add_argument("--claim-scope", choices=["agent_observable", "experiential_candidate"], default="agent_observable"); action.add_argument("--metrics"); action.add_argument("--expected-bytes", type=int); action.add_argument("--duration-seconds", type=float); action.add_argument("--attempts", type=int); action.add_argument("--retention-class", choices=["hot", "cold", "archive", "ephemeral"], default="hot"); action.add_argument("--dedup-key", default=""); action.add_argument("--raw-evidence-policy", default="minimal-proof"); action.add_argument("--reproduction-recipe"); action.add_argument("--product-delta"); action.add_argument("--playable-delta-id", default=""); action.add_argument("--outcome-class", choices=["player_visible", "enabling", "risk_reduction", "maintenance"]); action.add_argument("--risk-reduction"); action.add_argument("--artifact-maturity-observation", default=""); action.add_argument("--actor", required=True); action.set_defaults(func=cmd_evidence)
    action = actions.add_parser("verify"); group = action.add_mutually_exclusive_group(required=True); group.add_argument("--evidence-id"); group.add_argument("--all", action="store_true"); action.add_argument("--actor", default="evidence-reconciler"); action.set_defaults(func=cmd_evidence)
    action = actions.add_parser("report"); action.set_defaults(func=cmd_evidence)

    item = sub.add_parser("snapshot"); actions = item.add_subparsers(dest="snapshot_action", required=True)
    action = actions.add_parser("create"); action.add_argument("--reason", required=True); action.add_argument("--actor", default="production-runner"); action.add_argument("--include-evidence", action="store_true"); action.set_defaults(func=cmd_snapshot)
    action = actions.add_parser("verify"); action.add_argument("snapshot_id"); action.set_defaults(func=cmd_snapshot)

    item = sub.add_parser("cost"); actions = item.add_subparsers(dest="cost_action", required=True)
    action = actions.add_parser("add"); action.add_argument("--category", required=True); action.add_argument("--description", required=True); action.add_argument("--quantity", type=float, required=True); action.add_argument("--unit", required=True); action.add_argument("--unit-cost", type=float, required=True); action.add_argument("--currency", required=True); action.add_argument("--milestone", default=""); action.add_argument("--task", default=""); action.add_argument("--asset", default=""); action.add_argument("--source", default="observation"); action.add_argument("--notes", default=""); action.add_argument("--expected-bytes", type=int); action.add_argument("--observed-bytes", type=int); action.add_argument("--duration-seconds", type=float); action.add_argument("--attempts", type=int); action.add_argument("--retention-class", choices=["hot", "cold", "archive", "ephemeral"], default="hot"); action.add_argument("--dedup-key", default=""); action.add_argument("--raw-evidence-policy", default="minimal-proof"); action.add_argument("--reproduction-recipe"); action.add_argument("--playable-delta-id", default=""); action.add_argument("--outcome-class", choices=["player_visible", "enabling", "risk_reduction", "maintenance", "unknown"], default="unknown"); action.add_argument("--risk-reduction"); action.add_argument("--artifact-maturity-observation", default=""); action.add_argument("--actor", required=True); action.set_defaults(func=cmd_cost)
    action = actions.add_parser("report"); action.set_defaults(func=cmd_cost)

    item = sub.add_parser("dashboard"); item.set_defaults(func=cmd_dashboard)
    item = sub.add_parser("handoff"); item.add_argument("--actor", default="production-runner"); item.add_argument("--note", default=""); item.set_defaults(func=cmd_handoff)
    item = sub.add_parser("change-request"); item.add_argument("--domain", required=True); item.add_argument("--authority", required=True); item.add_argument("--problem", required=True); item.add_argument("--recommendation", required=True); item.add_argument("--actor", default="production-runner"); item.set_defaults(func=cmd_change_request)

    item = sub.add_parser("observe"); item.add_argument("--problem", required=True); item.add_argument("--context", required=True); item.add_argument("--root-cause", required=True); item.add_argument("--pattern", required=True); item.add_argument("--counterexample", required=True); item.add_argument("--evidence", action="append", required=True); item.add_argument("--regression-guard", required=True); item.add_argument("--confidence", choices=["low", "medium", "high"], default="medium"); item.add_argument("--ttl-days", type=int, default=90); item.add_argument("--actor", default="production-runner"); item.set_defaults(func=cmd_observe)
    item = sub.add_parser("replan"); item.add_argument("--actor", default="production-runner"); item.set_defaults(func=cmd_replan)

    item = sub.add_parser("incident"); actions = item.add_subparsers(dest="incident_action", required=True)
    action = actions.add_parser("open"); action.add_argument("--severity", required=True); action.add_argument("--title", required=True); action.add_argument("--impact", required=True); action.add_argument("--reproduction", action="append"); action.add_argument("--actor", default="incident-runner"); action.set_defaults(func=cmd_incident)
    action = actions.add_parser("update"); action.add_argument("incident_id"); action.add_argument("--status", required=True); action.add_argument("--note", required=True); action.add_argument("--root-cause", default=""); action.add_argument("--recovery-decision", default=""); action.add_argument("--actor", default="incident-runner"); action.set_defaults(func=cmd_incident)

    item = sub.add_parser("selftest"); item.add_argument("--keep", action="store_true"); item.set_defaults(func=cmd_selftest)
    return parser


def _result_is_success(args: argparse.Namespace, result: Any) -> bool:
    if args.command == "validate":
        return bool(result.get("valid"))
    if args.command == "selftest":
        return bool(result.get("passed"))
    if args.command == "queue" and args.queue_action == "show":
        return not result.get("validation", {}).get("errors")
    if args.command == "docs" and args.docs_action == "check":
        return bool(result.get("healthy"))
    if args.command == "evidence" and args.evidence_action == "verify":
        return result.get("invalid", 0) == 0 if args.all else result.get("valid") is True
    if args.command == "snapshot" and args.snapshot_action == "verify":
        return bool(result.get("valid"))
    return True


def main() -> int:
    args = build_parser().parse_args()
    try:
        result = args.func(args)
        success = _result_is_success(args, result)
        json_print({"ok": success, "command": args.command, "result": result, "at": utc_now()})
        return 0 if success else 1
    except AGPError as exc:
        json_print({"ok": False, "command": getattr(args, "command", None), "error": str(exc)})
        return 2
    except KeyboardInterrupt:
        json_print({"ok": False, "command": getattr(args, "command", None), "error": "interrupted"})
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
