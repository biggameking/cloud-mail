#!/usr/bin/env python3
"""Fixture-only regression tests for develop-game v3 receipt validation."""

from __future__ import annotations

import copy
import json
import tempfile
from pathlib import Path

from validate_execution_receipt import validate


def fixture(outcome_class: str = "player_visible") -> dict:
    player_visible = outcome_class == "player_visible"
    return {
        "schema_version": 3,
        "receipt_id": "receipt-WI-001-1",
        "project_id": "sample-game",
        "state_work_item_id": "WI-001",
        "execution_package_id": "EP-001",
        "mode": "implement",
        "source_revision": "git:0123456789abcdef",
        "dispatch_context": {
            "mode": "direct",
            "runtime_task_id": None,
            "lease_generation": None,
            "plan_handoff_id": None,
        },
        "reproduction_context": {
            "applicability": "deterministic",
            "environment": "local fixture",
            "build_identity": "local-debug-0123456",
            "engine": "fixture-engine",
            "engine_version": "1",
            "tools": [{"name": "fixture-runner", "version": "1", "configuration_identity": "config:selftest-v3"}],
            "seed": 7,
            "scene_or_fixture": "fixture:core-loop-v1",
            "camera": "camera:main",
            "state_predicate": "result_state == complete",
            "state_reached": True,
        },
        "write_boundary": ["gameplay", "tests", "evidence/EP-001"],
        "changed_paths": ["gameplay/loop.gd", "tests/test_loop.gd"],
        "capability_bindings": [],
        "outcome_class": outcome_class,
        "playable_delta_id": "DELTA-001" if player_visible else None,
        "product_outcome": {
            "player_visible_delta": player_visible,
            "summary": "The accepted interaction loop is executable and reviewable." if player_visible else "A focused fixture improves integration confidence.",
            "no_player_delta_reason": None if player_visible else "This package adds verification scaffolding only.",
            "integration_checkpoint": None if player_visible else "Integrate the fixture into the next player-visible package.",
        },
        "artifact_maturity_observation": {
            "authority": "candidate_observation_only",
            "current": "DEVELOPER_PLAYABLE",
            "candidate": "DEVELOPER_PLAYABLE",
            "artifact_id": "ART-001",
            "build_identity": "local-debug-0123456",
        },
        "player_visible_proof": {
            "applicability": "required" if player_visible else "not_applicable",
            "launch_command": "engine --project fixture" if player_visible else None,
            "direct_input": "press action_accept" if player_visible else None,
            "start_state": "fixture_start" if player_visible else None,
            "play_peak": "interaction completes" if player_visible else None,
            "terminal_state": "result_state == complete" if player_visible else None,
            "representative_capture": "evidence/EP-001/playable.png" if player_visible else None,
            "artifact_id": "ART-001" if player_visible else None,
            "build_identity": "local-debug-0123456" if player_visible else None,
        },
        "style_preflight": {
            "applicability": "not_applicable",
            "style_bible_id": None,
            "style_bible_hash": None,
            "canary_evidence_path": None,
            "fixed_state_review_path": None,
            "lock_status": "not_applicable",
            "feedback_revision": None,
            "supersedes_refs": [],
        },
        "authority_scope": {
            "scope_id": "SCOPE-EP-001",
            "source": "docs/game/execution/EP-001.json",
            "digest": "sha256:" + "b" * 64,
            "allowed_actions": ["edit declared package paths", "run declared checks"],
            "protected_actions": ["accept state item", "release build"],
        },
        "evidence_economy": {
            "expected_bytes": 200000,
            "observed_bytes": 120000,
            "elapsed_seconds": 9.5,
            "attempts": 1,
            "retention_class": "hot",
            "dedup_key": "EP-001:local-debug-0123456",
            "raw_evidence_policy": "minimal-proof-bundle; retain raw log only on failure",
            "reproduction_recipe": "engine --project fixture --seed 7; press action_accept; inspect result_state",
        },
        "checks": [{
            "id": "TEST-001",
            "kind": "logic",
            "status": "pass",
            "command": "engine --headless --test",
            "evidence_path": "evidence/EP-001/test.json",
            "limitation": "Focused fixture only.",
        }],
        "playable_evidence": [{
            "scenario": "Start a run and complete the accepted interaction loop.",
            "build_identity": "local-debug-0123456",
            "platform": "local",
            "status": "pass",
            "evidence_path": "evidence/EP-001/playable.json",
            "limitation": "Single declared target profile.",
        }] if player_visible else [],
        "artifacts": [{"id": "ART-001", "kind": "gameplay-code", "path": "gameplay/loop.gd", "status": "candidate"}],
        "limitations": ["No release or external-player claim."],
        "result": "candidate",
        "created_at": "2026-08-21T00:00:00Z",
    }


