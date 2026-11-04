#!/usr/bin/env python3
"""Run deterministic regression checks without installing or executing third-party tools."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import (  # noqa: E402
    ValidationError,
    dump_json,
    load_catalog,
    load_json,
)
from adapters import godogen, opengame  # noqa: E402
from adapters.base import AdapterRequest, AdapterError  # noqa: E402
from adapters.base import manifest_for  # noqa: E402
from evaluate_assessment import evaluate  # noqa: E402
from promote_assessment import preview as promotion_preview  # noqa: E402
from select_capability import select  # noqa: E402
from validate_registry import validate  # noqa: E402
from validate_capability_packs import validate_all as validate_all_packs  # noqa: E402
from validate_lock import validate as validate_project_lock  # noqa: E402


def _all_gates(value: bool = True) -> dict[str, bool]:
    names = [
        "license_clear", "commercial_terms_compatible", "platform_terms_compatible",
        "redistribution_terms_compatible", "notices_attribution_pass_through_trademark",
        "safe_code_loading", "safe_paths", "no_credential_or_data_exfiltration",
        "paid_calls_approved", "trusted_serialization", "implementation_evidence", "no_upstream_drift",
    ]
    return {name: value for name in names}


def _assert(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def main() -> int:
    checks: list[str] = []
    catalog = load_catalog()
    errors = validate(catalog, [])
    # The canonical validator needs the five audit records; validate them here too.
    from _common import load_assessments

    errors = validate(catalog, load_assessments())
    _assert(not errors, f"canonical registry invalid: {errors}")
    checks.append("registry")
    pack_report = validate_all_packs(catalog)
    _assert(pack_report["valid"] and pack_report["pack_count"] == 4, f"Capability Packs invalid: {pack_report}")
    checks.append("capability-packs")

    # Perfect numeric scores do not override unknown license/evidence or explicit drift.
    for label, patch in [
        ("no-license", {"license": {"status": "unknown", "spdx": ""}, "hard_gates": {**_all_gates(), "license_clear": False}}),
        ("junk", {"license": {"status": "reviewed", "spdx": "MIT"}, "junk": True}),
        ("fake-readme-only", {"license": {"status": "reviewed", "spdx": "MIT"}, "repository_type": "readme-only"}),
        ("drift", {"license": {"status": "reviewed", "spdx": "MIT"}, "hard_gates": {**_all_gates(), "no_upstream_drift": False}}),
        ("paid-unapproved", {"license": {"status": "reviewed", "spdx": "MIT"}, "hard_gates": {**_all_gates(), "paid_calls_approved": False}}),
        ("unsafe-paths", {"license": {"status": "reviewed", "spdx": "MIT"}, "unsafe_paths": True, "hard_gates": _all_gates()}),
        ("restricted-license", {"license": {"status": "reviewed", "spdx": "U3-SDK-Proprietary"}, "hard_gates": {**_all_gates(), "commercial_terms_compatible": False}}),
    ]:
        record = {
            "assessment_id": f"fixture.{label}", "integration_id": "github:fixture/example",
            "repository_url": "https://github.com/fixture/example", "reviewed_commit": "a" * 40,
            "tree_hash": "c" * 40, "license_evidence_hash": "d" * 64,
            "license": {"status": "unknown", "spdx": ""}, "hard_gates": _all_gates(),
            "evidence": ["src/main.py"],
            "score": 100, "capabilities": [{"capability_id": f"fixture.{label}", "decision": "absorb_method"}],
            **patch,
        }
        result = evaluate(record)
        _assert(result["decision"] == "rejected", f"{label} unexpectedly promoted")
    checks.append("hard-gates")

    with tempfile.TemporaryDirectory(prefix="integration-selftest-") as temp:
        root = Path(temp)
        repo = root / "repo"
        staging = root / "staging"
        project = root / "project"
        repo.mkdir(); staging.mkdir(); project.mkdir()
        valid = {
            "assessment_id": "fixture.valid", "integration_id": "github:fixture/valid",
            "repository_url": "https://github.com/fixture/valid", "reviewed_commit": "b" * 40,
            "tree_hash": "c" * 40, "license_evidence_hash": "d" * 64,
            "reviewed_at": "2026-08-10", "license": {"spdx": "MIT", "status": "reviewed", "evidence": "LICENSE"},
            "hard_gates": _all_gates(), "evidence": ["src/main.py"], "capabilities": [{"capability_id": "fixture.valid.conditional", "decision": "conditional_target", "status": "approved"}],
        }
        assessed = evaluate(valid)
        _assert(assessed["capabilities"][0]["eligible"], "valid assessment not eligible")
        catalog_dir = root / "catalog"
        catalog_dir.mkdir()
        shutil.copy2(SKILL_ROOT / "assets" / "catalog" / "integration-catalog.json", catalog_dir / "integration-catalog.json")
        promoted = promotion_preview(valid, load_catalog(catalog_dir))
        _assert(promoted["decision"] == "approved", "valid conditional capability was not promotable")
        missing_pack = dict(valid)
        missing_pack["assessment_id"] = "fixture.method-without-pack"
        missing_pack["capabilities"] = [{"capability_id": "fixture.method-without-pack", "decision": "absorb_method", "status": "approved"}]
        try:
            promotion_preview(missing_pack, load_catalog(catalog_dir))
        except ValidationError as exc:
            _assert("Capability Pack" in str(exc), "missing method pack failed for the wrong reason")
        else:
            raise AssertionError("absorb_method promoted without a materialized Capability Pack")
        checks.append("promotion")

        # Pilot is excluded by default and requires matching conditions.
        default_route = select(catalog, "godogen.runtime-publish", include_pilot=False, conditions={})
        _assert(not default_route["selected"] and default_route["excluded"], "pilot routed by default")
        pilot_route = select(catalog, "godogen.runtime-publish", include_pilot=True, conditions={"engine": "godot"}, approvals={"pilot-owner", "staging"})
        _assert(len(pilot_route["selected"]) == 1, "matching pilot was not selectable")
        pilot_without_approval = select(catalog, "godogen.runtime-publish", include_pilot=True, conditions={"engine": "godot"}, approvals=set())
        _assert(not pilot_without_approval["selected"], "pilot bypassed explicit approvals")
        pilot_without_conditions = select(catalog, "godogen.runtime-publish", include_pilot=True, conditions={}, approvals={"pilot-owner", "staging"})
        _assert(not pilot_without_conditions["selected"], "pilot bypassed non-empty conditions")
        checks.append("selection")

        # Godogen plan is dry-run, structured argv, pinned commit, and redacted.
        sensitive_field = "api" + "_key"
        sensitive_value = "fixture-" + "secret"
        request = AdapterRequest(
            adapter_id=godogen.ADAPTER_ID, action="plan", repo_root=repo, staging_root=staging,
            expected_commit=godogen.REVIEWED_COMMIT, repo_commit=godogen.REVIEWED_COMMIT,
            expected_tree=godogen.REVIEWED_TREE, license_file=godogen.LICENSE_FILE, expected_license_hash=godogen.LICENSE_EVIDENCE_HASH,
            engine="godot", input_payload={sensitive_field: sensitive_value, "repository_url": "https://github.com/htdt/godogen"},
        )
        try:
            godogen.run(request)
        except (ValidationError, AdapterError):
            # The fixture is deliberately not a Git checkout. The adapter must fail closed
            # instead of trusting a caller-supplied commit/tree claim.
            pass
        else:
            raise AssertionError("adapter accepted a non-Git checkout")
        request.actual_tree = godogen.REVIEWED_TREE
        request.actual_license_hash = godogen.LICENSE_EVIDENCE_HASH
        request.adapter_digest = godogen.adapter_digest()
        manifest = manifest_for(request, status="planned", phase="plan", argv=["publish.sh", "--engine", "godot"], output=staging / "run-output")
        _assert(manifest["dry_run"] is True and manifest["command"]["shell"] is False, "Godogen plan was not a dry-run argv")
        _assert(sensitive_value not in json.dumps(manifest), "secret leaked into manifest")
        _assert("--force" not in manifest["command"]["argv"], "Godogen emitted --force")
        babylon_request = AdapterRequest(**{**request.__dict__, "engine": "babylonjs"})
        babylon_argv = godogen._argv(babylon_request, staging / "babylon-output")
        _assert(babylon_argv[babylon_argv.index("--engine") + 1] == "babylon", "Godogen did not normalize Babylon to publish.sh's babylon value")
        opengame_request = AdapterRequest(
            adapter_id=opengame.ADAPTER_ID, action="plan", repo_root=repo, staging_root=staging,
            expected_commit=opengame.REVIEWED_COMMIT, repo_commit=opengame.REVIEWED_COMMIT,
            expected_tree=opengame.REVIEWED_TREE, license_file=opengame.LICENSE_FILE,
            expected_license_hash=opengame.LICENSE_EVIDENCE_HASH,
            input_payload={"tool": "gdd", "repository_url": opengame.REPOSITORY_URL},
        )
        opengame_argv = opengame._argv(opengame_request, staging / "opengame-output")
        _assert("--input-format" in opengame_argv and "stream-json" in opengame_argv, "OpenGame omitted stream-json input transport")
        _assert("--output-format" in opengame_argv and "--channel=SDK" in opengame_argv, "OpenGame omitted SDK output transport")
        _assert(opengame_argv[opengame_argv.index("--approval-mode") + 1] == "plan", "OpenGame approval mode is not plan")
        _assert(opengame_argv[opengame_argv.index("--allowed-tools") + 1] == "generate_gdd", "OpenGame did not map GDD to generate_gdd")
        _assert("--tool" not in opengame_argv and "--permission-mode" not in opengame_argv and "--yolo" not in opengame_argv, "OpenGame emitted an unbounded legacy flag")
        checks.append("godogen-plan")

        timeout_request = AdapterRequest(**{**request.__dict__, "output_rel": "timeout-output"})
        timeout_request.actual_tree = godogen.REVIEWED_TREE
        timeout_request.actual_license_hash = godogen.LICENSE_EVIDENCE_HASH
        timeout_request.adapter_digest = godogen.adapter_digest()
        timeout_request._checkout_identity = lambda: None  # type: ignore[method-assign]
        timeout_output = timeout_request.staging_root / "timeout-output"
        timeout_output.mkdir()
        timeout_manifest = manifest_for(timeout_request, status="timeout", phase="execute", argv=["publish.sh"], output=timeout_output)
        (timeout_output / "run-manifest.json").write_text(json.dumps(timeout_manifest), encoding="utf-8")
        timeout_result = godogen.verify(timeout_request)
        _assert(timeout_result["status"] == "failed", "timeout manifest was reported successful")
        checks.append("partial-timeout")

        # Boundary and approval failures fail closed.
        for output_rel in (".", "..", str(root / "outside")):
            bad = AdapterRequest(**{**request.__dict__, "output_rel": output_rel})
            try:
                godogen.run(bad)
            except (ValidationError, AdapterError):
                pass
            else:
                raise AssertionError(f"unsafe output path accepted: {output_rel}")
        for kwargs in ({"network_requested": True, "provider": "fixture"}, {"spend_requested": True, "budget": 1.0}):
            bad = AdapterRequest(**{**request.__dict__, **kwargs})
            try:
                godogen.run(bad)
            except (ValidationError, AdapterError):
                pass
            else:
                raise AssertionError("unapproved network/spend accepted")
        drift = AdapterRequest(**{**request.__dict__, "expected_commit": "c" * 40, "repo_commit": "c" * 40})
        try:
            godogen.run(drift)
        except (ValidationError, AdapterError):
            pass
        else:
            raise AssertionError("commit drift accepted")
        dangerous = AdapterRequest(**{**request.__dict__, "input_payload": {"argv": ["--yolo"]}})
        try:
            godogen.run(dangerous)
        except (ValidationError, AdapterError):
            pass
        else:
            raise AssertionError("--yolo accepted")
        checks.append("boundaries")

        # Symlink escape is rejected when the host permits creating symlinks.
        link = staging / "link"
        try:
            os.symlink(repo, link, target_is_directory=True)
        except (OSError, NotImplementedError):
            pass
        else:
            bad = AdapterRequest(**{**request.__dict__, "output_rel": "link/output"})
            try:
                godogen.run(bad)
            except (ValidationError, AdapterError):
                pass
            else:
                raise AssertionError("symlink escape accepted")
        checks.append("symlink")

        # CLI entry point is exercised without executing a third-party repository.
        cli = subprocess.run([
            sys.executable, str(SCRIPT_DIR / "run_adapter.py"), "--adapter", godogen.ADAPTER_ID,
            "--action", "plan", "--repo-root", str(repo), "--staging-root", str(staging), "--engine", "godot",
        ], capture_output=True, text=True, check=False)
        _assert(cli.returncode != 0 and "git checkout" in cli.stderr.lower(), "CLI trusted a non-Git checkout")
        cli_bad = subprocess.run([
            sys.executable, str(SCRIPT_DIR / "run_adapter.py"), "--adapter", godogen.ADAPTER_ID,
            "--repo-root", str(repo), "--staging-root", str(staging), "--force",
        ], capture_output=True, text=True, check=False)
        _assert(cli_bad.returncode != 0 and "force" in cli_bad.stderr.lower(), "CLI accepted --force")
        for alias in ("godogen-runtime-publisher", "opengame-bounded-tools"):
            alias_bad = subprocess.run([
                sys.executable, str(SCRIPT_DIR / "run_adapter.py"), "--adapter", alias,
                "--repo-root", str(repo), "--staging-root", str(staging),
            ], capture_output=True, text=True, check=False)
            _assert(alias_bad.returncode != 0 and "unknown adapter" in alias_bad.stderr.lower(), f"unversioned alias accepted: {alias}")
        checks.append("cli")

        # Exercise the real plan-game-production external overlay contracts when the
        # companion is installed beside that skill. This catches CSV/lock header drift.
        plan_skill = SKILL_ROOT.parent / "plan-game-production"
        initializer = plan_skill / "scripts" / "init_game_production.py"
        plan_validator = plan_skill / "assets" / "tools" / "validate_game_production_workspace.py"
        if initializer.exists() and plan_validator.exists():
            overlay = root / "overlay-project"
            init_result = subprocess.run([
                sys.executable, str(initializer), str(overlay), "--name", "Integration Overlay Test",
                "--project-id", "integration-overlay-test", "--external-integrations", "--apply",
            ], capture_output=True, text=True, check=False)
            _assert(init_result.returncode == 0, f"plan initializer failed: {init_result.stderr}")
            bind_result = subprocess.run([
                sys.executable, str(SCRIPT_DIR / "bind_capability.py"), "--project-root", str(overlay),
                "--capability-id", "godogen.proof-loop", "--purpose", "selftest method binding", "--apply",
            ], capture_output=True, text=True, check=False)
            _assert(bind_result.returncode == 0, f"companion binding failed: {bind_result.stderr}")
            bound_lock, lock_drift = validate_project_lock(overlay, catalog)
            _assert(bound_lock["integrations"] and not lock_drift, f"bound Capability Pack lock drifted: {lock_drift}")
            evidence = overlay / "docs" / "game" / "evidence" / "integrations" / "selftest.json"
            evidence.parent.mkdir(parents=True, exist_ok=True)
            evidence.write_text('{"status":"candidate"}\n', encoding="utf-8")
            state_before = (overlay / "project-state" / "game-production-state.json").read_text(encoding="utf-8")
            feedback_result = subprocess.run([
                sys.executable, str(SCRIPT_DIR / "record_capability_feedback.py"),
                "--project-root", str(overlay), "--feedback-id", "FEEDBACK-001",
                "--capability-id", "godogen.proof-loop", "--outcome", "accepted",
                "--observed-effect", "The bounded proof loop exposed the first failing runtime boundary.",
                "--limitation", "Fixture evidence only.",
                "--evidence-path", "docs/game/evidence/integrations/selftest.json", "--apply",
            ], capture_output=True, text=True, check=False)
            _assert(feedback_result.returncode == 0 and (overlay / "data" / "capability-feedback.jsonl").exists(), f"feedback recording failed: {feedback_result.stderr}")
            _assert((overlay / "project-state" / "game-production-state.json").read_text(encoding="utf-8") == state_before, "feedback mutated game state")
            transition_preview = subprocess.run([
                sys.executable, str(SCRIPT_DIR / "transition_capability_pack.py"),
                "--pack-id", "godogen.proof-loop", "--pack-version", "1.0.0", "--to", "needs_review",
                "--reason", "selftest preview", "--evidence", "fixture:evidence",
            ], capture_output=True, text=True, check=False)
            _assert(transition_preview.returncode == 0 and '"preview": true' in transition_preview.stdout, f"lifecycle preview failed: {transition_preview.stderr}")
            _assert(load_catalog()["entries"][0]["pack_digest"] == catalog["entries"][0]["pack_digest"], "lifecycle preview mutated catalog")
            plan_check = subprocess.run([sys.executable, str(plan_validator), str(overlay)], capture_output=True, text=True, check=False)
            _assert(plan_check.returncode == 0 and "validation: PASS" in plan_check.stdout, f"plan validator rejected binding: {plan_check.stdout}")
            checks.append("cross-skill-overlay")

    print(json.dumps({"passed": checks, "count": len(checks)}, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (AssertionError, ValidationError, AdapterError, OSError) as exc:
        print(f"selftest failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
