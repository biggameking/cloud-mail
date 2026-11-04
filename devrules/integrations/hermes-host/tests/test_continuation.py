"""Continuation regressions: real bounded subprocesses, fixture Hermes APIs."""
import json
import os
import sys
import time
import types
import unittest
from unittest.mock import patch

import test_plugin as legacy


class RuntimeContinuationTests(unittest.TestCase):
    setUp = legacy.AdapterTests.setUp
    hook = legacy.AdapterTests.hook

    def test_explicit_slash_path_bootstraps_without_process_cwd_or_config(self):
        self.cwd.set(None)
        result = json.loads(self.ctx.commands['devrules']('status --repo ' + json.dumps(str(self.repo))))
        self.assertEqual(result['repo'], str(self.repo))
        self.assertEqual(result['projectRoot'], str(self.repo))
        self.assertFalse((self.home / 'config.yaml').exists())

    def test_explicit_slash_does_not_override_another_live_session(self):
        self.cwd.set(self.other)
        with patch.object(self.runtime, '_run_bridge') as invoke:
            result = self.ctx.commands['devrules']('status --repo ' + json.dumps(str(self.repo)))
        invoke.assert_not_called()
        self.assertIn('profile-session-project-conflict', result)

    def test_route_explicit_path_preserves_literal_task_and_rejects_trailing_status_command(self):
        self.cwd.set(None)
        task = "Review 'quoted' \\code and 中文; do not execute $anything"
        with patch.object(self.runtime, '_run_bridge', wraps=self.runtime._run_bridge) as invoke:
            value = self.ctx.commands['devrules']('route --repo ' + json.dumps(str(self.repo)) + ' ' + task)
        self.assertEqual(json.loads(invoke.call_args.kwargs['input'])['prompt'], task)
        self.assertIn('Routing:', value)
        self.assertIn('Usage', self.ctx.commands['devrules']('status --repo ' + json.dumps(str(self.repo)) + ' --apply'))

    def test_bool_schema_cannot_masquerade_as_protocol_version_one(self):
        self.cwd.set(self.repo)
        response = dict(schemaVersion=True, host='hermes', repo=str(self.repo), operation='route', status='ready', context='not verified')
        with patch.object(self.runtime, '_run_bridge', return_value=types.SimpleNamespace(returncode=0, stdout=json.dumps(response))):
            self.assertIn('invalid-bridge-response', self.hook()['context'])

    def test_false_and_null_profile_values_are_invalid_not_absent(self):
        self.cwd.set(self.repo)
        for setting in (False, None, [], {}):
            with self.subTest(setting=setting):
                self.ctx.settings['repository'] = setting
                with patch.object(self.runtime, '_run_bridge') as invoke:
                    self.assertIn('invalid-repository-setting', self.hook()['context'])
                invoke.assert_not_called()

    def test_profile_binding_does_not_swallow_a_nested_git_repository(self):
        child = self.repo / 'nested'; child.mkdir(); (child / '.git').write_text('gitdir: /do-not-read')
        self.ctx.settings['repository'] = str(self.repo)
        self.cwd.set(child)
        self.assertIn('profile-session-project-conflict', self.hook()['context'])

    def test_profile_binding_preserves_an_ordinary_subdirectory_identity(self):
        child = self.repo / 'src'; child.mkdir()
        self.ctx.settings['repository'] = str(self.repo)
        self.cwd.set(child)
        value = json.loads(self.ctx.commands['devrules']('status'))
        self.assertEqual(value['repo'], str(child))

    def test_parent_traversal_does_not_disappear_in_path_normalization(self):
        with self.assertRaisesRegex(ValueError, 'parent-traversal'):
            self.runtime._path(str(self.repo) + '/../' + self.repo.name)

    def test_transport_uses_no_shell_and_scrubs_provider_environment(self):
        self.cwd.set(self.repo)
        original = self.runtime.subprocess.Popen
        with patch.dict(os.environ, {'OPENAI_API_KEY': 'SECRET', 'NODE_OPTIONS': '--invalid'}):
            with patch.object(self.runtime.subprocess, 'Popen', wraps=original) as spawn:
                self.assertIn('Routing:', self.hook()['context'])
        self.assertFalse(spawn.call_args.kwargs['shell'])
        self.assertNotIn('OPENAI_API_KEY', spawn.call_args.kwargs['env'])
        self.assertNotIn('NODE_OPTIONS', spawn.call_args.kwargs['env'])
        self.assertEqual(len(spawn.call_args.args[0]), 2)

    def run_child(self, body, **options):
        return self.runtime._run_bridge([sys.executable, '-I', '-S', '-c', body], input='{}', cwd=self.repo,
                                        env={'PATH': os.environ.get('PATH', '')}, timeout=1, **options)

    def test_transport_retains_exact_limit_and_handles_unicode(self):
        result = self.run_child("import sys; sys.stdin.read(); sys.stdout.buffer.write('中文'.encode()*5)", limit=30)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, '中文' * 5)

    def test_stdout_and_stderr_overflow_are_bounded_and_child_is_reaped(self):
        original = self.runtime.subprocess.Popen
        for descriptor in ('stdout', 'stderr'):
            children = []
            def spawn(*args, **kwargs):
                child = original(*args, **kwargs); children.append(child); return child
            with self.subTest(descriptor=descriptor), patch.object(self.runtime.subprocess, 'Popen', side_effect=spawn):
                with self.assertRaisesRegex(ValueError, 'bridge-output-or-pipe-failed'):
                    self.run_child(f"import sys,time; sys.stdin.read(); sys.{descriptor}.buffer.write(b'x'*1000000); sys.{descriptor}.flush(); time.sleep(3)", limit=4096)
            self.assertEqual(len(children), 1)
            self.assertIsNotNone(children[0].poll())

    def test_timeout_covers_a_child_that_never_reads_stdin(self):
        original = self.runtime.subprocess.Popen
        children = []
        def spawn(*args, **kwargs):
            child = original(*args, **kwargs); children.append(child); return child
        start = time.monotonic()
        with patch.object(self.runtime.subprocess, 'Popen', side_effect=spawn):
            with self.assertRaisesRegex(ValueError, 'bridge-timeout'):
                self.runtime._run_bridge([sys.executable, '-I', '-S', '-c', 'import time; time.sleep(4)'],
                                         input='x' * 60000, cwd=self.repo, env={}, timeout=0.1)
        self.assertLess(time.monotonic() - start, 2)
        self.assertIsNotNone(children[0].poll())

    def test_wire_expansion_is_limited_before_any_process_is_spawned(self):
        with patch.object(self.runtime.subprocess, 'Popen') as spawn:
            with self.assertRaisesRegex(ValueError, 'request-over-budget'):
                self.runtime._run_bridge(['not-executed'], input='x' * 65537, cwd=self.repo, env={})
        spawn.assert_not_called()

    def test_partial_project_reason_survives_the_real_stdin_bridge(self):
        authority = self.repo / 'devrules'
        authority.mkdir()
        (authority / 'always-readme.md').write_text('# Incomplete project fixture')
        self.cwd.set(self.repo)
        self.assertIn('partial-project-authority', self.hook()['context'])

    def test_empty_operating_contract_is_not_a_ready_host(self):
        (self.source / 'always-readme.md').write_text('  ')
        self.cwd.set(self.repo)
        self.assertIn('operating-contract-empty', self.hook()['context'])

    def test_stderr_exception_content_is_not_forwarded_as_diagnostic(self):
        self.cwd.set(self.repo)
        with patch.object(self.runtime, '_run_bridge', side_effect=ValueError('PRIVATE-TASK-OR-SECRET')):
            result = self.hook()['context']
        self.assertIn('adapter-validation-failed', result)
        self.assertNotIn('PRIVATE', result)


if __name__ == '__main__':
    unittest.main()