def main() -> int:
    checks = 0

    valid = fixture()
    assert validate(valid) == []
    checks += 1

    enabling = fixture("enabling")
    assert validate(enabling) == []
    checks += 1

    traversal = copy.deepcopy(valid)
    traversal["changed_paths"] = ["../outside.txt"]
    assert any("unsafe path" in issue for issue in validate(traversal))
    checks += 1

    outside = copy.deepcopy(valid)
    outside["changed_paths"] = ["docs/unplanned.md"]
    assert any("outside write_boundary" in issue for issue in validate(outside))
    checks += 1

    old_schema = copy.deepcopy(valid)
    old_schema["schema_version"] = 2
    assert any("schema_version must equal 3" in issue for issue in validate(old_schema))
    checks += 1

    missing_proof = copy.deepcopy(valid)
    del missing_proof["player_visible_proof"]["launch_command"]
    assert any("player_visible_proof" in issue for issue in validate(missing_proof))
    checks += 1

    false_candidate = copy.deepcopy(valid)
    false_candidate["checks"][0]["status"] = "fail"
    assert any("cannot masquerade" in issue for issue in validate(false_candidate))
    checks += 1

    blocked_as_failed = copy.deepcopy(valid)
    blocked_as_failed["result"] = "failed"
    blocked_as_failed["checks"][0]["status"] = "blocked"
    assert any("blocked-only" in issue for issue in validate(blocked_as_failed))
    checks += 1

    promoted = copy.deepcopy(valid)
    promoted["artifact_maturity_observation"]["candidate"] = "OWNER_ONE_CLICK_PLAYABLE"
    assert any("cannot exceed current" in issue for issue in validate(promoted))
    checks += 1

    wrong_artifact = copy.deepcopy(valid)
    wrong_artifact["player_visible_proof"]["artifact_id"] = "ART-OTHER"
    assert any("must match artifact_maturity" in issue for issue in validate(wrong_artifact))
    checks += 1

    style_unlocked = copy.deepcopy(valid)
    style_unlocked["style_preflight"] = {
        "applicability": "required",
        "style_bible_id": "STYLE-001",
        "style_bible_hash": "sha256:" + "a" * 64,
        "canary_evidence_path": "evidence/EP-001/style-canary.json",
        "fixed_state_review_path": "evidence/EP-001/style-review.png",
        "lock_status": "unlocked",
        "feedback_revision": "feedback-2026-08-21",
        "supersedes_refs": ["BRIEF-OLD-001"],
    }
    assert any("lock_status=locked" in issue for issue in validate(style_unlocked))
    checks += 1

    style_without_feedback_revision = copy.deepcopy(style_unlocked)
    style_without_feedback_revision["style_preflight"]["feedback_revision"] = None
    assert any("feedback_revision is required" in issue for issue in validate(style_without_feedback_revision))
    checks += 1

    missing_non_player_outcome = copy.deepcopy(enabling)
    missing_non_player_outcome["product_outcome"]["integration_checkpoint"] = None
    assert any("integration_checkpoint" in issue for issue in validate(missing_non_player_outcome))
    checks += 1

    mismatched_build = copy.deepcopy(valid)
    mismatched_build["player_visible_proof"]["build_identity"] = "other-build"
    assert any("build_identity must match" in issue for issue in validate(mismatched_build))
    checks += 1

    invalid_dispatch = copy.deepcopy(valid)
    invalid_dispatch["dispatch_context"] = {
        "mode": "run-game-production",
        "runtime_task_id": "RUN-EP-001",
        "lease_generation": None,
        "plan_handoff_id": "HANDOFF-1",
    }
    assert any("lease_generation" in issue for issue in validate(invalid_dispatch))
    checks += 1

    blocked = copy.deepcopy(valid)
    blocked["result"] = "blocked"
    blocked["checks"][0]["status"] = "blocked"
    assert not validate(blocked)
    checks += 1

    with tempfile.TemporaryDirectory() as temp:
        target = Path(temp) / "receipt.json"
        target.write_text(json.dumps(valid), encoding="utf-8")
        assert json.loads(target.read_text(encoding="utf-8"))["receipt_id"] == valid["receipt_id"]
    checks += 1

    print(json.dumps({"status": "pass", "checks": checks}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
