#!/usr/bin/env python3
"""Fresh end-to-end self-test for the governed operational runner."""
from __future__ import annotations

from pathlib import Path
import base64
import json
import shutil
import tempfile

from agp_core import AGPError, RuntimeStore, atomic_write_json, load_json, sha256_file, utc_now
from bootstrap_runtime import ingest_handoff, init_runtime
from cost_manager import add_cost, cost_report
from doc_governance import check_documents
from evidence_manager import register_evidence, verify_evidence
from governance_ops import open_incident, update_incident
from reporting import generate_dashboard, generate_handoff
from runtime_engine import (claim_task, queue_file, reconcile_task, recover_expired_leases,
                            resume_runtime, start_task, submit_task, unblock_task,
                            validate_queue)
from snapshot_manager import create_snapshot, verify_snapshot
from validate_package import validate_runtime, validate_skill


def _digest(path: Path) -> str:
    return "sha256:" + sha256_file(path)


def _write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def _handoff(project: Path) -> dict:
    baseline = project / "docs/game/source-of-truth-registry.md"
    authority = project / "docs/game/owner-authorization.md"
    package_one = project / "docs/execution-plan/packages/EP-001.md"
    package_two = project / "docs/execution-plan/packages/EP-002.md"
    _write(baseline, "# Canonical game baseline\n")
    _write(authority, "# Owner authorization\n\nRoutine internal production is delegated; protected actions remain protected.\n")
    _write(package_one, "# EP-001\n")
    _write(package_two, "# EP-002\n")
    common = {
        "Readiness": "accepted",
        "AcceptanceCriteria": ["The candidate receipt proves one representative path."],
        "EvidenceRequirements": [{
            "claim": "The declared deterministic outcome is reproducible.",
            "type": "play-path",
            "state_predicate": "outcome_reached",
            "required": True,
        }],
        "RetryPolicy": {
            "max_attempts": 2,
            "stopping_condition": "Retry only with a new causal hypothesis and known prior effect state.",
            "uncertain_effect_action": "block_for_reconciliation",
        },
        "RollbackOrRecovery": "Preserve evidence and use a successor package after upstream review.",
        "CapabilityBindings": [],
    }
    style_not_applicable = {
        "phase": "not_applicable",
        "physical_feel_contract_ref": None,
        "visual_style_contract_ref": None,
        "style_bible_id": None,
        "style_bible_hash": None,
        "feedback_revision": None,
        "supersedes_refs": [],
        "canary_evidence_ref": None,
        "fixed_state_review_ref": None,
        "lock_status": "not_applicable",
    }
    return {
        "schema_version": "3.0.0",
        "handoff_id": "HANDOFF-SELFTEST-001",
        "project": {"id": "selftest-game", "name": "Selftest Game", "engine": "fixture", "engine_version": "1", "platforms": ["local"]},
        "plan_baseline": {"version": "V1", "digest": _digest(baseline), "source": "docs/game/source-of-truth-registry.md"},
        "projected_stage": "prototype",
        "target_milestone": {"id": "M1", "title": "Selftest milestone", "player_visible_outcome_required": True},
        "artifact_maturity": {
            "authority": "plan-game-production",
            "artifact_id": "ARTIFACT-MAIN",
            "current": "NO_RUNNABLE_ARTIFACT",
            "target": "OWNER_ONE_CLICK_PLAYABLE",
        },
        "production_profile": {
            "mode": "DIRECTED_SLICE",
            "rationale": "Exercise a bounded deterministic slice with dependency-aware dispatch.",
            "max_concurrency": 2,
            "snapshot_triggers": ["before risky recovery", "before cross-session handoff"],
            "evidence_requirements": [{
                "id": "PROFILE-PLAYABLE-PATH",
                "applies_to": ["player_visible"],
                "claim": "The representative player path reaches its terminal state.",
                "type": "play-path",
                "state_predicate": "outcome_reached",
                "required": True,
            }, {
                "id": "PROFILE-RECOVERY-FENCE",
                "applies_to": ["enabling"],
                "claim": "Expired lease ownership is fenced before another agent can act.",
                "type": "queue-recovery",
                "state_predicate": "lease_recovered",
                "required": True,
            }],
        },
        "authority_scope": {
            "scope_id": "AUTH-SELFTEST-001",
            "source": "docs/game/owner-authorization.md",
            "digest": _digest(authority),
            "delegated_actions": ["routine internal production operations", "free reversible local tool provisioning"],
            "protected_actions": ["external publication", "spend", "credential disclosure", "destructive action"],
            "expires_at": None,
        },
        "gate_owner": "plan-game-production",
        "candidate_evidence_destination": "docs/execution-plan/candidate-evidence",
        "packages": [
            {
                **common,
                "StateWorkItemID": "SWI-001", "ExecutionPackageID": "EP-001",
                "PackagePath": "docs/execution-plan/packages/EP-001.md", "PackageDigest": _digest(package_one),
                "Title": "First player-visible candidate", "OutcomeClass": "player_visible",
                "PlayableDeltaID": "DELTA-001", "ContentDomain": "gameplay",
                "PlayerOutcome": "Launch, control, reach the play peak, and finish the deterministic representative loop.",
                "ArtifactMaturityCandidate": "OWNER_ONE_CLICK_PLAYABLE", "IntegrationCheckpoint": None,
                "SuccessorLineage": {"parent_execution_package_id": None, "changed_hypothesis": None, "new_evidence_claims": ["Direct-input representative loop"], "player_visible_delta": True},
                "StylePreflight": style_not_applicable,
                "EvidenceBudget": {"mode": "hard", "expected_bytes": 4096, "expected_minutes": 2, "expected_attempts": 2, "retention_class": "hot", "dedup_key": "EP-001:representative-loop", "raw_evidence_policy": "minimal-proof", "reproduction_recipe": "Launch fixture and use direct input to reach outcome_reached."},
                "OperationalPriority": 100, "RiskOrderingSignal": 90,
                "WriteBoundary": ["src/gameplay/one"], "EvidenceDestination": "docs/production-evidence/EP-001", "Dependencies": [],
            },
            {
                **common,
                "StateWorkItemID": "SWI-002", "ExecutionPackageID": "EP-002",
                "PackagePath": "docs/execution-plan/packages/EP-002.md", "PackageDigest": _digest(package_two),
                "Title": "Recovery candidate", "OutcomeClass": "enabling",
                "PlayableDeltaID": None, "ContentDomain": "production",
                "PlayerOutcome": "Preserve deterministic queue ownership so the next player-visible package can integrate safely.",
                "ArtifactMaturityCandidate": "NO_RUNNABLE_ARTIFACT",
                "IntegrationCheckpoint": "Return lease recovery evidence to the next player-visible integration package.",
                "SuccessorLineage": {"parent_execution_package_id": "EP-001", "changed_hypothesis": "Lease recovery can preserve uncertain-effect boundaries without claiming product progress.", "new_evidence_claims": ["Expired lease ownership is fenced"], "player_visible_delta": False},
                "StylePreflight": style_not_applicable,
                "EvidenceBudget": {"mode": "signal", "expected_bytes": 4096, "expected_minutes": 2, "expected_attempts": 2, "retention_class": "hot", "dedup_key": "EP-002:lease-recovery", "raw_evidence_policy": "minimal-proof", "reproduction_recipe": "Expire a fixture lease and inspect the recovered queue state."},
                "OperationalPriority": 80, "RiskOrderingSignal": 70,
                "WriteBoundary": ["src/gameplay/two"], "EvidenceDestination": "docs/production-evidence/EP-002", "Dependencies": ["EP-001"],
            },
        ],
        "protected_actions": ["project gate acceptance", "release", "Git mutation"],
        "known_gaps": [],
        "created_at": utc_now(),
    }


