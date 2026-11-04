"""Explicitly install reviewed helper bytes into an already prepared runtime."""

import argparse
import json
from pathlib import Path

from runtime_environment import (LEAF, RECEIPT, EnvironmentError, digest,
                                 owned_inventory, preparation_lock, save_json, status)


HELPERS = (
    "asset_recipe.py", "blender_bootstrap.py", "host_mcp.py", "inspect_wheel.py",
    "local_network.py", "privacy_patch.py", "runtime_client.py",
    "runtime_deployment.py", "runtime_environment.py", "runtime_session.py",
    "serve_mcp.py", "verify_asset.py", "requirements-runtime.txt",
    "source-lock.candidate.json",
)


def helper_manifest():
    return {"schemaVersion": 1, "files": {name: digest(LEAF / name) for name in HELPERS}}


def deploy(root):
    with preparation_lock(root):
        receipt = status(root)
        target = root / "leaf"
        manifest = helper_manifest()
        if target.exists():
            if json.loads((target / "leaf-manifest.json").read_text()) != manifest:
                raise EnvironmentError("helper-version-changed-explicit-preparation-required")
            return {"status": "deployed", "changed": False}
        target.mkdir(mode=0o700)
        for name in HELPERS:
            (target / name).write_bytes((LEAF / name).read_bytes())
        save_json(target / "leaf-manifest.json", manifest)
        receipt["inventory"] = owned_inventory(root)
        save_json(root / RECEIPT, receipt)
    return {"status": "deployed", "changed": True}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(deploy(args.root)))
