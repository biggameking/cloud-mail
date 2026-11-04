#!/usr/bin/env python3
"""Build and validate the complete source-absorption receipt for the v1.0 library."""
from __future__ import annotations

from pathlib import Path
from typing import Any
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
import tempfile


SCHEMA_VERSION = "1.1.0"
PACKAGE_NAME = "agentic_game_production_library_v1_0"
EXPECTED_FILE_COUNT = 68
EXPECTED_TREE_DIGEST = "5308c111ea41660416307388198290a76c0dc23df9079c7e112bee270f3a21f3"
LEDGER_RELATIVE_PATH = "templates/global-skills/run-game-production/assets/provenance/agentic-game-production-library-v1.0.json"
VALIDATOR_RELATIVE_PATH = "templates/global-skills/run-game-production/scripts/validate_source_absorption.py"

DISPOSITIONS = {
    "mechanism-adopted",
    "existing-contract-strengthened",
    "evidence-trace-only",
    "reference-only-no-copy",
    "rejected-conflict",
    "rejected-noise",
}

DERIVED_ARTIFACTS = [
    {
        "id": "ART-RUN-AUTHORITY",
        "owner": "run-game-production",
        "path": "templates/global-skills/run-game-production/references/authority-and-handoff.md",
        "mechanism": "Operational authority, queue, lease, reconciliation and handoff boundaries.",
    },
    {
        "id": "ART-RUN-PROFILES",
        "owner": "run-game-production",
        "path": "templates/global-skills/run-game-production/references/production-profiles-and-compilers.md",
        "mechanism": "FAST_DEMO, DIRECTED_SLICE and INDUSTRIAL_PRODUCTION profile semantics plus layered task compilation.",
    },
    {
        "id": "ART-RUN-EVIDENCE",
        "owner": "run-game-production",
        "path": "templates/global-skills/run-game-production/references/evidence-cost-and-context.md",
        "mechanism": "Deterministic evidence, critic separation, cost observation and compact context handoff.",
    },
    {
        "id": "ART-PLAN-INTENT",
        "owner": "plan-game-production",
        "path": "templates/global-skills/plan-game-production/assets/schemas/game-intent.schema.json",
        "mechanism": "Plain-language GameIntent compiler contract.",
    },
    {
        "id": "ART-PLAN-ART",
        "owner": "plan-game-production",
        "path": "templates/global-skills/plan-game-production/assets/schemas/art-direction.schema.json",
        "mechanism": "Art-direction grammar and executable visual constraints.",
    },
    {
        "id": "ART-PLAN-SLICE",
        "owner": "plan-game-production",
        "path": "templates/global-skills/plan-game-production/assets/templates/vertical-slice-contract.md",
        "mechanism": "Vertical-slice outcome, evidence and scope contract.",
    },
    {
        "id": "ART-DEVELOP-EVIDENCE",
        "owner": "develop-game",
        "path": "templates/global-skills/develop-game/references/deterministic-production-evidence.md",
        "mechanism": "Fixed seed, scene or fixture, camera, state predicate and build/tool identity receipt fields.",
    },
    {
        "id": "ART-INTEGRATE-SOURCE",
        "owner": "integrate-game-production-tools",
        "path": "templates/global-skills/integrate-game-production-tools/references/repository-assessment.md",
        "mechanism": "Source/claim/inference, rights and clean-room intake distinctions.",
    },
    {
        "id": "ART-SYSTEM-WORKFLOW",
        "owner": "devrules",
        "path": "workflows/game-production-runtime.md",
        "mechanism": "Cross-Skill plan, runtime, implementation, capability and acceptance choreography.",
    },
    {
        "id": "ART-PROVENANCE",
        "owner": "devrules",
        "path": LEDGER_RELATIVE_PATH,
        "mechanism": "Exact file hashes, dispositions, exclusions and derived-artifact receipt.",
    },
]


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _tree_digest(entries: list[dict[str, Any]]) -> str:
    lines = "".join(f"{item['sha256']}  ./{item['path']}\n" for item in sorted(entries, key=lambda item: item["path"]))
    return hashlib.sha256(lines.encode("utf-8")).hexdigest()


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _artifact_set_digest(artifacts: list[dict[str, Any]]) -> str:
    lines = "".join(
        f"{item.get('id', '')}\t{item.get('path', '')}\t{item.get('verification', '')}\t{item.get('sha256', '')}\n"
        for item in sorted(artifacts, key=lambda artifact: artifact.get("id", ""))
    )
    return hashlib.sha256(lines.encode("utf-8")).hexdigest()


