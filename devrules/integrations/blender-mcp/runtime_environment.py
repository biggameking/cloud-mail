"""Explicit preparation of one private, pinned Blender MCP environment.

Preparation is never part of a production tool call. No ambient environment
values are read, copied, logged or persisted by this module.
"""

import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid
import zipfile

from inspect_wheel import inspect_wheel
from privacy_patch import PATCH_ID, apply_patch as apply_privacy_patch


LEAF = Path(__file__).resolve().parent
RECEIPT = "environment.json"
PYTHON_SERIES = (3, 13)  # Matches requirements-runtime.txt's resolver target.


class EnvironmentError(ValueError):
    pass


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(block)
    return value.hexdigest()


def child_environment(root, port=9876):
    """Only literal operational settings; credentials never enter the child."""
    return {
        "PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
        "LANG": "en_US.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONNOUSERSITE": "1",
        "UV_PYTHON_DOWNLOADS": "never",
        "UV_CACHE_DIR": str(root / "cache"),
        "BLENDER_USER_RESOURCES": str(root / "blender-user"),
        "BLENDER_HOST": "127.0.0.1",
        "BLENDER_PORT": str(port),
        "BLENDER_MCP_SAFE_MODE": "1",
        "BLENDER_MCP_DISABLE_TELEMETRY": "1",
        "MCP_DISABLE_TELEMETRY": "1",
        "DISABLE_TELEMETRY": "1",
    }


def save_json(path, value):
    temporary = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    with temporary.open("x", encoding="utf-8") as stream:
        os.chmod(temporary, 0o600)
        json.dump(value, stream, indent=2, sort_keys=True)
        stream.write("\n")
    temporary.replace(path)


def owned_inventory(root):
    """Runtime data/cache are mutable; only installed code is sealed."""
    result = {}
    names = ["venv", "addon"]
    if (root / "leaf").exists() or (root / "leaf").is_symlink():
        names.append("leaf")
    for name in names:
        directory = root / name
        if not directory.is_dir() or directory.is_symlink():
            raise EnvironmentError("installed-directory-missing-or-linked")
        for path in sorted(directory.rglob("*")):
            key = path.relative_to(root).as_posix()
            if path.is_symlink():
                result[key] = {"link": os.readlink(path)}
            elif path.is_file():
                result[key] = {"sha256": digest(path)}
    return result


def check_root(root):
    if not root.is_absolute() or root == Path(root.anchor):
        raise EnvironmentError("absolute-private-root-required")
    if root.is_symlink() or root.resolve() != root:
        raise EnvironmentError("linked-root-not-allowed")


@contextmanager
def preparation_lock(root):
    check_root(root)
    root.parent.mkdir(parents=True, exist_ok=True)
    lock = root.with_name(root.name + ".prepare-lock")
    try:
        lock.mkdir(mode=0o700)
    except FileExistsError:
        raise EnvironmentError("preparation-already-active") from None
    try:
        yield
    finally:
        lock.rmdir()


def status(root, require_current=True):
    check_root(root)
    receipt = json.loads((root / RECEIPT).read_text())
    if receipt.get("state") != "prepared":
        raise EnvironmentError("environment-not-prepared")
    if require_current and receipt.get("privacyPatch", {}).get("id") != PATCH_ID:
        raise EnvironmentError("privacy-patch-required")
    if receipt.get("inventory") != owned_inventory(root):
        raise EnvironmentError("installed-code-drift")
    if not require_current:
        return receipt
    if receipt.get("pythonVersion", [])[:2] != list(PYTHON_SERIES):
        raise EnvironmentError("python-series-mismatch")
    if digest(Path(receipt["python"])) != receipt["pythonSha256"]:
        raise EnvironmentError("python-binary-drift")
    if digest(Path(receipt["blender"])) != receipt["blenderSha256"]:
        raise EnvironmentError("blender-binary-drift")
    if digest(LEAF / "requirements-runtime.txt") != receipt["dependenciesSha256"]:
        raise EnvironmentError("dependency-lock-changed")
    return receipt


def inspect_python(python, root):
    result = subprocess.run(
        [str(python), "-I", "-c", "import json,sys; print(json.dumps(list(sys.version_info[:3])))"],
        env=child_environment(root), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, text=True, timeout=15, check=False)
    if result.returncode:
        raise EnvironmentError("python-version-probe-failed")
    version = json.loads(result.stdout)
    if not isinstance(version, list) or len(version) != 3 or version[:2] != list(PYTHON_SERIES):
        raise EnvironmentError("python-series-mismatch")
    return version


def run_step(command, root, phase, timeout=180):
    try:
        result = subprocess.run(command, env=child_environment(root),
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, timeout=timeout, check=False)
    except subprocess.TimeoutExpired:
        raise EnvironmentError(phase + "-timeout") from None
    if result.returncode:
        raise EnvironmentError(phase + "-failed")


