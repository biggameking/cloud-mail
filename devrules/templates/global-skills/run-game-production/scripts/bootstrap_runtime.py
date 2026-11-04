#!/usr/bin/env python3
"""Initialize and bind a project-local operational game-production runtime."""
from __future__ import annotations

from pathlib import Path
from typing import Any
import copy
import re
import shutil

from agp_core import AGPError, RuntimeStore, atomic_write_json, load_json, sha256_file, utc_now

JSON_RUNTIME_TEMPLATES = [
    "runtime-config.json",
    "run-state.json",
    "work-orders.json",
    "document-registry.json",
    "evidence-manifest.json",
    "telemetry-event-catalog.json",
]

MATURITY_ORDER = {
    "NO_RUNNABLE_ARTIFACT": 0,
    "MACHINE_RUNNABLE": 1,
    "DEVELOPER_PLAYABLE": 2,
    "OWNER_ONE_CLICK_PLAYABLE": 3,
    "EXTERNAL_PLAYTEST_READY": 4,
    "VERTICAL_SLICE_CANDIDATE": 5,
    "RELEASE_CANDIDATE": 6,
}
OUTCOME_CLASSES = {"player_visible", "enabling", "risk_reduction", "maintenance"}


def slugify(value: str) -> str:
    value = value.strip().lower()
    value = re.sub(r"[^a-z0-9._-]+", "-", value).strip("-")
    return value or "game-project"


def _replace_project_id(data: Any, old: str, new: str) -> Any:
    if isinstance(data, dict):
        return {key: _replace_project_id(value, old, new) for key, value in data.items()}
    if isinstance(data, list):
        return [_replace_project_id(value, old, new) for value in data]
    return new if data == old else data


