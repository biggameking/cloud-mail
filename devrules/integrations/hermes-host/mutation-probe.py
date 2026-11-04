#!/usr/bin/env python3
"""Run three isolated behavioral mutations. Never edit the source package."""
from pathlib import Path
import json
import shutil
import subprocess
import sys
import tempfile

PACKAGE = Path(__file__).resolve().parent
CASES = [
    ("owned-file-drift", "install.mjs",
     "|| sha256(await readBounded(path.join(target, name))) !== receipt.files[name]", "|| false", "node"),
    ("gateway-process-cwd-fallback", "plugin/runtime.py", 'if platform == "cli":', 'if True:', "python"),
    ("conditional-owner-omission", "bridge.mjs",
     "    ...(plan.obligations || []).filter((item) => item.kind === 'read').map((item) => item.target),\n", "", "node"),
]


def run() -> dict:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("node-required")
    results = []
    for name, relative, before, after, lane in CASES:
        with tempfile.TemporaryDirectory(prefix="hermes-mutation-") as tmp:
            package = Path(tmp).resolve() / "package"
            shutil.copytree(PACKAGE, package, ignore=shutil.ignore_patterns("__pycache__"))
            command = ([node, "--test", str(package / "tests/adapter.test.mjs")] if lane == "node"
                       else [sys.executable, "-m", "unittest", "discover", "-s", str(package / "tests"),
                             "-p", "test_plugin.py", "-v"])
            baseline = subprocess.run(command, capture_output=True, text=True, timeout=45)
            if baseline.returncode != 0:
                raise RuntimeError("mutation-baseline-failed")
            file = package / relative
            source = file.read_text(encoding="utf-8")
            if source.count(before) != 1:
                raise RuntimeError("mutation-target-changed")
            file.write_text(source.replace(before, after), encoding="utf-8")
            changed = subprocess.run(command, capture_output=True, text=True, timeout=45)
            if changed.returncode == 0:
                raise RuntimeError("behavioral-mutation-escaped")
            results.append({"mutation": name, "boundary": relative, "baselineExitCode": 0,
                            "mutatedExitCode": changed.returncode, "result": "detected"})
    return {"schemaVersion": 1, "status": "pass", "scope": "three isolated falsifiable regression challenges",
            "results": results, "notProven": ["real Hermes lifecycle", "repository full regression", "OS sandbox", "business effectiveness"]}


if __name__ == "__main__":
    try:
        print(json.dumps(run(), indent=2))
    except Exception as error:
        print(json.dumps({"schemaVersion": 1, "status": "fail", "reason": type(error).__name__}))
        raise SystemExit(1)
