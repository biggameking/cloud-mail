#!/usr/bin/env python3
"""Validate the managed Skill and a project-local operational runtime."""
from __future__ import annotations

from pathlib import Path
from typing import Any
import argparse
import json
import py_compile
import re
import tempfile

from agp_core import AGPError, RuntimeStore, load_json, utc_now
from bootstrap_runtime import handoff_queue_projection_errors
from runtime_engine import ACTIVE_TASK_STATES, RUN_STATES, TASK_STATES, validate_queue

try:
    import jsonschema  # type: ignore
except ImportError:  # pragma: no cover
    jsonschema = None

REQUIRED_RUNTIME_FILES = [
    "runtime-config.json", "run-state.json", "work-orders.json",
    "document-registry.json", "evidence-manifest.json",
    "telemetry-event-catalog.json", "cost-ledger.csv", "audit/events.jsonl",
]
FORBIDDEN_LEGACY_FILES = [
    "production-state.json", "quality-gates.json", "tool-registry.json",
    "approval-matrix.json", "asset-manifest.json", "balance-model.json", "lessons.json",
]


def validate_instance(instance: Any, schema: dict[str, Any]) -> list[str]:
    if jsonschema is not None:
        validator = jsonschema.Draft202012Validator(schema, format_checker=jsonschema.FormatChecker())
        return [
            f"{'.'.join(str(part) for part in error.path) or '$'}: {error.message}"
            for error in sorted(validator.iter_errors(instance), key=lambda item: list(item.path))
        ]
    errors = []
    if schema.get("type") == "object" and not isinstance(instance, dict):
        return ["$: expected object"]
    for key in schema.get("required", []):
        if not isinstance(instance, dict) or key not in instance:
            errors.append(f"$: missing required property {key!r}")
    return errors


def _handoff_queue_errors(handoff: dict[str, Any], queue: dict[str, Any]) -> list[str]:
    return handoff_queue_projection_errors(handoff, queue)


def validate_runtime(store: RuntimeStore) -> dict[str, Any]:
    errors, warnings = [], []
    for filename in REQUIRED_RUNTIME_FILES:
        if not store.path(filename).exists():
            errors.append(f"Missing runtime file: {filename}")
    for filename in FORBIDDEN_LEGACY_FILES:
        if store.path(filename).exists():
            errors.append(f"Legacy duplicate authority file requires explicit v1 migration: {filename}")
    schema_map = load_json(store.schemas_dir / "template-schema-map.json")
    for filename in ("runtime-config.json", "run-state.json", "work-orders.json", "document-registry.json", "evidence-manifest.json", "telemetry-event-catalog.json"):
        path = store.path(filename)
        if path.exists():
            for message in validate_instance(load_json(path), load_json(store.schemas_dir / schema_map[filename])):
                errors.append(f"{filename}: {message}")

    if store.path("run-state.json").exists():
        state = store.read("run-state.json")
        if state.get("state") not in RUN_STATES:
            errors.append(f"run-state has invalid state: {state.get('state')}")
        if state.get("authority") != "operational_projection_only":
            errors.append("run-state must declare operational_projection_only authority")
    else:
        state = {}
    if store.path("work-orders.json").exists():
        queue = store.read("work-orders.json")
        queue_result = validate_queue(queue)
        errors.extend(queue_result["errors"])
        warnings.extend(queue_result["warnings"])
        active = sorted(task.get("task_id") for task in queue.get("work_orders", []) if task.get("state") in ACTIVE_TASK_STATES)
        if state and active != sorted(state.get("active_task_ids", [])):
            errors.append("run-state.active_task_ids does not match the queue")
        blocked = sorted(task.get("task_id") for task in queue.get("work_orders", []) if task.get("state") == "BLOCKED")
        if state and blocked != sorted(state.get("blocked_task_ids", [])):
            errors.append("run-state.blocked_task_ids does not match the queue")
    else:
        queue = {}

    handoff_path = store.path("plan-handoff.json")
    if handoff_path.exists():
        handoff = load_json(handoff_path)
        for message in validate_instance(handoff, load_json(store.schemas_dir / "plan-handoff.schema.json")):
            errors.append(f"plan-handoff.json: {message}")
        if queue:
            errors.extend(_handoff_queue_errors(handoff, queue))
        if state:
            if state.get("plan_handoff_id") != handoff.get("handoff_id"):
                errors.append("run-state.plan_handoff_id does not match plan-handoff")
            if state.get("plan_baseline_hash") != handoff.get("plan_baseline", {}).get("digest"):
                errors.append("run-state.plan_baseline_hash does not match plan-handoff")
    elif state.get("state") != "WAITING_FOR_PLAN":
        errors.append("Missing plan-handoff.json outside WAITING_FOR_PLAN")
    elif queue.get("work_orders"):
        errors.append("WAITING_FOR_PLAN runtime cannot have executable work orders")

    if store.path("runtime-config.json").exists():
        config = store.read("runtime-config.json")
        required_policies = {"no_project_acceptance", "no_external_execution", "no_skill_mutation", "no_git_or_release_authority"}
        for key in required_policies:
            if config.get("policies", {}).get(key) is not True:
                errors.append(f"runtime-config policy {key} must remain true")
        if handoff_path.exists():
            profile = handoff.get("production_profile", {})
            dispatch = config.get("dispatch", {})
            expected_dispatch = {
                "profile": profile.get("mode"),
                "max_concurrency": profile.get("max_concurrency"),
                "snapshot_triggers": profile.get("snapshot_triggers"),
                "profile_evidence_requirements": profile.get("evidence_requirements"),
            }
            for key, value in expected_dispatch.items():
                if dispatch.get(key) != value:
                    errors.append(f"runtime-config.dispatch.{key} does not match plan-handoff")
            if int(dispatch.get("max_concurrency", 1)) > 1 and warnings:
                errors.append("Parallel runtime has unresolved queue warnings")
            if config.get("authority", {}).get("authorization_scope") != handoff.get("authority_scope"):
                errors.append("runtime-config authority scope does not match plan-handoff")

    results_dir = store.runtime_dir / "task-results"
    if results_dir.exists():
        result_schema = load_json(store.schemas_dir / "task-result.schema.json")
        for path in sorted(results_dir.glob("*.json")):
            result = load_json(path)
            errors.extend(f"{path.name}: {message}" for message in validate_instance(result, result_schema))
            if result.get("artifact_maturity_observation", {}).get("authority") != "candidate_observation_only":
                errors.append(f"{path.name}: artifact maturity must remain a candidate observation")

    return {
        "generated_at": utc_now(),
        "runtime_dir": str(store.runtime_dir),
        "jsonschema_available": jsonschema is not None,
        "errors": sorted(set(errors)),
        "warnings": sorted(set(warnings)),
        "valid": not errors,
    }


