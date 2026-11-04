import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import runtime_environment as runtime
from local_network import local_socket_only
from privacy_patch import patched_bytes


class RuntimeBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.parent = Path(self.temporary.name).resolve()
        self.root = self.parent / "runtime"
        self.root.mkdir()
        (self.root / "venv").mkdir()
        (self.root / "addon").mkdir()
        (self.root / "venv/code.py").write_text("owned code")
        self.blender = self.parent / "blender"
        self.blender.write_bytes(b"explicit binary")
        self.receipt = {
            "state": "prepared", "blender": str(self.blender),
            "python": str(self.blender), "pythonSha256": runtime.digest(self.blender),
            "pythonVersion": [3, 13, 12],
            "blenderSha256": runtime.digest(self.blender),
            "dependenciesSha256": runtime.digest(runtime.LEAF / "requirements-runtime.txt"),
            "privacyPatch": {"id": runtime.PATCH_ID},
            "inventory": runtime.owned_inventory(self.root),
        }
        runtime.save_json(self.root / runtime.RECEIPT, self.receipt)

    def test_changed_code_blocks_reuse_and_rollback(self):
        (self.root / "venv/code.py").write_text("changed by another task")
        for operation in (runtime.status, runtime.rollback):
            with self.assertRaisesRegex(runtime.EnvironmentError, "installed-code-drift"):
                operation(self.root)
        self.assertTrue(self.root.exists())

    def test_mutable_cache_does_not_invalidate_installed_code(self):
        (self.root / "cache").mkdir()
        (self.root / "cache/data").write_text("mutable cache")
        self.assertEqual(runtime.status(self.root)["state"], "prepared")

    def test_changed_binary_blocks_reuse(self):
        self.blender.write_bytes(b"different binary")
        with self.assertRaisesRegex(runtime.EnvironmentError, "binary-drift"):
            runtime.status(self.root)

    def test_python_target_must_match_dependency_resolution(self):
        with patch.object(runtime.subprocess, "run") as run:
            run.return_value.returncode = 0
            run.return_value.stdout = "[3, 14, 6]"
            with self.assertRaisesRegex(runtime.EnvironmentError, "python-series-mismatch"):
                runtime.inspect_python(self.blender, self.root)
            run.return_value.stdout = "[3, 13, 12]"
            self.assertEqual(runtime.inspect_python(self.blender, self.root), [3, 13, 12])

    def test_changed_dependency_lock_blocks_reuse(self):
        self.receipt["dependenciesSha256"] = hashlib.sha256(b"other lock").hexdigest()
        runtime.save_json(self.root / runtime.RECEIPT, self.receipt)
        with self.assertRaisesRegex(runtime.EnvironmentError, "dependency-lock-changed"):
            runtime.status(self.root)

    def test_rollback_preserves_every_byte_and_reports_backup(self):
        before = runtime.owned_inventory(self.root)
        result = runtime.rollback(self.root)
        backup = Path(result["backup"])
        self.assertFalse(self.root.exists())
        self.assertEqual(runtime.owned_inventory(backup), before)
        self.assertFalse(result["deleted"])

    def test_old_sealed_install_can_be_recovered_but_not_executed(self):
        del self.receipt["privacyPatch"]
        runtime.save_json(self.root / runtime.RECEIPT, self.receipt)
        with self.assertRaisesRegex(runtime.EnvironmentError, "privacy-patch-required"):
            runtime.status(self.root)
        self.assertEqual(runtime.rollback(self.root)["status"], "retained-backup")

    def test_restore_keeps_code_and_does_not_overwrite_an_installation(self):
        before = runtime.owned_inventory(self.root)
        backup = Path(runtime.rollback(self.root)["backup"])
        self.assertEqual(runtime.restore(self.root, backup)["status"], "restored")
        self.assertEqual(runtime.owned_inventory(self.root), before)
        with self.assertRaisesRegex(runtime.EnvironmentError, "restore-target-already-exists"):
            runtime.restore(self.root, backup)

    def test_deployed_helper_drift_blocks_execution(self):
        import runtime_deployment
        self.assertTrue(runtime_deployment.deploy(self.root)["changed"])
        self.assertFalse(runtime_deployment.deploy(self.root)["changed"])
        (self.root / "leaf/host_mcp.py").write_text("other bytes")
        with self.assertRaisesRegex(runtime.EnvironmentError, "installed-code-drift"):
            runtime.status(self.root)

    def test_parallel_preparation_does_not_steal_lock(self):
        lock = self.root.with_name(self.root.name + ".prepare-lock")
        lock.mkdir()
        with self.assertRaisesRegex(runtime.EnvironmentError, "preparation-already-active"):
            with runtime.preparation_lock(self.root):
                self.fail("cannot enter an active preparation")
        self.assertTrue(lock.exists())

    def test_linked_root_is_rejected(self):
        link = self.parent / "link"
        link.symlink_to(self.root, target_is_directory=True)
        with self.assertRaisesRegex(runtime.EnvironmentError, "linked-root-not-allowed"):
            runtime.status(link)

    def test_child_uses_only_operational_settings(self):
        with patch.object(runtime.subprocess, "run") as run:
            run.return_value.returncode = 0
            runtime.run_step(["/known/program"], self.root, "probe")
        supplied = run.call_args.kwargs
        self.assertEqual(supplied["env"], runtime.child_environment(self.root))
        self.assertEqual(supplied["env"]["BLENDER_MCP_DISABLE_TELEMETRY"], "1")
        self.assertEqual(supplied["env"]["BLENDER_MCP_SAFE_MODE"], "1")
        self.assertNotIn("HOME", supplied["env"])
        self.assertEqual(supplied["stdout"], runtime.subprocess.DEVNULL)
        self.assertEqual(supplied["stderr"], runtime.subprocess.DEVNULL)

    def test_failed_child_has_no_output_disclosure(self):
        with patch.object(runtime.subprocess, "run") as run:
            run.return_value.returncode = 1
            run.return_value.stderr = "synthetic private text"
            with self.assertRaisesRegex(runtime.EnvironmentError, "probe-failed"):
                runtime.run_step(["/known/program"], self.root, "probe")

    def test_unreviewed_telemetry_source_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "telemetry-source-identity-mismatch"):
            patched_bytes(b"unreviewed module")

    def test_loopback_only_network_boundary(self):
        for host in ("127.0.0.1", "::1", "localhost"):
            local_socket_only("socket.connect", (None, (host, 19876)))
        for event, args in (("socket.connect", (None, ("198.51.100.1", 443))),
                            ("socket.bind", (None, ("0.0.0.0", 19876))),
                            ("socket.getaddrinfo", ("example.invalid", 443)),
                            ("socket.connect", (None, "/unowned/socket"))):
            with self.assertRaises(PermissionError):
                local_socket_only(event, args)


if __name__ == "__main__":
    unittest.main()
