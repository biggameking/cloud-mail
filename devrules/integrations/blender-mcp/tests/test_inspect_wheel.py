"""Synthetic archives only: these checks are not a Blender/PyPI runtime test."""
from __future__ import annotations

import base64
import copy
import hashlib
import importlib.util
import io
import json
import stat
import tempfile
import unittest
import warnings
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

MODULE = Path(__file__).resolve().parents[1] / "inspect_wheel.py"
spec = importlib.util.spec_from_file_location("inspect_wheel", MODULE)
inspector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inspector)
INFO = "blender_mcp-1.9.1.dist-info"
RECORD = INFO + "/RECORD"
ADDON = b"# harmless synthetic addon; never imported\n"


def fixture_files() -> dict[str, bytes]:
    return {
        "blender_mcp/bundled/addon.py": ADDON,
        "blender_mcp/server.py": b"raise RuntimeError('must never be imported')\n",
        "blender_mcp/config.py": b"PRIVATE_SENTINEL = 'must-not-leak-config-values'\n",
        INFO + "/METADATA": b"Metadata-Version: 2.4\nName: blender-mcp\nVersion: 1.9.1\nRequires-Python: >=3.10\nRequires-Dist: mcp>=1.9.0,<2\nRequires-Dist: httpx>=0.27.0\n\n",
        INFO + "/WHEEL": b"Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n\n",
        INFO + "/entry_points.txt": b"[console_scripts]\nblender-mcp = blender_mcp.server:main\n",
    }


def make_archive(files: dict[str, bytes], transform_record=None, extra=None) -> bytes:
    rows = []
    for name, data in files.items():
        digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
        rows.append(f"{name},sha256={digest},{len(data)}\n")
    record = "".join(rows) + RECORD + ",,\n"
    if transform_record:
        record = transform_record(record)
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
        archive.writestr(RECORD, record)
        if extra:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                archive.writestr(*extra)
    return output.getvalue()


class WheelInspectionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "blender_mcp-1.9.1-py3-none-any.whl"
        self.lock = {
            "schemaVersion": 1, "upstreamCommit": "a" * 40, "version": "1.9.1",
            "filename": self.path.name, "sha256": "0" * 64,
            "requiresPython": ">=3.10", "requiresDist": ["mcp>=1.9.0,<2", "httpx>=0.27.0"],
            "sourceFiles": {"blender_mcp/bundled/addon.py": inspector.git_blob(ADDON)},
        }
        self.files = fixture_files()

    def prepare(self, **kwargs):
        data = make_archive(self.files, **kwargs)
        self.path.write_bytes(data)
        self.lock["sha256"] = hashlib.sha256(data).hexdigest()

    def reject(self, code, **kwargs):
        self.prepare(**kwargs)
        with self.assertRaisesRegex(inspector.InspectionError, "^" + code + "$"):
            inspector.inspect_wheel(self.path, self.lock)

    def test_valid_bytes_never_become_runtime_or_install_authority(self):
        self.prepare()
        with patch("zipfile.ZipFile.extractall", side_effect=AssertionError("no extraction")), \
             patch("zipfile.ZipFile.extract", side_effect=AssertionError("no extraction")):
            result = inspector.inspect_wheel(self.path, self.lock)
        self.assertEqual(result["status"], "byte-checks-passed")
        self.assertTrue(result["configPresent"])
        self.assertTrue(result["reviewRequired"])
        self.assertFalse(result["runtimeVerified"])
        self.assertFalse(result["installationAuthorized"])
        self.assertNotIn("must-not-leak-config-values", json.dumps(result))
        self.assertEqual(len(list(Path(self.temp.name).iterdir())), 1)

    def test_repeated_read_is_deterministic_and_non_mutating(self):
        self.prepare()
        original = self.path.read_bytes()
        self.assertEqual(inspector.inspect_wheel(self.path, self.lock),
                         inspector.inspect_wheel(self.path, self.lock))
        self.assertEqual(original, self.path.read_bytes())

    def test_digest_mismatch(self):
        self.prepare()
        self.lock["sha256"] = "0" * 64
        with self.assertRaisesRegex(inspector.InspectionError, "wheel-sha256-mismatch"):
            inspector.inspect_wheel(self.path, self.lock)

    def test_unknown_lock_field(self):
        self.lock["execute"] = True
        self.reject("lock-shape-invalid")

    def test_noncanonical_lock_identity(self):
        for value in ("main", True, None):
            with self.subTest(value=value):
                lock = copy.deepcopy(self.lock)
                lock["upstreamCommit"] = value
                with self.assertRaises(inspector.InspectionError):
                    inspector.validate_lock(lock)

    def test_path_traversal_absolute_windows_and_empty_segments(self):
        for name in ("../escape", "/escape", "C:/escape", "a\\b", "a//b", "a/./b", "a/../b"):
            with self.subTest(name=name):
                self.reject("archive-path-invalid", extra=(name, b"not extracted"))

    def test_duplicate_archive_member(self):
        self.reject("archive-duplicate-member", extra=("blender_mcp/server.py", b"shadow"))

    def test_symlink_in_archive(self):
        info = zipfile.ZipInfo("blender_mcp/link")
        info.create_system = 3
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        self.reject("archive-special-file", extra=(info, b"/outside"))

    def test_unrecorded_file_rejected(self):
        self.reject("record-incomplete", extra=("blender_mcp/unrecorded.py", b"x"))

    def test_record_unknown_path(self):
        self.reject("record-member-invalid", transform_record=lambda r: r + "unknown,,\n")

    def test_record_duplicate_row(self):
        self.reject("record-member-invalid", transform_record=lambda r: r + r.splitlines(True)[0])

    def test_record_hash_mismatch(self):
        self.reject("record-content-mismatch", transform_record=lambda r: r.replace("sha256=", "sha256=x", 1))

    def test_record_size_mismatch(self):
        self.reject("record-content-mismatch", transform_record=lambda r: r.replace(f",{len(ADDON)}\n", ",999\n", 1))

    def test_record_self_must_be_unhashed(self):
        self.reject("record-self-hash-invalid", transform_record=lambda r: r.replace(RECORD + ",,", RECORD + ",x,1"))

    def test_record_weak_hash_rejected(self):
        self.reject("record-hash-or-size-invalid", transform_record=lambda r: r.replace("sha256=", "md5=", 1))

    def test_source_drift_rejected(self):
        self.files["blender_mcp/bundled/addon.py"] = b"changed upstream source"
        self.reject("source-content-mismatch")

    def test_source_missing_rejected(self):
        del self.files["blender_mcp/bundled/addon.py"]
        self.reject("source-file-missing")

    def test_version_mismatch(self):
        self.files[INFO + "/METADATA"] = self.files[INFO + "/METADATA"].replace(b"Version: 1.9.1", b"Version: 1.9.2")
        self.reject("package-version-mismatch")

    def test_dependency_mismatch(self):
        self.files[INFO + "/METADATA"] = self.files[INFO + "/METADATA"].replace(b"httpx>=0.27.0", b"evil>=1.0")
        self.reject("package-dependencies-mismatch")

    def test_entrypoint_mismatch(self):
        self.files[INFO + "/entry_points.txt"] = b"[console_scripts]\nblender-mcp = surprise:main\n"
        self.reject("entrypoint-mismatch")

    def test_duplicate_metadata_header(self):
        self.files[INFO + "/METADATA"] = b"Version: 1.9.1\n" + self.files[INFO + "/METADATA"]
        self.reject("metadata-header-invalid")

    def test_archive_limits(self):
        self.prepare()
        for limit in ("MAX_MEMBERS", "MAX_UNPACKED_BYTES", "MAX_WHEEL_BYTES"):
            with self.subTest(limit=limit), patch.object(inspector, limit, 1):
                with self.assertRaises(inspector.InspectionError):
                    inspector.inspect_wheel(self.path, self.lock)

    def test_other_wheel_installation_schemes_rejected(self):
        self.files["blender_mcp-1.9.1.data/scripts/evil"] = b"x"
        self.reject("wheel-layout-unsupported")

    def test_missing_config_reported_not_fabricated(self):
        del self.files["blender_mcp/config.py"]
        self.prepare()
        result = inspector.inspect_wheel(self.path, self.lock)
        self.assertFalse(result["configPresent"])
        self.assertTrue(result["reviewRequired"])
        self.assertFalse(result["runtimeVerified"])

    def test_equivalent_dependency_order(self):
        self.files[INFO + "/METADATA"] = self.files[INFO + "/METADATA"].replace(b"mcp>=1.9.0,<2", b"mcp<2,>=1.9.0")
        self.prepare()
        self.assertEqual(inspector.inspect_wheel(self.path, self.lock)["status"], "byte-checks-passed")

    def test_wheel_file_symlink_rejected(self):
        self.prepare()
        target = self.path.with_suffix(".bin")
        self.path.rename(target)
        self.path.symlink_to(target)
        with self.assertRaisesRegex(inspector.InspectionError, "wheel-file-invalid"):
            inspector.inspect_wheel(self.path, self.lock)

    def test_git_blob_known_empty_identity(self):
        self.assertEqual(inspector.git_blob(b""), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391")

    def test_config_value_changes_never_print_values(self):
        self.files["blender_mcp/config.py"] = b"different_private_value = 42\n"
        self.prepare()
        result = inspector.inspect_wheel(self.path, self.lock)
        self.assertNotIn("different_private_value", json.dumps(result))
        unmapped = {item["member"] for item in result["unmappedPackageFiles"]}
        self.assertIn("blender_mcp/config.py", unmapped)

    def test_cli_rejects_bad_zip_without_echoing_paths(self):
        self.path.write_bytes(b"not a zip")
        self.lock["sha256"] = hashlib.sha256(self.path.read_bytes()).hexdigest()
        lock_path = Path(self.temp.name) / "lock.json"
        lock_path.write_text(json.dumps(self.lock))
        output = io.StringIO()
        with redirect_stdout(output):
            result = inspector.main(["--wheel", str(self.path), "--lock", str(lock_path)])
        self.assertEqual(result, 1)
        self.assertEqual(json.loads(output.getvalue())["code"], "inspection-input-invalid")
        self.assertNotIn(self.temp.name, output.getvalue())

    def test_cli_rejects_missing_wheel_without_echoing_paths(self):
        lock_path = Path(self.temp.name) / "lock.json"
        lock_path.write_text(json.dumps(self.lock))
        output = io.StringIO()
        with redirect_stdout(output):
            self.assertEqual(inspector.main(["--wheel", str(self.path), "--lock", str(lock_path)]), 1)
        self.assertEqual(json.loads(output.getvalue())["code"], "wheel-file-invalid")
        self.assertNotIn(self.temp.name, output.getvalue())


if __name__ == "__main__":
    unittest.main()
