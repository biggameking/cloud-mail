#!/usr/bin/env python3
"""Run an allow-listed adapter contract, defaulting to a non-mutating dry run."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import ALLOWED_ADAPTERS, ValidationError, load_json, parse_approval  # noqa: E402
from adapters import godogen, opengame  # noqa: E402
from adapters.base import AdapterRequest  # noqa: E402


ADAPTERS = {
    godogen.ADAPTER_ID: godogen,
    opengame.ADAPTER_ID: opengame,
}


def _bool_option(value: str | bool | None) -> bool:
    if value is None:
        return False
    if isinstance(value, bool):
        return value
    lowered = value.strip().lower()
    if lowered in {"1", "true", "yes", "on", "approved"}:
        return True
    if lowered in {"0", "false", "no", "off", "denied"}:
        return False
    raise argparse.ArgumentTypeError(f"expected boolean, got {value!r}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("adapter_positional", nargs="?", help="adapter ID (or use --adapter)")
    parser.add_argument("--adapter", dest="adapter_id")
    parser.add_argument("--action", choices=("probe", "plan", "execute", "collect", "verify", "cleanup"), default="plan")
    parser.add_argument("--repo-root", "--repo", "--repository-root", required=True, type=Path)
    parser.add_argument("--staging-root", "--staging", required=True, type=Path)
    parser.add_argument("--expected-commit", "--reviewed-commit")
    parser.add_argument("--repo-commit", "--commit")
    parser.add_argument("--repository-url")
    parser.add_argument("--expected-tree", "--tree-hash")
    parser.add_argument("--license-file")
    parser.add_argument("--expected-license-hash", "--license-evidence-hash")
    parser.add_argument("--expected-version")
    parser.add_argument("--repo-version", "--version")
    parser.add_argument("--capability-id", default="external.capability")
    parser.add_argument("--execution-package-id", default="external-package")
    parser.add_argument("--project-id", default="project")
    parser.add_argument("--engine")
    parser.add_argument("--agent")
    parser.add_argument("--provider")
    parser.add_argument("--network", "--network-requested", nargs="?", const=True, default=False, type=_bool_option)
    parser.add_argument("--network-approved", nargs="?", const=True, default=False, type=_bool_option)
    parser.add_argument("--credentials-requested", nargs="?", const=True, default=False, type=_bool_option)
    parser.add_argument("--credentials-approved", nargs="?", const=True, default=False, type=_bool_option)
    parser.add_argument("--paid", "--spend-requested", nargs="?", const=True, default=False, type=_bool_option)
    parser.add_argument("--spend-approved", nargs="?", const=True, default=False, type=_bool_option)
    parser.add_argument("--budget", type=float)
    parser.add_argument("--output-rel", "--output", default="run-output")
    parser.add_argument("--input-json", type=Path)
    parser.add_argument("--apply", action="store_true", help="allow execute/cleanup and manifest writes")
    parser.add_argument("--force", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--yolo", action="store_true", help=argparse.SUPPRESS)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    adapter_name = args.adapter_id or args.adapter_positional
    if not adapter_name:
        print("adapter invalid: --adapter is required", file=sys.stderr)
        return 1
    if args.force or args.yolo:
        print("adapter invalid: --force and --yolo are never allowed", file=sys.stderr)
        return 1
    module = ADAPTERS.get(adapter_name)
    if module is None or adapter_name not in ADAPTERS:
        print(f"adapter invalid: unknown adapter {adapter_name!r}; allow-list={sorted(ALLOWED_ADAPTERS)}", file=sys.stderr)
        return 1
    payload: dict[str, Any] = {}
    try:
        if args.input_json:
            loaded = load_json(args.input_json)
            if not isinstance(loaded, dict):
                raise ValidationError("--input-json must contain an object")
            payload.update(loaded)
        payload.update({
            "adapter_id": module.ADAPTER_ID,
            "action": args.action,
            "repo_root": str(args.repo_root),
            "staging_root": str(args.staging_root),
            "expected_commit": args.expected_commit or module.REVIEWED_COMMIT,
            "repo_commit": args.repo_commit or args.expected_commit or module.REVIEWED_COMMIT,
            "repository_url": args.repository_url or module.REPOSITORY_URL,
            "expected_tree": args.expected_tree or module.REVIEWED_TREE,
            "license_file": args.license_file or module.LICENSE_FILE,
            "expected_license_hash": args.expected_license_hash or module.LICENSE_EVIDENCE_HASH,
            "expected_version": args.expected_version,
            "repo_version": args.repo_version,
            "capability_id": args.capability_id,
            "execution_package_id": args.execution_package_id,
            "project_id": args.project_id,
            "engine": args.engine,
            "agent": args.agent,
            "provider": args.provider,
            "network_requested": args.network,
            "network_approved": args.network_approved,
            "credentials_requested": args.credentials_requested,
            "credentials_approved": args.credentials_approved,
            "spend_requested": args.paid,
            "spend_approved": args.spend_approved,
            "budget": args.budget,
            "output_rel": args.output_rel,
            "apply": args.apply,
        })
        # Keep non-CLI adapter payload fields (for example OpenGame tool) but never flags.
        if args.input_json:
            payload["input_payload"] = load_json(args.input_json)
        request = AdapterRequest.from_mapping(payload)
        result = module.run(request)
        print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
        return 0
    except (ValidationError, ValueError, OSError, json.JSONDecodeError) as exc:
        print(f"adapter invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