def _decision(path: str) -> dict[str, Any]:
    if path == ".DS_Store":
        return {
            "category": "filesystem-noise",
            "disposition": "rejected-noise",
            "owners": ["devrules"],
            "derivedArtifactIds": [],
            "reason": "Finder metadata has no reusable production knowledge and is not distributed.",
        }

    if path.startswith("prompt_library/") or path == "Prompt_Library_Complete_CN.md":
        return {
            "category": "prompt-reference-archive",
            "disposition": "reference-only-no-copy",
            "owners": ["plan-game-production", "run-game-production"],
            "derivedArtifactIds": ["ART-RUN-PROFILES", "ART-PLAN-INTENT", "ART-PLAN-ART"],
            "reason": "Layering and role separation are absorbed, while full prompts and engine-specific prose remain non-runtime reference material.",
        }

    if path.startswith("sources/"):
        return {
            "category": "research-source-trace",
            "disposition": "evidence-trace-only",
            "owners": ["integrate-game-production-tools", "devrules"],
            "derivedArtifactIds": ["ART-INTEGRATE-SOURCE", "ART-PROVENANCE"],
            "reason": "Research provenance supports claim classification but does not become a dependency, tool lock or copied implementation.",
        }

    if path.startswith("skill_patch/plan-game-production/") or path == "Plan_Game_Production_Skill_Patch_Complete.md":
        artifacts = ["ART-PLAN-INTENT", "ART-PLAN-ART", "ART-PLAN-SLICE", "ART-SYSTEM-WORKFLOW"]
        return {
            "category": "proposed-skill-patch",
            "disposition": "reference-only-no-copy",
            "owners": ["plan-game-production", "devrules"],
            "derivedArtifactIds": artifacts,
            "reason": "Useful mechanisms are independently reconciled into current authorities; the proposed patch is not installed or copied wholesale.",
        }

    if path.startswith("schemas/"):
        name = Path(path).name
        artifacts_by_schema = {
            "game_intent.schema.json": ["ART-PLAN-INTENT"],
            "art_direction.schema.json": ["ART-PLAN-ART"],
            "production_task.schema.json": ["ART-RUN-AUTHORITY", "ART-SYSTEM-WORKFLOW"],
            "handoff.schema.json": ["ART-RUN-AUTHORITY", "ART-DEVELOP-EVIDENCE"],
            "evidence_manifest.schema.json": ["ART-RUN-EVIDENCE", "ART-DEVELOP-EVIDENCE"],
            "quality_report.schema.json": ["ART-RUN-EVIDENCE", "ART-SYSTEM-WORKFLOW"],
            "architecture_contract.schema.json": ["ART-PLAN-SLICE", "ART-SYSTEM-WORKFLOW"],
        }
        return {
            "category": "schema-concept",
            "disposition": "existing-contract-strengthened",
            "owners": ["plan-game-production", "run-game-production", "develop-game"],
            "derivedArtifactIds": artifacts_by_schema.get(name, ["ART-PROVENANCE"]),
            "reason": "Field intent is reconciled with existing devrules schemas and authority boundaries instead of adopting a competing schema namespace.",
        }

    primary = {
        "04_PROMPT_ARCHITECTURE.md": ("production-compiler", ["ART-RUN-PROFILES", "ART-PLAN-INTENT", "ART-PLAN-ART"]),
        "05_ART_DIRECTION_COMPILER.md": ("art-direction-compiler", ["ART-PLAN-ART", "ART-PLAN-SLICE"]),
        "06_AGENT_PRODUCTION_PIPELINE.md": ("production-orchestration", ["ART-RUN-AUTHORITY", "ART-RUN-PROFILES", "ART-SYSTEM-WORKFLOW"]),
        "07_PLAIN_LANGUAGE_INTENT_COMPILER.md": ("intent-compiler", ["ART-PLAN-INTENT", "ART-PLAN-SLICE"]),
        "08_PLAN_GAME_PRODUCTION_INTEGRATION.md": ("plan-integration", ["ART-PLAN-INTENT", "ART-PLAN-ART", "ART-PLAN-SLICE", "ART-SYSTEM-WORKFLOW"]),
        "09_ACCEPTANCE_AND_VALIDATION.md": ("evidence-and-critics", ["ART-RUN-EVIDENCE", "ART-DEVELOP-EVIDENCE", "ART-SYSTEM-WORKFLOW"]),
        "10_FAILURE_MODES_AND_COST_CONTROL.md": ("recovery-and-cost", ["ART-RUN-AUTHORITY", "ART-RUN-EVIDENCE"]),
    }
    if path in primary:
        category, artifacts = primary[path]
        return {
            "category": category,
            "disposition": "mechanism-adopted",
            "owners": ["plan-game-production", "run-game-production", "develop-game", "devrules"],
            "derivedArtifactIds": artifacts,
            "reason": "The reusable mechanism is re-expressed in current contracts with independent evidence and without source-directory runtime coupling.",
        }

    if path in {"02_WAVE_RACER_REVERSE_ENGINEERING.md", "03_SAKURA_CROSSING_REVERSE_ENGINEERING.md", "01_CASE_CATALOG.md"}:
        return {
            "category": "case-study",
            "disposition": "evidence-trace-only",
            "owners": ["devrules"],
            "derivedArtifactIds": ["ART-PROVENANCE"],
            "reason": "Cases support synthesis but their brands, assets and inferred implementation details are not generalized as production truth.",
        }

    if path in {"README.md", "PACKAGE_INDEX.md", "VERSION.md", "QA_REPORT.md", "LICENSE_AND_REUSE_NOTES.md", "00_EXECUTIVE_SUMMARY.md", "Agentic_Game_Production_Handbook_CN.md"}:
        return {
            "category": "package-governance-and-synthesis",
            "disposition": "evidence-trace-only",
            "owners": ["devrules"],
            "derivedArtifactIds": ["ART-PROVENANCE", "ART-SYSTEM-WORKFLOW"],
            "reason": "Package-level claims, QA limits, reuse notes and synthesis are retained as receipt evidence; current devrules remains authoritative.",
        }

    return {
        "category": "unclassified",
        "disposition": "rejected-conflict",
        "owners": ["devrules"],
        "derivedArtifactIds": ["ART-PROVENANCE"],
        "reason": "No governed adoption route was assigned; the content remains excluded unless a new intake explicitly reopens it.",
    }