def _develop_receipt(project: Path) -> Path:
    changed = project / "src/gameplay/one/result.txt"
    evidence = project / "docs/production-evidence/EP-001/play-path.txt"
    capture = project / "docs/production-evidence/EP-001/playable.png"
    authority = project / "docs/game/owner-authorization.md"
    _write(changed, "candidate change\n")
    _write(evidence, "state=outcome_reached seed=7\n")
    capture.parent.mkdir(parents=True, exist_ok=True)
    capture.write_bytes(base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    ))
    receipt = {
        "schema_version": 3,
        "receipt_id": "RECEIPT-EP-001",
        "project_id": "selftest-game",
        "state_work_item_id": "SWI-001",
        "execution_package_id": "EP-001",
        "mode": "implement",
        "source_revision": "selftest-unversioned",
        "dispatch_context": {
            "mode": "run-game-production",
            "runtime_task_id": "RUN-EP-001",
            "lease_generation": 1,
            "plan_handoff_id": "HANDOFF-SELFTEST-001",
        },
        "reproduction_context": {
            "applicability": "deterministic",
            "environment": "local fixture",
            "build_identity": "selftest-unversioned",
            "engine": "fixture",
            "engine_version": "1",
            "tools": [{"name": "selftest", "version": "1", "configuration_identity": "config:selftest-v1"}],
            "seed": 7,
            "scene_or_fixture": "fixture-one",
            "camera": "main",
            "state_predicate": "outcome_reached",
            "state_reached": True,
        },
        "write_boundary": ["src/gameplay/one"],
        "changed_paths": ["src/gameplay/one/result.txt"],
        "capability_bindings": [],
        "outcome_class": "player_visible",
        "playable_delta_id": "DELTA-001",
        "product_outcome": {
            "player_visible_delta": True,
            "summary": "The deterministic representative loop is executable and reviewable.",
            "no_player_delta_reason": None,
            "integration_checkpoint": None,
        },
        "artifact_maturity_observation": {
            "authority": "candidate_observation_only",
            "current": "NO_RUNNABLE_ARTIFACT",
            "candidate": "OWNER_ONE_CLICK_PLAYABLE",
            "artifact_id": "ARTIFACT-MAIN",
            "build_identity": "selftest-unversioned",
        },
        "player_visible_proof": {
            "applicability": "required",
            "launch_command": "fixture --project selftest-game",
            "direct_input": "press action_accept",
            "start_state": "fixture_start",
            "play_peak": "representative interaction completes",
            "terminal_state": "outcome_reached",
            "representative_capture": "docs/production-evidence/EP-001/playable.png",
            "artifact_id": "ARTIFACT-MAIN",
            "build_identity": "selftest-unversioned",
        },
        "style_preflight": {
            "applicability": "not_applicable", "style_bible_id": None, "style_bible_hash": None,
            "canary_evidence_path": None, "fixed_state_review_path": None,
            "lock_status": "not_applicable", "feedback_revision": None, "supersedes_refs": [],
        },
        "authority_scope": {
            "scope_id": "AUTH-SELFTEST-001", "source": "docs/game/owner-authorization.md",
            "digest": _digest(authority),
            "allowed_actions": ["routine internal production operations", "free reversible local tool provisioning"],
            "protected_actions": ["external publication", "spend", "credential disclosure", "destructive action"],
        },
        "evidence_economy": {
            "expected_bytes": 4096, "observed_bytes": capture.stat().st_size,
            "elapsed_seconds": 15, "attempts": 1, "retention_class": "hot",
            "dedup_key": "EP-001:representative-loop", "raw_evidence_policy": "minimal-proof",
            "reproduction_recipe": "Launch fixture and use direct input to reach outcome_reached.",
        },
        "checks": [{"id": "CHK-001", "kind": "logic", "status": "pass", "command": "fixture", "evidence_path": "docs/production-evidence/EP-001/play-path.txt", "limitation": ""}],
        "playable_evidence": [{"scenario": "deterministic path", "build_identity": "selftest-unversioned", "platform": "local", "status": "pass", "evidence_path": "docs/production-evidence/EP-001/playable.png", "limitation": ""}],
        "artifacts": [{"id": "ARTIFACT-MAIN", "kind": "fixture", "path": "src/gameplay/one/result.txt", "status": "candidate"}],
        "limitations": ["Fixture proves the operational protocol, not an engine runtime."],
        "result": "candidate",
        "created_at": utc_now(),
    }
    path = project / "docs/production-evidence/EP-001/game-execution-receipt.json"
    atomic_write_json(path, receipt)
    return path