def _validate_handoff(store: RuntimeStore, handoff: dict[str, Any]) -> None:
    from validate_package import validate_instance

    schema = load_json(store.schemas_dir / "plan-handoff.schema.json")
    errors = validate_instance(handoff, schema)
    if errors:
        raise AGPError("Invalid plan handoff: " + "; ".join(errors))
    if handoff["plan_baseline"]["digest"].endswith("0" * 64):
        raise AGPError("Plan handoff uses the packaged placeholder baseline digest")
    package_ids = [item["ExecutionPackageID"] for item in handoff["packages"]]
    if len(package_ids) != len(set(package_ids)):
        raise AGPError("Plan handoff contains duplicate ExecutionPackageID values")
    work_item_ids = [item["StateWorkItemID"] for item in handoff["packages"]]
    if len(work_item_ids) != len(set(work_item_ids)):
        raise AGPError("Plan handoff contains duplicate StateWorkItemID values")
    maturity = handoff["artifact_maturity"]
    current_maturity = maturity["current"]
    target_maturity = maturity["target"]
    if MATURITY_ORDER[target_maturity] < MATURITY_ORDER[current_maturity]:
        raise AGPError("Plan handoff artifact maturity target cannot be below its current authority value")
    profile_requirements = handoff["production_profile"]["evidence_requirements"]
    profile_ids = [item["id"] for item in profile_requirements]
    if len(profile_ids) != len(set(profile_ids)):
        raise AGPError("Production profile contains duplicate evidence requirement IDs")
    known_packages = set(package_ids)
    has_player_visible_package = False
    for package in handoff["packages"]:
        unknown = sorted(set(package["Dependencies"]) - known_packages)
        if unknown:
            raise AGPError(f"{package['ExecutionPackageID']} has unknown package dependencies: {', '.join(unknown)}")
        if package["ExecutionPackageID"] in package["Dependencies"]:
            raise AGPError(f"{package['ExecutionPackageID']} cannot depend on itself")
        outcome_class = package["OutcomeClass"]
        if outcome_class not in OUTCOME_CLASSES:
            raise AGPError(f"{package['ExecutionPackageID']} has an unsupported OutcomeClass")
        lineage = package["SuccessorLineage"]
        parent = lineage["parent_execution_package_id"]
        if parent == package["ExecutionPackageID"]:
            raise AGPError(f"{package['ExecutionPackageID']} cannot name itself as its successor parent")
        if parent and (not (lineage.get("changed_hypothesis") or "").strip() or not lineage.get("new_evidence_claims")):
            raise AGPError(f"{package['ExecutionPackageID']} successor must change its hypothesis and declare new evidence")
        if outcome_class == "player_visible":
            has_player_visible_package = True
            if not package.get("PlayableDeltaID") or lineage.get("player_visible_delta") is not True:
                raise AGPError(f"{package['ExecutionPackageID']} player-visible work requires PlayableDeltaID and a declared player-visible delta")
            candidate = package["ArtifactMaturityCandidate"]
            if not (MATURITY_ORDER[current_maturity] <= MATURITY_ORDER[candidate] <= MATURITY_ORDER[target_maturity]):
                raise AGPError(f"{package['ExecutionPackageID']} maturity candidate must stay between the plan-owned current and target levels")
        else:
            if package.get("PlayableDeltaID") is not None or lineage.get("player_visible_delta") is not False:
                raise AGPError(f"{package['ExecutionPackageID']} non-player outcome cannot declare a playable delta")
            if not (package.get("IntegrationCheckpoint") or "").strip():
                raise AGPError(f"{package['ExecutionPackageID']} non-player outcome requires an integration checkpoint")
            if package["ArtifactMaturityCandidate"] != current_maturity:
                raise AGPError(f"{package['ExecutionPackageID']} non-player outcome cannot claim artifact maturity advancement")
        budget = package["EvidenceBudget"]
        if budget["mode"] == "hard" and all(budget.get(key) is None for key in ("expected_bytes", "expected_minutes", "expected_attempts")):
            raise AGPError(f"{package['ExecutionPackageID']} hard evidence budget must declare at least one governed limit")
        style = package["StylePreflight"]
        if package["ContentDomain"] in {"art", "content"} and style["phase"] == "not_applicable":
            raise AGPError(f"{package['ExecutionPackageID']} art/content work must declare canary or locked batch style preflight")
        if style["phase"] in {"canary", "batch"}:
            if (not style.get("visual_style_contract_ref") or not style.get("style_bible_id")
                    or not style.get("style_bible_hash") or not style.get("feedback_revision")):
                raise AGPError(f"{package['ExecutionPackageID']} style preflight requires a versioned visual style contract")
            if style.get("physical_feel_contract_ref") and style["physical_feel_contract_ref"] == style["visual_style_contract_ref"]:
                raise AGPError(f"{package['ExecutionPackageID']} physical feel and global visual style must use separate contracts")
        if style["phase"] == "batch":
            if style.get("lock_status") != "locked" or not style.get("canary_evidence_ref") or not style.get("fixed_state_review_ref"):
                raise AGPError(f"{package['ExecutionPackageID']} art/content batch requires locked canary and fixed-state review evidence")
        elif style["phase"] == "canary" and style.get("lock_status") != "preflight":
            raise AGPError(f"{package['ExecutionPackageID']} style canary must remain in preflight until plan authority locks it")
        elif style["phase"] == "not_applicable" and style.get("lock_status") != "not_applicable":
            raise AGPError(f"{package['ExecutionPackageID']} non-applicable style preflight cannot claim a lock")
        elif style["phase"] == "not_applicable" and (style.get("feedback_revision") is not None or style.get("supersedes_refs")):
            raise AGPError(f"{package['ExecutionPackageID']} non-applicable style preflight cannot supersede art briefs")
        applicable_profile = [item for item in profile_requirements if outcome_class in item["applies_to"] and item["required"]]
        if not applicable_profile:
            raise AGPError(f"{package['ExecutionPackageID']} has no required production-profile evidence contract for {outcome_class}")
    if handoff["target_milestone"]["player_visible_outcome_required"] and not has_player_visible_package:
        raise AGPError("Target milestone requires a player-visible outcome but the handoff contains no player-visible package")
    referenced = [
        (handoff["plan_baseline"]["source"], handoff["plan_baseline"]["digest"], "plan baseline"),
        (handoff["authority_scope"]["source"], handoff["authority_scope"]["digest"], "authority scope"),
    ]
    referenced.extend((item["PackagePath"], item["PackageDigest"], item["ExecutionPackageID"]) for item in handoff["packages"])
    referenced.extend(
        (item["StylePreflight"]["visual_style_contract_ref"], item["StylePreflight"]["style_bible_hash"], f"{item['ExecutionPackageID']} style bible")
        for item in handoff["packages"] if item["StylePreflight"]["phase"] in {"canary", "batch"}
    )
    for relative, declared, label in referenced:
        resolved = (store.project_root / relative).resolve()
        try:
            resolved.relative_to(store.project_root)
        except ValueError as exc:
            raise AGPError(f"{label} path escapes the project root: {relative}") from exc
        if not resolved.exists() or not resolved.is_file():
            raise AGPError(f"{label} file is missing: {relative}")
        actual = "sha256:" + sha256_file(resolved)
        if actual != declared:
            raise AGPError(f"{label} digest mismatch: declared={declared}, actual={actual}")
    for package in handoff["packages"]:
        style = package["StylePreflight"]
        if style["phase"] != "batch":
            continue
        for key in ("canary_evidence_ref", "fixed_state_review_ref"):
            resolved = (store.project_root / style[key]).resolve()
            try:
                resolved.relative_to(store.project_root)
            except ValueError as exc:
                raise AGPError(f"{package['ExecutionPackageID']} {key} escapes the project root") from exc
            if not resolved.exists() or not resolved.is_file():
                raise AGPError(f"{package['ExecutionPackageID']} locked style evidence is missing: {style[key]}")


