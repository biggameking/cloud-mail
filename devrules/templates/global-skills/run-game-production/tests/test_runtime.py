from pathlib import Path
import json
import os
import socket
import subprocess
import tempfile
import unittest
import sys

SKILL_ROOT=Path(__file__).resolve().parents[1]
SCRIPTS=SKILL_ROOT/"scripts"
sys.path.insert(0,str(SCRIPTS))
from runtime_engine import dependency_cycle, validate_queue
from agp_core import LockError, RuntimeLock, atomic_write_json, load_json
from bootstrap_runtime import compile_queue_from_handoff, handoff_queue_projection_errors
from validate_source_absorption import EXPECTED_TREE_DIGEST, validate_ledger

class RuntimeTests(unittest.TestCase):
    def test_dependency_cycle(self):
        tasks=[{"task_id":"A","dependencies":["B"]},{"task_id":"B","dependencies":["A"]}]
        self.assertTrue(dependency_cycle(tasks))

    def test_queue_requires_evidence_and_acceptance(self):
        queue={"work_orders":[{"task_id":"A","state":"READY","dependencies":[],"owner_role":"x","verifier_role":"y","acceptance_criteria":[],"evidence_requirements":[],"lease":None}]}
        result=validate_queue(queue)
        self.assertGreaterEqual(len(result["errors"]),2)

    def test_atomic_json_roundtrip(self):
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/"x.json"
            atomic_write_json(path,{"x":1})
            self.assertEqual(load_json(path)["x"],1)

    def test_lock_is_exclusive(self):
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/"lock"
            with RuntimeLock(path,ttl_seconds=10):
                with self.assertRaises(Exception):
                    RuntimeLock(path,ttl_seconds=10).acquire()

    def test_expired_cross_host_lock_is_not_reclaimed(self):
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/"lock"
            atomic_write_json(path,{"token":"foreign","pid":999999999,"host":"another-host","created_at":"2000-01-01T00:00:00Z","expires_at":"2000-01-01T00:00:01Z"})
            with self.assertRaises(LockError):
                RuntimeLock(path,ttl_seconds=10).acquire()
            self.assertEqual(load_json(path)["token"],"foreign")

    def test_expired_same_host_dead_pid_lock_is_reclaimed(self):
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/"lock"
            host=socket.gethostname()
            atomic_write_json(path,{"token":"stale","pid":999999999,"host":host,"created_at":"2000-01-01T00:00:00Z","expires_at":"2000-01-01T00:00:01Z"})
            lock=RuntimeLock(path,ttl_seconds=10)
            lock.acquire()
            try:
                self.assertNotEqual(load_json(path)["token"],"stale")
            finally:
                lock.release()
            self.assertFalse(path.exists())

    def test_unreadable_lock_is_never_reclaimed(self):
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/"lock"
            path.write_text("{",encoding="utf-8")
            with self.assertRaises(LockError):
                RuntimeLock(path,ttl_seconds=10).acquire()
            self.assertTrue(path.exists())

    def test_queue_projection_rejects_plan_contract_drift(self):
        handoff={
            "handoff_id":"H-1","project":{"id":"game"},"plan_baseline":{"digest":"sha256:"+"1"*64},
            "target_milestone":{"id":"M1"},
            "artifact_maturity":{"authority":"plan-game-production","artifact_id":"ART-MAIN","current":"NO_RUNNABLE_ARTIFACT","target":"OWNER_ONE_CLICK_PLAYABLE"},
            "production_profile":{"evidence_requirements":[{"id":"PROFILE-1","applies_to":["player_visible"],"claim":"Outcome","type":"play-path","state_predicate":"done","required":True}]},
            "packages":[{
                "StateWorkItemID":"SWI-1","ExecutionPackageID":"EP-1","PackagePath":"docs/ep.md",
                "PackageDigest":"sha256:"+"2"*64,"Title":"Package","OutcomeClass":"player_visible",
                "PlayableDeltaID":"DELTA-1","ContentDomain":"gameplay","PlayerOutcome":"Outcome",
                "ArtifactMaturityCandidate":"OWNER_ONE_CLICK_PLAYABLE","IntegrationCheckpoint":None,
                "SuccessorLineage":{"parent_execution_package_id":None,"changed_hypothesis":None,"new_evidence_claims":["Outcome"],"player_visible_delta":True},
                "StylePreflight":{"phase":"not_applicable","physical_feel_contract_ref":None,"visual_style_contract_ref":None,"style_bible_id":None,"style_bible_hash":None,"feedback_revision":None,"supersedes_refs":[],"canary_evidence_ref":None,"fixed_state_review_ref":None,"lock_status":"not_applicable"},
                "EvidenceBudget":{"mode":"signal","expected_bytes":1024,"expected_minutes":1,"expected_attempts":2,"retention_class":"hot","dedup_key":"EP-1","raw_evidence_policy":"minimal","reproduction_recipe":"fixture"},
                "OperationalPriority":10,"RiskOrderingSignal":5,"WriteBoundary":["src/a"],
                "EvidenceDestination":"docs/evidence","CapabilityBindings":[],"Dependencies":[],
                "AcceptanceCriteria":["Observable outcome"],
                "EvidenceRequirements":[{"claim":"Outcome","type":"play-path","state_predicate":"done","required":True}],
                "RetryPolicy":{"max_attempts":2,"stopping_condition":"New hypothesis only","uncertain_effect_action":"block_for_reconciliation"},
                "RollbackOrRecovery":"Preserve evidence",
            }],
        }
        queue=compile_queue_from_handoff(handoff)
        self.assertEqual(handoff_queue_projection_errors(handoff,queue),[])
        queue["work_orders"][0]["retry_policy"]["max_attempts"]=9
        self.assertTrue(any("retry_policy" in item for item in handoff_queue_projection_errors(handoff,queue)))

    def test_source_absorption_ledger_is_exact_and_sealed(self):
        ledger=SKILL_ROOT/"assets/provenance/agentic-game-production-library-v1.0.json"
        result=validate_ledger(ledger)
        self.assertTrue(result["valid"],result["errors"])
        self.assertEqual(result["treeDigest"],EXPECTED_TREE_DIGEST)
        self.assertTrue(result["sealedForPostDeletionVerification"])

    def test_validation_command_returns_failure_exit_code(self):
        with tempfile.TemporaryDirectory() as td:
            completed=subprocess.run(
                [sys.executable,str(SCRIPTS/"agp.py"),"--project-root",td,"validate"],
                check=False,capture_output=True,text=True,
            )
            self.assertEqual(completed.returncode,1,completed.stdout+completed.stderr)
            self.assertFalse(json.loads(completed.stdout)["ok"])

if __name__ == "__main__": unittest.main()