def run_selftest(*, keep: bool = False) -> dict:
    temp_root = Path(tempfile.mkdtemp(prefix="run-game-production-v3-selftest-"))
    project = temp_root / "game"
    project.mkdir(parents=True)
    skill_root = Path(__file__).resolve().parents[1]
    store = RuntimeStore(project, skill_root)
    steps = []
    try:
        initialized = init_runtime(store, project_name="Selftest Game", project_id="selftest-game", engine="fixture", platform="local")
        steps.append({"step": "init-waits-for-plan", "passed": initialized["state"] == "WAITING_FOR_PLAN" and not queue_file(store)["work_orders"]})

        handoff_path = temp_root / "handoff.json"
        atomic_write_json(handoff_path, _handoff(project))
        ingested = ingest_handoff(store, handoff_path)
        queue = queue_file(store)
        steps.append({"step": "plan-owned-handoff", "passed": ingested["package_count"] == 2 and not validate_queue(queue)["errors"]})

        first = claim_task(store, "RUN-EP-001", "developer-agent")
        first = start_task(store, first["task_id"], "developer-agent", first["lease"]["lease_token"])
        receipt_path = _develop_receipt(project)
        raw_evidence = project / "docs/production-evidence/EP-001/playable.png"
        evidence = register_evidence(store, claim="The declared deterministic outcome is reproducible.", evidence_type="play-path",
                                     artifact=raw_evidence, actor="developer-agent", task_id=first["task_id"],
                                     platform="local", engine="fixture", engine_version="1", tool="selftest",
                                     tool_version="1", seed=7, scene_or_fixture="fixture-one", camera="main",
                                     state_predicate="outcome_reached", state_reached=True,
                                     expected_bytes=4096, duration_seconds=15, attempts=1,
                                     retention_class="hot", dedup_key="EP-001:representative-loop",
                                     raw_evidence_policy="minimal-proof",
                                     reproduction_recipe="Launch fixture and use direct input to reach outcome_reached.",
                                     product_delta_id="DELTA-001", outcome_class="player_visible",
                                     artifact_maturity_observation="OWNER_ONE_CLICK_PLAYABLE")
        profile_evidence = register_evidence(
            store,
            claim="The representative player path reaches its terminal state.",
            evidence_type="play-path", artifact=raw_evidence, actor="developer-agent",
            task_id=first["task_id"], platform="local", engine="fixture", engine_version="1",
            tool="selftest", tool_version="1", seed=7, scene_or_fixture="fixture-one", camera="main",
            state_predicate="outcome_reached", state_reached=True,
            expected_bytes=4096, duration_seconds=15, attempts=1,
            retention_class="hot", dedup_key="EP-001:representative-loop",
            raw_evidence_policy="minimal-proof",
            reproduction_recipe="Launch fixture and use direct input to reach outcome_reached.",
            product_delta_id="DELTA-001", outcome_class="player_visible",
            artifact_maturity_observation="OWNER_ONE_CLICK_PLAYABLE",
        )
        verified = verify_evidence(store, evidence["evidence_id"], "evidence-reviewer")
        profile_verified = verify_evidence(store, profile_evidence["evidence_id"], "evidence-reviewer")
        mismatched_receipt = load_json(receipt_path)
        mismatched_receipt["execution_package_id"] = "EP-WRONG"
        mismatched_path = receipt_path.with_name("mismatched-game-execution-receipt.json")
        atomic_write_json(mismatched_path, mismatched_receipt)
        mismatched_rejected = False
        try:
            submit_task(store, first["task_id"], "developer-agent", summary="Must be rejected.",
                        receipt_path=mismatched_path, evidence_ids=[evidence["evidence_id"]],
                        lease_token=first["lease"]["lease_token"])
        except AGPError:
            mismatched_rejected = True
        task, _ = submit_task(store, first["task_id"], "developer-agent", summary="Candidate ready for reconciliation.",
                              receipt_path=receipt_path, evidence_ids=[evidence["evidence_id"], profile_evidence["evidence_id"]],
                              lease_token=first["lease"]["lease_token"])
        task, result = reconcile_task(store, task["task_id"], "independent-reconciler", "candidate",
                                      reason="Receipt IDs, write boundary, evidence paths and candidate result match.")
        steps.append({"step": "develop-receipt-to-candidate", "passed": mismatched_rejected and verified["valid"] and profile_verified["valid"] and task["state"] == "CANDIDATE_READY" and result["status"] == "reconciled_candidate"})

        second = claim_task(store, "RUN-EP-002", "developer-agent")
        queue = queue_file(store)
        queue["work_orders"][1]["lease"]["expires_at"] = "2000-01-01T00:00:00Z"
        store.write("work-orders.json", queue)
        recovery = recover_expired_leases(store)
        after_claim_expiry = queue_file(store)["work_orders"][1]["state"]
        second = claim_task(store, "RUN-EP-002", "developer-agent")
        second = start_task(store, second["task_id"], "developer-agent", second["lease"]["lease_token"])
        queue = queue_file(store)
        queue["work_orders"][1]["lease"]["expires_at"] = "2000-01-01T00:00:00Z"
        store.write("work-orders.json", queue)
        recovery_after_start = recover_expired_leases(store)
        blocked = queue_file(store)["work_orders"][1]["state"]
        unblock_task(store, "RUN-EP-002", "production-runner", "Selftest confirms the uncertain-effect block is explicit; a new evidence hypothesis would be required in production.")
        steps.append({"step": "lease-recovery-fences-effects", "passed": recovery["recovered_count"] == 1 and after_claim_expiry == "READY" and recovery_after_start["recovered_count"] == 1 and blocked == "BLOCKED"})

        add_cost(
            store, actor="production-runner", category="agent", description="selftest observation",
            quantity=1, unit="run", unit_cost=0, currency="CNY", milestone_id="M1", task_id="RUN-EP-001",
            expected_bytes=4096, observed_bytes=raw_evidence.stat().st_size,
            duration_seconds=15, attempts=1, retention_class="hot",
            dedup_key="EP-001:representative-loop", raw_evidence_policy="minimal-proof",
            reproduction_recipe="Launch fixture and use direct input to reach outcome_reached.",
            product_delta_id="DELTA-001", outcome_class="player_visible",
            artifact_maturity_observation="OWNER_ONE_CLICK_PLAYABLE",
        )
        snapshot = create_snapshot(store, actor="production-runner", reason="selftest recovery point", include_evidence=True)
        snapshot_check = verify_snapshot(store, snapshot["snapshot_id"])
        dashboard_path, _ = generate_dashboard(store)
        handoff_output = generate_handoff(store, actor="production-runner")
        steps.append({"step": "operations-and-handoff", "passed": cost_report(store)["entry_count"] == 1 and snapshot_check["valid"] and dashboard_path.exists() and handoff_output.exists() and check_documents(store)["healthy"]})

        incident = open_incident(store, actor="incident-runner", severity="SEV2", title="Selftest incident", impact="Operational fixture only")
        update_incident(store, incident["incident_id"], actor="incident-runner", status="RESOLVED", note="Reconciled fixture evidence", root_cause="Fixture trigger", recovery_decision="Remain paused pending validation")
        claim_rejected = False
        try:
            claim_task(store, "RUN-EP-002", "developer-agent")
        except AGPError:
            claim_rejected = True
        resumed = resume_runtime(
            store,
            actor="production-runner",
            reason="Incident is resolved; leases recovered, queue reconciled and fixture regressions passed.",
        )
        steps.append({
            "step": "incident-pauses-explicit-resume",
            "passed": claim_rejected and resumed["state"] == "READY" and store.read("run-state.json")["state"] == "READY",
        })

        runtime_validation = validate_runtime(store)
        skill_validation = validate_skill(skill_root)
        steps.append({"step": "strict-contract-validation", "passed": runtime_validation["valid"] and skill_validation["valid"]})
        passed = all(item["passed"] for item in steps)
        return {
            "passed": passed,
            "steps": steps,
            "temp_project": str(project) if keep else None,
            "runtime_validation": runtime_validation,
            "skill_validation": skill_validation,
            "candidate_state": queue_file(store)["work_orders"][0]["state"],
            "source_directory_required": False,
        }
    finally:
        if not keep:
            shutil.rmtree(temp_root, ignore_errors=True)


def main() -> int:
    result = run_selftest()
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