def plan_owned_task_projection(handoff: dict[str, Any], package: dict[str, Any]) -> dict[str, Any]:
    """Compile the immutable plan-owned portion of one operational task."""
    execution_id = package["ExecutionPackageID"]
    criteria = [
        {
            "id": f"AC-{index:03d}",
            "description": description,
            "verification_method": "Validate the develop-game receipt and declared raw evidence.",
            "required": True,
        }
        for index, description in enumerate(package["AcceptanceCriteria"], start=1)
    ]
    return {
        "task_id": f"RUN-{execution_id}",
        "state_work_item_id": package["StateWorkItemID"],
        "execution_package_id": execution_id,
        "package_path": package["PackagePath"],
        "package_digest": package["PackageDigest"],
        "milestone_id": handoff["target_milestone"]["id"],
        "title": package["Title"],
        "outcome_class": package["OutcomeClass"],
        "playable_delta_id": package["PlayableDeltaID"],
        "content_domain": package["ContentDomain"],
        "player_outcome": package["PlayerOutcome"],
        "artifact_maturity_candidate": package["ArtifactMaturityCandidate"],
        "integration_checkpoint": package["IntegrationCheckpoint"],
        "successor_lineage": copy.deepcopy(package["SuccessorLineage"]),
        "style_preflight": copy.deepcopy(package["StylePreflight"]),
        "evidence_budget": copy.deepcopy(package["EvidenceBudget"]),
        "priority": package["OperationalPriority"],
        "risk_score": package["RiskOrderingSignal"],
        "owner_role": "develop-game",
        "reconciler_role": "run-game-production",
        "write_boundary": copy.deepcopy(package["WriteBoundary"]),
        "evidence_destination": package["EvidenceDestination"],
        "capability_bindings": copy.deepcopy(package["CapabilityBindings"]),
        "dependencies": [f"RUN-{dependency}" for dependency in package["Dependencies"]],
        "idempotency_key": f"{handoff['handoff_id']}:{execution_id}",
        "retry_policy": copy.deepcopy(package["RetryPolicy"]),
        "acceptance_criteria": criteria,
        "evidence_requirements": copy.deepcopy(package["EvidenceRequirements"]),
        "profile_evidence_requirements": copy.deepcopy(handoff["production_profile"]["evidence_requirements"]),
        "rollback_or_recovery": package["RollbackOrRecovery"],
    }