def build_ledger(source_root: Path) -> dict[str, Any]:
    source_root = source_root.resolve()
    if not source_root.is_dir():
        raise ValueError(f"Source directory does not exist: {source_root}")
    entries = []
    for path in sorted((item for item in source_root.rglob("*") if item.is_file()), key=lambda item: item.relative_to(source_root).as_posix()):
        relative = path.relative_to(source_root).as_posix()
        entries.append({
            "path": relative,
            "sha256": _sha256(path),
            "bytes": path.stat().st_size,
            **_decision(relative),
        })
    return {
        "schemaVersion": SCHEMA_VERSION,
        "source": {
            "package": PACKAGE_NAME,
            "version": "1.0",
            "kind": "user-provided-local-research-and-skill-patch-package",
            "locator": f"user-provided-local:{PACKAGE_NAME}",
            "runtimeDependency": False,
            "fileCount": len(entries),
            "includesDotFiles": True,
            "treeDigest": {"algorithm": "sha256-shasum-lines-v1", "value": _tree_digest(entries)},
        },
        "authorityPolicy": {
            "currentDevrulesRemainsAuthoritative": True,
            "fullPromptArchiveCopied": False,
            "proposedSkillPatchInstalled": False,
            "thirdPartyCodeOrAssetsCopied": False,
            "sourceDirectoryRequiredAfterValidation": False,
        },
        "excludedClaims": [
            {
                "claim": "Universal Q3 or other fixed quality score is sufficient for acceptance.",
                "disposition": "rejected-conflict",
                "reason": "Acceptance must use project-specific observable and experiential evidence owned by the plan/gate authority.",
            },
            {
                "claim": "A fixed retry or change count is safe across all tasks.",
                "disposition": "rejected-conflict",
                "reason": "Retry requires a declared stopping condition, known effect state and package-owned policy.",
            },
            {
                "claim": "Manual gates, provider execution, spending or Git mutation are implied runtime powers.",
                "disposition": "rejected-conflict",
                "reason": "Those actions retain their separate devrules and user authorization gates.",
            },
        ],
        "derivedArtifacts": DERIVED_ARTIFACTS,
        "files": entries,
    }


