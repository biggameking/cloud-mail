#!/usr/bin/env python3
"""Validate a game-production planning workspace without external packages.

This validator proves repository structure and relationships only. It never
promotes gameplay, balance, art, licensing, build, performance, accessibility,
or device acceptance.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import subprocess
import sys
from collections import Counter, defaultdict, deque
from pathlib import Path, PureWindowsPath
from urllib.parse import unquote, urlparse


DOC_ROOTS = (
    "docs/game",
    "docs/execution-plan",
    "docs/design-materials",
    "docs/handoff",
)
REQUIRED_PRODUCTION_PATHS = (
    ".gitignore",
    ".gitattributes",
    "AGENTS.md",
    "README.md",
    "project-state/game-production-state.json",
    "docs/execution-plan/README.md",
    "docs/execution-plan/work-packages.csv",
    "docs/execution-plan/dependency-matrix.csv",
    "docs/execution-plan/traceability.csv",
    "docs/design-materials/README.md",
    "docs/design-materials/registers/asset-register.csv",
    "docs/design-materials/registers/ui-component-register.csv",
    "docs/design-materials/registers/audio-asset-register.csv",
    "docs/design-materials/registers/art-board-plan.csv",
    "docs/design-materials/registers/art-batch-status.csv",
    "docs/design-materials/registers/art-cut-specs.csv",
    "docs/design-materials/registers/board-cell-map.csv",
    "docs/design-materials/registers/provenance-license-register.csv",
    "docs/design-materials/registers/engine-import-presets.csv",
    "docs/design-materials/registers/asset-import-acceptance.csv",
    "docs/handoff/README.md",
    "docs/handoff/other-device-start-prompt.md",
)
COMPILER_PATHS = (
    "docs/game/00_governance/game-intent.json",
    "docs/game/03_content/art-direction.json",
    "docs/execution-plan/vertical-slice-contract.md",
    "schemas/game-production/game-intent.schema.json",
    "schemas/game-production/art-direction.schema.json",
)
THREE_D_ROOT = "docs/design-materials/3d"
THREE_D_PATHS = (
    f"{THREE_D_ROOT}/3d-production-profile.json",
    f"{THREE_D_ROOT}/README.md",
    f"{THREE_D_ROOT}/3d-asset-contract.md",
    f"{THREE_D_ROOT}/export-import-recipe.md",
    f"{THREE_D_ROOT}/registers/source-derived-asset-graph.csv",
    f"{THREE_D_ROOT}/registers/mesh-register.csv",
    f"{THREE_D_ROOT}/registers/material-texture-register.csv",
    f"{THREE_D_ROOT}/registers/rig-animation-register.csv",
    f"{THREE_D_ROOT}/registers/lod-collision-register.csv",
    f"{THREE_D_ROOT}/registers/3d-acceptance-matrix.csv",
)
THREE_D_HEADERS = {
    "source-derived-asset-graph.csv": ["NodeID", "AssetID", "NodeType", "ParentNodeIDs", "SourcePath", "ContentDigest", "ToolVersion", "Owner", "LicenseRef", "GeneratedBy", "Status", "EvidenceRefs", "Notes"],
    "mesh-register.csv": ["MeshID", "AssetID", "SourceNodeID", "Role", "Unit", "Scale", "UpAxis", "ForwardAxis", "OriginPolicy", "TriangleBudget", "VertexBudget", "MaterialSlots", "UVSets", "NormalsTangents", "TopologyStatus", "RepresentativeDistance", "Owner", "Status", "EvidenceRefs", "Notes"],
    "material-texture-register.csv": ["MaterialTextureID", "AssetID", "SourceNodeID", "RecordType", "ShaderModel", "TextureOrMaterialRole", "ChannelPacking", "ColorSpace", "MaxResolution", "Compression", "Transparency", "TilingOrUnique", "LicenseRef", "Owner", "Status", "EvidenceRefs", "Notes"],
    "rig-animation-register.csv": ["RigAnimationID", "AssetID", "SourceNodeID", "RecordType", "SkeletonID", "RestPose", "RootBone", "SkinInfluenceLimit", "ClipName", "FrameRange", "FrameRate", "Loop", "RootMotion", "Events", "RetargetProfile", "Owner", "Status", "EvidenceRefs", "Notes"],
    "lod-collision-register.csv": ["LodCollisionID", "AssetID", "SourceNodeID", "RecordType", "LevelOrRole", "ScreenSizeOrDistance", "TriangleBudget", "ColliderType", "PhysicsLayer", "Convexity", "NavigationUse", "OcclusionUse", "Owner", "Status", "EvidenceRefs", "Notes"],
    "3d-acceptance-matrix.csv": ["AcceptanceID", "AssetID", "Category", "Criterion", "Budget", "TargetProfile", "Scenario", "EvidenceRef", "Reviewer", "Status", "WaiverDecisionRef", "Notes"],
}
THREE_D_STATUSES = {"Candidate", "Planned", "InProgress", "Pass", "Fail", "Waived", "NotApplicable", "Accepted", "Rejected", "Quarantined"}
REQUIRED_STATE = {
    "schema_version",
    "project_id",
    "project_name",
    "current_stage",
    "gate_status",
    "canonical_registry",
    "work_items",
    "next_actions",
    "updated_at",
}
REQUIRED_ITEM = {
    "id",
    "lane",
    "status",
    "goal",
    "scope",
    "out_of_scope",
    "acceptance",
    "evidence",
    "dependencies",
    "owner",
}
WORK_STATUSES = {
    "proposed",
    "ready",
    "in_progress",
    "review",
    "accepted",
    "blocked",
    "rejected",
    "superseded",
}
GATE_STATUSES = {"not_ready", "candidate", "accepted", "blocked"}
IGNORED_REFS = {"", "None", "TBD", "NotApplicable", "NotRuntime", "Planned"}
LINK_RE = re.compile(r"!?\[[^\]]*]\(([^)]+)\)")
SECRET_PATTERNS = {
    "private-key-header": re.compile(
        r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"
    ),
    "github-token": re.compile(
        r"\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b"
    ),
    "aws-access-key": re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    "credential-assignment": re.compile(
        r"""(?ix)
        \b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd)\b
        \s*[:=]\s*["']?[^\s"'<>]{8,}
        """
    ),
}
SKIP_SECRET_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".pdf",
    ".docx",
    ".xlsx",
    ".zip",
    ".glb",
    ".blend",
    ".wav",
    ".ogg",
    ".mp3",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
}
ARTIFACT_NAMES = {
    ".DS_Store",
    "Thumbs.db",
    "desktop.ini",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    "node_modules",
}
ARTIFACT_SUFFIXES = {".pyc", ".pyo", ".tmp", ".temp", ".bak", ".swp", ".swo"}
EXTERNAL_TOOLS_RELATIVE = "data/external-tools-register.csv"
EXTERNAL_BINDINGS_RELATIVE = "docs/execution-plan/external-capability-bindings.csv"
EXTERNAL_LOCK_RELATIVE = "data/integrations.lock.json"
EXTERNAL_DOC_RELATIVE = "docs/execution-plan/external-integrations.md"
EXTERNAL_TOOLS_HEADERS = [
    "ToolID", "CapabilityID", "IntegrationID", "RepositoryURL", "ReviewedCommit",
    "AdapterID", "Decision", "LicenseStatus", "EnvironmentRef", "LockRef", "Notes",
]
EXTERNAL_BINDINGS_HEADERS = [
    "BindingID", "ToolID", "StateWorkItemID", "ExecutionPackageID", "WriteBoundary",
    "EvidenceDestination", "ApprovalBoundary", "BindingDecision", "Notes",
]
EXTERNAL_ENTRY_ALIASES = {
    "ToolID": ("ToolID", "tool_id", "toolId"),
    "CapabilityID": ("CapabilityID", "capability_id", "capabilityId"),
    "IntegrationID": ("IntegrationID", "integration_id", "integrationId"),
    "RepositoryURL": ("RepositoryURL", "repository_url", "repositoryUrl"),
    "ReviewedCommit": ("ReviewedCommit", "reviewed_commit", "reviewedCommit", "commit"),
    "AdapterID": ("AdapterID", "adapter_id", "adapterId"),
}
SENSITIVE_EXTERNAL_KEY_RE = re.compile(
    r"(?i)(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|private[_-]?key|credential)"
)


class Validation:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.issues: list[dict[str, str]] = []
        self.counts: Counter[str] = Counter()
        self.details: dict[str, object] = {}
        self._counted_csv: set[Path] = set()

    def path(self, path: Path) -> str:
        try:
            return path.relative_to(self.root).as_posix()
        except ValueError:
            return str(path)

    def add(self, code: str, path: Path | str, detail: str) -> None:
        self.issues.append(
            {
                "code": code,
                "path": self.path(path) if isinstance(path, Path) else path,
                "detail": detail,
            }
        )


def split_refs(value: str | None) -> list[str]:
    if not value:
        return []
    return [
        part.strip()
        for part in value.split("|")
        if part.strip() and part.strip() not in IGNORED_REFS
    ]


def load_csv(path: Path, validation: Validation) -> list[dict[str, str]]:
    if not path.is_file():
        validation.add("CSV_MISSING", path, "required CSV is missing")
        return []
    try:
        with path.open(encoding="utf-8-sig", newline="") as handle:
            rows = list(csv.reader(handle))
    except (OSError, UnicodeError, csv.Error) as error:
        validation.add("CSV_READ", path, str(error))
        return []
    if path not in validation._counted_csv:
        validation.counts["csv_files"] += 1
        validation._counted_csv.add(path)
    if not rows:
        validation.add("CSV_EMPTY", path, "CSV has no header")
        return []
    width = len(rows[0])
    if not width or any(not heading.strip() for heading in rows[0]):
        validation.add("CSV_HEADER", path, "header has an empty field")
    for number, row in enumerate(rows[1:], 2):
        if len(row) != width:
            validation.add(
                "CSV_WIDTH",
                path,
                f"row {number} has {len(row)} columns; expected {width}",
            )
    try:
        with path.open(encoding="utf-8-sig", newline="") as handle:
            return list(csv.DictReader(handle))
    except (OSError, UnicodeError, csv.Error) as error:
        validation.add("CSV_DICT_READ", path, str(error))
        return []


def parse_frontmatter(text: str) -> dict[str, str]:
    if not text.startswith("---\n"):
        return {}
    end = text.find("\n---", 4)
    if end < 0:
        return {}
    metadata: dict[str, str] = {}
    for line in text[4:end].splitlines():
        if ":" not in line or line.lstrip().startswith("#"):
            continue
        key, value = line.split(":", 1)
        metadata[key.strip()] = value.strip().strip("\"'")
    return metadata


def link_target(raw: str) -> str:
    target = raw.strip()
    if target.startswith("<") and ">" in target:
        target = target[1 : target.index(">")]
    elif " " in target:
        target = target.split(" ", 1)[0]
    return unquote(target.split("#", 1)[0].strip())


def validate_documents(validation: Validation) -> None:
    doc_ids: dict[str, Path] = {}
    for relative_root in DOC_ROOTS:
        doc_root = validation.root / relative_root
        if not doc_root.is_dir():
            validation.add("DOC_ROOT_MISSING", doc_root, "document root is missing")
            continue
        for path in sorted(doc_root.rglob("*.md")):
            try:
                text = path.read_text(encoding="utf-8")
            except (OSError, UnicodeError) as error:
                validation.add("MARKDOWN_READ", path, str(error))
                continue
            validation.counts["markdown_files"] += 1
            metadata = parse_frontmatter(text)
            if text.startswith("---\n") and not metadata:
                validation.add(
                    "FRONTMATTER_UNCLOSED", path, "frontmatter closing marker is missing"
                )
            doc_id = metadata.get("doc_id")
            if doc_id:
                if doc_id in doc_ids:
                    validation.add(
                        "DOC_ID_DUPLICATE",
                        path,
                        f"{doc_id} already belongs to {validation.path(doc_ids[doc_id])}",
                    )
                else:
                    doc_ids[doc_id] = path
                for field in ("title", "status", "updated"):
                    if not metadata.get(field):
                        validation.add(
                            "FRONTMATTER_FIELD",
                            path,
                            f"doc_id is present but {field} is missing",
                        )
            for match in LINK_RE.finditer(text):
                target = link_target(match.group(1))
                if (
                    not target
                    or target.startswith(("http://", "https://", "mailto:", "data:"))
                    or re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", target)
                ):
                    continue
                if not (path.parent / target).resolve().exists():
                    validation.add(
                        "LINK_MISSING", path, f"local target does not exist: {target}"
                    )
    validation.counts["doc_ids"] = len(doc_ids)


def validate_all_csv(validation: Validation) -> None:
    for relative_root in DOC_ROOTS:
        doc_root = validation.root / relative_root
        if doc_root.is_dir():
            for path in sorted(doc_root.rglob("*.csv")):
                load_csv(path, validation)


def validate_state(validation: Validation) -> tuple[dict[str, dict], dict]:
    state_path = validation.root / "project-state/game-production-state.json"
    try:
        state = json.loads(state_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        validation.add("STATE_READ", state_path, str(error))
        return {}, {}
    if not isinstance(state, dict):
        validation.add("STATE_ROOT", state_path, "state root must be an object")
        return {}, {}
    missing = sorted(REQUIRED_STATE - set(state))
    if missing:
        validation.add("STATE_FIELDS", state_path, "missing: " + ", ".join(missing))
    if state.get("schema_version") != 1:
        validation.add("STATE_SCHEMA", state_path, "schema_version must be 1")
    if state.get("gate_status") not in GATE_STATUSES:
        validation.add(
            "STATE_GATE", state_path, f"invalid gate_status {state.get('gate_status')}"
        )
    registry = state.get("canonical_registry")
    if not registry or not (validation.root / str(registry)).is_file():
        validation.add(
            "STATE_REGISTRY", state_path, f"canonical registry is missing: {registry}"
        )

    items: dict[str, dict] = {}
    raw_items = state.get("work_items", [])
    if not isinstance(raw_items, list):
        validation.add("STATE_ITEMS", state_path, "work_items must be an array")
        raw_items = []
    for index, item in enumerate(raw_items):
        if not isinstance(item, dict):
            validation.add(
                "STATE_ITEM_TYPE", state_path, f"work_items[{index}] is not an object"
            )
            continue
        missing_item = sorted(REQUIRED_ITEM - set(item))
        item_id = str(item.get("id", f"index-{index}"))
        if missing_item:
            validation.add(
                "STATE_ITEM_FIELDS",
                state_path,
                f"{item_id} missing: {', '.join(missing_item)}",
            )
        if item_id in items:
            validation.add("STATE_ITEM_DUPLICATE", state_path, item_id)
        items[item_id] = item
        if item.get("status") not in WORK_STATUSES:
            validation.add(
                "STATE_ITEM_STATUS",
                state_path,
                f"{item_id} has invalid status {item.get('status')}",
            )

    for item_id, item in items.items():
        dependencies = item.get("dependencies", [])
        if not isinstance(dependencies, list):
            validation.add(
                "STATE_DEPENDENCY_TYPE",
                state_path,
                f"{item_id} dependencies must be an array",
            )
            dependencies = []
        for dependency in dependencies:
            if dependency not in items:
                validation.add(
                    "STATE_DEPENDENCY",
                    state_path,
                    f"{item_id} references unknown {dependency}",
                )
        evidence = item.get("evidence", [])
        if item.get("status") in {"accepted", "superseded"} and not evidence:
            validation.add(
                "STATE_EVIDENCE",
                state_path,
                f"{item_id} is {item.get('status')} without evidence",
            )
        for evidence_path in evidence if isinstance(evidence, list) else []:
            if evidence_path and not (validation.root / evidence_path).exists():
                validation.add(
                    "STATE_EVIDENCE_PATH",
                    state_path,
                    f"{item_id} evidence is missing: {evidence_path}",
                )
        if item.get("status") == "ready":
            unmet = [
                dependency
                for dependency in dependencies
                if items.get(dependency, {}).get("status") != "accepted"
            ]
            if unmet:
                validation.add(
                    "STATE_READY_DEPENDENCY",
                    state_path,
                    f"{item_id} is ready with unmet dependencies: {unmet}",
                )

    validation.counts["state_work_items"] = len(items)
    validation.details["current_stage"] = state.get("current_stage")
    validation.details["gate_status"] = state.get("gate_status")
    validation.details["ready_work_items"] = sorted(
        item_id for item_id, item in items.items() if item.get("status") == "ready"
    )
    return items, state


def validate_production_compilers(validation: Validation, state: dict) -> None:
    paths = [validation.root / relative for relative in COMPILER_PATHS]
    present = [path for path in paths if path.exists()]
    if not present:
        validation.details["production_compilers"] = {"enabled": False}
        return
    if len(present) != len(paths):
        for path in paths:
            if not path.is_file():
                validation.add(
                    "COMPILER_OVERLAY_PARTIAL",
                    path,
                    "intent/art-direction/slice compiler overlay must be complete",
                )
        validation.details["production_compilers"] = {"enabled": True, "complete": False}
        return

    parsed: dict[str, dict] = {}
    json_paths = (
        "docs/game/00_governance/game-intent.json",
        "docs/game/03_content/art-direction.json",
        "schemas/game-production/game-intent.schema.json",
        "schemas/game-production/art-direction.schema.json",
    )
    for relative in json_paths:
        path = validation.root / relative
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError) as error:
            validation.add("COMPILER_JSON", path, str(error))
            continue
        if not isinstance(value, dict):
            validation.add("COMPILER_JSON", path, "compiler artifact must be a JSON object")
            continue
        parsed[relative] = value

    intent_path = "docs/game/00_governance/game-intent.json"
    art_path = "docs/game/03_content/art-direction.json"
    required_intent = {
        "schema_version", "compiler_version", "project_id", "status", "source_refs",
        "player_promise", "target_player", "core_loop", "distinctive_hook", "current_slice",
        "art_intent", "platform", "assertions", "risks", "runtime_profile", "blocking_questions",
    }
    required_art = {
        "schema_version", "compiler_version", "project_id", "status", "source_refs",
        "visual_promise", "gameplay_function", "axes", "reference_translations",
        "asset_strategy", "global_forbidden_patterns", "representative_states", "claim_limitations",
    }
    expected_axes = {
        "mood", "palette_value", "shape_silhouette", "proportion_scale", "materials_surface",
        "lighting_atmosphere", "camera_composition", "motion_vfx", "ui_typography",
        "environment_density", "audio_feedback",
    }
    for relative, required, compiler_version in (
        (intent_path, required_intent, "devrules-game-intent-v1"),
        (art_path, required_art, "devrules-art-direction-v1"),
    ):
        value = parsed.get(relative)
        if value is None:
            continue
        missing = sorted(required - set(value))
        if missing:
            validation.add("COMPILER_FIELDS", validation.root / relative, "missing fields: " + ", ".join(missing))
        if value.get("schema_version") != 1 or value.get("compiler_version") != compiler_version:
            validation.add("COMPILER_VERSION", validation.root / relative, "schema/compiler identity mismatch")
        if value.get("project_id") != state.get("project_id"):
            validation.add("COMPILER_PROJECT", validation.root / relative, "project_id does not match canonical state")
        if value.get("status") not in {"Candidate", "Accepted", "Superseded"}:
            validation.add("COMPILER_STATUS", validation.root / relative, "invalid authority status")
        if not isinstance(value.get("source_refs"), list) or not value.get("source_refs"):
            validation.add("COMPILER_SOURCE", validation.root / relative, "source_refs must remain non-empty")
    if art_path in parsed and set(parsed[art_path].get("axes", {})) != expected_axes:
        validation.add("COMPILER_ART_AXES", validation.root / art_path, "art grammar must cover exactly the eleven governed axes")

    expected_schema_ids = {
        "schemas/game-production/game-intent.schema.json": "https://devrules.invalid/plan-game-production/game-intent.schema.json",
        "schemas/game-production/art-direction.schema.json": "https://devrules.invalid/plan-game-production/art-direction.schema.json",
    }
    for relative, schema_id in expected_schema_ids.items():
        if relative in parsed and parsed[relative].get("$id") != schema_id:
            validation.add("COMPILER_SCHEMA_ID", validation.root / relative, "unexpected schema identity")

    slice_path = validation.root / "docs/execution-plan/vertical-slice-contract.md"
    slice_text = slice_path.read_text(encoding="utf-8")
    required_headings = (
        "## Player outcome and risk", "## Complete representative path", "## Scope and cuts",
        "## Frozen contracts", "## Tooling-first foundation", "## Package and ownership map",
        "## Representative evidence matrix", "## Critics and reconciliation", "## Exit decision",
    )
    missing_headings = [heading for heading in required_headings if heading not in slice_text]
    if missing_headings:
        validation.add("COMPILER_SLICE", slice_path, "missing sections: " + ", ".join(missing_headings))
    validation.details["production_compilers"] = {
        "enabled": True,
        "complete": not any(issue["code"].startswith("COMPILER_") for issue in validation.issues),
        "game_intent_status": parsed.get(intent_path, {}).get("status"),
        "art_direction_status": parsed.get(art_path, {}).get("status"),
        "runtime_profile": parsed.get(intent_path, {}).get("runtime_profile", {}).get("mode"),
    }


def cycle_nodes(nodes: set[str], edges: list[tuple[str, str]]) -> list[str]:
    incoming = {node: 0 for node in nodes}
    outgoing: dict[str, list[str]] = defaultdict(list)
    for source, target in edges:
        if source in nodes and target in nodes:
            outgoing[source].append(target)
            incoming[target] += 1
    queue = deque(sorted(node for node, degree in incoming.items() if degree == 0))
    visited = 0
    while queue:
        node = queue.popleft()
        visited += 1
        for target in outgoing[node]:
            incoming[target] -= 1
            if incoming[target] == 0:
                queue.append(target)
    if visited == len(nodes):
        return []
    return sorted(node for node, degree in incoming.items() if degree > 0)


def validate_execution(validation: Validation, state_items: dict[str, dict]) -> set[str]:
    execution_root = validation.root / "docs/execution-plan"
    package_path = execution_root / "work-packages.csv"
    packages: dict[str, dict[str, str]] = {}
    for number, row in enumerate(load_csv(package_path, validation), 2):
        package_id = (row.get("ExecutionPackageID") or "").strip()
        if not package_id:
            validation.add("PACKAGE_ID", package_path, f"row {number} has no ID")
            continue
        if package_id in packages:
            validation.add("PACKAGE_DUPLICATE", package_path, package_id)
        packages[package_id] = row
        state_id = (row.get("StateWorkItemID") or "").strip()
        planning_status = (row.get("PlanningStatus") or "").strip()
        if not state_id and planning_status == "Candidate":
            validation.counts["future_unbound_packages"] += 1
        elif state_id not in state_items:
            validation.add(
                "PACKAGE_STATE_REF",
                package_path,
                f"{package_id} references unknown {state_id}",
            )
    known = set(packages) | set(state_items)
    for package_id, row in packages.items():
        for dependency in split_refs(row.get("Dependencies")):
            if dependency not in known:
                validation.add(
                    "PACKAGE_DEPENDENCY",
                    package_path,
                    f"{package_id} references unknown {dependency}",
                )

    matrix_path = execution_root / "dependency-matrix.csv"
    edges: list[tuple[str, str]] = []
    for number, row in enumerate(load_csv(matrix_path, validation), 2):
        source = (row.get("FromPackage") or "").strip()
        target = (row.get("ToPackage") or "").strip()
        if source not in packages:
            validation.add(
                "MATRIX_SOURCE", matrix_path, f"row {number} unknown {source}"
            )
        if target not in packages:
            validation.add(
                "MATRIX_TARGET", matrix_path, f"row {number} unknown {target}"
            )
        if source and target:
            edges.append((source, target))
    cyclic = cycle_nodes(set(packages), edges)
    if cyclic:
        validation.add(
            "MATRIX_CYCLE", matrix_path, "cycle includes: " + ", ".join(cyclic)
        )

    trace_path = execution_root / "traceability.csv"
    trace_ids: set[str] = set()
    for number, row in enumerate(load_csv(trace_path, validation), 2):
        trace_id = (row.get("TraceID") or "").strip()
        if not trace_id:
            validation.add("TRACE_ID", trace_path, f"row {number} has no ID")
        elif trace_id in trace_ids:
            validation.add("TRACE_DUPLICATE", trace_path, trace_id)
        trace_ids.add(trace_id)
        for package_id in split_refs(row.get("ExecutionPackages")):
            if package_id not in packages:
                validation.add(
                    "TRACE_PACKAGE_REF",
                    trace_path,
                    f"{trace_id} references unknown {package_id}",
                )

    for item_id, item in state_items.items():
        for package_id in item.get("execution_package_refs", []):
            if package_id not in packages:
                validation.add(
                    "STATE_PACKAGE_REF",
                    validation.root / "project-state/game-production-state.json",
                    f"{item_id} references unknown {package_id}",
                )
    validation.counts["execution_packages"] = len(packages)
    validation.counts["dependency_edges"] = len(edges)
    validation.counts["trace_rows"] = len(trace_ids)
    return set(packages)


def load_external_csv(
    path: Path, expected_headers: list[str], validation: Validation
) -> list[dict[str, str]]:
    """Load an optional overlay CSV and require its exact, ordered header."""

    rows = load_csv(path, validation)
    if not path.is_file():
        return rows
    try:
        with path.open(encoding="utf-8-sig", newline="") as handle:
            reader = csv.reader(handle)
            header = next(reader, None)
    except (OSError, UnicodeError, csv.Error) as error:
        validation.add("EXTERNAL_CSV_READ", path, str(error))
        return rows
    if header != expected_headers:
        validation.add(
            "EXTERNAL_CSV_HEADER",
            path,
            f"header must exactly match {expected_headers}",
        )
    return rows


def external_pin(entry: dict[str, object], field: str) -> str:
    for key in EXTERNAL_ENTRY_ALIASES.get(field, (field,)):
        value = entry.get(key)
        if value is not None:
            return str(value).strip()
    return ""


def external_value(entry: dict[str, object], *keys: str) -> object:
    for key in keys:
        if key in entry:
            return entry[key]
    return None


def scan_external_secrets(value: object, path: Path, validation: Validation, field: str) -> None:
    """Reject obvious secret values without printing the matched content."""

    if isinstance(value, dict):
        for key, child in value.items():
            if (
                isinstance(child, str)
                and SENSITIVE_EXTERNAL_KEY_RE.search(str(key))
                and child.strip()
                and not child.strip().lower().startswith(("env:", "ref:", "${", "<"))
            ):
                validation.add(
                    "EXTERNAL_SECRET",
                    path,
                    f"{field}.{key} contains a secret-like value; value not printed",
                )
            scan_external_secrets(child, path, validation, f"{field}.{key}")
        return
    if isinstance(value, (list, tuple)):
        for index, child in enumerate(value):
            scan_external_secrets(child, path, validation, f"{field}[{index}]")
        return
    if not isinstance(value, str):
        return
    for pattern_name, pattern in SECRET_PATTERNS.items():
        if pattern.search(value):
            validation.add(
                "EXTERNAL_SECRET",
                path,
                f"{field} matched {pattern_name}; value not printed",
            )
            break


def safe_external_path(root: Path, raw: str) -> tuple[bool, str]:
    """Return whether a binding boundary is safely project-relative."""

    value = str(raw or "").strip()
    if not value:
        return False, "path must be non-empty"
    # Check both native and Windows path syntax: projects can be moved between
    # hosts, and a Windows drive/UNC path must not become a project-relative
    # path on a POSIX host (or vice versa).
    windows = PureWindowsPath(value)
    if (
        Path(value).is_absolute()
        or windows.is_absolute()
        or windows.drive
        or value.startswith(("/", "\\"))
    ):
        return False, "path must be project-relative, not absolute or drive-qualified"
    if "://" in value:
        return False, "path must not be a URI"
    segments = [segment for segment in re.split(r"[\\/]+", value) if segment]
    if ".." in segments:
        return False, "path must not contain '..'"
    root_resolved = root.resolve()
    candidate = root / Path(value)
    try:
        resolved = candidate.resolve(strict=False)
    except OSError as error:
        return False, f"path cannot be resolved: {error}"
    try:
        resolved.relative_to(root_resolved)
    except ValueError:
        return False, "path resolves outside the project (including a symlink escape)"
    return True, ""


def github_https_url(value: str) -> bool:
    try:
        parsed = urlparse(value)
    except ValueError:
        return False
    if parsed.scheme.lower() != "https" or parsed.hostname not in {"github.com", "www.github.com"}:
        return False
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        return False
    parts = [part for part in parsed.path.strip("/").split("/") if part]
    return len(parts) == 2 and all(part not in {".", ".."} for part in parts)


def validate_external_integrations(
    validation: Validation,
    state: dict,
    state_items: dict[str, dict],
    execution_package_ids: set[str],
) -> None:
    """Validate the opt-in companion contracts when any one is present."""

    paths = {
        "document": validation.root / EXTERNAL_DOC_RELATIVE,
        "tools": validation.root / EXTERNAL_TOOLS_RELATIVE,
        "bindings": validation.root / EXTERNAL_BINDINGS_RELATIVE,
        "lock": validation.root / EXTERNAL_LOCK_RELATIVE,
    }
    present = {name: path.exists() for name, path in paths.items()}
    if not any(present.values()):
        validation.details["external_integrations"] = {"enabled": False}
        return

    validation.details["external_integrations"] = {
        "enabled": True,
        "contracts_present": sorted(name for name, found in present.items() if found),
    }
    for name, path in paths.items():
        if not present[name]:
            validation.add(
                "EXTERNAL_MISSING",
                path,
                "external-integrations overlay is partial; all four contracts are required",
            )

    tool_rows: list[dict[str, str]] = []
    binding_rows: list[dict[str, str]] = []
    if present["tools"]:
        tool_rows = load_external_csv(paths["tools"], EXTERNAL_TOOLS_HEADERS, validation)
    if present["bindings"]:
        binding_rows = load_external_csv(paths["bindings"], EXTERNAL_BINDINGS_HEADERS, validation)

    tool_path = paths["tools"]
    tool_ids: dict[str, dict[str, str]] = {}
    for number, row in enumerate(tool_rows, 2):
        tool_id = (row.get("ToolID") or "").strip()
        capability_id = (row.get("CapabilityID") or "").strip()
        integration_id = (row.get("IntegrationID") or "").strip()
        repository_url = (row.get("RepositoryURL") or "").strip()
        reviewed_commit = (row.get("ReviewedCommit") or "").strip()
        adapter_id = (row.get("AdapterID") or "").strip()
        decision = (row.get("Decision") or "").strip()
        for field, value in (
            ("ToolID", tool_id),
            ("CapabilityID", capability_id),
            ("IntegrationID", integration_id),
            ("RepositoryURL", repository_url),
            ("ReviewedCommit", reviewed_commit),
            ("AdapterID", adapter_id),
            ("Decision", decision),
        ):
            if not value:
                validation.add("EXTERNAL_FIELD", tool_path, f"row {number} {field} is required")
        if tool_id:
            if tool_id in tool_ids:
                validation.add("EXTERNAL_ID_DUPLICATE", tool_path, f"duplicate ToolID {tool_id}")
            else:
                tool_ids[tool_id] = row
        if decision not in {"approved", "pilot"}:
            validation.add(
                "EXTERNAL_DECISION",
                tool_path,
                f"row {number} Decision must be approved or pilot",
            )
        if repository_url and not github_https_url(repository_url):
            validation.add(
                "EXTERNAL_REPOSITORY_URL",
                tool_path,
                f"row {number} RepositoryURL must be an https GitHub repository URL",
            )
        if reviewed_commit and not re.fullmatch(r"[0-9a-fA-F]{40}", reviewed_commit):
            validation.add(
                "EXTERNAL_COMMIT",
                tool_path,
                f"row {number} ReviewedCommit must be a full 40-hex commit",
            )
        lock_ref = (row.get("LockRef") or "").strip().replace("\\", "/")
        if lock_ref and lock_ref != EXTERNAL_LOCK_RELATIVE:
            validation.add(
                "EXTERNAL_LOCK_REF",
                tool_path,
                f"row {number} LockRef must be {EXTERNAL_LOCK_RELATIVE}",
            )
        scan_external_secrets(row, tool_path, validation, f"row {number}")

    lock_path = paths["lock"]
    lock: dict[str, object] = {}
    lock_entries: list[dict[str, object]] = []
    lock_bindings: dict[str, tuple[str, dict[str, object]]] = {}
    if present["lock"]:
        try:
            parsed_lock = json.loads(lock_path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError) as error:
            validation.add("EXTERNAL_LOCK_READ", lock_path, str(error))
            parsed_lock = {}
        if not isinstance(parsed_lock, dict):
            validation.add("EXTERNAL_LOCK_ROOT", lock_path, "lock root must be an object")
            parsed_lock = {}
        lock = parsed_lock
        required_lock_fields = {"schema_version", "project_id", "catalog_digest", "generated_at", "integrations"}
        missing_lock_fields = sorted(required_lock_fields - set(lock))
        if missing_lock_fields:
            validation.add("EXTERNAL_LOCK_FIELDS", lock_path, "missing: " + ", ".join(missing_lock_fields))
        if lock.get("schema_version") != 1:
            validation.add("EXTERNAL_LOCK_SCHEMA", lock_path, "schema_version must be 1")
        if lock.get("project_id") != state.get("project_id"):
            validation.add("EXTERNAL_LOCK_PROJECT", lock_path, "project_id must match project state")
        if not isinstance(lock.get("catalog_digest"), str):
            validation.add("EXTERNAL_LOCK_DIGEST", lock_path, "catalog_digest must be a string")
        if not isinstance(lock.get("generated_at"), str) or not str(lock.get("generated_at", "")).strip():
            validation.add("EXTERNAL_LOCK_GENERATED", lock_path, "generated_at must be non-empty")
        raw_entries = lock.get("integrations", [])
        if not isinstance(raw_entries, list):
            validation.add("EXTERNAL_LOCK_INTEGRATIONS", lock_path, "integrations must be an array")
            raw_entries = []
        for number, entry in enumerate(raw_entries, 1):
            if not isinstance(entry, dict):
                validation.add("EXTERNAL_LOCK_ENTRY", lock_path, f"integrations[{number}] must be an object")
                continue
            lock_entries.append(entry)
            for field in EXTERNAL_ENTRY_ALIASES:
                if not external_pin(entry, field):
                    validation.add("EXTERNAL_LOCK_PIN", lock_path, f"integrations[{number}] missing {field}")
            if external_pin(entry, "ToolID") in {
                external_pin(existing, "ToolID") for existing in lock_entries[:-1]
            }:
                validation.add("EXTERNAL_ID_DUPLICATE", lock_path, f"duplicate ToolID in integrations[{number}]")
            constraints = external_value(entry, "constraints", "Constraints")
            if constraints is None:
                validation.add("EXTERNAL_LOCK_CONSTRAINTS", lock_path, f"integrations[{number}] missing constraints")
            capability_mode = str(entry.get("capability_mode", "")).strip()
            if capability_mode:
                if capability_mode not in {"method", "adapter", "reference", "conditional"}:
                    validation.add("EXTERNAL_CAPABILITY_MODE", lock_path, f"integrations[{number}] invalid capability_mode")
                capability_version = str(entry.get("capability_version", "")).strip()
                capability_digest = str(entry.get("capability_digest", "")).strip()
                if not capability_version:
                    validation.add("EXTERNAL_CAPABILITY_VERSION", lock_path, f"integrations[{number}] missing capability_version")
                if not re.fullmatch(r"sha256:[a-f0-9]{64}", capability_digest):
                    validation.add("EXTERNAL_CAPABILITY_DIGEST", lock_path, f"integrations[{number}] capability_digest must be sha256:<64 lowercase hex>")
                if capability_mode == "method":
                    for field in ("pack_id", "pack_version", "pack_digest", "pack_path", "pack_lifecycle_status"):
                        if not str(entry.get(field, "")).strip():
                            validation.add("EXTERNAL_PACK_PIN", lock_path, f"integrations[{number}] missing {field}")
                    if entry.get("pack_digest") != entry.get("capability_digest"):
                        validation.add("EXTERNAL_PACK_DIGEST", lock_path, f"integrations[{number}] pack_digest must equal capability_digest")
                    if entry.get("pack_lifecycle_status") not in {"pilot", "trusted"}:
                        validation.add("EXTERNAL_PACK_STATUS", lock_path, f"integrations[{number}] method pack is not routeable")
                binding = entry.get("binding")
                required_binding = {"binding_id", "project_id", "state_work_item_id", "execution_package_id", "purpose", "write_boundary", "evidence_destination", "fallback", "approval_boundary", "status"}
                if not isinstance(binding, dict):
                    validation.add("EXTERNAL_LOCK_BINDING", lock_path, f"integrations[{number}] missing binding contract")
                else:
                    missing_binding = [field for field in required_binding if not str(binding.get(field, "")).strip() and field != "approval_boundary"]
                    if missing_binding:
                        validation.add("EXTERNAL_LOCK_BINDING", lock_path, f"integrations[{number}] binding missing: {', '.join(sorted(missing_binding))}")
                    binding_id = str(binding.get("binding_id", "")).strip()
                    if binding_id:
                        if binding_id in lock_bindings:
                            validation.add("EXTERNAL_ID_DUPLICATE", lock_path, f"duplicate binding_id {binding_id} in lock")
                        lock_bindings[binding_id] = (external_pin(entry, "ToolID"), binding)
                    if binding.get("project_id") != state.get("project_id"):
                        validation.add("EXTERNAL_BINDING_PROJECT", lock_path, f"integrations[{number}] binding project_id must match project state")
                    if binding.get("state_work_item_id") not in state_items:
                        validation.add("EXTERNAL_BINDING_STATE", lock_path, f"integrations[{number}] binding references unknown state work item")
                    if binding.get("execution_package_id") not in execution_package_ids:
                        validation.add("EXTERNAL_BINDING_PACKAGE", lock_path, f"integrations[{number}] binding references unknown execution package")
                    if binding.get("status") not in {"authorized", "suspended", "retired"}:
                        validation.add("EXTERNAL_BINDING_STATUS", lock_path, f"integrations[{number}] binding status is invalid")
                    for field in ("write_boundary", "evidence_destination"):
                        value = str(binding.get(field, "")).strip()
                        if value:
                            safe, reason = safe_external_path(validation.root, value)
                            if not safe:
                                validation.add("EXTERNAL_PATH", lock_path, f"integrations[{number}] binding.{field}: {reason}")
                fingerprint = str(entry.get("lock_fingerprint", ""))
                fingerprint_source = dict(entry)
                fingerprint_source.pop("lock_fingerprint", None)
                actual_fingerprint = hashlib.sha256(
                    json.dumps(fingerprint_source, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
                ).hexdigest()
                if fingerprint != actual_fingerprint:
                    validation.add("EXTERNAL_LOCK_FINGERPRINT", lock_path, f"integrations[{number}] lock_fingerprint drift")
            scan_external_secrets(entry, lock_path, validation, f"integrations[{number}]")
        scan_external_secrets(lock, lock_path, validation, "lock")

    lock_by_tool = {
        external_pin(entry, "ToolID"): entry
        for entry in lock_entries
        if external_pin(entry, "ToolID")
    }
    for tool_id, row in tool_ids.items():
        entry = lock_by_tool.get(tool_id)
        if entry is None:
            validation.add(
                "EXTERNAL_LOCK_MEMBER",
                lock_path,
                f"register ToolID {tool_id} has no matching lock entry",
            )
            continue
        for field, register_field in EXTERNAL_ENTRY_ALIASES.items():
            expected = (row.get(register_field[0]) or "").strip()
            actual = external_pin(entry, field)
            if expected and actual != expected:
                validation.add(
                    "EXTERNAL_LOCK_MISMATCH",
                    lock_path,
                    f"ToolID {tool_id} {field} disagrees with register",
                )
    register_ids = set(tool_ids)
    for tool_id in lock_by_tool:
        if tool_id not in register_ids:
            validation.add(
                "EXTERNAL_LOCK_EXTRA",
                lock_path,
                f"lock ToolID {tool_id} is absent from register",
            )

    binding_path = paths["bindings"]
    binding_ids: set[str] = set()
    for number, row in enumerate(binding_rows, 2):
        binding_id = (row.get("BindingID") or "").strip()
        tool_id = (row.get("ToolID") or "").strip()
        state_item_id = (row.get("StateWorkItemID") or "").strip()
        package_id = (row.get("ExecutionPackageID") or "").strip()
        decision = (row.get("BindingDecision") or "").strip()
        if not binding_id:
            validation.add("EXTERNAL_FIELD", binding_path, f"row {number} BindingID is required")
        elif binding_id in binding_ids:
            validation.add("EXTERNAL_ID_DUPLICATE", binding_path, f"duplicate BindingID {binding_id}")
        else:
            binding_ids.add(binding_id)
        for field, value in (
            ("ToolID", tool_id),
            ("StateWorkItemID", state_item_id),
            ("ExecutionPackageID", package_id),
            ("WriteBoundary", (row.get("WriteBoundary") or "").strip()),
            ("EvidenceDestination", (row.get("EvidenceDestination") or "").strip()),
            ("BindingDecision", decision),
        ):
            if not value:
                validation.add("EXTERNAL_FIELD", binding_path, f"row {number} {field} is required")
        if tool_id and tool_id not in tool_ids:
            validation.add("EXTERNAL_BINDING_TOOL", binding_path, f"row {number} unknown ToolID {tool_id}")
        if state_item_id and state_item_id not in state_items:
            validation.add("EXTERNAL_BINDING_STATE", binding_path, f"row {number} unknown StateWorkItemID {state_item_id}")
        if package_id and package_id not in execution_package_ids:
            validation.add("EXTERNAL_BINDING_PACKAGE", binding_path, f"row {number} unknown ExecutionPackageID {package_id}")
        if decision not in {"allowed", "pilot"}:
            validation.add("EXTERNAL_BINDING_DECISION", binding_path, f"row {number} BindingDecision must be allowed or pilot")
        if decision == "pilot" and not (row.get("ApprovalBoundary") or "").strip():
            validation.add("EXTERNAL_APPROVAL_BOUNDARY", binding_path, f"row {number} pilot binding requires ApprovalBoundary")
        for field in ("WriteBoundary", "EvidenceDestination"):
            value = (row.get(field) or "").strip()
            if value:
                safe, reason = safe_external_path(validation.root, value)
                if not safe:
                    validation.add("EXTERNAL_PATH", binding_path, f"row {number} {field}: {reason}")
        scan_external_secrets(row, binding_path, validation, f"row {number}")

    for binding_id, (tool_id, binding) in lock_bindings.items():
        matching = [row for row in binding_rows if (row.get("BindingID") or "").strip() == binding_id]
        if len(matching) != 1:
            validation.add("EXTERNAL_LOCK_BINDING_VIEW", binding_path, f"lock binding {binding_id} must have exactly one CSV planning view")
            continue
        row = matching[0]
        comparisons = {
            "ToolID": tool_id,
            "StateWorkItemID": str(binding.get("state_work_item_id", "")),
            "ExecutionPackageID": str(binding.get("execution_package_id", "")),
            "WriteBoundary": str(binding.get("write_boundary", "")),
            "EvidenceDestination": str(binding.get("evidence_destination", "")),
            "ApprovalBoundary": str(binding.get("approval_boundary", "")),
        }
        for field, expected in comparisons.items():
            if (row.get(field) or "").strip() != expected:
                validation.add("EXTERNAL_LOCK_BINDING_MISMATCH", binding_path, f"binding {binding_id} {field} disagrees with lock")

    validation.counts["external_tool_rows"] = len(tool_rows)
    validation.counts["external_binding_rows"] = len(binding_rows)
    validation.counts["external_lock_integrations"] = len(lock_entries)
    validation.details["external_integrations"].update(
        {
            "tool_rows": len(tool_rows),
            "binding_rows": len(binding_rows),
            "lock_integrations": len(lock_entries),
            "empty_selection": not tool_rows and not binding_rows and not lock_entries,
        }
    )


def unique_register(
    validation: Validation, relative: str, id_field: str
) -> dict[str, dict[str, str]]:
    path = validation.root / relative
    indexed: dict[str, dict[str, str]] = {}
    for number, row in enumerate(load_csv(path, validation), 2):
        item_id = (row.get(id_field) or "").strip()
        if not item_id:
            validation.add("REGISTER_ID", path, f"row {number} has no {id_field}")
        elif item_id in indexed:
            validation.add("REGISTER_DUPLICATE", path, item_id)
        else:
            indexed[item_id] = row
    return indexed


def validate_materials(validation: Validation) -> dict[str, dict[str, str]]:
    base = "docs/design-materials/registers"
    assets = unique_register(validation, f"{base}/asset-register.csv", "AssetID")
    ui = unique_register(validation, f"{base}/ui-component-register.csv", "ComponentID")
    audio = unique_register(validation, f"{base}/audio-asset-register.csv", "AudioID")
    boards = unique_register(validation, f"{base}/art-board-plan.csv", "BoardID")
    batches = unique_register(validation, f"{base}/art-batch-status.csv", "BatchID")
    cuts = unique_register(validation, f"{base}/art-cut-specs.csv", "CutSpecID")

    asset_path = validation.root / f"{base}/asset-register.csv"
    for asset_id, row in assets.items():
        for board_id in split_refs(row.get("BoardID")):
            if board_id not in boards:
                validation.add(
                    "ASSET_BOARD_REF", asset_path, f"{asset_id} unknown {board_id}"
                )
        for batch_id in split_refs(row.get("BatchID")):
            if batch_id not in batches:
                validation.add(
                    "ASSET_BATCH_REF", asset_path, f"{asset_id} unknown {batch_id}"
                )

    board_path = validation.root / f"{base}/art-board-plan.csv"
    for board_id, row in boards.items():
        for asset_id in split_refs(row.get("AssetIDs")):
            is_group = ".." in asset_id or asset_id.endswith(("-GLYPHS", "-MOTIFS"))
            if asset_id not in assets and not is_group:
                validation.add(
                    "BOARD_ASSET_REF", board_path, f"{board_id} unknown {asset_id}"
                )
        for batch_id in split_refs(row.get("BatchID")):
            if batch_id not in batches:
                validation.add(
                    "BOARD_BATCH_REF", board_path, f"{board_id} unknown {batch_id}"
                )

    batch_path = validation.root / f"{base}/art-batch-status.csv"
    for batch_id, row in batches.items():
        for board_id in split_refs(row.get("BoardID")):
            if board_id not in boards:
                validation.add(
                    "BATCH_BOARD_REF", batch_path, f"{batch_id} unknown {board_id}"
                )

    cut_path = validation.root / f"{base}/art-cut-specs.csv"
    for cut_id, row in cuts.items():
        for board_id in split_refs(row.get("BoardID")):
            if board_id not in boards:
                validation.add(
                    "CUT_BOARD_REF", cut_path, f"{cut_id} unknown {board_id}"
                )

    cell_path = validation.root / f"{base}/board-cell-map.csv"
    seen_cells: set[tuple[str, str, str]] = set()
    for number, row in enumerate(load_csv(cell_path, validation), 2):
        board_id = (row.get("BoardID") or "").strip()
        asset_id = (row.get("AssetID") or "").strip()
        if board_id and board_id not in boards:
            validation.add("CELL_BOARD_REF", cell_path, f"row {number} {board_id}")
        if asset_id and asset_id not in IGNORED_REFS and asset_id not in assets:
            validation.add("CELL_ASSET_REF", cell_path, f"row {number} {asset_id}")
        key = (
            board_id,
            (row.get("BoardRevision") or "").strip(),
            (row.get("CellIndex") or "").strip(),
        )
        if key in seen_cells:
            validation.add("CELL_DUPLICATE", cell_path, f"row {number} {key}")
        seen_cells.add(key)

    validation.counts["art_assets"] = len(assets)
    validation.counts["ui_components"] = len(ui)
    validation.counts["audio_assets"] = len(audio)
    validation.counts["art_boards"] = len(boards)
    validation.counts["art_batches"] = len(batches)
    return assets


def load_3d_csv(validation: Validation, name: str) -> list[dict[str, str]]:
    path = validation.root / THREE_D_ROOT / "registers" / name
    rows = load_csv(path, validation)
    if path.is_file():
        try:
            with path.open(encoding="utf-8-sig", newline="") as handle:
                header = next(csv.reader(handle), None)
        except (OSError, UnicodeError, csv.Error) as error:
            validation.add("THREE_D_CSV_READ", path, str(error))
        else:
            if header != THREE_D_HEADERS[name]:
                validation.add("THREE_D_CSV_HEADER", path, f"header must exactly match {THREE_D_HEADERS[name]}")
    return rows


def validate_3d_production(
    validation: Validation,
    state: dict,
    assets: dict[str, dict[str, str]],
) -> None:
    root = validation.root / THREE_D_ROOT
    present = [relative for relative in THREE_D_PATHS if (validation.root / relative).exists()]
    if not present:
        validation.details["three_d_production"] = {"enabled": False}
        return
    validation.details["three_d_production"] = {"enabled": True, "contracts_present": len(present)}
    for relative in THREE_D_PATHS:
        if not (validation.root / relative).exists():
            validation.add("THREE_D_MISSING", validation.root / relative, "3D-production overlay is partial; every declared contract is required")

    profile_path = root / "3d-production-profile.json"
    try:
        profile = json.loads(profile_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        validation.add("THREE_D_PROFILE_READ", profile_path, str(error))
        profile = {}
    expected_profile_keys = {"schema_version", "profile", "project_id", "status", "asset_authority", "contract", "export_import_recipe", "required_registers", "validation_command", "limitations"}
    if not isinstance(profile, dict):
        validation.add("THREE_D_PROFILE_ROOT", profile_path, "profile must be an object")
        profile = {}
    else:
        missing = expected_profile_keys - set(profile)
        extra = set(profile) - expected_profile_keys
        if missing or extra:
            validation.add("THREE_D_PROFILE_FIELDS", profile_path, f"missing={sorted(missing)} extra={sorted(extra)}")
    if profile.get("schema_version") != 1 or profile.get("profile") != "3d-production":
        validation.add("THREE_D_PROFILE_SCHEMA", profile_path, "schema_version=1 and profile=3d-production are required")
    if profile.get("project_id") != state.get("project_id"):
        validation.add("THREE_D_PROFILE_PROJECT", profile_path, "project_id must match project state")
    if profile.get("status") not in {"Candidate", "Accepted", "Superseded"}:
        validation.add("THREE_D_PROFILE_STATUS", profile_path, "status must be Candidate, Accepted, or Superseded")
    if profile.get("asset_authority") != "docs/design-materials/registers/asset-register.csv":
        validation.add("THREE_D_PROFILE_AUTHORITY", profile_path, "asset_authority must reference the atomic project asset register")
    expected_registers = {relative for relative in THREE_D_PATHS if "/registers/" in relative}
    actual_registers = profile.get("required_registers")
    if not isinstance(actual_registers, list) or set(actual_registers) != expected_registers:
        validation.add("THREE_D_PROFILE_REGISTERS", profile_path, "required_registers must exactly name the six 3D registers")
    if not isinstance(profile.get("limitations"), list) or not profile.get("limitations"):
        validation.add("THREE_D_PROFILE_LIMITATIONS", profile_path, "limitations must be a non-empty array")

    graph_rows = load_3d_csv(validation, "source-derived-asset-graph.csv")
    graph_path = root / "registers/source-derived-asset-graph.csv"
    nodes: dict[str, dict[str, str]] = {}
    edges: dict[str, set[str]] = defaultdict(set)
    allowed_node_types = {"reference", "authored-source", "editable-derivative", "derived-export", "engine-import", "runtime-consumer"}
    for number, row in enumerate(graph_rows, 2):
        node_id = (row.get("NodeID") or "").strip()
        asset_id = (row.get("AssetID") or "").strip()
        node_type = (row.get("NodeType") or "").strip()
        if not node_id:
            validation.add("THREE_D_NODE_ID", graph_path, f"row {number} NodeID is required")
        elif node_id in nodes:
            validation.add("THREE_D_NODE_DUPLICATE", graph_path, f"duplicate NodeID {node_id}")
        else:
            nodes[node_id] = row
        if not asset_id or asset_id not in assets:
            validation.add("THREE_D_ASSET_REF", graph_path, f"row {number} unknown or missing AssetID {asset_id!r}")
        if node_type not in allowed_node_types:
            validation.add("THREE_D_NODE_TYPE", graph_path, f"row {number} invalid NodeType {node_type!r}")
        status = (row.get("Status") or "").strip()
        if status and status not in THREE_D_STATUSES:
            validation.add("THREE_D_STATUS", graph_path, f"row {number} invalid Status {status!r}")
        digest = (row.get("ContentDigest") or "").strip()
        if digest and digest not in IGNORED_REFS and not re.fullmatch(r"sha256:[a-f0-9]{64}", digest):
            validation.add("THREE_D_DIGEST", graph_path, f"row {number} ContentDigest must be sha256:<64 lowercase hex>")
        source_path = (row.get("SourcePath") or "").strip()
        if source_path and not source_path.startswith(("https://", "http://")):
            safe, reason = safe_external_path(validation.root, source_path)
            if not safe:
                validation.add("THREE_D_SOURCE_PATH", graph_path, f"row {number}: {reason}")
        for parent in split_refs(row.get("ParentNodeIDs")):
            edges[node_id].add(parent)
    for child, parents in edges.items():
        for parent in parents:
            if parent not in nodes:
                validation.add("THREE_D_PARENT_REF", graph_path, f"{child} references unknown parent {parent}")
    visiting: set[str] = set()
    visited: set[str] = set()
    def visit(node: str) -> None:
        if node in visited:
            return
        if node in visiting:
            validation.add("THREE_D_GRAPH_CYCLE", graph_path, f"source-derived graph cycle includes {node}")
            return
        visiting.add(node)
        for parent in edges.get(node, set()):
            if parent in nodes:
                visit(parent)
        visiting.discard(node)
        visited.add(node)
    for node in nodes:
        visit(node)

    register_specs = {
        "mesh-register.csv": "MeshID",
        "material-texture-register.csv": "MaterialTextureID",
        "rig-animation-register.csv": "RigAnimationID",
        "lod-collision-register.csv": "LodCollisionID",
    }
    for name, id_field in register_specs.items():
        path = root / "registers" / name
        seen: set[str] = set()
        for number, row in enumerate(load_3d_csv(validation, name), 2):
            record_id = (row.get(id_field) or "").strip()
            asset_id = (row.get("AssetID") or "").strip()
            source_node = (row.get("SourceNodeID") or "").strip()
            if not record_id or record_id in seen:
                validation.add("THREE_D_RECORD_ID", path, f"row {number} {id_field} is missing or duplicate")
            seen.add(record_id)
            if not asset_id or asset_id not in assets:
                validation.add("THREE_D_ASSET_REF", path, f"row {number} unknown or missing AssetID {asset_id!r}")
            if not source_node or source_node not in nodes:
                validation.add("THREE_D_SOURCE_REF", path, f"row {number} unknown or missing SourceNodeID {source_node!r}")
            status = (row.get("Status") or "").strip()
            if status and status not in THREE_D_STATUSES:
                validation.add("THREE_D_STATUS", path, f"row {number} invalid Status {status!r}")

    acceptance_path = root / "registers/3d-acceptance-matrix.csv"
    acceptance_ids: set[str] = set()
    for number, row in enumerate(load_3d_csv(validation, "3d-acceptance-matrix.csv"), 2):
        acceptance_id = (row.get("AcceptanceID") or "").strip()
        asset_id = (row.get("AssetID") or "").strip()
        status = (row.get("Status") or "").strip()
        if not acceptance_id or acceptance_id in acceptance_ids:
            validation.add("THREE_D_ACCEPTANCE_ID", acceptance_path, f"row {number} AcceptanceID is missing or duplicate")
        acceptance_ids.add(acceptance_id)
        if not asset_id or asset_id not in assets:
            validation.add("THREE_D_ASSET_REF", acceptance_path, f"row {number} unknown or missing AssetID {asset_id!r}")
        if status and status not in THREE_D_STATUSES:
            validation.add("THREE_D_STATUS", acceptance_path, f"row {number} invalid Status {status!r}")
        if status == "Waived" and not (row.get("WaiverDecisionRef") or "").strip():
            validation.add("THREE_D_WAIVER", acceptance_path, f"row {number} Waived requires WaiverDecisionRef")
    validation.counts["three_d_graph_nodes"] = len(nodes)
    validation.counts["three_d_acceptance_rows"] = len(acceptance_ids)


def validate_hygiene(validation: Validation) -> None:
    for path in validation.root.rglob("*"):
        if ".git" in path.parts:
            continue
        if path.name in ARTIFACT_NAMES or (
            path.is_file() and path.suffix.lower() in ARTIFACT_SUFFIXES
        ):
            validation.add("GENERATED_ARTIFACT", path, "generated/local artifact found")
        if (
            not path.is_file()
            or path.suffix.lower() in SKIP_SECRET_EXTENSIONS
            or path.stat().st_size > 2_000_000
        ):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeError):
            continue
        for number, line in enumerate(text.splitlines(), 1):
            for pattern_name, pattern in SECRET_PATTERNS.items():
                if pattern.search(line):
                    validation.add(
                        "SECRET_PATTERN",
                        path,
                        f"line {number} matched {pattern_name}; value not printed",
                    )


def run_git(root: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "-C", str(root), *args],
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=False,
    )


def validate_git(
    validation: Validation, require_clean: bool, require_remote: bool
) -> None:
    inside = run_git(validation.root, "rev-parse", "--is-inside-work-tree")
    is_repository = inside.returncode == 0 and inside.stdout.strip() == "true"
    validation.details["git_repository"] = is_repository
    if not is_repository:
        if require_clean or require_remote:
            validation.add("GIT_MISSING", validation.root, "Git repository is required")
        return
    branch = run_git(validation.root, "branch", "--show-current").stdout.strip()
    status = run_git(
        validation.root, "status", "--porcelain=v1", "--untracked-files=all"
    )
    status_lines = [line for line in status.stdout.splitlines() if line]
    remote = run_git(validation.root, "remote", "get-url", "origin")
    validation.details["git_branch"] = branch
    validation.details["git_dirty_entries"] = len(status_lines)
    validation.details["git_origin"] = (
        remote.stdout.strip() if remote.returncode == 0 else None
    )
    if require_clean and status_lines:
        validation.add(
            "GIT_DIRTY",
            validation.root,
            f"worktree has {len(status_lines)} changed/untracked entries",
        )
    if require_remote and remote.returncode != 0:
        validation.add("GIT_REMOTE", validation.root, "origin remote is required")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path.cwd())
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--require-git-clean", action="store_true")
    parser.add_argument("--require-remote", action="store_true")
    args = parser.parse_args()

    root = args.root.expanduser().resolve()
    validation = Validation(root)
    for relative in REQUIRED_PRODUCTION_PATHS:
        path = root / relative
        if not path.exists():
            validation.add("REQUIRED_PATH", path, "production-system path is missing")
    validate_documents(validation)
    validate_all_csv(validation)
    state_items, state = validate_state(validation)
    validate_production_compilers(validation, state)
    execution_package_ids = validate_execution(validation, state_items)
    validate_external_integrations(validation, state, state_items, execution_package_ids)
    assets = validate_materials(validation)
    validate_3d_production(validation, state, assets)
    validate_hygiene(validation)
    validate_git(validation, args.require_git_clean, args.require_remote)

    limitations = [
        "Structural validation does not prove gameplay, balance, art quality, licensing, build, performance, accessibility, localization, or device acceptance.",
        "Secret-pattern scanning is a lightweight guard and does not replace host secret scanning or a rights/privacy review.",
        "Compiler checks prove identities, coverage and project linkage only; Candidate intent, art rules and slice scope still require the owning plan/gate decision and project evidence.",
    ]
    if validation.details.get("external_integrations", {}).get("enabled"):
        limitations.append(
            "External overlay checks cover registry/lock/binding structure, references, pins, path safety, and lightweight secret patterns; they do not prove licensing, adapter/runtime success, repository safety, tool quality, or product-stage acceptance. Tool output remains Candidate evidence."
        )
    if validation.details.get("three_d_production", {}).get("enabled"):
        limitations.append(
            "3D overlay checks cover profile identity, required artifacts, CSV shape, AssetID/source-graph references, digests, cycles, statuses, and waiver references; they do not prove rights, visual quality, deformation, collision, DCC/export/import behavior, performance, representative builds, or project acceptance."
        )
    report = {
        "schema_version": 1,
        "root": str(root),
        "pass": not validation.issues,
        "counts": dict(sorted(validation.counts.items())),
        "details": validation.details,
        "issues": validation.issues,
        "limitations": limitations,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"validation: {'PASS' if report['pass'] else 'FAIL'}")
        print(
            "counts: "
            + ", ".join(
                f"{name}={value}" for name, value in sorted(validation.counts.items())
            )
        )
        print(
            "state: "
            f"stage={validation.details.get('current_stage')}, "
            f"gate={validation.details.get('gate_status')}, "
            f"ready={validation.details.get('ready_work_items')}"
        )
        print(
            "git: "
            f"repository={validation.details.get('git_repository')}, "
            f"branch={validation.details.get('git_branch')}, "
            f"dirty={validation.details.get('git_dirty_entries')}, "
            f"origin={validation.details.get('git_origin')}"
        )
        for issue in validation.issues:
            print(f"- [{issue['code']}] {issue['path']}: {issue['detail']}")
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
