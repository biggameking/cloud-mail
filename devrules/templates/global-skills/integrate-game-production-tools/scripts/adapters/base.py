"""Shared allow-list adapter contract and normalized manifest helpers."""

from __future__ import annotations

import json
import hashlib
import os
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import (  # noqa: E402
    ValidationError,
    ensure_hex_commit,
    parse_approval,
    redact,
    remove_owned,
    safe_child,
    stable_hash,
    utc_now,
)


class AdapterError(ValidationError):
    """An adapter request failed a contract or governance check."""


def reject_dangerous_flags(value: Any) -> None:
    """Reject flags that would widen an adapter beyond its allow-list."""
    if isinstance(value, dict):
        for key, item in value.items():
            key_lower = str(key).lower()
            if key_lower in {"force", "yolo", "allow_all", "shell", "command_string", "shell_command"} and item:
                raise AdapterError(f"unsafe option is not allowed: {key}")
            if key_lower in {"command", "cmd", "argv_string"} and isinstance(item, str):
                raise AdapterError(f"arbitrary command strings are not allowed: {key}")
            if key_lower in {"command", "cmd", "argv", "args"} and isinstance(item, (list, tuple)):
                for argument in item:
                    if isinstance(argument, str) and any(char in argument for char in ";|&<>$`()"):
                        raise AdapterError("shell metacharacters are not allowed in adapter argv")
            reject_dangerous_flags(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            reject_dangerous_flags(item)
    elif isinstance(value, str) and value.strip().lower() in {"--force", "--yolo", "force", "yolo"}:
        raise AdapterError(f"unsafe option is not allowed: {value}")


@dataclass
class AdapterRequest:
    adapter_id: str
    action: str
    repo_root: Path
    staging_root: Path
    expected_commit: str
    repo_commit: str
    expected_tree: str | None = None
    license_file: str | None = None
    expected_license_hash: str | None = None
    expected_version: str | None = None
    repo_version: str | None = None
    adapter_digest: str | None = None
    capability_id: str = "external.capability"
    execution_package_id: str = "external-package"
    project_id: str = "project"
    engine: str | None = None
    agent: str | None = None
    provider: str | None = None
    network_requested: bool = False
    network_approved: bool = False
    credentials_requested: bool = False
    credentials_approved: bool = False
    spend_requested: bool = False
    spend_approved: bool = False
    budget: float | None = None
    output_rel: str = "run-output"
    input_payload: dict[str, Any] = field(default_factory=dict)
    apply: bool = False
    actual_tree: str | None = None
    actual_license_hash: str | None = None

    def _checkout_identity(self) -> None:
        git_dir = self.repo_root / ".git"
        if not git_dir.exists():
            raise AdapterError("repo_root must be a Git checkout; immutable commit/tree cannot be inferred")
        def git_rev_parse(argument: str) -> str:
            try:
                completed = subprocess.run(
                    ["git", "-C", str(self.repo_root), "rev-parse", argument],
                    check=True, capture_output=True, text=True, timeout=5,
                )
            except (OSError, subprocess.SubprocessError) as exc:
                raise AdapterError(f"unable to inspect checkout identity with git: {exc}") from exc
            value = completed.stdout.strip().lower()
            if not value:
                raise AdapterError(f"git returned empty identity for {argument}")
            return value
        actual_head = git_rev_parse("HEAD")
        actual_tree = git_rev_parse("HEAD^{tree}")
        if actual_head != self.repo_commit.lower() or actual_head != self.expected_commit.lower():
            raise AdapterError(f"actual checkout HEAD mismatch: expected {self.expected_commit}, got {actual_head}")
        if not self.expected_tree or actual_tree != self.expected_tree.lower():
            raise AdapterError(f"actual checkout tree mismatch: expected {self.expected_tree}, got {actual_tree}")
        self.actual_tree = actual_tree
        if not self.license_file or not self.expected_license_hash:
            raise AdapterError("adapter requires an exact audited license file and SHA-256")
        license_path = safe_child(self.license_file, self.repo_root, allow_nonexistent=False)
        self.actual_license_hash = hashlib.sha256(license_path.read_bytes()).hexdigest()
        if self.actual_license_hash != self.expected_license_hash.lower():
            raise AdapterError("audited license file SHA-256 mismatch")

    def validate(self) -> Path:
        if self.action not in {"probe", "plan", "execute", "collect", "verify", "cleanup"}:
            raise AdapterError(f"unsupported adapter action: {self.action}")
        reject_dangerous_flags(self.input_payload)
        expected = ensure_hex_commit(self.expected_commit)
        actual = ensure_hex_commit(self.repo_commit)
        if expected != actual:
            raise AdapterError(f"repository commit mismatch: expected {expected}, got {actual}")
        if self.expected_version is not None and self.expected_version != self.repo_version:
            raise AdapterError(f"repository version mismatch: expected {self.expected_version}, got {self.repo_version}")
        if not self.repo_root.exists() or not self.repo_root.is_dir() or self.repo_root.is_symlink():
            raise AdapterError("repo_root must be a real existing directory")
        if not self.staging_root.exists() or not self.staging_root.is_dir() or self.staging_root.is_symlink():
            raise AdapterError("staging_root must be a real existing directory")
        output = safe_child(self.output_rel, self.staging_root, allow_nonexistent=True)
        if self.network_requested and not parse_approval(self.network_approved):
            raise AdapterError("network requested without explicit network approval")
        if self.credentials_requested and not parse_approval(self.credentials_approved):
            raise AdapterError("credentials requested without explicit credential approval")
        if self.spend_requested:
            if not parse_approval(self.spend_approved):
                raise AdapterError("paid call requested without explicit spend approval")
            if self.budget is None or self.budget <= 0:
                raise AdapterError("paid call requires a positive explicit budget")
        if self.network_requested and not self.provider:
            raise AdapterError("network execution requires an explicit provider")
        self._checkout_identity()
        return output

    @classmethod
    def from_mapping(cls, mapping: dict[str, Any]) -> "AdapterRequest":
        def path_value(*names: str, default: str | None = None) -> Path:
            for name in names:
                if mapping.get(name) is not None:
                    return Path(str(mapping[name]))
            if default is None:
                raise AdapterError(f"missing required path: {names[0]}")
            return Path(default)

        def bool_value(name: str, default: bool = False) -> bool:
            value = mapping.get(name, default)
            return parse_approval(value) if value is not None else default

        repo_root = path_value("repo_root", "repo", "repository_root")
        staging_root = path_value("staging_root", "staging", "staging_dir")
        expected_commit = str(mapping.get("expected_commit", mapping.get("reviewed_commit", "")))
        repo_commit = str(mapping.get("repo_commit", mapping.get("commit", expected_commit)))
        input_payload = mapping.get("input_payload", mapping.get("input", {}))
        if not isinstance(input_payload, dict):
            input_payload = {}
        if mapping.get("repository_url") is not None:
            input_payload = dict(input_payload)
            input_payload.setdefault("repository_url", mapping.get("repository_url"))
        return cls(
            adapter_id=str(mapping.get("adapter_id", "")),
            action=str(mapping.get("action", "plan")),
            repo_root=repo_root,
            staging_root=staging_root,
            expected_commit=expected_commit,
            repo_commit=repo_commit,
            expected_tree=mapping.get("expected_tree", mapping.get("tree_hash")),
            license_file=mapping.get("license_file"),
            expected_license_hash=mapping.get("expected_license_hash", mapping.get("license_evidence_hash")),
            expected_version=mapping.get("expected_version"),
            repo_version=mapping.get("repo_version", mapping.get("version")),
            adapter_digest=mapping.get("adapter_digest"),
            capability_id=str(mapping.get("capability_id", "external.capability")),
            execution_package_id=str(mapping.get("execution_package_id", "external-package")),
            project_id=str(mapping.get("project_id", "project")),
            engine=mapping.get("engine"),
            agent=mapping.get("agent"),
            provider=mapping.get("provider"),
            network_requested=bool_value("network_requested", bool_value("network", False)),
            network_approved=bool_value("network_approved", False),
            credentials_requested=bool_value("credentials_requested", False),
            credentials_approved=bool_value("credentials_approved", False),
            spend_requested=bool_value("spend_requested", bool_value("paid", False)),
            spend_approved=bool_value("spend_approved", False),
            budget=float(mapping["budget"]) if mapping.get("budget") is not None else None,
            output_rel=str(mapping.get("output_rel", mapping.get("output", "run-output"))),
            input_payload=input_payload,
            apply=bool_value("apply", False),
        )


def manifest_for(request: AdapterRequest, *, status: str, phase: str, argv: list[str], output: Path, limitations: list[str] | None = None, artifacts: list[dict[str, Any]] | None = None, checks: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    input_hash = stable_hash({"capability_id": request.capability_id, "input": request.input_payload})
    run_hash = stable_hash({"adapter": request.adapter_id, "commit": request.repo_commit, "input_hash": input_hash, "argv": argv})[:20]
    return redact({
        "schema_version": "1.0",
        "run_id": f"dryrun-{run_hash}",
        "execution_package_id": request.execution_package_id,
        "project_id": request.project_id,
        "capability_id": request.capability_id,
        "adapter_id": request.adapter_id,
        "adapter_version": "1.0.0",
        "adapter_digest": request.adapter_digest,
        "repository": {"url": request.input_payload.get("repository_url"), "commit": request.repo_commit, "tree": request.actual_tree, "version": request.repo_version, "license_evidence_hash": request.actual_license_hash},
        "phase": phase,
        "status": status,
        "dry_run": not request.apply,
        "started_at": None,
        "ended_at": None,
        "input_hash": input_hash,
        "command": {"argv": argv, "shell": False},
        "staging_root": str(request.staging_root),
        "network": {"requested": request.network_requested, "approved": request.network_approved, "provider": request.provider, "endpoints": []},
        "credentials": {"requested": request.credentials_requested, "approved": request.credentials_approved, "references": []},
        "spend": {"requested": request.spend_requested, "approved": request.spend_approved, "budget": request.budget, "planned": 0, "actual": None, "currency": "USD"},
        "artifacts": artifacts or [],
        "checks": checks or [],
        "limitations": limitations or ["candidate evidence only; does not change plan-game-production state"],
        "output_path": str(output),
    })


def write_manifest(manifest: dict[str, Any], request: AdapterRequest, output: Path) -> Path:
    output.mkdir(parents=True, exist_ok=True)
    manifest_path = output / "run-manifest.json"
    if not request.apply:
        return manifest_path
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return manifest_path
