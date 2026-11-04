#!/usr/bin/env python3
"""Produce a read-only, deterministic repository assessment skeleton.

The inspector never imports or executes repository code. It is intentionally conservative:
missing evidence is `unknown` and therefore fails promotion until a reviewer fills it in.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from _common import ValidationError, ensure_hex_commit, dump_json  # noqa: E402


SOURCE_SUFFIXES = {".py", ".ts", ".tsx", ".js", ".jsx", ".go", ".rs", ".cs", ".cpp", ".h", ".gd", ".java"}
LICENSE_NAMES = {"LICENSE", "LICENSE.txt", "LICENSE.md", "COPYING", "NOTICE", "NOTICE.txt"}


def inspect(repo: Path, repository_url: str, reviewed_commit: str) -> dict[str, Any]:
    if not repo.exists() or not repo.is_dir() or repo.is_symlink():
        raise ValidationError("repository path must be a real existing directory")
    commit = ensure_hex_commit(reviewed_commit)
    files = [path for path in repo.rglob("*") if path.is_file() and not any(part in {".git", "node_modules", "__pycache__"} for part in path.parts)]
    licenses = [path for path in files if path.name in LICENSE_NAMES]
    sources = [path for path in files if path.suffix.lower() in SOURCE_SUFFIXES]
    readme = next((path for path in files if path.name.lower().startswith("readme")), None)
    text_sample = "\n".join(path.read_text(encoding="utf-8", errors="ignore")[:200_000] for path in files[:100] if path.suffix.lower() in {".md", ".txt", ".py", ".ts", ".js", ".sh"})
    unsafe_paths = bool(re.search(r"(?:\.\.[/\\]|(?:write|output|cwd).*(?:absolute|resolve|join))", text_sample, re.I))
    unsafe_pickle = bool(re.search(r"torch\.load\([^\n]*weights_only\s*=\s*False|pickle\.loads?", text_sample, re.I))
    hard_gates = {
        "license_clear": bool(licenses),
        "commercial_terms_compatible": None,
        "platform_terms_compatible": None,
        "redistribution_terms_compatible": None,
        "notices_attribution_pass_through_trademark": None,
        "safe_code_loading": None if not re.search(r"(?:exec|eval|subprocess|shell=True|os\.system)", text_sample, re.I) else False,
        "safe_paths": not unsafe_paths,
        "no_credential_or_data_exfiltration": None,
        "paid_calls_approved": None,
        "trusted_serialization": not unsafe_pickle,
        "implementation_evidence": bool(sources),
        "no_upstream_drift": None
    }
    return {
        "assessment_id": f"inspect.{commit[:12]}",
        "assessment_status": "discovered",
        "integration_id": repository_url.rstrip("/").replace("https://github.com/", "github:").lower(),
        "repository_url": repository_url,
        "reviewed_commit": commit,
        "reviewed_at": None,
        "tree_hash": None,
        "license_evidence_hash": None,
        "repository_roles": [],
        "license": {"spdx": "", "status": "reviewed" if licenses else "unknown", "evidence": [str(path.relative_to(repo)) for path in licenses]},
        "evidence": {"readme": str(readme.relative_to(repo)) if readme else None, "source_files": [str(path.relative_to(repo)) for path in sources[:50]]},
        "hard_gates": hard_gates,
        "capabilities": [{"capability_id": f"{repository_url.rstrip('/').split('/')[-1]}.unclassified", "decision": "reject", "reasons": ["inspector output requires human capability decomposition"]}]
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", "--repository-root", required=True, type=Path)
    parser.add_argument("--repository-url", required=True)
    parser.add_argument("--reviewed-commit", required=True)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--apply", action="store_true", help="allow writing --output")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        result = inspect(args.repo, args.repository_url, args.reviewed_commit)
        print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
        if args.output and args.apply:
            dump_json(result, args.output)
        elif args.output:
            print("preview only; pass --apply to write output", file=sys.stderr)
        return 0
    except (ValidationError, OSError) as exc:
        print(f"inspection invalid: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