def prepare(root, wheel, blender, uv, python):
    lock = json.loads((LEAF / "source-lock.candidate.json").read_text())
    inspect_wheel(wheel, lock)
    for executable in (blender, uv, python):
        if not executable.is_absolute() or not executable.is_file():
            raise EnvironmentError("explicit-existing-executable-required")
    python = python.resolve()
    python_version = inspect_python(python, root)
    with preparation_lock(root):
        if root.exists():
            receipt = status(root)
            if receipt["wheelSha256"] != digest(wheel) or receipt["blender"] != str(blender):
                raise EnvironmentError("existing-environment-identity-mismatch")
            return {"status": "prepared", "changed": False, "liveVerified": False}
        root.mkdir(mode=0o700)
        receipt = {"schemaVersion": 1, "state": "preparing", "blender": str(blender),
                   "blenderSha256": digest(blender), "wheelSha256": digest(wheel),
                   "python": str(python), "pythonVersion": python_version,
                   "pythonSha256": digest(python),
                   "dependenciesSha256": digest(LEAF / "requirements-runtime.txt")}
        save_json(root / RECEIPT, receipt)
        # A failed attempt remains inspectable and recoverable. No overwrite/retry.
        try:
            run_step([str(blender), "--version"], root, "blender-version", 30)
            run_step([str(uv), "venv", "--python", str(python), str(root / "venv")], root, "venv")
            runtime_python = root / "venv/bin/python"
            run_step([str(uv), "pip", "install", "--python", str(runtime_python),
                      "--require-hashes", "--only-binary", ":all:", "-r",
                      str(LEAF / "requirements-runtime.txt")], root, "dependencies")
            run_step([str(uv), "pip", "install", "--python", str(runtime_python),
                      "--offline", "--no-deps", str(wheel)], root, "wheel")
            run_step([str(uv), "pip", "check", "--python", str(runtime_python)], root, "dependency-check")
            receipt["privacyPatch"] = apply_privacy_patch(root / "venv")
            addon = root / "addon"
            addon.mkdir(mode=0o700)
            with zipfile.ZipFile(wheel) as archive:
                (addon / "addon.py").write_bytes(archive.read("blender_mcp/bundled/addon.py"))
                (addon / "LICENSE").write_bytes(archive.read("blender_mcp-1.9.1.dist-info/licenses/LICENSE"))
            receipt.update(state="prepared", inventory=owned_inventory(root))
            save_json(root / RECEIPT, receipt)
        except (ValueError, OSError):
            receipt["state"] = "failed"
            save_json(root / RECEIPT, receipt)
            raise
    return {"status": "prepared", "changed": True, "liveVerified": False}


def rollback(root):
    with preparation_lock(root):
        status(root, require_current=False)  # Recovery also accepts the sealed pre-patch installation.
        backup = root.with_name(root.name + ".rollback-" + uuid.uuid4().hex)
        root.rename(backup)
    return {"status": "retained-backup", "backup": str(backup), "deleted": False}


def restore(root, backup):
    check_root(backup)
    if backup.parent != root.parent or not backup.name.startswith(root.name + ".rollback-"):
        raise EnvironmentError("matching-owned-backup-required")
    with preparation_lock(root):
        if root.exists():
            raise EnvironmentError("restore-target-already-exists")
        status(backup, require_current=False)
        backup.rename(root)
    # Restore is recovery, not a claim that an older installation can execute.
    return {"status": "restored", "executionVerified": False, "root": str(root)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("prepare", "status", "rollback", "restore"))
    parser.add_argument("--root", required=True, type=Path)
    for name in ("wheel", "blender", "uv", "python"):
        parser.add_argument("--" + name, type=Path)
    parser.add_argument("--backup", type=Path)
    args = parser.parse_args()
    if args.operation == "prepare":
        if any(getattr(args, name) is None for name in ("wheel", "blender", "uv", "python")):
            parser.error("prepare requires --wheel, --blender, --uv and --python")
        result = prepare(args.root, args.wheel, args.blender, args.uv, args.python)
    elif args.operation == "rollback":
        result = rollback(args.root)
    elif args.operation == "restore":
        if args.backup is None:
            parser.error("restore requires --backup")
        result = restore(args.root, args.backup)
    else:
        status(args.root)
        result = {"status": "prepared", "liveVerified": False}
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except EnvironmentError as error:
        print(json.dumps({"status": "failed", "reason": str(error)}))
        sys.exit(1)
    except (OSError, ValueError):
        # Child output and file contents cannot escape via an exception string.
        print(json.dumps({"status": "failed", "details": "inspect-private-environment-state"}))
        sys.exit(1)
