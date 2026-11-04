"""Probe-verdict regressions. Fake Hermes/Git are NOT native-host evidence."""
from __future__ import annotations

import ast
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

PROBE = Path(__file__).resolve().parents[1] / "probe.py"
CASES = (
    "wrong-native-profile", "unexpected-enabled-plugin", "wrong-plugin-owner",
    "native-registration-failed", "unexpected-tool-registration", "wrong-skill-source",
    "native-section-missing", "native-context-not-consumed", "wire-context-missing-or-rewritten",
    "cross-project-context-leak", "history-mutated", "gateway-fell-back-to-process-cwd",
    "project-write-observed",
)


def fixture_result(case: str, probe_path: Path) -> dict:
    # Run the real probe from an owned empty checkout. Ambient source-local
    # credential carriers must neither contaminate fixtures nor be bypassed.
    with tempfile.TemporaryDirectory(prefix="hermes-probe-source-") as root:
        isolated = Path(root) / "integrations/hermes-host/probe.py"
        isolated.parent.mkdir(parents=True)
        isolated.write_bytes(probe_path.read_bytes())
        return isolated_fixture_result(case, isolated)


def isolated_fixture_result(case: str, probe_path: Path) -> dict:
    spec = importlib.util.spec_from_file_location("probe_under_test", probe_path)
    probe = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(probe)
    state = types.SimpleNamespace(cwd=None, first=None, unloaded=False, isolated=False)

    class Manager:
        @property
        def home_path(self):
            home = Path(os.environ["HERMES_HOME"])
            return home.parent if case == "wrong-native-profile" else home

        def discover_and_load(self):
            # Source-native behavior: enabled user plugins do not disable bundled
            # defaults. Only the owned empty override removes those defaults.
            raw = os.environ.get("HERMES_BUNDLED_PLUGINS")
            directory = Path(raw) if raw else None
            state.isolated = bool(directory and directory.is_dir()
                and directory.parent == Path(os.environ["HERMES_HOME"]).parent
                and not any(directory.iterdir()))

        def list_plugins(self):
            row = dict(enabled=True, key="devrules", source="user", error=None, tools=0)
            if case == "wrong-plugin-owner":
                row["source"] = "another-source"
            if case == "native-registration-failed":
                row["error"] = "fixture-error"
            if case == "unexpected-tool-registration":
                row["tools"] = 1
            return [row, dict(row)] if case == "unexpected-enabled-plugin" or not state.isolated else [row]

        def find_plugin_skill(self, name):
            return None if case == "wrong-skill-source" else Path(os.environ["HERMES_HOME"]) / "plugins/devrules/skills/entry/SKILL.md"

        def render_system_prompt_sections(self, info):
            return [] if case == "native-section-missing" else [types.SimpleNamespace(id="devrules.entry")]

        def unload(self):
            state.unloaded = True

    manager = Manager()
    plugins = types.ModuleType("hermes_cli.plugins")
    plugins.get_plugin_manager = lambda: manager
    cwd_module = types.ModuleType("agent.runtime_cwd")
    cwd_module.set_session_cwd = lambda value: setattr(state, "cwd", value)
    cwd_module.clear_session_cwd = lambda: setattr(state, "cwd", None)
    turn = types.ModuleType("agent.turn_context")

    def collect(agent, **kwargs):
        if state.cwd is None:
            return "wrong fallback" if case == "gateway-fell-back-to-process-cwd" else "session-project-required"
        if case == "native-context-not-consumed":
            return "missing context"
        if state.first is None:
            state.first = state.cwd
        if case == "history-mutated":
            kwargs["messages"][0]["content"] = "fixture mutation"
        if case == "project-write-observed":
            (Path(state.cwd) / "unexpected.txt").write_text("fixture only", encoding="utf-8")
        text = f"{state.cwd}: Read the complete operating contract"
        return text + state.first if case == "cross-project-context-leak" else text

    turn._collect_pre_llm_call_context = collect
    turn.compose_user_api_content = lambda text, memory, context: "bad wire" if case == "wire-context-missing-or-rewritten" else text + "\n\n" + context
    modules = {"hermes_cli": types.ModuleType("hermes_cli"), "hermes_cli.plugins": plugins,
               "agent": types.ModuleType("agent"), "agent.runtime_cwd": cwd_module, "agent.turn_context": turn}
    start_cwd, start_path = Path.cwd(), list(sys.path)
    with tempfile.TemporaryDirectory(prefix="hermes-probe-test-") as root, \
            patch.dict(sys.modules, modules), \
            patch.object(probe.subprocess, "run", return_value=types.SimpleNamespace(returncode=0, stdout=probe.PIN)), \
            patch.object(probe.shutil, "which", return_value=sys.executable):
        try:
            if case.startswith("carrier:"):
                _, owner, name = case.split(":")
                source = Path(root) if owner == "hermes" else probe_path.parents[2]
                (source / name).write_text("fixture-only=true\n", encoding="utf-8")
            result = probe.run(types.SimpleNamespace(hermes_root=root, expected_hermes_commit=probe.PIN))
            outcome = {"status": result["status"]}
        except Exception as error:
            outcome = {"status": "rejected", "reason": str(error)}
    return {**outcome, "cleanup": state.unloaded and state.cwd is None and Path.cwd() == start_cwd and sys.path == start_path}


class ProbeVerdictTests(unittest.TestCase):
    def child(self, case, flags):
        environment = {k: v for k, v in os.environ.items() if k.upper() in {
            "PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"}}
        result = subprocess.run([sys.executable, *flags, "-B", str(Path(__file__).resolve()),
                                 "--fixture", case, str(PROBE)], capture_output=True, text=True,
                                encoding="utf-8", env=environment, timeout=10, check=True)
        return json.loads(result.stdout)

    def test_all_acceptance_failures_reject_with_and_without_optimization(self):
        for flags in ([], ["-O"], ["-OO"]):
            outcomes = self.child("all", flags)
            for case in CASES:
                with self.subTest(flags=flags, case=case):
                    result = outcomes[case]
                    self.assertEqual(result["status"], "rejected")
                    self.assertEqual(result["reason"], case)
                    self.assertTrue(result["cleanup"])

    def test_valid_fixture_passes_in_each_interpreter_mode(self):
        for flags in ([], ["-O"], ["-OO"]):
            with self.subTest(flags=flags):
                self.assertEqual(self.child("valid", flags), {"status": "pass", "cleanup": True})

    def test_acceptance_checks_are_not_debug_assertions(self):
        tree = ast.parse(PROBE.read_text(encoding="utf-8"))
        self.assertFalse(any(isinstance(node, ast.Assert) for node in ast.walk(tree)))

    def test_source_local_carriers_reject_before_plugin_loading(self):
        for flags in ([], ["-O"], ["-OO"]):
            for owner in ("hermes", "devrules"):
                for name in (".env", ".env.local"):
                    with self.subTest(flags=flags, owner=owner, name=name):
                        self.assertEqual(self.child(f"carrier:{owner}:{name}", flags), {
                            "status": "rejected", "reason": "isolated-no-secret-checkout-required",
                            "cleanup": False,
                        })


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--fixture":
        result = ({case: fixture_result(case, Path(sys.argv[3])) for case in CASES}
                  if sys.argv[2] == "all" else fixture_result(sys.argv[2], Path(sys.argv[3])))
        print(json.dumps(result))
    else:
        unittest.main()
