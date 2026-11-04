#!/usr/bin/env python3
"""Explicit local native discovery/turn-consumer probe; no LLM construction.

Use a reviewed, clean Hermes checkout and its existing Python environment.
This is not a Desktop/ACP/live-account acceptance test or an OS sandbox.
"""
from __future__ import annotations

import argparse
import copy
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

PIN = "96ed0e71ea2d75d325cc05c3e6468d213de2408d"


def require(condition: bool, reason: str) -> None:
    """Acceptance checks must remain active under -O and PYTHONOPTIMIZE."""
    if not condition:
        raise ValueError(reason)


def revision(root: Path) -> str:
    return subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"],
                          check=True, capture_output=True, text=True).stdout.strip()


def run(args) -> dict:
    hermes = Path(args.hermes_root).resolve(strict=True)
    devrules = Path(__file__).resolve().parents[2]
    if not re.fullmatch(r"[0-9a-f]{40}", args.expected_hermes_commit):
        raise ValueError("exact-hermes-commit-required")
    observed = revision(hermes)
    if observed != args.expected_hermes_commit:
        raise ValueError("hermes-revision-mismatch")
    head = revision(devrules)
    for root in (hermes, devrules):
        subprocess.run(["git", "-C", str(root), "diff", "--quiet", "HEAD", "--"], check=True)
        # Refuse known source-local credential carriers without opening them.
        if any((root / name).exists() for name in (".env", ".env.local")):
            raise ValueError("isolated-no-secret-checkout-required")
    sys.dont_write_bytecode = True
    node = shutil.which("node")
    if not node:
        raise ValueError("node-required")
    node = str(Path(node).resolve(strict=True))
    with tempfile.TemporaryDirectory(prefix="devrules-hermes-probe-") as temporary:
        root = Path(temporary).resolve()
        home = root / "profile"
        projects = [root / "project-a", root / "project-b"]
        for project in projects:
            project.mkdir()
        home.mkdir()
        bundled = root / "bundled-plugins"
        bundled.mkdir()
        env = {k: v for k, v in os.environ.items()
               if k.upper() in {"PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"}}
        # Hermes enables bundled plugins independently of plugins.enabled. Use its
        # native override for this empty owned fixture; still discover the real
        # installed user plugin, and keep the unexpected-plugin assertion below.
        env.update(HOME=str(home), USERPROFILE=str(home), HERMES_HOME=str(home),
                   HERMES_BUNDLED_PLUGINS=str(bundled))
        subprocess.run([node, str(devrules / "integrations/hermes-host/install.mjs"),
                        "install", "--hermes-home", str(home), "--apply", "--json"],
                       env=env, check=True, capture_output=True, text=True)
        # JSON is valid YAML. Only this newly created fixture is enabled. Unlike
        # the former probe, do not bypass discovery by calling register(ctx).
        (home / "config.yaml").write_text(json.dumps({"plugins": {"enabled": ["devrules"]}}), encoding="utf-8")
        original = Path.cwd()
        sys.path.insert(0, str(hermes))
        manager = None
        try:
            os.chdir(projects[0])
            with patch.dict(os.environ, env, clear=True), \
                    patch.object(socket.socket, "connect", side_effect=RuntimeError("probe-network-forbidden")), \
                    patch.object(socket, "create_connection", side_effect=RuntimeError("probe-network-forbidden")):
                from hermes_cli.plugins import get_plugin_manager
                from agent.runtime_cwd import set_session_cwd, clear_session_cwd
                from agent.turn_context import _collect_pre_llm_call_context, compose_user_api_content
                manager = get_plugin_manager()
                require(manager.home_path.resolve() == home, "wrong-native-profile")
                manager.discover_and_load()
                enabled = [item for item in manager.list_plugins() if item["enabled"]]
                require(len(enabled) == 1, "unexpected-enabled-plugin")
                require(enabled[0]["key"] == "devrules" and enabled[0]["source"] == "user", "wrong-plugin-owner")
                require(not enabled[0]["error"], "native-registration-failed")
                require(enabled[0]["tools"] == 0, "unexpected-tool-registration")
                installed = home / "plugins/devrules"
                require(manager.find_plugin_skill("devrules:entry") == installed / "skills/entry/SKILL.md", "wrong-skill-source")
                rendered = manager.render_system_prompt_sections({"session_id": "probe", "platform": "cli"})
                require(any(section.id == "devrules.entry" for section in rendered), "native-section-missing")
                history = [{"role": "user", "content": "prior fixture"}]
                before = copy.deepcopy(history)
                contexts = []
                try:
                    for index, project in enumerate(projects):
                        set_session_cwd(str(project))
                        agent = SimpleNamespace(session_id=f"fixture-{index}", model="offline-probe", platform="telegram")
                        text = _collect_pre_llm_call_context(agent, effective_task_id=f"task-{index}",
                            turn_id=f"turn-{index}", original_user_message="Review a small code change without executing it.",
                            messages=history, conversation_history=history)
                        require(str(project) in text and "Read the complete operating contract" in text, "native-context-not-consumed")
                        wire = compose_user_api_content("fixture request", "", text)
                        require(wire == "fixture request\n\n" + text, "wire-context-missing-or-rewritten")
                        contexts.append(text)
                    require(str(projects[0]) not in contexts[1], "cross-project-context-leak")
                    require(history == before, "history-mutated")
                    clear_session_cwd()
                    missing = _collect_pre_llm_call_context(agent, effective_task_id="missing", turn_id="missing",
                        original_user_message="fixture", messages=history, conversation_history=history)
                    require("session-project-required" in missing, "gateway-fell-back-to-process-cwd")
                    require(all(not list(project.iterdir()) for project in projects), "project-write-observed")
                finally:
                    clear_session_cwd()
                    manager.unload()
                    manager = None
        finally:
            if manager is not None:
                manager.unload()
            os.chdir(original)
            sys.path.remove(str(hermes))
        return {"schemaVersion": 1, "status": "pass", "hermesCommit": observed, "devrulesCommit": head,
                "scope": "native-discovery-registration-and-turn-context-consumer",
                "modelRequested": False, "liveProfileMutations": 0,
                "limitations": ["not-cli-desktop-acp-resume-conformance", "not-a-sandbox",
                                "fixture-enable-is-not-live-profile-enable", "bundled-plugin-coexistence-not-tested", "no-product-acceptance"]}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hermes-root", required=True)
    parser.add_argument("--expected-hermes-commit", default=PIN)
    try:
        print(json.dumps(run(parser.parse_args()), ensure_ascii=False))
        return 0
    except Exception as error:
        print(json.dumps({"schemaVersion": 1, "status": "fail", "errorType": type(error).__name__,
                          "scope": "native-discovery-registration-and-turn-context-consumer",
                          "note": "Inspect the exact local fixture; no runtime acceptance is claimed."}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
