"""Stable host entry: check the selected installation and strip child settings."""

import argparse
import asyncio
import json
import os
from pathlib import Path
import sys

sys.dont_write_bytecode = True

from runtime_environment import LEAF, EnvironmentError, child_environment, check_root, status


def host_command(root, session):
    status(root)
    check_root(session)
    if LEAF != root / "leaf":
        raise EnvironmentError("installed-helper-entry-required")
    context = json.loads((session / "context.json").read_text())
    ready = json.loads((session / "ready.json").read_text())
    if context["root"] != str(root) or ready["marker"] != context["marker"]:
        raise EnvironmentError("session-identity-mismatch")
    return [str(root / "venv/bin/python"), "-B", str(LEAF / "serve_mcp.py")], child_environment(root, context["port"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--session", type=Path, required=True)
    args = parser.parse_args()
    command, settings = host_command(args.root, args.session)
    from runtime_client import inspect_and_call
    asyncio.run(inspect_and_call(args.root, args.session))
    os.execve(command[0], command, settings)
