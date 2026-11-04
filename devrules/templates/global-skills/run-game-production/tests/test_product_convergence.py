from __future__ import annotations

from pathlib import Path
import copy
import json
import tempfile
import unittest
import sys

SKILL_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = SKILL_ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))

from agp_core import AGPError, RuntimeStore, atomic_write_json, sha256_file
from bootstrap_runtime import ingest_handoff, init_runtime
from evidence_manager import evidence_report, register_evidence, verify_evidence
from governance_ops import create_project_observation
from runtime_engine import claim_task, convergence_signals, queue_file, start_task, submit_task
from shadow_adoption import SHADOW_SCAN_POLICY, build_shadow_report


def _write(path: Path, content: bytes | str = b"proof") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(content, bytes):
        path.write_bytes(content)
    else:
        path.write_text(content, encoding="utf-8")
    return path


def _digest(path: Path) -> str:
    return "sha256:" + sha256_file(path)


class ProductConvergenceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="run-product-convergence-")
        self.project = Path(self.temp.name).resolve()
        self.store = RuntimeStore(self.project, SKILL_ROOT)
        init_runtime(self.store, project_name="Test Game", project_id="test-game", engine="Godot", platform="Windows")

    def tearDown(self) -> None:
        self.temp.cleanup()

    def _handoff(
        self,
        *,
        outcome_class: str = "player_visible",
        maturity_candidate: str | None = None,
        budget_mode: str = "signal",
        style: dict | None = None,
        successor: dict | None = None,
        second_package: dict | None = None,
    ) -> Path:
        baseline = _write(self.project / "docs/game/plan.md", "plan\n")
        authority = _write(self.project / "docs/game/authority.md", "delegated\n")
        package_file = _write(self.project / "docs/execution-plan/EP-001.md", "package\n")
        player_visible = outcome_class == "player_visible"
        maturity_candidate = maturity_candidate or ("OWNER_ONE_CLICK_PLAYABLE" if player_visible else "NO_RUNNABLE_ARTIFACT")
        style = style or {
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
        successor = successor or {
            "parent_execution_package_id": None,
            "changed_hypothesis": None,
            "new_evidence_claims": ["A new representative observation"],
            "player_visible_delta": player_visible,
        }
        profile_claim = f"Profile proof for {outcome_class}"
        package = {
            "StateWorkItemID": "SWI-001",
            "ExecutionPackageID": "EP-001",
            "PackagePath": "docs/execution-plan/EP-001.md",
            "PackageDigest": _digest(package_file),
            "Readiness": "accepted",
            "Title": "Representative package",
            "OutcomeClass": outcome_class,
            "PlayableDeltaID": "DELTA-001" if player_visible else None,
            "ContentDomain": "art" if style["phase"] != "not_applicable" else "gameplay",
            "PlayerOutcome": "Player-visible result" if player_visible else "No direct player delta",
            "ArtifactMaturityCandidate": maturity_candidate,
            "IntegrationCheckpoint": None if player_visible else "EP-INTEGRATE-001",
            "SuccessorLineage": successor,
            "StylePreflight": style,
            "EvidenceBudget": {
                "mode": budget_mode,
                "expected_bytes": 4096,
                "expected_minutes": 2,
                "expected_attempts": 2,
                "retention_class": "hot",
                "dedup_key": "EP-001:proof",
                "raw_evidence_policy": "minimal-proof",
                "reproduction_recipe": "launch fixture and reach outcome",
            },
            "OperationalPriority": 100,
            "RiskOrderingSignal": 100,
            "WriteBoundary": ["src/gameplay"],
            "EvidenceDestination": "docs/production-evidence/EP-001",
            "Dependencies": [],
            "AcceptanceCriteria": ["The declared outcome is observed."],
            "EvidenceRequirements": [{"claim": "Package proof", "type": "package-proof", "state_predicate": "done", "required": True}],
            "RetryPolicy": {"max_attempts": 2, "stopping_condition": "new hypothesis only", "uncertain_effect_action": "block_for_reconciliation"},
            "RollbackOrRecovery": "Preserve evidence and return upstream.",
            "CapabilityBindings": [],
        }
        packages = [package]
        if second_package:
            second_path = _write(self.project / "docs/execution-plan/EP-002.md", "package two\n")
            second = copy.deepcopy(package)
            second.update({
                "StateWorkItemID": "SWI-002", "ExecutionPackageID": "EP-002",
                "PackagePath": "docs/execution-plan/EP-002.md", "PackageDigest": _digest(second_path),
                "Dependencies": ["EP-001"], "Title": "Successor package",
            })
            second.update(second_package)
            packages.append(second)
        handoff = {
            "schema_version": "3.0.0",
            "handoff_id": "HANDOFF-TEST-001",
            "project": {"id": "test-game", "name": "Test Game", "engine": "Godot", "engine_version": "4.7.1", "platforms": ["Windows"]},
            "plan_baseline": {"version": "V1", "digest": _digest(baseline), "source": "docs/game/plan.md"},
            "projected_stage": "prototype",
            "target_milestone": {"id": "M1", "title": "Representative outcome", "player_visible_outcome_required": player_visible},
            "artifact_maturity": {"authority": "plan-game-production", "artifact_id": "ARTIFACT-MAIN", "current": "NO_RUNNABLE_ARTIFACT", "target": "OWNER_ONE_CLICK_PLAYABLE"},
            "production_profile": {
                "mode": "FAST_DEMO", "rationale": "test", "max_concurrency": 1,
                "snapshot_triggers": ["handoff"],
                "evidence_requirements": [{"id": "PROFILE-REQ-001", "applies_to": [outcome_class], "claim": profile_claim, "type": "profile-proof", "state_predicate": "done", "required": True}],
            },
            "authority_scope": {
                "scope_id": "AUTH-001", "source": "docs/game/authority.md", "digest": _digest(authority),
                "delegated_actions": ["routine internal production"],
                "protected_actions": ["external publication"], "expires_at": None,
            },
            "gate_owner": "plan-game-production",
            "candidate_evidence_destination": "docs/candidate-evidence",
            "packages": packages,
            "protected_actions": ["accept gate"],
            "known_gaps": [],
            "created_at": "2026-08-22T00:00:00Z",
        }
        path = self.project / "handoff.json"
        atomic_write_json(path, handoff)
        return path

    def _start_first(self) -> dict:
        task = queue_file(self.store)["work_orders"][0]
        task = claim_task(self.store, task["task_id"], "developer")
        return start_task(self.store, task["task_id"], "developer", task["lease"]["lease_token"])

    def _receipt(self, task: dict, *, capture_suffix: str = ".png", observed_bytes: int = 1024) -> Path:
        artifact = _write(self.project / "src/gameplay/result.bin", b"artifact")
        check = _write(self.project / "docs/production-evidence/EP-001/check.json", "{}")
        capture = _write(self.project / f"docs/production-evidence/EP-001/capture{capture_suffix}", b"capture")
        outcome = task["outcome_class"]
        player_visible = outcome == "player_visible"
        style = task["style_preflight"]
        if style["phase"] == "not_applicable":
            style_receipt = {"applicability": "not_applicable", "style_bible_id": None, "style_bible_hash": None, "feedback_revision": None, "supersedes_refs": [], "canary_evidence_path": None, "fixed_state_review_path": None, "lock_status": "not_applicable"}
        else:
            canary = _write(self.project / "docs/production-evidence/EP-001/canary.png", b"canary")
            fixed = _write(self.project / "docs/production-evidence/EP-001/fixed.png", b"fixed")
            style_receipt = {
                "applicability": "required", "style_bible_id": style["style_bible_id"],
                "style_bible_hash": style["style_bible_hash"], "feedback_revision": style["feedback_revision"],
                "supersedes_refs": style["supersedes_refs"],
                "canary_evidence_path": canary.relative_to(self.project).as_posix(),
                "fixed_state_review_path": fixed.relative_to(self.project).as_posix(),
                "lock_status": "locked" if style["phase"] == "batch" else "pending",
            }
        build_identity = "test-build-001"
        receipt = {
            "schema_version": 3, "receipt_id": "RECEIPT-001", "project_id": "test-game",
            "state_work_item_id": task["state_work_item_id"], "execution_package_id": task["execution_package_id"],
            "mode": "implement", "source_revision": "source-001",
            "dispatch_context": {"mode": "run-game-production", "runtime_task_id": task["task_id"], "lease_generation": task["lease"]["generation"], "plan_handoff_id": "HANDOFF-TEST-001"},
            "reproduction_context": {"applicability": "deterministic", "environment": "test", "build_identity": build_identity, "engine": "Godot", "engine_version": "4.7.1", "tools": [], "seed": 1, "scene_or_fixture": "fixture", "camera": "main", "state_predicate": "done", "state_reached": True},
            "write_boundary": task["write_boundary"], "changed_paths": [artifact.relative_to(self.project).as_posix()], "capability_bindings": [],
            "outcome_class": outcome, "playable_delta_id": task["playable_delta_id"],
            "product_outcome": {"player_visible_delta": player_visible, "summary": "observed", "no_player_delta_reason": None if player_visible else "This package only reduces a named risk.", "integration_checkpoint": task["integration_checkpoint"]},
            "artifact_maturity_observation": {"authority": "candidate_observation_only", "current": "NO_RUNNABLE_ARTIFACT", "candidate": task["artifact_maturity_candidate"], "artifact_id": "ARTIFACT-MAIN", "build_identity": build_identity},
            "player_visible_proof": {
                "applicability": "required" if player_visible else "not_applicable",
                "launch_command": "game.exe" if player_visible else None,
                "direct_input": "keyboard" if player_visible else None,
                "start_state": "start" if player_visible else None,
                "play_peak": "peak" if player_visible else None,
                "terminal_state": "done" if player_visible else None,
                "representative_capture": capture.relative_to(self.project).as_posix() if player_visible else None,
                "artifact_id": "ARTIFACT-MAIN" if player_visible else None,
                "build_identity": build_identity if player_visible else None,
            },
            "style_preflight": style_receipt,
            "authority_scope": {"scope_id": "AUTH-001", "source": "docs/game/authority.md", "digest": self.store.read("plan-handoff.json")["authority_scope"]["digest"], "allowed_actions": ["routine internal production"], "protected_actions": ["external publication"]},
            "evidence_economy": {"expected_bytes": 4096, "observed_bytes": observed_bytes, "elapsed_seconds": 30, "attempts": 1, "retention_class": "hot", "dedup_key": "EP-001:proof", "raw_evidence_policy": "minimal-proof", "reproduction_recipe": "launch fixture and reach outcome"},
            "checks": [{"id": "CHECK-001", "kind": "integration", "status": "pass", "command": "test", "evidence_path": check.relative_to(self.project).as_posix(), "limitation": ""}],
            "playable_evidence": ([{"scenario": "representative", "build_identity": build_identity, "platform": "Windows", "status": "pass", "evidence_path": capture.relative_to(self.project).as_posix(), "limitation": ""}] if player_visible else []),
            "artifacts": [{"id": "ARTIFACT-MAIN", "kind": "build", "path": artifact.relative_to(self.project).as_posix(), "status": "candidate"}],
            "limitations": [], "result": "candidate", "created_at": "2026-08-22T00:00:00Z",
        }
        path = self.project / "docs/production-evidence/EP-001/receipt.json"
        atomic_write_json(path, receipt)
        return path

    def _evidence(self, task: dict, *, include_profile: bool = True) -> list[str]:
        ids = []
        for claim, kind in [("Package proof", "package-proof"), (f"Profile proof for {task['outcome_class']}", "profile-proof")]:
            if kind == "profile-proof" and not include_profile:
                continue
            artifact = _write(self.project / f"docs/production-evidence/EP-001/{kind}.json", "{}")
            record = register_evidence(
                self.store, claim=claim, evidence_type=kind, artifact=artifact, actor="developer",
                task_id=task["task_id"], state_predicate="done", state_reached=True,
                expected_bytes=4096, retention_class="hot", dedup_key="EP-001:proof",
                raw_evidence_policy="minimal-proof", reproduction_recipe="launch fixture and reach outcome",
                outcome_class=task["outcome_class"], product_delta_id=task.get("playable_delta_id") or "",
                artifact_maturity_observation=task["artifact_maturity_candidate"],
            )
            ids.append(verify_evidence(self.store, record["evidence_id"], "reviewer")["evidence_id"])
        return ids

    def test_player_visible_text_file_cannot_masquerade_as_capture(self) -> None:
        ingest_handoff(self.store, self._handoff())
        task = self._start_first()
        receipt = self._receipt(task, capture_suffix=".txt")
        with self.assertRaisesRegex(AGPError, "image or video"):
            submit_task(self.store, task["task_id"], "developer", summary="bad", receipt_path=receipt, evidence_ids=self._evidence(task), lease_token=task["lease"]["lease_token"])

    def test_profile_evidence_is_enforced(self) -> None:
        ingest_handoff(self.store, self._handoff())
        task = self._start_first()
        with self.assertRaisesRegex(AGPError, "package/profile"):
            submit_task(self.store, task["task_id"], "developer", summary="missing profile", receipt_path=self._receipt(task), evidence_ids=self._evidence(task, include_profile=False), lease_token=task["lease"]["lease_token"])

    def test_expired_persistent_authority_fails_closed_before_claim(self) -> None:
        ingest_handoff(self.store, self._handoff())
        config = self.store.read("runtime-config.json")
        config["authority"]["authorization_scope"]["expires_at"] = "2000-01-01T00:00:00Z"
        self.store.write("runtime-config.json", config)
        with self.assertRaisesRegex(AGPError, "authorization .* expired"):
            claim_task(self.store, "RUN-EP-001", "developer")

    def test_receipt_authority_digest_must_match_persistent_scope(self) -> None:
        ingest_handoff(self.store, self._handoff())
        task = self._start_first()
        receipt_path = self._receipt(task)
        receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
        receipt["authority_scope"]["digest"] = "sha256:" + "0" * 64
        atomic_write_json(receipt_path, receipt)
        with self.assertRaisesRegex(AGPError, "authority scope"):
            submit_task(self.store, task["task_id"], "developer", summary="wrong authority", receipt_path=receipt_path, evidence_ids=self._evidence(task), lease_token=task["lease"]["lease_token"])

    def test_non_player_wave_is_valid_but_cannot_advance_maturity(self) -> None:
        bad = self._handoff(outcome_class="risk_reduction", maturity_candidate="DEVELOPER_PLAYABLE")
        with self.assertRaisesRegex(AGPError, "cannot claim artifact maturity"):
            ingest_handoff(self.store, bad)
        good = self._handoff(outcome_class="risk_reduction", maturity_candidate="NO_RUNNABLE_ARTIFACT")
        ingest_handoff(self.store, good)
        task = self._start_first()
        submitted, result = submit_task(self.store, task["task_id"], "developer", summary="risk only", receipt_path=self._receipt(task), evidence_ids=self._evidence(task), lease_token=task["lease"]["lease_token"])
        self.assertEqual(submitted["state"], "RECONCILING")
        self.assertFalse(result["product_outcome"]["player_visible_delta"])
        self.assertEqual(result["artifact_maturity_observation"]["candidate"], "NO_RUNNABLE_ARTIFACT")

    def test_hard_evidence_budget_is_enforced(self) -> None:
        ingest_handoff(self.store, self._handoff(budget_mode="hard"))
        task = self._start_first()
        with self.assertRaisesRegex(AGPError, "hardened budget"):
            submit_task(self.store, task["task_id"], "developer", summary="oversized", receipt_path=self._receipt(task, observed_bytes=999999), evidence_ids=self._evidence(task), lease_token=task["lease"]["lease_token"])

    def test_unlocked_art_batch_is_rejected_before_dispatch(self) -> None:
        style_file = _write(self.project / "docs/game/style-bible.md", "style\n")
        style = {"phase": "batch", "physical_feel_contract_ref": "docs/game/feel.md", "visual_style_contract_ref": "docs/game/style-bible.md", "style_bible_id": "STYLE-001", "style_bible_hash": _digest(style_file), "feedback_revision": "STYLE-FB-002", "supersedes_refs": ["STYLE-FB-001"], "canary_evidence_ref": None, "fixed_state_review_ref": None, "lock_status": "preflight"}
        with self.assertRaisesRegex(AGPError, "locked canary"):
            ingest_handoff(self.store, self._handoff(style=style))

    def test_non_player_successor_chain_emits_replan_signal(self) -> None:
        successor = {"OutcomeClass": "maintenance", "PlayableDeltaID": None, "ArtifactMaturityCandidate": "NO_RUNNABLE_ARTIFACT", "IntegrationCheckpoint": "EP-INTEGRATE-001", "SuccessorLineage": {"parent_execution_package_id": "EP-001", "changed_hypothesis": "Changed maintenance hypothesis", "new_evidence_claims": ["New evidence"], "player_visible_delta": False}}
        ingest_handoff(self.store, self._handoff(outcome_class="maintenance", second_package=successor))
        codes = {item["code"] for item in convergence_signals(queue_file(self.store))}
        self.assertIn("NON_PLAYER_SUCCESSOR_CHAIN", codes)
        self.assertIn("NO_PLAYER_VISIBLE_PACKAGE", codes)

    def test_project_observation_cannot_mutate_global_skill(self) -> None:
        observation = create_project_observation(
            self.store, actor="runner", problem="problem", context="context", root_cause="cause",
            pattern="pattern", counterexample="counterexample", evidence_ids=["EVD-001"],
            regression_guard="guard", confidence="medium", ttl_days=30,
        )
        self.assertEqual(observation["promotion_status"], "project_only")
        self.assertFalse(observation["global_skill_mutation_allowed"])

    def test_project_names_do_not_leak_into_operational_defaults(self) -> None:
        forbidden_names = ("Foot" + "Doll", "D" + "OD")
        operational_paths = [
            SKILL_ROOT / "SKILL.md",
            SKILL_ROOT / "route-hints.json",
            SKILL_ROOT / "agents/openai.yaml",
        ]
        for folder in ("schemas", "templates", "scripts", "workflows"):
            operational_paths.extend(path for path in (SKILL_ROOT / folder).rglob("*") if path.is_file() and "__pycache__" not in path.parts)
        offenders = []
        for path in operational_paths:
            try:
                content = path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue
            if any(name in content for name in forbidden_names):
                offenders.append(path.relative_to(SKILL_ROOT).as_posix())
        self.assertEqual(offenders, [], "project names must remain adoption evidence, not operational defaults")

    def test_evidence_report_separates_product_progress_and_economics(self) -> None:
        ingest_handoff(self.store, self._handoff())
        task = self._start_first()
        self._evidence(task)
        report = evidence_report(self.store)
        self.assertEqual(report["product_progress"]["player_visible"], 2)
        self.assertGreater(report["economics"]["observed_bytes"], 0)
        self.assertTrue(report["artifact_maturity"]["is_observation_only"])

    def test_shadow_adoption_reads_ignored_artifacts_without_mutating_state(self) -> None:
        state = {
            "project_id": "legacy-game", "current_stage": "Prototype", "gate_status": "not_ready",
            "work_items": [
                {"id": "WI-REFRESH-001", "status": "accepted", "lane": "Governance/IndependentMaintenance", "goal": "Refresh evidence", "evidence": ["evidence", "evidence/smoke.json"]},
                {"id": "WI-REFRESH-002", "status": "in_progress", "lane": "Governance/IndependentMaintenance", "goal": "Refresh evidence", "evidence": ["evidence/smoke.json"]},
            ],
        }
        state_path = self.project / "project-state/game-production-state.json"
        atomic_write_json(state_path, state)
        _write(self.project / "dist/game.exe", b"exe")
        _write(self.project / "dist/game.pck", b"pck")
        atomic_write_json(self.project / "evidence/smoke.json", {"actual": {"smoke_status": "PASS"}})
        report = build_shadow_report(self.project)
        self.assertTrue(report["state_unchanged"])
        self.assertFalse(report["state_authority_mutated"])
        self.assertEqual(report["artifact_maturity_observation"]["candidate"], "DEVELOPER_PLAYABLE")
        self.assertEqual(len(report["artifact_inventory"]["artifacts"]), 2)
        self.assertEqual(report["scan_policy"]["version"], "1.1.0")
        self.assertEqual(report["evidence_footprint"]["observed_files"], 1)
        self.assertEqual(sum(item.get("deduplicated_files", 0) for item in report["evidence_footprint"]["references"]), 1)

    def test_shadow_adoption_caps_references_and_prioritizes_current_proof(self) -> None:
        reference_limit = SHADOW_SCAN_POLICY["evidence_reference_limit"]
        references = [f"evidence/missing-{index:04d}.json" for index in range(reference_limit + 32)]
        references.append("evidence/current-smoke.json")
        state = {
            "project_id": "legacy-game", "current_stage": "Prototype", "gate_status": "not_ready",
            "work_items": [
                {
                    "id": "WI-ACTIVE-001", "status": "in_progress", "lane": "Governance/IndependentMaintenance",
                    "goal": "Refresh evidence", "evidence": references,
                },
            ],
        }
        state_path = self.project / "project-state/game-production-state.json"
        atomic_write_json(state_path, state)
        _write(self.project / "dist/game.exe", b"exe")
        atomic_write_json(self.project / "evidence/current-smoke.json", {"actual": {"smoke_status": "PASS"}})

        report = build_shadow_report(self.project)
        footprint = report["evidence_footprint"]
        self.assertTrue(report["state_unchanged"])
        self.assertEqual(footprint["referenced_paths"], len(references))
        self.assertEqual(footprint["references_considered"], reference_limit)
        self.assertFalse(footprint["reference_scan_complete"])
        self.assertFalse(footprint["scan_complete"])
        self.assertTrue(footprint["fresh_executable_smoke_observed"])
        self.assertEqual(report["artifact_maturity_observation"]["candidate"], "DEVELOPER_PLAYABLE")
        self.assertIn("EVIDENCE_REFERENCE_LIMIT_REACHED", {signal["code"] for signal in report["signals"]})

    def test_shadow_adoption_caps_json_parsing_and_prioritizes_current_proof(self) -> None:
        json_limit = SHADOW_SCAN_POLICY["json_parse_limit"]
        references = [f"evidence/archive-{index:04d}.json" for index in range(json_limit + 5)]
        references.append("evidence/current-smoke.json")
        state = {
            "project_id": "legacy-game", "current_stage": "Prototype", "gate_status": "not_ready",
            "work_items": [
                {
                    "id": "WI-ACTIVE-001", "status": "in_progress", "lane": "Governance/IndependentMaintenance",
                    "goal": "Refresh evidence", "evidence": references,
                },
            ],
        }
        state_path = self.project / "project-state/game-production-state.json"
        atomic_write_json(state_path, state)
        _write(self.project / "dist/game.exe", b"exe")
        for reference in references[:-1]:
            _write(self.project / reference, "{not-json")
        atomic_write_json(self.project / references[-1], {"actual": {"smoke_status": "PASS"}})

        report = build_shadow_report(self.project)
        footprint = report["evidence_footprint"]
        self.assertTrue(report["state_unchanged"])
        self.assertEqual(footprint["json_candidates_seen"], len(references))
        self.assertEqual(footprint["json_files_attempted"], json_limit)
        self.assertEqual(footprint["json_files_parsed"], 1)
        self.assertEqual(footprint["json_parse_failures"], json_limit - 1)
        self.assertFalse(footprint["json_parse_complete"])
        self.assertFalse(footprint["scan_complete"])
        self.assertTrue(footprint["fresh_executable_smoke_observed"])
        self.assertEqual(report["artifact_maturity_observation"]["candidate"], "DEVELOPER_PLAYABLE")
        self.assertIn("EVIDENCE_JSON_PARSE_LIMIT_REACHED", {signal["code"] for signal in report["signals"]})


if __name__ == "__main__":
    unittest.main()