def _parse_frontmatter(path: Path) -> dict[str, str]:
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---\n"):
        return {}
    end = text.find("\n---\n", 4)
    if end < 0:
        return {}
    values = {}
    for line in text[4:end].splitlines():
        if ":" in line:
            key, value = line.split(":", 1)
            values[key.strip()] = value.strip()
    return values


def _markdown_links(path: Path) -> list[str]:
    links = re.findall(r"(?<!!)\[[^\]]*\]\(([^)]+)\)", path.read_text(encoding="utf-8"))
    return [link.split("#", 1)[0] for link in links if link and not link.startswith(("http://", "https://", "mailto:", "#", "{{"))]


def validate_skill(skill_root: Path) -> dict[str, Any]:
    errors, warnings = [], []
    skill_md = skill_root / "SKILL.md"
    if not skill_md.exists():
        errors.append("SKILL.md is missing")
    else:
        frontmatter = _parse_frontmatter(skill_md)
        if frontmatter.get("name") != "run-game-production":
            errors.append("SKILL.md name must be run-game-production")
        if not frontmatter.get("description"):
            errors.append("SKILL.md description is missing")
        unsupported = sorted(set(frontmatter) - {"name", "description", "license", "metadata", "allowed-tools"})
        if unsupported:
            errors.append("Unsupported SKILL.md frontmatter: " + ", ".join(unsupported))
    for relative in ("agents/openai.yaml", "route-hints.json", "references", "workflows", "schemas", "templates", "scripts", "tests", "assets/provenance"):
        if not (skill_root / relative).exists():
            errors.append(f"Missing managed Skill resource: {relative}")
    for forbidden in ("README.md", "RELEASE_NOTES_v1.1.0.md", "VERSION.md", "scripts/install.py", "assets/ci"):
        if (skill_root / forbidden).exists():
            errors.append(f"Unmanaged packaging/install artifact is forbidden: {forbidden}")

    schema_map_path = skill_root / "schemas" / "template-schema-map.json"
    if schema_map_path.exists():
        for template_name, schema_name in load_json(schema_map_path).items():
            template_path = skill_root / "templates" / template_name
            schema_path = skill_root / "schemas" / schema_name
            if not template_path.exists() or not schema_path.exists():
                errors.append(f"Missing mapped template/schema: {template_name} -> {schema_name}")
                continue
            schema = load_json(schema_path)
            if jsonschema is not None:
                try:
                    jsonschema.Draft202012Validator.check_schema(schema)
                except Exception as exc:
                    errors.append(f"Invalid schema {schema_name}: {exc}")
            errors.extend(f"Template {template_name}: {message}" for message in validate_instance(load_json(template_path), schema))

    with tempfile.TemporaryDirectory(prefix="run-game-production-compile-") as compile_dir:
        for script in sorted((skill_root / "scripts").glob("*.py")):
            try:
                py_compile.compile(str(script), cfile=str(Path(compile_dir) / f"{script.stem}.pyc"), doraise=True)
            except py_compile.PyCompileError as exc:
                errors.append(f"Python compile failure {script.name}: {exc.msg}")
    for markdown in sorted(skill_root.rglob("*.md")):
        for link in _markdown_links(markdown):
            if not (markdown.parent / link).resolve().exists():
                warnings.append(f"Broken local link in {markdown.relative_to(skill_root)}: {link}")

    ledger_path = skill_root / "assets" / "provenance" / "agentic-game-production-library-v1.0.json"
    if ledger_path.exists():
        try:
            from validate_source_absorption import validate_ledger
            ledger_result = validate_ledger(ledger_path)
            errors.extend(ledger_result["errors"])
        except ImportError as exc:
            errors.append(f"Source absorption validator unavailable: {exc}")

    return {
        "generated_at": utc_now(),
        "skill_root": str(skill_root),
        "file_count": sum(1 for path in skill_root.rglob("*") if path.is_file()),
        "jsonschema_available": jsonschema is not None,
        "errors": sorted(set(errors)),
        "warnings": sorted(set(warnings)),
        "valid": not errors,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skill-root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--project-root", type=Path)
    args = parser.parse_args()
    result = validate_skill(args.skill_root.resolve())
    if args.project_root:
        result["runtime"] = validate_runtime(RuntimeStore(args.project_root, args.skill_root))
        result["valid"] = result["valid"] and result["runtime"]["valid"]
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["valid"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