def seal_ledger(ledger: dict[str, Any], *, source_root: Path, repo_root: Path) -> dict[str, Any]:
    """Bind a verified source tree to exact durable derived artifacts."""
    source_root = source_root.resolve()
    repo_root = repo_root.resolve()
    if not source_root.is_dir():
        raise ValueError(f"Source directory does not exist: {source_root}")
    entries = ledger.get("files", [])
    actual = {
        path.relative_to(source_root).as_posix(): path
        for path in source_root.rglob("*")
        if path.is_file()
    }
    expected = {item["path"]: item for item in entries}
    if set(actual) != set(expected):
        raise ValueError("Source directory no longer matches the complete ledger inventory")
    for relative, item in expected.items():
        path = actual[relative]
        if _sha256(path) != item["sha256"] or path.stat().st_size != item["bytes"]:
            raise ValueError(f"Source content no longer matches the ledger: {relative}")
    tree_digest = _tree_digest(entries)
    if tree_digest != EXPECTED_TREE_DIGEST:
        raise ValueError(f"Unexpected source tree digest: {tree_digest}")

    artifacts = ledger.get("derivedArtifacts", [])
    for artifact in artifacts:
        path = artifact.get("path", "")
        if path == LEDGER_RELATIVE_PATH:
            artifact.pop("sha256", None)
            artifact["verification"] = "structural-self-record"
            continue
        resolved = repo_root / path
        if not resolved.is_file():
            raise ValueError(f"Derived artifact is missing: {path}")
        artifact["verification"] = "sha256"
        artifact["sha256"] = _sha256(resolved)

    artifact_digest = _artifact_set_digest(artifacts)
    ledger["schemaVersion"] = SCHEMA_VERSION
    ledger["intakeVerification"] = {
        "schemaVersion": "1.0.0",
        "status": "verified",
        "validatedAt": _utc_now(),
        "validator": VALIDATOR_RELATIVE_PATH,
        "sourceFileCount": len(entries),
        "sourceTreeDigest": tree_digest,
        "sourceMatched": True,
        "derivedArtifactsMatched": True,
        "derivedArtifactSetDigest": {
            "algorithm": "sha256-derived-artifact-lines-v1",
            "value": artifact_digest,
        },
        "sourceDirectoryRequired": False,
    }
    return ledger


def _safe_relative(path: str) -> bool:
    candidate = Path(path)
    return bool(path) and not candidate.is_absolute() and ".." not in candidate.parts and "\\" not in path


