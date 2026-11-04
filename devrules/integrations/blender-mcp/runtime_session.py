"""Start one explicit local Blender session; preparation is a separate command."""

import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import time
import uuid

from runtime_environment import LEAF, check_root, child_environment, save_json, status


def launch(root, session, port):
    environment = status(root)
    check_root(session)
    if not 1024 <= port <= 65535:
        raise ValueError("unprivileged-port-required")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", port))
    session.mkdir(mode=0o700)  # Existing sessions are recovered, never replaced.
    context = {"schemaVersion": 1, "root": str(root), "port": port,
               "marker": "DEVRULES_SESSION_" + uuid.uuid4().hex,
               "addon": str(root / "addon/addon.py"),
               "ready": str(session / "ready.json")}
    save_json(session / "context.json", context)
    with (session / "blender.log").open("x") as log:
        os.chmod(session / "blender.log", 0o600)
        process = subprocess.Popen(
            [environment["blender"], "--factory-startup", "--disable-autoexec",
             "--python-exit-code", "2", "--python", str(LEAF / "blender_bootstrap.py"),
             "--", str(session / "context.json")],
            cwd=session, env=child_environment(root, port), stdin=subprocess.DEVNULL,
            stdout=log, stderr=log, start_new_session=True)
    save_json(session / "process.json", {"pid": process.pid, "marker": context["marker"]})
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        if process.poll() is not None:
            return {"status": "startup-failed", "exitCode": process.returncode}
        ready = session / "ready.json"
        if ready.exists():
            receipt = json.loads(ready.read_text())
            if receipt["pid"] != process.pid or receipt["marker"] != context["marker"]:
                raise ValueError("session-identity-mismatch")
            return {"status": "listener-started", "pid": process.pid, "liveMcpVerified": False}
        time.sleep(0.2)
    # This handle owns this newly spawned process, so there is no PID-reuse guess.
    process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        return {"status": "startup-timeout-process-still-running", "pid": process.pid}
    return {"status": "startup-timeout-owned-process-stopped"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--session", type=Path, required=True)
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()
    result = launch(args.root, args.session, args.port)
    print(json.dumps(result))
    raise SystemExit(0 if result["status"] == "listener-started" else 1)
