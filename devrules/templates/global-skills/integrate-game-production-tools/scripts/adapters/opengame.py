"""Allow-listed, bounded OpenGame CLI/SDK planning adapter."""

from __future__ import annotations

import json
import hashlib
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from adapters.base import AdapterError, AdapterRequest, manifest_for, remove_owned, write_manifest  # noqa: E402

ADAPTER_ID = "opengame-bounded-tools.v1"
REPOSITORY_URL = "https://github.com/leigest519/OpenGame"
REVIEWED_COMMIT = "c54307efe1dab927e7fc52dbb92af6b3df1d1c66"
REVIEWED_TREE = "b0f2980952f02b1fd7b35d54f46ae9c0e54542d3"
LICENSE_FILE = "LICENSE"
LICENSE_EVIDENCE_HASH = "c6ce1b0645f8183e274ba7f642b23b81a99c1f9090ba535adb72a900d2385f71"
ADAPTER_VERSION = "1.0.0"


def adapter_digest() -> str:
    """Return the SHA-256 of this adapter source, without a self-referential constant."""
    return hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
# The audited SDK transport is allow-listed only for the two pilot tools.  The
# repository also contains asset/tilemap concepts, but those require a reviewed
# sandbox writer/canUseTool adapter before they can be exposed here.
TOOLS = {"classify", "gdd"}
SDK_TOOL_NAMES = {
    "classify": "classify_game_type",
    "gdd": "generate_gdd",
}


def _tool(request: AdapterRequest) -> str:
    tool = str(request.input_payload.get("tool", "gdd")).lower()
    if tool not in TOOLS:
        raise AdapterError(f"OpenGame tool is not allow-listed: {tool}")
    return tool


def _argv(request: AdapterRequest, output: Path) -> list[str]:
    tool = _tool(request)
    # The audited OpenGame SDK transport is stream-json over stdin/stdout. Keep
    # the request bounded to the exact tool name and plan approval mode; never
    # place a prompt or arbitrary command string in argv.
    return [
        "opengame",
        "--input-format", "stream-json",
        "--output-format", "stream-json",
        "--channel=SDK",
        "--approval-mode", "plan",
        "--allowed-tools", SDK_TOOL_NAMES[tool],
    ]


def probe(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    return {
        "adapter_id": ADAPTER_ID,
        "phase": "probe",
        "status": "ready",
        "reviewed_commit": REVIEWED_COMMIT,
        "checks": [
            {"name": "exact_commit", "status": "pass"},
            {"name": "bounded_tool", "status": "pass", "value": _tool(request)},
            {"name": "approval_mode", "status": "pass", "value": "plan"},
            {"name": "input_transport", "status": "pass", "value": "stdin stream-json"},
            {"name": "yolo_flag", "status": "pass", "value": "not emitted"},
            {"name": "staging_boundary", "status": "pass", "value": str(output)},
        ],
    }


def plan(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    manifest = manifest_for(
        request,
        status="planned",
        phase="plan",
        argv=_argv(request, output),
        output=output,
        limitations=[
            "OpenGame is environment-dependent; only the audited stream-json SDK transport is allow-listed",
            "Pilot tools are classify_game_type and generate_gdd with approval-mode plan",
            "Asset/tilemap tools require a reviewed canUseTool/sandbox-writer adapter and remain unavailable",
            "--yolo, arbitrary tools, template collection, and debug repair are unavailable",
            "candidate evidence only; does not change plan-game-production state",
        ],
        checks=[
            {"name": "exact_commit", "status": "pass", "expected": REVIEWED_COMMIT, "actual": request.repo_commit},
            {"name": "exact_tree", "status": "pass", "expected": REVIEWED_TREE, "actual": request.actual_tree},
            {"name": "license_evidence_hash", "status": "pass", "expected": LICENSE_EVIDENCE_HASH, "actual": request.actual_license_hash},
            {"name": "approval_mode", "status": "pass", "value": "plan"},
            {"name": "input_transport", "status": "pass", "value": "stdin stream-json"},
            {"name": "safe_staging", "status": "pass"},
        ],
    )
    manifest["input_transport"] = {
        "kind": "stdin",
        "format": "stream-json",
        "prompt_in_argv": False,
    }
    return manifest


def execute(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    argv = _argv(request, output)
    if not request.apply:
        return plan(request) | {"phase": "execute", "status": "dry_run"}
    manifest = manifest_for(
        request,
        status="execution_disabled",
        phase="execute",
        argv=argv,
        output=output,
        limitations=["third-party OpenGame execution is disabled in this companion skill; use a separately reviewed sandbox runner"],
        checks=[{"name": "execution_boundary", "status": "not_run"}],
    )
    # The payload is supplied through the SDK's stdin stream contract. Keep
    # this machine-readable declaration in the normalized manifest rather than
    # serializing a potentially large prompt into argv.
    manifest["input_transport"] = {
        "kind": "stdin",
        "format": "stream-json",
        "prompt_in_argv": False,
    }
    write_manifest(manifest, request, output)
    return manifest


def collect(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    manifest_path = output / "run-manifest.json"
    if not manifest_path.exists():
        return {"phase": "collect", "status": "no_run", "artifacts": [], "manifest_path": str(manifest_path)}
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    return {"phase": "collect", "status": manifest.get("status", "unknown"), "manifest_path": str(manifest_path), "artifacts": manifest.get("artifacts", [])}


def verify(request: AdapterRequest) -> dict[str, Any]:
    output = request.validate()
    manifest_path = output / "run-manifest.json"
    if not manifest_path.exists():
        return {"phase": "verify", "status": "not_run", "checks": [{"name": "manifest", "status": "missing"}]}
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    argv = manifest.get("command", {}).get("argv", [])
    expected_tool = SDK_TOOL_NAMES.get(str(request.input_payload.get("tool", "gdd")).lower())
    expected_argv = [
        "opengame",
        "--input-format", "stream-json",
        "--output-format", "stream-json",
        "--channel=SDK",
        "--approval-mode", "plan",
        "--allowed-tools", expected_tool,
    ] if expected_tool else None
    transport = manifest.get("input_transport", {})
    checks = [
        {"name": "schema_version", "status": "pass" if manifest.get("schema_version") == "1.0" else "fail"},
        {"name": "adapter_id", "status": "pass" if manifest.get("adapter_id") == ADAPTER_ID else "fail"},
        {"name": "bounded_sdk_mode", "status": "pass" if argv == expected_argv else "fail"},
        {"name": "input_transport", "status": "pass" if transport == {"kind": "stdin", "format": "stream-json", "prompt_in_argv": False} else "fail"},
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
        raise AdapterError(f"OpenGame adapter is pinned to reviewed commit {REVIEWED_COMMIT}")
    if request.expected_tree != REVIEWED_TREE or request.license_file != LICENSE_FILE or request.expected_license_hash != LICENSE_EVIDENCE_HASH:
        raise AdapterError("OpenGame adapter immutable tree/license pin mismatch")
    if request.input_payload.get("repository_url") != REPOSITORY_URL:
        raise AdapterError("OpenGame adapter repository URL pin mismatch")
    if request.adapter_digest is None:
        request.adapter_digest = adapter_digest()
    phases = {"probe": probe, "plan": plan, "execute": execute, "collect": collect, "verify": verify, "cleanup": cleanup}
    return phases[request.action](request)
