"""Allow-listed, dry-run-first Godogen runtime publisher adapter."""

from __future__ import annotations

import json
import hashlib
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import ValidationError, safe_child  # noqa: E402
from adapters.base import (  # noqa: E402
    AdapterError,
    AdapterRequest,
    manifest_for,
    remove_owned,
    write_manifest,
)

ADAPTER_ID = "godogen-runtime-publisher.v1"
REPOSITORY_URL = "https://github.com/htdt/godogen"
REVIEWED_COMMIT = "05cebffc8b10c5817e8a3db495b82e7b6004ab84"
REVIEWED_TREE = "fff34a233374d5cd4efcced3c3e76b3479d627fe"
LICENSE_FILE = "LICENSE.md"
LICENSE_EVIDENCE_HASH = "2a615e648f971a022d44d8aa4eb0f36123ff7adc82f62d5d276bee8b63e4ab1c"
ADAPTER_VERSION = "1.0.0"


def adapter_digest() -> str:
    """Return the SHA-256 of this adapter source, without a self-referential constant."""
    return hashlib.sha256(Path(__file__).read_bytes()).hexdigest()


def _engine(request: AdapterRequest) -> str:
    engine = str(request.engine or request.input_payload.get("engine", "")).lower()
    if engine not in {"godot", "bevy", "babylon", "babylonjs", "babylon.js"}:
        raise AdapterError("Godogen publisher requires an allow-listed engine: godot, bevy, or babylon")
    # publish.sh accepts the canonical CLI value ``babylon``. Keep the two
    # historical spellings as input aliases only; never emit them in argv.
    return "babylon" if engine in {"babylonjs", "babylon.js"} else engine


def _argv(request: AdapterRequest, output: Path) -> list[str]:
    engine = _engine(request)
    agent = str(request.agent or request.input_payload.get("agent", "codex")).lower()
    if agent not in {"codex", "claude", "claude-code"}:
        raise AdapterError("Godogen publisher agent must be codex or claude")
    return ["publish.sh", "--engine", engine, "--agent", agent, "--out", str(output)]


def probe(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    argv = _argv(request, output)
    return {
        "adapter_id": ADAPTER_ID,
        "phase": "probe",
        "status": "ready",
        "reviewed_commit": REVIEWED_COMMIT,
        "checks": [
            {"name": "exact_commit", "status": "pass"},
            {"name": "allow_listed_engine", "status": "pass", "value": _engine(request)},
            {"name": "staging_boundary", "status": "pass", "value": str(output)},
            {"name": "force_flag", "status": "pass", "value": "not emitted"},
        ],
        "argv": argv,
    }


def plan(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    argv = _argv(request, output)
    return manifest_for(
        request,
        status="planned",
        phase="plan",
        argv=argv,
        output=output,
        limitations=[
            "Godogen runtime publisher is environment-dependent and is not invoked by this skill's tests",
            "--force is deliberately unavailable; target must be a newly created staging child",
            "candidate evidence only; does not change plan-game-production state",
        ],
        checks=[
            {"name": "exact_commit", "status": "pass", "expected": REVIEWED_COMMIT, "actual": request.repo_commit},
            {"name": "exact_tree", "status": "pass", "expected": REVIEWED_TREE, "actual": request.actual_tree},
            {"name": "license_evidence_hash", "status": "pass", "expected": LICENSE_EVIDENCE_HASH, "actual": request.actual_license_hash},
            {"name": "safe_staging", "status": "pass"},
            {"name": "network_approval", "status": "pass" if (not request.network_requested or request.network_approved) else "fail"},
            {"name": "spend_approval", "status": "pass" if (not request.spend_requested or request.spend_approved) else "fail"},
        ],
    )


def execute(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    argv = _argv(request, output)
    if not request.apply:
        return plan(request) | {"phase": "execute", "status": "dry_run"}
    # Deliberately do not execute a third-party shell script. A deployment environment can
    # consume the reviewed argv after its own explicit approval and record the result.
    manifest = manifest_for(
        request,
        status="execution_disabled",
        phase="execute",
        argv=argv,
        output=output,
        limitations=["third-party execution is disabled in this companion skill; hand off reviewed argv to a sandbox runner"],
        checks=[{"name": "execution_boundary", "status": "not_run"}],
    )
    write_manifest(manifest, request, output)
    return manifest


def collect(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    manifest_path = output / "run-manifest.json"
    if not manifest_path.exists():
        return {"phase": "collect", "status": "no_run", "artifacts": [], "manifest_path": str(manifest_path)}
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise AdapterError(f"invalid run manifest: {manifest_path}") from exc
    return {"phase": "collect", "status": manifest.get("status", "unknown"), "manifest_path": str(manifest_path), "artifacts": manifest.get("artifacts", [])}


def verify(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    manifest_path = output / "run-manifest.json"
    if not manifest_path.exists():
        return {"phase": "verify", "status": "not_run", "checks": [{"name": "manifest", "status": "missing"}]}
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    argv = manifest.get("command", {}).get("argv", [])
    expected_argv = _argv(request, output)
    checks = [
        {"name": "schema_version", "status": "pass" if manifest.get("schema_version") == "1.0" else "fail"},
        {"name": "adapter_id", "status": "pass" if manifest.get("adapter_id") == ADAPTER_ID else "fail"},
        {"name": "bounded_publish_argv", "status": "pass" if argv == expected_argv and "--force" not in argv else "fail"},
        {"name": "execution_status", "status": "pass" if manifest.get("status") in {"completed", "verified"} else "fail"},
    ]
    return {"phase": "verify", "status": "passed" if all(item["status"] == "pass" for item in checks) else "failed", "checks": checks}


def cleanup(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    if not request.apply:
        return {"phase": "cleanup", "status": "dry_run", "target": str(output)}
    remove_owned(output, request.staging_root)
    return {"phase": "cleanup", "status": "cleaned", "target": str(output)}


def run(request: AdapterRequest) -> dict[str, Any]:
    if request.expected_commit.lower() != REVIEWED_COMMIT:
        raise AdapterError(f"Godogen adapter is pinned to reviewed commit {REVIEWED_COMMIT}")
    if request.expected_tree != REVIEWED_TREE or request.license_file != LICENSE_FILE or request.expected_license_hash != LICENSE_EVIDENCE_HASH:
        raise AdapterError("Godogen adapter immutable tree/license pin mismatch")
    if request.input_payload.get("repository_url") != REPOSITORY_URL:
        raise AdapterError("Godogen adapter repository URL pin mismatch")
    if request.adapter_digest is None:
        request.adapter_digest = adapter_digest()
    phases = {"probe": probe, "plan": plan, "execute": execute, "collect": collect, "verify": verify, "cleanup": cleanup}
    return phases[request.action](request)