def handoff_queue_projection_errors(handoff: dict[str, Any], queue: dict[str, Any]) -> list[str]:
    """Return every queue drift from the accepted handoff projection."""
    errors: list[str] = []
    expected_header = {
        "authority": "operational_projection_only",
        "project_id": handoff["project"]["id"],
        "handoff_id": handoff["handoff_id"],
        "plan_baseline_hash": handoff["plan_baseline"]["digest"],
        "milestone_id": handoff["target_milestone"]["id"],
    }
    for key, value in expected_header.items():
        if queue.get(key) != value:
            errors.append(f"work-orders.{key} does not match plan-handoff")

    packages = {item["ExecutionPackageID"]: item for item in handoff["packages"]}
    tasks = queue.get("work_orders", [])
    actual_ids = [task.get("execution_package_id") for task in tasks]
    missing = sorted(set(packages) - set(actual_ids))
    extra = sorted(set(actual_ids) - set(packages))
    if missing:
        errors.append("work-orders is missing accepted packages: " + ", ".join(missing))
    if extra:
        errors.append("work-orders contains unknown packages: " + ", ".join(extra))
    if len(tasks) != len(packages):
        errors.append("work-orders must project exactly one task per accepted package")

    for task in tasks:
        package = packages.get(task.get("execution_package_id"))
        if package is None:
            continue
        expected = plan_owned_task_projection(handoff, package)
        for key, value in expected.items():
            if task.get(key) != value:
                errors.append(f"{task.get('task_id', '<missing>')}: {key} drifted from plan-handoff")
    return errors


def compile_queue_from_handoff(handoff: dict[str, Any]) -> dict[str, Any]:
    now = utc_now()
    milestone_id = handoff["target_milestone"]["id"]
    work_orders = []
    for package in handoff["packages"]:
        work_orders.append({
            **plan_owned_task_projection(handoff, package),
            "state": "READY",
            "blocked_by": [],
            "attempt": 0,
            "lease": None,
            "created_at": now,
            "updated_at": now,
        })
    return {
        "schema_version": "3.0.0",
        "authority": "operational_projection_only",
        "project_id": handoff["project"]["id"],
        "handoff_id": handoff["handoff_id"],
        "plan_baseline_hash": handoff["plan_baseline"]["digest"],
        "milestone_id": milestone_id,
        "queue_revision": 1,
        "work_orders": work_orders,
        "updated_at": now,
    }


def ingest_handoff(store: RuntimeStore, source: Path, *, actor: str = "production-runner") -> dict[str, Any]:
    source = source.resolve()
    if not source.exists() or not source.is_file():
        raise AGPError(f"Plan handoff does not exist: {source}")
    handoff = load_json(source)
    _validate_handoff(store, handoff)
    config = store.read("runtime-config.json")
    configured_id = config["project"]["id"]
    incoming_id = handoff["project"]["id"]
    if configured_id != incoming_id:
        raise AGPError(f"Project ID mismatch: runtime={configured_id}, handoff={incoming_id}")
    queue = compile_queue_from_handoff(handoff)
    from runtime_engine import validate_queue
    queue_validation = validate_queue(queue)
    if queue_validation["errors"]:
        raise AGPError("Plan handoff compiles to an invalid queue: " + "; ".join(queue_validation["errors"]))
    if handoff["production_profile"]["max_concurrency"] > 1 and queue_validation["warnings"]:
        raise AGPError("Parallel production handoff has unresolved queue warnings: " + "; ".join(queue_validation["warnings"]))
    with store.locked():
        destination = store.path("plan-handoff.json")
        atomic_write_json(destination, handoff)
        store.write("work-orders.json", queue)
        config["project"]["name"] = handoff["project"]["name"]
        config["project"]["engine"] = handoff["project"]["engine"]
        config["project"]["engine_version"] = handoff["project"]["engine_version"]
        config["project"]["platforms"] = handoff["project"]["platforms"]
        config["authority"]["project_gate_owner"] = handoff["gate_owner"]
        config["authority"]["authorization_scope"] = copy.deepcopy(handoff["authority_scope"])
        config["dispatch"].update({
            "profile": handoff["production_profile"]["mode"],
            "max_concurrency": handoff["production_profile"]["max_concurrency"],
            "snapshot_triggers": handoff["production_profile"]["snapshot_triggers"],
            "profile_evidence_requirements": copy.deepcopy(handoff["production_profile"]["evidence_requirements"]),
        })
        config["updated_at"] = utc_now()
        store.write("runtime-config.json", config)
        state = store.read("run-state.json")
        state.update({
            "previous_state": state.get("state"),
            "state": "READY",
            "plan_handoff_id": handoff["handoff_id"],
            "plan_baseline_hash": handoff["plan_baseline"]["digest"],
            "projected_stage": handoff["projected_stage"],
            "projected_milestone_id": handoff["target_milestone"]["id"],
            "next_safe_action": "Validate the runtime, reconcile leases, then select the next READY package.",
            "updated_at": utc_now(),
        })
        store.write("run-state.json", state)
        registry = store.read("document-registry.json", {"schema_version": "1.0.0", "project_id": incoming_id, "documents": []})
        entry = {
            "document_id": "DOC-PLAN-HANDOFF",
            "path": "docs/production-runtime/plan-handoff.json",
            "title": "Plan-owned production handoff projection",
            "domain": "production-handoff",
            "authority": "external-canonical",
            "owner_role": "plan-game-production",
            "status": "active",
            "source_document_ids": [],
            "generated": False,
            "generator_command": "",
            "superseded_by": None,
            "staleness_policy_days": 0,
            "content_hash": sha256_file(destination),
            "validated_at": utc_now(),
        }
        registry["documents"] = [item for item in registry.get("documents", []) if item.get("document_id") != entry["document_id"]] + [entry]
        registry["project_id"] = incoming_id
        registry["updated_at"] = utc_now()
        store.write("document-registry.json", registry)
        store.record_event("plan.handoff_ingested", actor, entity_type="plan-handoff", entity_id=handoff["handoff_id"], after={"source": str(source), "digest": sha256_file(destination), "package_count": len(queue["work_orders"])})
    return {"handoff_id": handoff["handoff_id"], "state": "READY", "package_count": len(queue["work_orders"]), "destination": str(destination)}


