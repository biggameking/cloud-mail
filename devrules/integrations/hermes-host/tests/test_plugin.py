"""Offline adapter tests. Fixture context is NOT real Hermes conformance."""
import contextvars
import copy
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

PACKAGE = Path(__file__).resolve().parents[1]


class Context:
    def __init__(self):
        self.settings = {}
        self.sections = {}
        self.skills = {}
        self.hooks = {}
        self.commands = {}

    def get_config(self, key, default=None):
        return self.settings.get(key, default)

    def register_system_prompt_section(self, name, content, **kwargs):
        self.sections[name] = (content, kwargs)

    def register_skill(self, name, path, **kwargs):
        self.skills[name] = path

    def register_hook(self, name, handler):
        self.hooks[name] = handler

    def register_command(self, name, handler, **kwargs):
        self.commands[name] = handler


class AdapterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="hermes-adapter-")
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name).resolve()
        self.source = root / "源 source"
        self.repo = root / "项目 with spaces"
        self.other = root / "another project"
        self.home = root / "profile"
        self.repo.mkdir()
        self.other.mkdir()
        shutil.copytree(PACKAGE, self.source / "integrations/hermes-host",
                        ignore=shutil.ignore_patterns("tests", "__pycache__"))
        (self.source / "always-readme.md").write_text("# Canonical fixture body\n")
        (self.source / "routing").mkdir()
        (self.source / "routing/root.json").write_text("{}")
        for directory in ("scripts/devrules-lib", "hooks"):
            (self.source / directory).mkdir(parents=True, exist_ok=True)
        # The production bridge executes these fixture owners only in this test
        # temp tree. Full DevRules owner regression is a separate required lane.
        (self.source / "scripts/devrules-lib/routing-command.mjs").write_text("""
export const parseRoutingArgs = () => ({});
export const executeRoutingQuery = (args) => ({root: args.repo, exitCode: 0, result: {routes: []}});
export const compactRoutingResult = () => ({status:'matched',receiptId:'fixture',routes:[],requiredReads:[]});
""")
        (self.source / "hooks/workflow-activation-core.mjs").write_text(
            "export const buildWorkflowActivationPlan = () => ({status:'active'});")
        (self.source / "hooks/workflow-host-adapters.mjs").write_text(
            "export const workflowHostProfile = (id) => ({id});")
        subprocess.run(["node", str(self.source / "integrations/hermes-host/install.mjs"),
                        "install", "--hermes-home", str(self.home), "--apply"],
                       check=True, capture_output=True)
        self.installed = self.home / "plugins/devrules"
        self.name = f"devrules_test_{id(self)}"
        spec = importlib.util.spec_from_file_location(self.name, self.installed / "__init__.py",
                                                      submodule_search_locations=[str(self.installed)])
        self.module = importlib.util.module_from_spec(spec)
        sys.modules[self.name] = self.module
        spec.loader.exec_module(self.module)
        self.addCleanup(lambda: sys.modules.pop(self.name, None))
        self.addCleanup(lambda: sys.modules.pop(self.name + ".runtime", None))
        self.runtime = sys.modules[self.name + ".runtime"]
        self.cwd = contextvars.ContextVar("fixture_cwd", default=None)
        self.carrier = contextvars.ContextVar("fixture_carrier", default="")
        native = types.ModuleType("agent.runtime_cwd")
        native.resolve_context_cwd = self.cwd.get
        native.scope_terminal_cwd = self.carrier.get
        mock_modules = patch.dict(sys.modules, {"agent": types.ModuleType("agent"), "agent.runtime_cwd": native})
        mock_modules.start()
        self.addCleanup(mock_modules.stop)
        self.ctx = Context()
        self.module.register(self.ctx)

    def hook(self, message="fix a bug", platform="cli", **kwargs):
        return self.ctx.hooks["pre_llm_call"](user_message=message, platform=platform, **kwargs)

    def test_native_registration_has_no_model_tool_memory_or_runner(self):
        self.assertEqual(set(self.ctx.hooks), {"pre_llm_call"})
        self.assertEqual(set(self.ctx.skills), {"entry"})
        self.assertEqual(set(self.ctx.commands), {"devrules"})
        self.assertEqual(set(self.ctx.sections), {"devrules.entry"})
        callback, spec = self.ctx.sections["devrules.entry"]
        self.assertLess(len(callback({})), spec["max_chars"])
        self.assertNotIn("Canonical fixture body", callback({}))
        self.assertEqual(callback({"session_id": "a"}), callback({"session_id": "b"}))

    def test_real_node_bridge_uses_stdin_not_shell_or_task_argv(self):
        self.cwd.set(self.repo)
        with patch.dict(os.environ, {"OPENAI_API_KEY": "DO-NOT-FORWARD", "NODE_OPTIONS": "--bad-option"}):
            with patch.object(self.runtime, "_run_bridge", wraps=self.runtime._run_bridge) as run:
                result = self.hook("private task $(); quotation ' 中文")
        self.assertIn("Routing: matched", result["context"])
        argv = run.call_args.args[0]
        self.assertEqual(len(argv), 2)
        self.assertNotIn("private task", json.dumps(argv))
        self.assertNotIn("OPENAI_API_KEY", run.call_args.kwargs["env"])
        self.assertNotIn("NODE_OPTIONS", run.call_args.kwargs["env"])
        self.assertNotIn("private task", result["context"])

    def test_session_cwd_not_process_cwd_controls_project(self):
        self.cwd.set(self.repo)
        first = self.hook(platform="telegram")
        self.cwd.set(self.other)
        second = self.hook(platform="telegram")
        self.assertIn(str(self.repo), first["context"])
        self.assertIn(str(self.other), second["context"])
        self.assertNotIn(str(self.repo), second["context"])
        self.assertNotIn(str(self.other), first["context"])

    def test_missing_gateway_context_never_uses_launch_directory(self):
        self.cwd.set(None)
        self.assertIn("unavailable", self.hook(platform="telegram")["context"])
        self.assertIn("unavailable", self.hook(platform="") ["context"])
        self.ctx.settings["repository"] = str(self.repo)
        self.assertIn(str(self.repo), self.hook(platform="telegram")["context"])

    def test_explicit_profile_and_session_mismatch_is_visible(self):
        self.cwd.set(self.other)
        self.ctx.settings["repository"] = str(self.repo)
        self.assertIn("unavailable", self.hook(platform="telegram")["context"])

    def test_missing_configured_cwd_is_not_silently_substituted(self):
        self.cwd.set(None)
        self.carrier.set(str(self.repo / "gone"))
        with patch.object(self.runtime.os, "getcwd", return_value=str(self.repo)):
            self.assertIn("unavailable", self.hook()["context"])

    def test_cli_launch_directory_is_supported_without_profile_setting(self):
        with patch.object(self.runtime.os, "getcwd", return_value=str(self.repo)):
            self.assertIn(str(self.repo), self.hook()["context"])

    def test_hook_preserves_caller_history_and_accepts_additive_kwargs(self):
        self.cwd.set(self.repo)
        history = [{"role": "user", "content": "prior"}, {"role": "assistant", "content": "result"}]
        before = copy.deepcopy(history)
        result = self.hook(conversation_history=history, session_id="one", is_first_turn=False, future_field=True)
        self.assertEqual(history, before)
        self.assertEqual(set(result), {"context"})
        self.assertIn("Read the complete operating contract", result["context"])

    def test_invalid_bridge_json_or_identity_does_not_leak(self):
        self.cwd.set(self.repo)
        for content in ("SECRET-not-json", json.dumps({"schemaVersion": 1, "host": "other", "repo": str(self.repo)})):
            with patch.object(self.runtime, "_run_bridge", return_value=types.SimpleNamespace(returncode=0, stdout=content)):
                result = self.hook("secret user text")
            self.assertIn("unavailable", result["context"])
            self.assertNotIn("SECRET", result["context"])
            self.assertNotIn("secret user text", result["context"])

    def test_timeout_returns_one_visible_failure_without_retry(self):
        self.cwd.set(self.repo)
        with patch.object(self.runtime, "_run_bridge", side_effect=subprocess.TimeoutExpired("private command", 8)) as run:
            result = self.hook()
        self.assertEqual(run.call_count, 1)
        self.assertIn("unavailable", result["context"])
        self.assertNotIn("private command", result["context"])

    def test_edited_installation_and_bridge_are_not_executed(self):
        self.cwd.set(self.repo)
        (self.installed / "runtime.py").write_text("user-edited\n")
        with patch.object(self.runtime, "_run_bridge") as run:
            result = self.hook()
        run.assert_not_called()
        self.assertIn("unavailable", result["context"])

    def test_drifted_bridge_entry_requires_explicit_reinstallation(self):
        self.cwd.set(self.repo)
        bridge = self.source / "integrations/hermes-host/bridge.mjs"
        bridge.write_text(bridge.read_text() + "\n// changed\n")
        with patch.object(self.runtime, "_run_bridge") as run:
            self.assertIn("unavailable", self.hook()["context"])
        run.assert_not_called()

    def test_slash_is_read_only_and_no_arbitrary_command_passthrough(self):
        self.cwd.set(self.repo)
        status = json.loads(self.ctx.commands["devrules"]("status"))
        self.assertEqual(status["operation"], "status")
        self.assertFalse(status["runtimeVerified"])
        for value in ("exec rm -rf /", "install --apply", "watcher start"):
            self.assertIn("Usage", self.ctx.commands["devrules"](value))

    def test_frozen_context_does_not_change_when_rules_change(self):
        self.cwd.set(self.repo)
        render = self.ctx.sections["devrules.entry"][0]
        original = render({})
        before = self.hook()["context"]
        (self.source / "always-readme.md").write_text("A reviewed new contract")
        after = self.hook()["context"]
        self.assertEqual(render({}), original)
        self.assertNotEqual(before, after)

    def test_bad_host_api_fails_registration_without_optimistic_support(self):
        bad = Context()
        bad.register_system_prompt_section = None
        with self.assertRaisesRegex(RuntimeError, "lacks a required"):
            self.module.register(bad)
        self.assertEqual(bad.hooks, {})

    def test_no_project_state_or_profile_config_created_by_turns(self):
        self.cwd.set(self.repo)
        self.hook()
        self.assertEqual(list(self.repo.iterdir()), [])
        self.assertFalse((self.home / "config.yaml").exists())
        self.assertFalse((self.home / "skills").exists())


if __name__ == "__main__":
    unittest.main()