def validate_ledger(
    ledger_path: Path,
    *,
    source_root: Path | None = None,
    repo_root: Path | None = None,
) -> dict[str, Any]:
    errors: list[str] = []
    ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
    source = ledger.get("source", {})
    entries = ledger.get("files", [])
    artifacts = ledger.get("derivedArtifacts", [])

    if ledger.get("schemaVersion") != SCHEMA_VERSION:
        errors.append(f"Unsupported ledger schemaVersion: {ledger.get('schemaVersion')}")
    if source.get("package") != PACKAGE_NAME:
        errors.append("Source package identity mismatch")
    locator = str(source.get("locator", ""))
    if not locator.startswith("user-provided-local:") or locator.startswith("/") or "/Users/" in locator:
        errors.append("Source locator must be opaque and contain no private absolute path")
    if source.get("runtimeDependency") is not False:
        errors.append("Source package must not remain a runtime dependency")
    if source.get("fileCount") != EXPECTED_FILE_COUNT or len(entries) != EXPECTED_FILE_COUNT:
        errors.append(f"Ledger must cover exactly {EXPECTED_FILE_COUNT} source files")

    artifact_ids = [item.get("id") for item in artifacts]
    if len(artifact_ids) != len(set(artifact_ids)) or any(not item for item in artifact_ids):
        errors.append("Derived artifact IDs must be non-empty and unique")
    for artifact in artifacts:
        if not _safe_relative(str(artifact.get("path", ""))):
            errors.append(f"Unsafe derived artifact path: {artifact.get('path')}")
        if artifact.get("path") == LEDGER_RELATIVE_PATH:
            if artifact.get("verification") != "structural-self-record" or artifact.get("sha256") is not None:
                errors.append("The provenance ledger must use structural-self-record verification without a self hash")
        elif artifact.get("verification") != "sha256" or not isinstance(artifact.get("sha256"), str) or len(artifact.get("sha256", "")) != 64:
            errors.append(f"Derived artifact lacks a sealed sha256: {artifact.get('path')}")

    seen_paths: set[str] = set()
    for item in entries:
        path = str(item.get("path", ""))
        if not _safe_relative(path):
            errors.append(f"Unsafe source path: {path}")
        if path in seen_paths:
            errors.append(f"Duplicate source path: {path}")
        seen_paths.add(path)
        if not isinstance(item.get("sha256"), str) or len(item["sha256"]) != 64 or any(char not in "0123456789abcdef" for char in item["sha256"]):
            errors.append(f"Invalid sha256 for {path}")
        if not isinstance(item.get("bytes"), int) or item.get("bytes", -1) < 0:
            errors.append(f"Invalid byte count for {path}")
        if item.get("disposition") not in DISPOSITIONS:
            errors.append(f"Invalid disposition for {path}: {item.get('disposition')}")
        if not item.get("category") or not item.get("reason") or not item.get("owners"):
            errors.append(f"Incomplete decision record for {path}")
        unknown = sorted(set(item.get("derivedArtifactIds", [])) - set(artifact_ids))
        if unknown:
            errors.append(f"Unknown derived artifact IDs for {path}: {', '.join(unknown)}")

    if [item.get("path") for item in entries] != sorted(item.get("path") for item in entries):
        errors.append("Source entries must be sorted by path")
    recorded_digest = source.get("treeDigest", {}).get("value")
    calculated_digest = _tree_digest(entries) if entries else ""
    if source.get("treeDigest", {}).get("algorithm") != "sha256-shasum-lines-v1" or recorded_digest != calculated_digest:
        errors.append("Recorded tree digest does not match the file ledger")
    if calculated_digest != EXPECTED_TREE_DIGEST:
        errors.append(f"Source tree digest is not the accepted {PACKAGE_NAME} v1.0 digest")

    verification = ledger.get("intakeVerification", {})
    if verification.get("status") != "verified":
        errors.append("Intake verification seal is missing or not verified")
    if verification.get("validator") != VALIDATOR_RELATIVE_PATH:
        errors.append("Intake verification names an unexpected validator")
    if verification.get("sourceFileCount") != EXPECTED_FILE_COUNT:
        errors.append("Intake verification source file count mismatch")
    if verification.get("sourceTreeDigest") != calculated_digest:
        errors.append("Intake verification source tree digest mismatch")
    if verification.get("sourceMatched") is not True or verification.get("derivedArtifactsMatched") is not True:
        errors.append("Intake verification must attest both source and derived artifacts")
    if verification.get("sourceDirectoryRequired") is not False:
        errors.append("Intake verification must declare the source directory disposable")
    artifact_digest = _artifact_set_digest(artifacts)
    recorded_artifact_digest = verification.get("derivedArtifactSetDigest", {})
    if recorded_artifact_digest.get("algorithm") != "sha256-derived-artifact-lines-v1" or recorded_artifact_digest.get("value") != artifact_digest:
        errors.append("Derived artifact set digest mismatch")

    source_verified: bool | None = None
    if source_root is not None:
        source_verified = True
        actual = {
            path.relative_to(source_root).as_posix(): path
            for path in source_root.resolve().rglob("*")
            if path.is_file()
        }
        expected = {item["path"]: item for item in entries}
        missing = sorted(set(expected) - set(actual))
        extra = sorted(set(actual) - set(expected))
        if missing:
            errors.append("Source files missing: " + ", ".join(missing))
        if extra:
            errors.append("Unledgered source files: " + ", ".join(extra))
        for path in sorted(set(expected) & set(actual)):
            if _sha256(actual[path]) != expected[path]["sha256"] or actual[path].stat().st_size != expected[path]["bytes"]:
                errors.append(f"Source content mismatch: {path}")
        source_verified = not any(
            message.startswith(("Source files missing:", "Unledgered source files:", "Source content mismatch:"))
            for message in errors
        )

    artifacts_verified: bool | None = None
    if repo_root is not None:
        artifacts_verified = True
        for artifact in artifacts:
            resolved = repo_root.resolve() / artifact["path"]
            if not resolved.is_file():
                errors.append(f"Derived artifact missing: {artifact['path']}")
                artifacts_verified = False
            elif artifact.get("verification") == "sha256" and _sha256(resolved) != artifact.get("sha256"):
                errors.append(f"Derived artifact content mismatch: {artifact['path']}")
                artifacts_verified = False

    valid = not errors
    return {
        "valid": valid,
        "errors": sorted(set(errors)),
        "ledger": str(ledger_path),
        "fileCount": len(entries),
        "treeDigest": calculated_digest,
        "sourceVerified": source_verified,
        "derivedArtifactsVerified": artifacts_verified,
        "offlineVerifiable": valid and source.get("runtimeDependency") is False,
        "sealedForPostDeletionVerification": valid and verification.get("status") == "verified",
        "sourceDirectoryRequired": False if valid else None,
        "deletionReady": valid and source_verified is True and artifacts_verified is True,
    }


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    file_descriptor, temporary_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(file_descriptor, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2, sort_keys=False)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary_name, path)
    finally:
        if os.path.exists(temporary_name):
            os.unlink(temporary_name)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    default_ledger = Path(__file__).resolve().parents[1] / "assets" / "provenance" / "agentic-game-production-library-v1.0.json"
    parser.add_argument("--ledger", type=Path, default=default_ledger)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--repo-root", type=Path)
    parser.add_argument("--write", action="store_true", help="Generate the ledger from --source before validation.")
    parser.add_argument("--seal", action="store_true", help="Seal exact source and derived artifact hashes; requires --source and --repo-root.")
    args = parser.parse_args()
    if args.write:
        if args.source is None:
            parser.error("--write requires --source")
        _write_json(args.ledger, build_ledger(args.source))
    if args.seal:
        if args.source is None or args.repo_root is None:
            parser.error("--seal requires --source and --repo-root")
        if not args.ledger.is_file():
            parser.error(f"Ledger not found: {args.ledger}")
        payload = json.loads(args.ledger.read_text(encoding="utf-8"))
        _write_json(args.ledger, seal_ledger(payload, source_root=args.source, repo_root=args.repo_root))
    if not args.ledger.is_file():
        parser.error(f"Ledger not found: {args.ledger}")
    result = validate_ledger(args.ledger, source_root=args.source, repo_root=args.repo_root)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["valid"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