def init_runtime(store: RuntimeStore, *, project_name: str, project_id: str | None = None,
                 engine: str = "unknown", platform: str = "unknown", handoff_path: Path | None = None,
                 actor: str = "production-runner", force: bool = False) -> dict[str, Any]:
    project_id = project_id or slugify(project_name)
    if store.runtime_dir.exists() and any(store.runtime_dir.iterdir()) and not force:
        raise AGPError(f"Runtime already exists at {store.runtime_dir}; preserve it or use a separate explicit migration")
    store.ensure_dirs()
    created = []
    for template_name in JSON_RUNTIME_TEMPLATES:
        data = _replace_project_id(load_json(store.templates_dir / template_name), "example-game", project_id)
        if template_name == "runtime-config.json":
            data["project"].update({"id": project_id, "name": project_name, "root": ".", "engine": engine, "platforms": [platform]})
            data["created_at"] = utc_now()
        elif template_name == "run-state.json":
            data["project_id"] = project_id
            data["state"] = "WAITING_FOR_PLAN"
            data["previous_state"] = "UNINITIALIZED"
        elif template_name == "work-orders.json":
            data["project_id"] = project_id
        elif isinstance(data, dict) and "project_id" in data:
            data["project_id"] = project_id
        if isinstance(data, dict) and "updated_at" in data:
            data["updated_at"] = utc_now()
        destination = store.path(template_name)
        atomic_write_json(destination, data)
        created.append(str(destination))

    (store.path("audit/events.jsonl")).write_text("", encoding="utf-8")
    shutil.copy2(store.templates_dir / "cost-ledger.csv", store.path("cost-ledger.csv"))
    store.record_event("runtime.initialized", actor, entity_type="project", entity_id=project_id, after={"project_name": project_name, "engine": engine, "platform": platform})
    result = {"project_id": project_id, "runtime_dir": str(store.runtime_dir), "state": "WAITING_FOR_PLAN", "created_file_count": len(created) + 2}
    if handoff_path:
        result["handoff"] = ingest_handoff(store, handoff_path, actor=actor)
        result["state"] = "READY"
    else:
        example = copy.deepcopy(load_json(store.templates_dir / "plan-handoff.json"))
        example["project"].update({"id": project_id, "name": project_name, "engine": engine, "platforms": [platform]})
        atomic_write_json(store.path("plan-handoff.example.json"), example)
        result["next_action"] = "Obtain a non-placeholder handoff from $plan-game-production."
    return result
