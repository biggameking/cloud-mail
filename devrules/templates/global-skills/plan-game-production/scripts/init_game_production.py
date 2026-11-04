#!/usr/bin/env python3
"""Initialize the minimum planning authority for a new game project.

Dry-run by default. This script is intentionally not an adoption/migration tool.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
TEMPLATES = SKILL_DIR / "assets" / "templates"
TOOLS = SKILL_DIR / "assets" / "tools"
CATALOGS = SKILL_DIR / "assets" / "catalogs"
CORE_FILE_MAP = {
    "project-brief.md": "docs/game/00_governance/project-brief.md",
    "assumptions-and-questions.md": "docs/game/00_governance/assumptions-and-questions.md",
    "canonical-docs.md": "docs/game/00_governance/canonical-docs.md",
    "discipline-coverage.md": "docs/game/00_governance/discipline-coverage.md",
    "stage-gates.md": "docs/game/00_governance/stage-gates.md",
    "decision-log.md": "docs/game/00_governance/decision-log.md",
    "risk-register.md": "docs/game/00_governance/risk-register.md",
    "core-design.md": "docs/game/01_design/core-design.md",
    "roadmap.md": "docs/game/02_production/roadmap.md",
}
COMPLETE_OUTLINES = [
    ("docs/game/01_design/combat-interaction.md", "Combat and Interaction", "Combat / interaction design", "Define actors, roles, resolution, timing, feedback, encounters, and failure/recovery when applicable."),
    ("docs/game/01_design/balance-data.md", "Balance and Authored Data", "Balance design", "Define the authored source, schema, formulas, seed-value policy, simulations, and tuning evidence."),
    ("docs/game/01_design/levels-content.md", "Levels and Content", "Level / content design", "Define space, progression, encounters, teaching, reusable templates, and content budgets."),
    ("docs/game/01_design/uiux-accessibility.md", "UI/UX and Accessibility", "UI/UX", "Define information architecture, flows, input, states, feedback, recovery, and accessibility."),
    ("docs/game/03_content/art-animation-vfx.md", "Art, Animation, and VFX", "Art direction", "Define direction, readability, budgets, taxonomy, manifests, production, provenance, import, and QA."),
    ("docs/game/03_content/audio.md", "Audio", "Audio design", "Define feedback roles, music and system states, mix, loudness, manifests, provenance, integration, and QA."),
    ("docs/game/03_content/narrative-localization.md", "Narrative and Localization", "Narrative / localization", "Define applicability, structure, content model, tools, performance, localization, and accessibility impact."),
    ("docs/game/04_technical/technical-architecture.md", "Technical Architecture", "Engineering", "Define engine boundaries, data, state, saves, performance, tooling, builds, and release constraints."),
    ("docs/game/05_qa/qa-playtest.md", "QA and Playtest", "QA", "Define risk coverage, cases, severity, evidence identity, playtests, regressions, and gate blocking."),
    ("docs/game/06_release/release-readiness.md", "Release Readiness", "Release owner", "Define packaging, channel/store, legal, privacy, accessibility, localization, backup, rollback, and support."),
]
COMPLETE_SUPPORT_FILES = {
    "balance-table-schema.md": "docs/game/01_design/data/balance-table-schema.md",
}
LEGACY_ART_SUPPORT_FILES = {
    "art-asset-masterplan.md": "docs/game/03_content/art-asset-masterplan.md",
    "asset-register.csv": "docs/game/03_content/data/asset-register.csv",
    "art-board-plan.csv": "docs/game/03_content/data/art-board-plan.csv",
    "art-batch-status.csv": "docs/game/03_content/data/art-batch-status.csv",
    "art-generation-log.md": "docs/game/03_content/art-generation-log.md",
}
PRODUCTION_ART_SUPPORT_FILES = {
    "art-asset-masterplan.md": "docs/design-materials/art-asset-masterplan.md",
    "asset-register.csv": "docs/design-materials/registers/asset-register.csv",
    "art-board-plan.csv": "docs/design-materials/registers/art-board-plan.csv",
    "art-batch-status.csv": "docs/design-materials/registers/art-batch-status.csv",
    "art-generation-log.md": "docs/design-materials/art-generation-log.md",
}
PRODUCTION_FILE_MAP = {
    "game-intent.json": "docs/game/00_governance/game-intent.json",
    "art-direction.json": "docs/game/03_content/art-direction.json",
    "vertical-slice-contract.md": "docs/execution-plan/vertical-slice-contract.md",
    "execution-plan-index.md": "docs/execution-plan/README.md",
    "master-execution-plan.md": "docs/execution-plan/master-execution-plan.md",
    "work-package-contract.md": "docs/execution-plan/work-package-contract.md",
    "work-packages.csv": "docs/execution-plan/work-packages.csv",
    "dependency-matrix.csv": "docs/execution-plan/dependency-matrix.csv",
    "traceability.csv": "docs/execution-plan/traceability.csv",
    "acceptance-and-evidence.md": "docs/execution-plan/acceptance-and-evidence.md",
    "automation-development-sop.md": "docs/execution-plan/automation-development-sop.md",
    "environment-prerequisites.md": "docs/execution-plan/environment-prerequisites.md",
    "design-materials-index.md": "docs/design-materials/README.md",
    "atlas-and-cutting-contract.md": "docs/design-materials/atlas-and-cutting-contract.md",
    "engine-asset-integration.md": "docs/design-materials/engine-asset-integration.md",
    "ui-component-register.csv": "docs/design-materials/registers/ui-component-register.csv",
    "audio-asset-register.csv": "docs/design-materials/registers/audio-asset-register.csv",
    "art-cut-specs.csv": "docs/design-materials/registers/art-cut-specs.csv",
    "board-cell-map.csv": "docs/design-materials/registers/board-cell-map.csv",
    "provenance-license-register.csv": "docs/design-materials/registers/provenance-license-register.csv",
    "engine-import-presets.csv": "docs/design-materials/registers/engine-import-presets.csv",
    "asset-import-acceptance.csv": "docs/design-materials/registers/asset-import-acceptance.csv",
    "handoff-index.md": "docs/handoff/README.md",
    "other-device-start-prompt.md": "docs/handoff/other-device-start-prompt.md",
    "repository-README.md": "README.md",
    "repository-AGENTS.md": "AGENTS.md",
    "gitignore.template": ".gitignore",
    "gitattributes.template": ".gitattributes",
}
PRODUCTION_SCHEMA_MAP = {
    "game-intent.schema.json": "schemas/game-production/game-intent.schema.json",
    "art-direction.schema.json": "schemas/game-production/art-direction.schema.json",
}
PRODUCTION_TOOL_MAP = {
    "validate_game_production_workspace.py": "tools/validate_game_production_workspace.py",
}
THREE_D_FILE_MAP = {
    "3d-production-profile.json": "docs/design-materials/3d/3d-production-profile.json",
    "3d-production-index.md": "docs/design-materials/3d/README.md",
    "3d-asset-contract.md": "docs/design-materials/3d/3d-asset-contract.md",
    "3d-export-import-recipe.md": "docs/design-materials/3d/export-import-recipe.md",
    "3d-source-derived-asset-graph.csv": "docs/design-materials/3d/registers/source-derived-asset-graph.csv",
    "3d-mesh-register.csv": "docs/design-materials/3d/registers/mesh-register.csv",
    "3d-material-texture-register.csv": "docs/design-materials/3d/registers/material-texture-register.csv",
    "3d-rig-animation-register.csv": "docs/design-materials/3d/registers/rig-animation-register.csv",
    "3d-lod-collision-register.csv": "docs/design-materials/3d/registers/lod-collision-register.csv",
    "3d-acceptance-matrix.csv": "docs/design-materials/3d/registers/3d-acceptance-matrix.csv",
}
INDUSTRIAL_FILE_MAP = {
    "industrial-package.json": "industrial-package.json",
    "industrial-package-index.md": "docs/industrial-package/README.md",
    "terminology-and-id-conventions.md": "docs/game/00_governance/terminology-and-id-conventions.md",
    "change-control.md": "docs/game/00_governance/change-control.md",
    "market-operations.md": "docs/game/07_market-operations/market-operations.md",
    "product-goals.csv": "data/authoring/product-goals.csv",
    "requirements.csv": "data/authoring/requirements.csv",
    "parameters.csv": "data/authoring/parameters.csv",
    "content-register.csv": "data/authoring/content-register.csv",
    "qa-cases.csv": "data/authoring/qa-cases.csv",
    "telemetry-events.csv": "data/authoring/telemetry-events.csv",
    "simulation-scenarios.csv": "data/authoring/simulation-scenarios.csv",
    "dataset-registry.csv": "data/dataset-registry.csv",
    "source-register.csv": "data/source-register.csv",
    "gate-decisions.csv": "data/authoring/gate-decisions.csv",
    "industrial-deliverables-readme.md": "deliverables/README.md",
    "deliverable-register.csv": "deliverables/deliverable-register.csv",
    "industrial-validation-readme.md": "validation/README.md",
}
INDUSTRIAL_TOOL_MAP = {
    "validate_industrial_package.py": "tools/validate_industrial_package.py",
    "build_industrial_package.py": "tools/build_industrial_package.py",
}
LARGE_SCALE_FILE_MAP = {
    "large-scale-discipline-model.md": "docs/game/00_governance/large-scale-discipline-model.md",
    "feature-system-catalog.csv": "data/authoring/feature-system-catalog.csv",
    "parameter-families.csv": "data/authoring/parameter-families.csv",
    "parameter-impact-matrix.csv": "data/authoring/parameter-impact-matrix.csv",
    "experience-curves.csv": "data/authoring/experience-curves.csv",
    "economy-flows.csv": "data/authoring/economy-flows.csv",
    "reward-drops.csv": "data/authoring/reward-drops.csv",
    "monetization-conditions.csv": "data/authoring/monetization-conditions.csv",
    "tuning-experiments.csv": "data/authoring/tuning-experiments.csv",
    "numeric-version-manifest.csv": "data/authoring/numeric-version-manifest.csv",
}
LARGE_SCALE_OVERRIDE_TEMPLATE_BY_TARGET = {
    "docs/game/01_design/balance-data.md": "large-scale-balance-data.md",
    "docs/game/01_design/data/balance-table-schema.md": "large-scale-balance-table-schema.md",
    "data/authoring/parameters.csv": "large-scale-parameters.csv",
    "data/authoring/simulation-scenarios.csv": "large-scale-simulation-scenarios.csv",
    "data/authoring/telemetry-events.csv": "large-scale-telemetry-events.csv",
    "data/dataset-registry.csv": "large-scale-dataset-registry.csv",
    "data/authoring/qa-cases.csv": "large-scale-qa-cases.csv",
}
LARGE_SCALE_TOOL_MAP = {
    "materialize_game_discipline.py": "tools/materialize_game_discipline.py",
}
LARGE_SCALE_TEMPLATE_MAP = {
    "large-scale-discipline-spec.md": "tools/templates/large-scale-discipline-spec.md",
}
EXTERNAL_FILE_MAP = {
    "external-integrations.md": "docs/execution-plan/external-integrations.md",
    "external-tools-register.csv": "data/external-tools-register.csv",
    "external-capability-bindings.csv": "docs/execution-plan/external-capability-bindings.csv",
}
EXTERNAL_LOCK_RELATIVE = "data/integrations.lock.json"
EXTERNAL_TOOLS_HEADERS = [
    "ToolID", "CapabilityID", "IntegrationID", "RepositoryURL", "ReviewedCommit",
    "AdapterID", "Decision", "LicenseStatus", "EnvironmentRef", "LockRef", "Notes",
]
EXTERNAL_BINDINGS_HEADERS = [
    "BindingID", "ToolID", "StateWorkItemID", "ExecutionPackageID", "WriteBoundary",
    "EvidenceDestination", "ApprovalBoundary", "BindingDecision", "Notes",
]
DECOMPOSITION_HEADERS = [
    "DisciplineID", "FamilyID", "Capability", "Purpose", "AuthorityBoundary",
    "Applicability", "ApplicabilityRationale", "ParentAuthority", "CanonicalPath",
    "ProposedSpecPath", "MaterializationStatus", "OwnerHat", "ReviewerHats",
    "DataDomains", "UpstreamRefs", "DownstreamRefs", "NumericalRelationship",
    "NumericalRationale", "ParameterFamilyRefs", "ExperienceCurveRefs", "Status",
    "Depth", "RequirementRefs", "TestRefs", "EvidenceRefs", "UpdatedAt", "Notes",
]


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def render(content: str, replacements: dict[str, str]) -> str:
    for placeholder, value in replacements.items():
        content = content.replace("{{" + placeholder + "}}", value)
    return content


def render_candidate_template(content: str, replacements: dict[str, str]) -> str:
    rendered = render(content, replacements)
    return re.sub(
        r"\{\{([A-Z0-9_]+)\}\}",
        lambda match: (
            "TBD — " + match.group(1).lower().replace("_", " ")
            + " requires project evidence before content acceptance"
        ),
        rendered,
    )


def csv_text(headers: list[str], rows: list[dict[str, object]]) -> str:
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=headers, lineterminator="\n")
    writer.writeheader()
    writer.writerows({key: row.get(key, "") for key in headers} for row in rows)
    return stream.getvalue()


def load_large_scale_catalog(issues: list[str]) -> dict[str, object]:
    path = CATALOGS / "large-scale-disciplines.json"
    try:
        catalog = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        issues.append(f"cannot load large-scale discipline catalog: {error}")
        return {}
    if not isinstance(catalog, dict):
        issues.append("large-scale discipline catalog must contain an object")
        return {}
    families = catalog.get("families")
    disciplines = [
        discipline
        for family in families or [] if isinstance(family, dict)
        for discipline in family.get("disciplines", []) if isinstance(discipline, dict)
    ]
    if not isinstance(families, list) or len(families) != 8:
        issues.append("large-scale discipline catalog must define exactly 8 families")
    if not isinstance(disciplines, list) or len(disciplines) != 39:
        issues.append("large-scale discipline catalog must define exactly 39 disciplines")
        return catalog
    family_ids = {
        str(item.get("family_id", "")) for item in families or [] if isinstance(item, dict)
    }
    discipline_ids = [
        str(item.get("discipline_id", "")) for item in disciplines if isinstance(item, dict)
    ]
    if len(set(discipline_ids)) != 39 or any(not value for value in discipline_ids):
        issues.append("large-scale discipline IDs must be unique and non-empty")
    for item in disciplines:
        if not isinstance(item, dict):
            issues.append("large-scale discipline entries must be objects")
            continue
        if str(item.get("family_id", "")) not in family_ids:
            issues.append(f"{item.get('discipline_id')}: unknown family_id")
        if item.get("default_applicability") not in {"Required", "Review", "Deferred", "Not applicable"}:
            issues.append(f"{item.get('discipline_id')}: invalid default_applicability")
        if item.get("numerical_relationship") not in {"Direct", "Indirect", "None"}:
            issues.append(f"{item.get('discipline_id')}: invalid numerical_relationship")
    catalog["disciplines"] = disciplines
    return catalog


def large_scale_decomposition_rows(catalog: dict[str, object], generated_at: str) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for item in catalog.get("disciplines", []):
        if not isinstance(item, dict):
            continue
        parent = str(item.get("parent_authority", ""))
        applicability = str(item.get("default_applicability", "Review"))
        rows.append(
            {
                "DisciplineID": item.get("discipline_id", ""),
                "FamilyID": item.get("family_id", ""),
                "Capability": item.get("title", ""),
                "Purpose": item.get("purpose", ""),
                "AuthorityBoundary": item.get("authority_boundary", ""),
                "Applicability": applicability,
                "ApplicabilityRationale": "Resolve from verified project scope before the content gate.",
                "ParentAuthority": parent,
                "CanonicalPath": parent,
                "ProposedSpecPath": item.get("proposed_spec_path", ""),
                "MaterializationStatus": "Inline",
                "OwnerHat": item.get("owner_hat", ""),
                "ReviewerHats": ";".join(str(value) for value in item.get("reviewer_hats", [])),
                "DataDomains": ";".join(str(value) for value in item.get("data_domains", [])),
                "UpstreamRefs": "",
                "DownstreamRefs": "",
                "NumericalRelationship": item.get("numerical_relationship", ""),
                "NumericalRationale": "Resolve the concrete parameter or observation boundary during applicability review.",
                "ParameterFamilyRefs": "",
                "ExperienceCurveRefs": "",
                "Status": "Candidate",
                "Depth": "Outline",
                "RequirementRefs": "",
                "TestRefs": "",
                "EvidenceRefs": "",
                "UpdatedAt": generated_at,
                "Notes": "A capability hat, not a mandatory staffing position.",
            }
        )
    return rows


def large_scale_family_index(
    project_id: str, family: dict[str, object], rows: list[dict[str, object]]
) -> str:
    family_id = str(family.get("family_id", ""))
    lines = [
        f"# {family.get('title', family_id)} capability index",
        "",
        "Status: Derived  ",
        f"Project ID: `{project_id}`  ",
        "Authority: `data/authoring/discipline-decomposition.csv`",
        "",
        "This is a generated navigation view. Edit applicability, ownership, authority, and evidence in the decomposition register.",
        "",
        "| Discipline ID | Capability | Applicability | Owner hat | Canonical authority | Materialization | Numerical relationship |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for row in rows:
        if row.get("FamilyID") != family_id:
            continue
        lines.append(
            f"| {row['DisciplineID']} | {row['Capability']} | {row['Applicability']} | "
            f"{row['OwnerHat']} | `{row['CanonicalPath']}` | {row['MaterializationStatus']} | "
            f"{row['NumericalRelationship']} |"
        )
    lines.append("")
    return "\n".join(lines)


def atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="\n", dir=path.parent, delete=False) as handle:
        handle.write(content)
        temp_path = Path(handle.name)
    os.replace(temp_path, path)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="New project root")
    parser.add_argument("--name", required=True, help="Project display name")
    parser.add_argument("--project-id", help="Stable lowercase project ID")
    parser.add_argument("--complete-package", action="store_true", help="Also create Outline authorities for every discipline")
    parser.add_argument(
        "--production-system",
        action="store_true",
        help="Also create execution orchestration, asset engineering, portable validation, repository policy, and cross-device handoff",
    )
    parser.add_argument(
        "--industrial-package",
        action="store_true",
        help="Create the optional industrial documentation, authoring-data, validation, and reproducible-delivery layer; implies --complete-package and --production-system",
    )
    parser.add_argument(
        "--large-scale-disciplines",
        action="store_true",
        help="Add the optional 8-family, 39-capability decomposition and horizontal numerical-governance layer; implies --industrial-package",
    )
    parser.add_argument(
        "--external-integrations",
        action="store_true",
        help="Add the optional companion external-tool discovery, lock, and binding contracts; implies --production-system",
    )
    parser.add_argument(
        "--3d-production",
        dest="three_d_production",
        action="store_true",
        help="Add the conditional source-to-runtime 3D asset production contracts; implies --production-system",
    )
    parser.add_argument("--apply", action="store_true", help="Write files; default is dry-run")
    parser.add_argument("--json", action="store_true", help="Print machine-readable report")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.three_d_production:
        args.production_system = True
    if args.external_integrations:
        args.production_system = True
    if args.large_scale_disciplines:
        args.industrial_package = True
    if args.industrial_package:
        args.complete_package = True
        args.production_system = True
    root = args.root.expanduser().resolve()
    project_id = args.project_id or re.sub(r"[^a-z0-9]+", "-", args.name.lower()).strip("-")
    issues: list[str] = []
    large_scale_catalog = load_large_scale_catalog(issues) if args.large_scale_disciplines else {}
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", project_id or ""):
        issues.append("project_id must match ^[a-z0-9][a-z0-9-]*$")
    external_template_suffix = "" if args.external_integrations else "\n"
    replacements = {
        "PROJECT_NAME": args.name,
        "PROJECT_ID": project_id,
        "PROJECT_PREFIX": project_id.upper(),
        "GENERATED_DATE": datetime.now(timezone.utc).date().isoformat(),
        "CATALOG_PATH": "large-scale-production.json",
        "MODEL_STATUS": "Candidate",
        "MODEL_VERSION": "1.0",
        "NUMERICAL_REGISTRY_ROOT": "data/authoring",
        # Optional external-integrations routing is appended only when the
        # explicit flag is present. The suffix preserves byte-for-byte output
        # for every existing profile when the flag is absent.
        "EXTERNAL_INTEGRATIONS_ENVIRONMENT": external_template_suffix,
        "EXTERNAL_INTEGRATIONS_EXECUTION_INDEX": external_template_suffix,
        "EXTERNAL_INTEGRATIONS_SOP": external_template_suffix,
        "EXTERNAL_INTEGRATIONS_HANDOFF": external_template_suffix,
        "EXTERNAL_INTEGRATIONS_CANONICAL": "",
    }
    planned: list[dict[str, str]] = []
    payloads: dict[Path, str] = {}
    for source_name, relative_target in CORE_FILE_MAP.items():
        selected_source = (
            "industrial-product-prd.md"
            if args.industrial_package and source_name == "project-brief.md"
            else source_name
        )
        source = TEMPLATES / selected_source
        target = root / relative_target
        if not source.is_file():
            issues.append(f"missing skill template: {source}")
            continue
        payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
        planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

    if args.complete_package:
        outline_template = TEMPLATES / (
            "industrial-discipline-spec.md" if args.industrial_package else "discipline-outline.md"
        )
        if not outline_template.is_file():
            issues.append(f"missing skill template: {outline_template}")
        else:
            outline_text = render(outline_template.read_text(encoding="utf-8"), replacements)
            for relative_target, title, owner, purpose in COMPLETE_OUTLINES:
                target = root / relative_target
                payloads[target] = (
                    outline_text.replace("{{TITLE}}", title)
                    .replace("{{OWNER}}", f"Unassigned person — {owner} hat")
                    .replace("{{PURPOSE}}", purpose)
                )
                planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        for source_name, relative_target in COMPLETE_SUPPORT_FILES.items():
            source = TEMPLATES / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill template: {source}")
                continue
            payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        if not args.production_system:
            for source_name, relative_target in LEGACY_ART_SUPPORT_FILES.items():
                source = TEMPLATES / source_name
                target = root / relative_target
                if not source.is_file():
                    issues.append(f"missing skill template: {source}")
                    continue
                payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
                planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        balance_outline = root / "docs/game/01_design/balance-data.md"
        if balance_outline in payloads:
            payloads[balance_outline] += (
                "\n## Bundled planning artifact\n\n"
                "- [Balance table schema](data/balance-table-schema.md)\n"
            )
        art_outline = root / "docs/game/03_content/art-animation-vfx.md"
        if art_outline in payloads:
            if args.production_system:
                payloads[art_outline] += (
                    "\n## Bundled planning artifacts\n\n"
                    "- [Asset-engineering index](../../design-materials/README.md)\n"
                    "- [Art asset master plan](../../design-materials/art-asset-masterplan.md)\n"
                    "- `../../design-materials/registers/asset-register.csv`\n"
                    "- `../../design-materials/registers/art-board-plan.csv`\n"
                    "- `../../design-materials/registers/art-batch-status.csv`\n"
                    "- [Art generation and review log](../../design-materials/art-generation-log.md)\n"
                )
            else:
                payloads[art_outline] += (
                    "\n## Bundled planning artifacts\n\n"
                    "- [Art asset master plan](art-asset-masterplan.md)\n"
                    "- `data/asset-register.csv`\n"
                    "- `data/art-board-plan.csv`\n"
                    "- `data/art-batch-status.csv`\n"
                    "- [Art generation and review log](art-generation-log.md)\n"
                )

        canonical_path = root / "docs/game/00_governance/canonical-docs.md"
        coverage_path = root / "docs/game/00_governance/discipline-coverage.md"
        canonical_sources = {
            "Combat / interaction": "`../01_design/combat-interaction.md`",
            "Balance and authored data": "`../01_design/balance-data.md`",
            "Levels and content": "`../01_design/levels-content.md`",
            "UI/UX and accessibility": "`../01_design/uiux-accessibility.md`",
            "Art, animation and VFX": "`../03_content/art-animation-vfx.md`",
            "Audio": "`../03_content/audio.md`",
            "Narrative and localization": "`../03_content/narrative-localization.md`",
            "Technical architecture": "`../04_technical/technical-architecture.md`",
            "QA and playtest": "`../05_qa/qa-playtest.md`",
            "Release readiness": "`../06_release/release-readiness.md`",
        }
        if canonical_path in payloads:
            canonical_text = payloads[canonical_path]
            for fact_family, source_path in canonical_sources.items():
                canonical_text = canonical_text.replace(
                    f"| {fact_family} | Unmapped until coverage review |",
                    f"| {fact_family} | {source_path} |",
                )
            payloads[canonical_path] = canonical_text
        if coverage_path in payloads:
            coverage_text = payloads[coverage_path]
            coverage_sources = {
                "Combat / interaction": "`../01_design/combat-interaction.md`",
                "Balance / data": "`../01_design/balance-data.md`",
                "Levels / content": "`../01_design/levels-content.md`",
                "UI/UX / accessibility": "`../01_design/uiux-accessibility.md`",
                "Art / animation / VFX": "`../03_content/art-animation-vfx.md`",
                "Audio": "`../03_content/audio.md`",
                "Narrative / localization": "`../03_content/narrative-localization.md`",
                "Technical": "`../04_technical/technical-architecture.md`",
                "QA / playtest": "`../05_qa/qa-playtest.md`",
                "Release": "`../06_release/release-readiness.md`",
            }
            for discipline, source_path in coverage_sources.items():
                coverage_text = coverage_text.replace(
                    f"| {discipline} | Review | Unmapped |",
                    f"| {discipline} | Review | {source_path} |",
                ).replace(
                    f"| {discipline} | Required | Unmapped |",
                    f"| {discipline} | Required | {source_path} |",
                )
            payloads[coverage_path] = coverage_text

    if args.production_system:
        for source_name, relative_target in PRODUCTION_FILE_MAP.items():
            selected_source = (
                "industrial-traceability.csv"
                if args.industrial_package and source_name == "traceability.csv"
                else source_name
            )
            source = TEMPLATES / selected_source
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill template: {source}")
                continue
            payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        for source_name, relative_target in PRODUCTION_SCHEMA_MAP.items():
            source = SKILL_DIR / "assets" / "schemas" / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill compiler schema: {source}")
                continue
            payloads[target] = source.read_text(encoding="utf-8")
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        for source_name, relative_target in PRODUCTION_ART_SUPPORT_FILES.items():
            source = TEMPLATES / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill template: {source}")
                continue
            payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        for source_name, relative_target in PRODUCTION_TOOL_MAP.items():
            source = TOOLS / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill tool: {source}")
                continue
            payloads[target] = source.read_text(encoding="utf-8")
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        canonical_path = root / "docs/game/00_governance/canonical-docs.md"
        if canonical_path in payloads:
            payloads[canonical_path] += (
                "\n## Operational authorities\n\n"
                "| Operational family | Unique editable source | Boundary |\n"
                "| --- | --- | --- |\n"
                "| Execution orchestration | `../../execution-plan/README.md` | Sequences work; does not redefine domain facts |\n"
                "| Asset engineering | `../../design-materials/README.md` | Owns asset scope, batches, provenance, import and acceptance |\n"
                "| Machine continuation | `../../../project-state/game-production-state.json` | One work-item state machine |\n"
                "| Cross-device handoff | `../../handoff/README.md` | Restores context and authorization |\n"
                "| Compiled game intent | `game-intent.json` | Candidate/accepted player-intent projection with source and uncertainty refs |\n"
                "| Art-direction grammar | `../03_content/art-direction.json` | Observable visual/audio rules and representative evidence states |\n"
                "| Vertical-slice contract | `../../execution-plan/vertical-slice-contract.md` | Binds one representative path to packages, evidence and the owning gate |\n"
            )

    if args.industrial_package:
        for source_name, relative_target in INDUSTRIAL_FILE_MAP.items():
            source = TEMPLATES / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill template: {source}")
                continue
            payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        for source_name, relative_target in INDUSTRIAL_TOOL_MAP.items():
            source = TOOLS / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill tool: {source}")
                continue
            payloads[target] = source.read_text(encoding="utf-8")
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        canonical_path = root / "docs/game/00_governance/canonical-docs.md"
        if canonical_path in payloads:
            payloads[canonical_path] += (
                "\n## Industrial package views and registers\n\n"
                "| Family | Unique editable source or derived view | Boundary |\n"
                "| --- | --- | --- |\n"
                "| Industrial profile | `../../../industrial-package.json` | Declares mapped roots, conditional lanes, formats and gates |\n"
                "| Industrial navigation | `../../industrial-package/README.md` | Derived index; never a domain authority |\n"
                "| Requirements and authoring data | `../../../data/authoring/` | Stable IDs and structured authoring sources |\n"
                "| Generated deliverables | `../../../deliverables/deliverable-register.csv` | Generated outputs; never a second editable truth |\n"
                "| Package validation | `../../../validation/README.md` | Structure, content, delivery and integrity evidence |\n"
            )

    if args.large_scale_disciplines and large_scale_catalog:
        for relative_target, source_name in LARGE_SCALE_OVERRIDE_TEMPLATE_BY_TARGET.items():
            source = TEMPLATES / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill large-scale override template: {source}")
                continue
            if target not in payloads:
                issues.append(f"large-scale override target was not initialized: {relative_target}")
                continue
            payloads[target] = render_candidate_template(source.read_text(encoding="utf-8"), replacements)

        for source_name, relative_target in LARGE_SCALE_FILE_MAP.items():
            source = TEMPLATES / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill large-scale template: {source}")
                continue
            payloads[target] = render_candidate_template(source.read_text(encoding="utf-8"), replacements)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        for source_name, relative_target in LARGE_SCALE_TOOL_MAP.items():
            source = TOOLS / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill large-scale tool: {source}")
                continue
            payloads[target] = source.read_text(encoding="utf-8")
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        for source_name, relative_target in LARGE_SCALE_TEMPLATE_MAP.items():
            source = TEMPLATES / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill large-scale project template: {source}")
                continue
            payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        generated_at = utc_now()
        decomposition_rows = large_scale_decomposition_rows(large_scale_catalog, generated_at)
        decomposition_relative = "data/authoring/discipline-decomposition.csv"
        decomposition_path = root / decomposition_relative
        payloads[decomposition_path] = csv_text(DECOMPOSITION_HEADERS, decomposition_rows)
        planned.append({"action": "conflict" if decomposition_path.exists() else "create", "path": decomposition_relative})

        families = [item for item in large_scale_catalog.get("families", []) if isinstance(item, dict)]
        disciplines = [item for item in large_scale_catalog.get("disciplines", []) if isinstance(item, dict)]
        for family in families:
            relative_target = str(family.get("index_path", ""))
            target = root / relative_target
            payloads[target] = large_scale_family_index(project_id, family, decomposition_rows)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        large_registers = [
            decomposition_relative,
            *[
                relative_target
                for relative_target in LARGE_SCALE_FILE_MAP.values()
                if relative_target.endswith(".csv")
            ],
        ]
        large_profile = {
            "schema_version": 1,
            "profile": "large-scale-disciplines",
            "catalog_version": large_scale_catalog.get("catalog_version", "1.0"),
            "project_id": project_id,
            "project_name": args.name,
            "status": "Candidate",
            "discipline_decomposition": decomposition_relative,
            "governance_model": "docs/game/00_governance/large-scale-discipline-model.md",
            "spec_template": "tools/templates/large-scale-discipline-spec.md",
            "materialization_tool": "tools/materialize_game_discipline.py",
            "required_registers": large_registers,
            "families": [
                {
                    "family_id": family.get("family_id", ""),
                    "title": family.get("title", ""),
                    "index_path": family.get("index_path", ""),
                    "discipline_ids": [
                        item.get("discipline_id", "")
                        for item in disciplines
                        if item.get("family_id") == family.get("family_id")
                    ],
                }
                for family in families
            ],
            "disciplines": disciplines,
            "evidence_boundary": (
                "The catalog proves coverage vocabulary only. Project applicability, values, acceptance, "
                "observations, staffing, schedules, commercial conditions, and release claims require project evidence."
            ),
        }
        large_profile_relative = "large-scale-production.json"
        large_profile_path = root / large_profile_relative
        payloads[large_profile_path] = json.dumps(large_profile, ensure_ascii=False, indent=2) + "\n"
        planned.append({"action": "conflict" if large_profile_path.exists() else "create", "path": large_profile_relative})

        industrial_profile_path = root / "industrial-package.json"
        if industrial_profile_path in payloads:
            try:
                industrial_profile = json.loads(payloads[industrial_profile_path])
                industrial_profile["large_scale_discipline_profile"] = large_profile_relative
                industrial_profile["required_registers"] = list(dict.fromkeys([
                    *industrial_profile.get("required_registers", []), *large_registers,
                ]))
                payloads[industrial_profile_path] = json.dumps(industrial_profile, ensure_ascii=False, indent=2) + "\n"
            except json.JSONDecodeError as error:
                issues.append(f"cannot extend industrial-package.json for large-scale mode: {error}")

        canonical_path = root / "docs/game/00_governance/canonical-docs.md"
        if canonical_path in payloads:
            payloads[canonical_path] += (
                "\n## Large-scale capability and numerical authorities\n\n"
                "| Family | Unique editable source or derived view | Boundary |\n"
                "| --- | --- | --- |\n"
                "| Capability applicability and ownership | `../../../data/authoring/discipline-decomposition.csv` | One row per capability; family indexes are derived |\n"
                "| Feature and system boundaries | `../../../data/authoring/feature-system-catalog.csv` | Connects player outcomes, rules, data, interfaces and tests |\n"
                "| Parameter families and cross-domain effects | `../../../data/authoring/parameter-families.csv` and `../../../data/authoring/parameter-impact-matrix.csv` | Horizontal numerical authority across combat, systems, economy, progression and difficulty |\n"
                "| Target and observed experience curves | `../../../data/authoring/experience-curves.csv` | Target intent stays separate from measured evidence |\n"
                "| Discipline specifications | Materialized paths declared by the decomposition register | Created only for resolved Required capabilities with an independent authority boundary |\n"
            )

        root_readme_path = root / "README.md"
        if root_readme_path in payloads:
            payloads[root_readme_path] += (
                "\n## Large-scale discipline layer\n\n"
                "This optional layer covers eight capability families and thirty-nine second/third-level lanes without treating capability hats as mandatory staffing positions.\n\n"
                "- Profile and bundled capability descriptions: [`large-scale-production.json`](large-scale-production.json)\n"
                "- Governance model: [`docs/game/00_governance/large-scale-discipline-model.md`](docs/game/00_governance/large-scale-discipline-model.md)\n"
                "- Editable applicability and authority register: [`data/authoring/discipline-decomposition.csv`](data/authoring/discipline-decomposition.csv)\n"
                "- Derived family indexes: [`docs/game/disciplines/`](docs/game/disciplines/)\n"
                "- Horizontal numerical registers: [`data/authoring/`](data/authoring/)\n\n"
                "Resolve every `Review` row first. For a resolved `Required` lane with an independent boundary, preview `python tools/materialize_game_discipline.py . --discipline <DisciplineID> --json`, then repeat with `--apply`. Run the industrial structure/content gates after every authority or numerical-contract change.\n"
            )

        industrial_readme_path = root / "docs/industrial-package/README.md"
        if industrial_readme_path in payloads:
            payloads[industrial_readme_path] += (
                "\n## Large-scale discipline extension\n\n"
                "- [Large-scale profile](../../large-scale-production.json)\n"
                "- [Capability governance model](../game/00_governance/large-scale-discipline-model.md)\n"
                "- [`discipline-decomposition.csv`](../../data/authoring/discipline-decomposition.csv) — the only editable applicability/authority source\n"
                "- [Eight derived family indexes](../game/disciplines/)\n"
                "- [`feature-system-catalog.csv`](../../data/authoring/feature-system-catalog.csv)\n"
                "- Numerical contracts: parameter families, impact matrix, experience curves, economy/rewards, simulation, telemetry, tuning, datasets, versions, drift and rollback under [`data/authoring/`](../../data/authoring/) and [`data/dataset-registry.csv`](../../data/dataset-registry.csv)\n\n"
                "Do not materialize all lanes. Preview `python tools/materialize_game_discipline.py . --discipline <DisciplineID> --json`; apply only after the row is `Required` and its owner, boundary, dependencies, numerical references, requirements and tests are resolved.\n"
            )

        coverage_path = root / "docs/game/00_governance/discipline-coverage.md"
        if coverage_path in payloads:
            payloads[coverage_path] += (
                "\n## Large-scale capability views\n\n"
                "The following are derived family views. Applicability and staffing decisions live only in `../../../data/authoring/discipline-decomposition.csv`.\n\n"
                "| Capability family | Applicability | Derived view |\n"
                "| --- | --- | --- |\n"
                + "".join(
                    f"| {family.get('title', family.get('family_id', ''))} | Review | `../{str(family.get('index_path', '')).removeprefix('docs/game/')}` |\n"
                    for family in families
                )
            )

    if args.external_integrations:
        for source_name, relative_target in EXTERNAL_FILE_MAP.items():
            source = TEMPLATES / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill external-integrations template: {source}")
                continue
            payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        lock_path = root / EXTERNAL_LOCK_RELATIVE
        lock_payload = {
            "schema_version": 1,
            "project_id": project_id,
            "catalog_digest": "",
            "generated_at": utc_now(),
            "integrations": [],
        }
        payloads[lock_path] = json.dumps(lock_payload, ensure_ascii=False, indent=2) + "\n"
        planned.append({"action": "conflict" if lock_path.exists() else "create", "path": EXTERNAL_LOCK_RELATIVE})

        # Route the optional companion without changing the base production
        # templates when the flag is absent. Domain facts and work-state remain
        # owned by the normal plan-game-production authorities.
        environment_path = root / "docs/execution-plan/environment-prerequisites.md"
        if environment_path in payloads:
            payloads[environment_path] += (
                "\n## Optional external-tool overlay\n\n"
                "When enabled, record only non-secret environment references here. "
                "The companion performs discovery and assessment; selected pins live in "
                "`../../data/external-tools-register.csv` and `../../data/integrations.lock.json`. "
                "Missing credentials, paid services, external terms, or production access remain approval boundaries.\n"
            )

        execution_index_path = root / "docs/execution-plan/README.md"
        if execution_index_path in payloads:
            payloads[execution_index_path] += (
                "\n## Optional external-tool overlay\n\n"
                "- [External integrations contract](external-integrations.md)\n"
                "- [`external-capability-bindings.csv`](external-capability-bindings.csv) — planning authorization only\n"
                "- [`../../data/external-tools-register.csv`](../../data/external-tools-register.csv) — curated approved/pilot register\n"
                "- [`../../data/integrations.lock.json`](../../data/integrations.lock.json) — secret-free selected pins\n\n"
                "The companion skill may discover and assess candidates, but rejected or unavailable repositories are not copied into this project register.\n"
            )

        sop_path = root / "docs/execution-plan/automation-development-sop.md"
        if sop_path in payloads:
            payloads[sop_path] += (
                "\n## Optional external-tool boundary\n\n"
                "Use the companion skill for discovery → assessment → selection → execution. "
                "Before any execution, verify the curated register, lock pins, binding write/evidence "
                "boundaries and approval boundary. Treat all tool output as Candidate evidence; "
                "the plan-game-production state machine and gate contracts remain authoritative.\n"
            )

        canonical_path = root / "docs/game/00_governance/canonical-docs.md"
        if canonical_path in payloads:
            payloads[canonical_path] += (
                "\n## Optional external integration views\n\n"
                "| Family | Unique editable source or derived view | Boundary |\n"
                "| --- | --- | --- |\n"
                "| Curated external tool register | `../../../data/external-tools-register.csv` | Companion selection; rejected or unavailable candidates stay outside the project catalog |\n"
                "| Secret-free integration lock | `../../../data/integrations.lock.json` | Pins selected tool/capability/integration/repository/commit/adapter and constraints |\n"
                "| Capability bindings | `../../execution-plan/external-capability-bindings.csv` | Planning authorization only; references existing state/package IDs and never changes progress |\n"
                "| External run evidence | `../../evidence/integrations/<RunID>/run-manifest.json` | Candidate evidence from a real or fixture run; does not pass a product gate |\n"
            )

        handoff_path = root / "docs/handoff/README.md"
        if handoff_path in payloads:
            payloads[handoff_path] += (
                "\n## Optional external-tool overlay\n\n"
                "Restore the curated register (`../../data/external-tools-register.csv`), lock "
                "(`../../data/integrations.lock.json`), bindings (`../execution-plan/external-capability-bindings.csv`) "
                "and any `../game/evidence/integrations/<RunID>/run-manifest.json`. Validate these contracts "
                "before execution; never infer progress or gate decisions from tool output.\n"
            )

    if args.three_d_production:
        for source_name, relative_target in THREE_D_FILE_MAP.items():
            source = TEMPLATES / source_name
            target = root / relative_target
            if not source.is_file():
                issues.append(f"missing skill 3D-production template: {source}")
                continue
            payloads[target] = render(source.read_text(encoding="utf-8"), replacements)
            planned.append({"action": "conflict" if target.exists() else "create", "path": relative_target})

        materials_index = root / "docs/design-materials/README.md"
        if materials_index in payloads:
            payloads[materials_index] += (
                "\n## Conditional 3D production overlay\n\n"
                "- [3D production index](3d/README.md)\n"
                "- [3D asset contract](3d/3d-asset-contract.md)\n"
                "- [Deterministic export/import recipe](3d/export-import-recipe.md)\n"
                "- Structured source graph, mesh, material/texture, rig/animation, LOD/collision and acceptance registers under `3d/registers/`.\n\n"
                "This overlay owns technical-art production facts only. Game intent remains in `docs/game`; project work and acceptance remain in the execution/state authorities.\n"
            )
        canonical_path = root / "docs/game/00_governance/canonical-docs.md"
        if canonical_path in payloads:
            payloads[canonical_path] += (
                "\n## Conditional 3D production authority\n\n"
                "| Family | Unique editable source | Boundary |\n"
                "| --- | --- | --- |\n"
                "| 3D technical-art profile | `../../design-materials/3d/3d-production-profile.json` | Declares the selected source-to-runtime contract; does not choose art direction or stage status |\n"
                "| 3D asset contract and recipes | `../../design-materials/3d/README.md` | Owns scale, topology, materials, rig/animation, LOD/collision, export/import and representative-build evidence |\n"
                "| 3D registers | `../../design-materials/3d/registers/` | Structured production and acceptance facts linked to the atomic AssetID authority |\n"
            )
        art_outline = root / "docs/game/03_content/art-animation-vfx.md"
        if art_outline in payloads:
            payloads[art_outline] += (
                "\n## Conditional 3D production artifacts\n\n"
                "- [3D production index](../../design-materials/3d/README.md)\n"
                "- [3D asset contract](../../design-materials/3d/3d-asset-contract.md)\n"
                "- `../../design-materials/3d/registers/3d-acceptance-matrix.csv`\n"
            )
        root_readme_path = root / "README.md"
        if root_readme_path in payloads:
            payloads[root_readme_path] += (
                "\n## Conditional 3D production\n\n"
                "The source-to-runtime 3D contract is indexed at [`docs/design-materials/3d/README.md`](docs/design-materials/3d/README.md). Run `python tools/validate_game_production_workspace.py .` after changing its profile or registers. A DCC/export/import success remains Candidate until representative-build evidence passes the owning project gate.\n"
            )

    state_relative = "project-state/game-production-state.json"
    state_path = root / state_relative
    state = {
        "schema_version": 1,
        "project_id": project_id,
        "project_name": args.name,
        "current_stage": "Intake",
        "gate_status": "not_ready",
        "canonical_registry": "docs/game/00_governance/canonical-docs.md",
        "work_items": [
            {
                "id": "WORK-001",
                "lane": "governance",
                "status": "proposed",
                "goal": "Complete intake and approve the initial authority layer",
                "scope": ["brief", "uncertainty register", "canonical registry", "discipline coverage", "stage gates", "decision log", "risks", "core design", "roadmap", "saved state"],
                "out_of_scope": ["gameplay implementation", "production content"],
                "acceptance": [
                    "every uncertain claim is classified in the unique uncertainty register",
                    "one source owns each fact family",
                    "stage vocabulary and gate decision mapping are explicit",
                    "risks are ranked and the smallest experiment targets the highest unresolved risk",
                    "documents and saved state agree",
                ],
                "evidence": [],
                "dependencies": [],
                "owner": "Unassigned person — Producer / lead-design hat",
            }
        ],
        "next_actions": ["Review project brief", "Resolve blocking assumptions", "Review discipline coverage", "Approve the smallest experiment for the highest unresolved risk"],
        "updated_at": utc_now(),
    }
    if args.complete_package:
        state["work_items"].append(
            {
                "id": "WORK-002",
                "lane": "discipline-coverage",
                "status": "proposed",
                "goal": "Complete Outline coverage for every relevant discipline",
                "scope": ["systems", "combat/interaction", "balance/data", "levels/content", "UI/UX", "art/VFX/animation", "audio", "narrative/localization", "technical", "QA/playtest", "release"],
                "out_of_scope": ["gameplay implementation", "production assets", "invented budgets/dates/values/evidence"],
                "acceptance": [
                    "every discipline is mapped to one canonical owner or marked Not applicable with rationale",
                    "cross-discipline dependencies agree",
                    "open risks and next validation are explicit",
                    "coverage matrix and canonical registry match",
                    "balance and art support artifacts remain Candidate until their disciplines are applicable and reviewed",
                ],
                "evidence": [],
                "dependencies": ["WORK-001"],
                "owner": "Unassigned person — Producer / lead-design hat",
            }
        )
    if args.production_system:
        state["work_items"].append(
            {
                "id": "WORK-OPS-001",
                "lane": "production-operations",
                "status": "proposed",
                "goal": "Validate the automation-ready execution, asset, repository, and handoff operating system",
                "scope": [
                    "execution orchestration",
                    "asset/UI/audio registers",
                    "portable workspace validation",
                    "repository hygiene and line-ending policy",
                    "cross-device continuation prompt",
                ],
                "out_of_scope": [
                    "gameplay implementation",
                    "production assets",
                    "external Git writes without explicit authorization",
                    "invented test or device evidence",
                ],
                "acceptance": [
                    "execution packages map to machine-state work and form an acyclic dependency graph",
                    "asset engineering separates atomic assets, boards, batches, provenance, import and device acceptance",
                    "the repository-local validator passes without the Skill installed",
                    "handoff instructions restore authority, stage, next work and approval boundaries without chat memory",
                    "ignore and line-ending rules preserve necessary evidence and byte-hashed archives",
                ],
                "evidence": [],
                "dependencies": ["WORK-001", *(["WORK-002"] if args.complete_package else [])],
                "execution_package_refs": ["PKG-OPS-001"],
                "owner": "Unassigned person — Production / Engineering / QA hats",
            }
        )
    if args.three_d_production:
        state["work_items"].append(
            {
                "id": "WORK-3D-001",
                "lane": "3d-production",
                "status": "proposed",
                "goal": "Validate the source-to-runtime 3D asset production system for the accepted project scope",
                "scope": [
                    "3D asset contracts and source-derived lineage",
                    "mesh, material/texture, rig/animation, LOD and collision registers",
                    "deterministic DCC export and engine import",
                    "technical, visual, gameplay and performance acceptance evidence",
                ],
                "out_of_scope": [
                    "invented art direction, platform budgets, DCC or engine choices",
                    "unlicensed source or generated assets",
                    "automatic external repository/tool admission",
                    "automatic asset, work-item or stage acceptance",
                ],
                "acceptance": [
                    "every 3D AssetID traces through owned editable source, derived export, engine import and runtime consumer",
                    "scale, topology, materials, rig/animation, LOD/collision and budgets are explicit where applicable",
                    "export/import is reproducible from versioned source and settings",
                    "representative-build evidence covers the declared camera, lighting, interaction, platform and performance profile",
                    "the portable validator passes and all waivers have an owning decision reference",
                ],
                "evidence": [],
                "dependencies": ["WORK-OPS-001"],
                "execution_package_refs": [],
                "owner": "Unassigned person — Art direction / Technical Art / Engineering / QA hats",
            }
        )
    if args.industrial_package:
        state["work_items"].append(
            {
                "id": "WORK-IND-001",
                "lane": "industrial-package",
                "status": "proposed",
                "goal": "Complete and validate the industrial documentation, data, evidence, and delivery package",
                "scope": [
                    "deep product and discipline specifications",
                    "requirements, parameters, content, QA, telemetry and simulation authoring contracts",
                    "full traceability through gate decisions",
                    "generated Office/PDF deliverables",
                    "reproducible archive manifest and integrity report",
                ],
                "out_of_scope": [
                    "invented product facts, values, content counts, dates, budgets or evidence",
                    "automatic stage promotion",
                    "engine, commercial, multiplayer, narrative or live-operations assumptions",
                    "gameplay, visual, device, legal or release acceptance without their own evidence",
                ],
                "acceptance": [
                    "industrial profile and mapped authorities contain no competing editable truth sources",
                    "content registers and committed traceability chains validate against real project evidence",
                    "requested deliverables are generated from declared sources and pass format-appropriate checks",
                    "the archive manifest and integrity report reproduce the delivered package",
                    "limitations and all Planned, Blocked and Excluded scope remain explicit",
                ],
                "evidence": [],
                "dependencies": ["WORK-001", "WORK-002", "WORK-OPS-001"],
                "execution_package_refs": [],
                "owner": "Unassigned person — Product / Design / Engineering / QA / Delivery hats",
            }
        )
    if args.large_scale_disciplines:
        state["work_items"].append(
            {
                "id": "WORK-LARGE-001",
                "lane": "large-scale-discipline-governance",
                "status": "proposed",
                "goal": "Resolve large-project capability applicability and establish cross-domain numerical control",
                "scope": [
                    "8 capability families and 39 second/third-level capability lanes",
                    "one owner hat, authority boundary, data domain, dependency, reviewer, test and evidence chain per applicable lane",
                    "parameter families, impact propagation, target and observed experience curves",
                    "economy flows, reward distributions, deterministic simulations, telemetry, tuning versions and rollback",
                    "on-demand materialization of independent Required discipline authorities",
                ],
                "out_of_scope": [
                    "treating capability hats as mandatory headcount or organization design",
                    "materializing empty documents for Review, Deferred or Not applicable capabilities",
                    "assuming multiplayer, narrative, localization, commercialization, live operations, UGC, remote configuration or platform scope",
                    "inventing numeric values, observed curves, tests, staffing, schedules or evidence",
                ],
                "acceptance": [
                    "all 39 capability rows resolve to Required, Deferred or Not applicable with rationale",
                    "every Required row has one owner hat, authority, data, dependency, reviewer, requirement, test and numerical relationship declaration",
                    "materialized discipline documents agree with the decomposition register and derived family indexes",
                    "numeric parameter dependencies are acyclic and impact, simulation, telemetry, curve, version and rollback references close",
                    "conditional commercial and service lanes remain explicitly unresolved or not applicable until supported by project facts",
                ],
                "evidence": [],
                "dependencies": ["WORK-IND-001"],
                "execution_package_refs": [],
                "owner": "Unassigned person — Production / Systems / Combat / Balance / Content / UIUX / Technical hats",
            }
        )
    payloads[state_path] = json.dumps(state, ensure_ascii=False, indent=2) + "\n"
    planned.append({"action": "conflict" if state_path.exists() else "create", "path": state_relative})

    conflicts = [item["path"] for item in planned if item["action"] == "conflict"]
    if conflicts:
        issues.append("target files already exist; use Adopt mode and map current authorities instead of initializing: " + ", ".join(conflicts))

    written: list[str] = []
    if args.apply and not issues:
        for target, content in payloads.items():
            atomic_write(target, content)
            written.append(target.relative_to(root).as_posix())

    report = {
        "mode": "apply" if args.apply else "dry-run",
        "root": str(root),
        "project_id": project_id,
        "complete_package": args.complete_package,
        "production_system": args.production_system,
        "industrial_package": args.industrial_package,
        "large_scale_disciplines": args.large_scale_disciplines,
        "external_integrations": args.external_integrations,
        "three_d_production": args.three_d_production,
        "planned": planned,
        "written": written,
        "issues": issues,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"Game production initialization: {report['mode']}")
        print(f"  root: {root}")
        print(f"  create/conflict: {sum(x['action'] == 'create' for x in planned)}/{len(conflicts)}")
        print(f"  written: {len(written)}")
        for issue in issues:
            print(f"  issue: {issue}")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
