#!/usr/bin/env python3
"""Validate a project-local industrial game documentation package.

Uses only the Python standard library so the generated project can validate
itself without this Skill being installed.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path, PurePosixPath
from typing import Any


CSV_SCHEMAS: dict[str, list[str]] = {
    "data/authoring/product-goals.csv": [
        "ProductGoalID", "Type", "Statement", "PlayerObservableOutcome", "Status", "Acceptance",
        "TestRefs", "EvidenceRefs", "Owner", "SourceDocument", "Notes",
    ],
    "data/authoring/requirements.csv": [
        "RequirementID", "ProductGoalID", "Module", "Priority", "Release", "Status",
        "UserStory", "Requirement", "Dependencies", "DataRefs", "UIStateRefs",
        "TelemetryRefs", "Acceptance", "TestRefs", "WorkPackageRefs", "EvidenceRefs",
        "Owner", "SourceDocument", "Notes",
    ],
    "data/authoring/parameters.csv": [
        "ParameterID", "Module", "Name", "Value", "Unit", "Minimum", "Maximum",
        "Default", "Formula", "Status", "DesignRationale", "Source", "ImpactRefs",
        "Sensitivity", "ValidationMethod", "Owner", "LastChangedVersion",
    ],
    "data/authoring/content-register.csv": [
        "ContentID", "Domain", "ContentType", "SourceRequirementRefs", "ScopeStatus",
        "ProductionStatus", "VariantCount", "DataPath", "AssetRefs", "Dependencies",
        "Version", "Owner", "Acceptance", "EvidenceRefs", "Notes",
    ],
    "data/authoring/qa-cases.csv": [
        "TestID", "RequirementRefs", "Priority", "TestType", "Preconditions", "Steps",
        "ExpectedResult", "Automation", "Platform", "Seed", "EvidenceRefs", "Status", "Owner",
    ],
    "data/authoring/telemetry-events.csv": [
        "EventID", "RequirementRefs", "Trigger", "Properties", "PrivacyClass", "Sampling",
        "Owner", "Status", "Validation",
    ],
    "data/authoring/simulation-scenarios.csv": [
        "SimulationID", "Hypothesis", "ParameterRefs", "Seed", "Iterations", "Scenarios",
        "Metrics", "SuccessGuardrails", "StopConditions", "ScriptPath", "InputPath",
        "OutputPath", "EvidenceState", "Owner", "Limitations",
    ],
    "data/dataset-registry.csv": [
        "DatasetID", "AuthorityPath", "ExportCsv", "ExportJson", "SchemaPath", "Status",
        "Owner", "Generator", "ValidationCommand", "Notes",
    ],
    "data/source-register.csv": [
        "SourceID", "Domain", "Locator", "Publisher", "AccessedAt", "DataScope",
        "FactOrInference", "Limitations", "Owner", "Status",
    ],
    "data/authoring/gate-decisions.csv": [
        "GateDecisionID", "Stage", "Decision", "Status", "DecisionRecordPath", "EvidenceRefs",
        "Owner", "DecidedAt", "Notes",
    ],
    "docs/execution-plan/traceability.csv": [
        "TraceID", "PlayerOutcomeRefs", "RequirementRefs", "DesignRefs", "ExecutionPackages",
        "ImplementationOrDataRefs", "AssetOrUIRefs", "TestIDs", "EvidenceRefs",
        "GateDecision", "Stage", "CoverageStatus", "Notes",
    ],
    "deliverables/deliverable-register.csv": [
        "DeliverableID", "Format", "SourceRefs", "OutputPath", "RequiredAtGate", "Status",
        "Generator", "ValidationCommand", "Hash", "EvidenceRefs", "Owner", "Notes",
    ],
}

LARGE_SCALE_ADDITIONAL_CSV_SCHEMAS: dict[str, list[str]] = {
    "data/authoring/discipline-decomposition.csv": [
        "DisciplineID", "FamilyID", "Capability", "Purpose", "AuthorityBoundary",
        "Applicability", "ApplicabilityRationale", "ParentAuthority", "CanonicalPath",
        "ProposedSpecPath", "MaterializationStatus", "OwnerHat", "ReviewerHats",
        "DataDomains", "UpstreamRefs", "DownstreamRefs", "NumericalRelationship",
        "NumericalRationale", "ParameterFamilyRefs", "ExperienceCurveRefs", "Status",
        "Depth", "RequirementRefs", "TestRefs", "EvidenceRefs", "UpdatedAt", "Notes",
    ],
    "data/authoring/feature-system-catalog.csv": [
        "SystemID", "DisciplineID", "SystemName", "PlayerOutcomeRefs", "RequirementRefs",
        "StateOwner", "RuleAuthority", "DataAuthority", "ParameterFamilyRefs", "UIRefs",
        "ContentRefs", "TechnicalRefs", "Dependencies", "ReviewerHats", "Status", "Depth",
        "Acceptance", "TestRefs", "EvidenceRefs", "Notes",
    ],
    "data/authoring/parameter-families.csv": [
        "ParameterFamilyID", "Name", "Domain", "OwnerHat", "CanonicalSource",
        "PlayerOutcomeRefs", "RequirementRefs", "UpstreamFamilyRefs", "DownstreamFamilyRefs",
        "AffectedDisciplineRefs", "AffectedSystemRefs", "FormulaAuthority", "Units",
        "TelemetryRefs", "SimulationRefs", "Guardrails", "RollbackValues", "Status",
        "Version", "EvidenceRefs", "Notes",
    ],
    "data/authoring/parameter-impact-matrix.csv": [
        "ImpactID", "FromParameterID", "ToParameterID", "ParameterFamilyID",
        "AffectedDisciplineID", "AffectedSystemID", "Relation", "Direction", "Condition",
        "ExpectedPlayerEffect", "Sensitivity", "RiskLevel", "CompensatingFamilyRefs",
        "GuardrailRefs", "SimulationRefs", "TelemetryRefs", "RegressionTestRefs",
        "DecisionOwner", "Status", "EvidenceRefs", "Notes",
    ],
    "data/authoring/experience-curves.csv": [
        "CurveID", "CurveType", "PlayerSegment", "Window", "Denominator", "HorizontalAxis",
        "VerticalMetric", "TargetShape", "TargetRange", "ObservedValue", "ObservedEvidenceRefs",
        "MilestoneRefs", "ParameterFamilyRefs", "ContentRefs", "TelemetryMetricRefs",
        "SimulationRefs", "SuccessGuardrails", "FailureSignals", "OwnerHat", "Status",
        "Version", "Notes",
    ],
    "data/authoring/economy-flows.csv": [
        "FlowID", "ResourceID", "FlowType", "Trigger", "AmountFormulaID", "ParameterRefs",
        "Unit", "Frequency", "CapOrPrerequisiteRefs", "AffectedCurveRefs", "TelemetryRefs",
        "SimulationRefs", "Version", "Status", "OwnerHat", "EvidenceRefs", "Notes",
    ],
    "data/authoring/reward-drops.csv": [
        "RewardTableID", "Context", "EligibilityRefs", "PoolRefs", "WeightFormulaRefs",
        "QuantityFormulaID", "ExpectedValue", "Variance", "PityOrGuarantee", "SeedPolicy",
        "ProgressionRefs", "MonetizationRefs", "TelemetryRefs", "SimulationRefs", "Version",
        "Status", "OwnerHat", "EvidenceRefs", "Notes",
    ],
    "data/authoring/monetization-conditions.csv": [
        "OfferID", "Applicability", "EligibilityExpr", "PriceParameterRefs", "CurrencyRefs",
        "EntitlementOrGrantFlowRefs", "RegionPlatformConsent", "ExclusionAndFairnessRules",
        "ExperimentRefs", "TelemetryRefs", "ComplianceEvidenceRefs", "Version", "Status",
        "OwnerHat", "Notes",
    ],
    "data/authoring/tuning-experiments.csv": [
        "ExperimentID", "Hypothesis", "BaselineVersion", "ParameterSetHash",
        "FormulaSchemaVersion", "Seed", "IndependentParameterFamily", "ControlledFamilyRefs",
        "Scenarios", "PlayerSegments", "MetricRefs", "SuccessGuardrails",
        "RegressionTolerance", "StopConditions", "RollbackTrigger", "RollbackValues",
        "ScriptPath", "InputPath", "OutputPath", "TelemetryRefs", "TestRefs", "OwnerHat",
        "Status", "EvidenceRefs", "Limitations",
    ],
    "data/authoring/numeric-version-manifest.csv": [
        "VersionID", "ParentVersion", "EffectiveStage", "ParameterSetPath", "ParameterSetHash",
        "FormulaSchemaVersion", "DatasetRefs", "SimulationRefs", "TelemetryRefs",
        "DriftReportPath", "MigrationPath", "RollbackTarget", "Status", "OwnerHat",
        "EvidenceRefs", "Notes",
    ],
}
LARGE_SCALE_OVERRIDE_CSV_SCHEMAS: dict[str, list[str]] = {
    "data/authoring/parameters.csv": [
        "ParameterID", "ParameterFamilyID", "Module", "Name", "ValueType", "Value", "Unit",
        "FormulaID", "Precision", "Rounding", "Clamp", "DependsOn", "Guardrail", "Baseline",
        "Rollback", "EffectiveVersion", "Evidence", "Minimum", "Maximum", "Default", "Formula",
        "Status", "DesignRationale", "SourceAuthority", "ImpactRefs", "Sensitivity",
        "ValidationMethod", "OwnerHat", "LastChangedVersion", "ExperienceCurveRefs",
        "AuditEvidenceRefs", "Notes",
    ],
    "data/authoring/simulation-scenarios.csv": [
        "SimulationID", "Hypothesis", "ParameterRefs", "ParameterSetHash", "InputRefs",
        "InputHash", "FormulaSchemaVersion", "FormulaSchemaHash", "Seed", "Iterations",
        "Scenarios", "Metrics", "BaselineVersion", "BaselineMetricRefs", "Tolerance",
        "SuccessGuardrails", "StopConditions", "RollbackTrigger", "RollbackValues", "ScriptPath",
        "InputPath", "OutputPath", "EvidenceState", "OwnerHat", "AuditEvidenceRefs", "Limitations",
    ],
    "data/authoring/telemetry-events.csv": [
        "EventID", "RequirementRefs", "Trigger", "Properties", "SchemaVersion", "SchemaHash",
        "MetricRefs", "ExperimentRefs", "PrivacyClass", "ConsentRequirement", "Sampling",
        "RetentionPolicy", "Version", "OwnerHat", "Status", "Validation", "AuditEvidenceRefs", "Notes",
    ],
    "data/dataset-registry.csv": [
        "DatasetID", "AuthorityPath", "ExportCsv", "ExportJson", "SchemaPath", "SchemaHash",
        "DatasetHash", "Status", "OwnerHat", "Generator", "ValidationCommand", "DriftMetric",
        "DriftThreshold", "DriftReportPath", "RollbackTarget", "RollbackProcedure",
        "AuditEvidenceRefs", "Notes",
    ],
    "data/authoring/qa-cases.csv": [
        "TestID", "RequirementRefs", "Priority", "TestType", "Preconditions", "Steps",
        "ExpectedResult", "Automation", "Platform", "Seed", "ParameterSetRef",
        "ParameterSetHash", "MetricRefs", "Tolerance", "RollbackCheck", "EvidenceRefs",
        "Status", "OwnerHat", "AuditEvidenceRefs", "Notes",
    ],
}

ID_COLUMNS = {
    path: headers[0] for path, headers in CSV_SCHEMAS.items()
}

FIXED_REQUIRED_PATHS = [
    "industrial-package.json",
    "docs/industrial-package/README.md",
    "docs/game/00_governance/project-brief.md",
    "docs/game/00_governance/terminology-and-id-conventions.md",
    "docs/game/00_governance/change-control.md",
    "docs/game/07_market-operations/market-operations.md",
    "validation/README.md",
    "deliverables/README.md",
    "tools/validate_game_production_workspace.py",
    "tools/validate_industrial_package.py",
    "tools/build_industrial_package.py",
]

TEXT_SUFFIXES = {".md", ".csv", ".json", ".yaml", ".yml", ".txt", ".py"}
VERIFIED_STATES = {"verified", "accepted"}
DELIVERED_STATES = {"included", "generated", "validated", "accepted"}
SUPPORTED_DELIVERY_FORMATS = {
    "md", "csv", "json", "schema", "txt", "yaml", "yml", "xml",
    "docx", "xlsx", "pptx", "pdf", "zip",
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path("."), help="Project root")
    parser.add_argument("--gate", choices=("structure", "content", "delivery"), default="structure")
    parser.add_argument("--json", action="store_true", help="Print machine-readable report")
    return parser.parse_args()


def safe_relative_path(value: object) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    normalized = value.replace("\\", "/").strip()
    pure = PurePosixPath(normalized)
    if pure.is_absolute() or ".." in pure.parts or re.match(r"^[A-Za-z]:", normalized):
        return None
    return pure.as_posix()


def resolve_inside(root: Path, value: object) -> Path | None:
    relative = safe_relative_path(value)
    if relative is None:
        return None
    candidate = (root / relative).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    return candidate


def resolve_authority_inside(root: Path, value: object) -> Path | None:
    if not isinstance(value, str):
        return None
    return resolve_inside(root, value.split("#", 1)[0])


def read_csv(path: Path, expected_headers: list[str], issues: list[str]) -> list[dict[str, str]]:
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            actual = reader.fieldnames or []
            if actual != expected_headers:
                issues.append(
                    f"{path.as_posix()}: CSV headers differ; expected {expected_headers}, found {actual}"
                )
                return []
            return [dict(row) for row in reader]
    except (OSError, csv.Error) as error:
        issues.append(f"{path.as_posix()}: cannot read CSV: {error}")
        return []


def split_refs(value: str) -> list[str]:
    return [part.strip() for part in re.split(r"[;,|]", value or "") if part.strip()]


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def validate_office_container(path: Path, format_name: str) -> str | None:
    required = {
        "docx": {"[Content_Types].xml", "word/document.xml"},
        "xlsx": {"[Content_Types].xml", "xl/workbook.xml"},
        "pptx": {"[Content_Types].xml", "ppt/presentation.xml"},
    }[format_name]
    try:
        with zipfile.ZipFile(path) as archive:
            bad = archive.testzip()
            if bad:
                return f"corrupt ZIP entry {bad}"
            missing = sorted(required - set(archive.namelist()))
            if missing:
                return f"missing Office entries {missing}"
            for entry in sorted(required):
                try:
                    ET.fromstring(archive.read(entry))
                except ET.ParseError as error:
                    return f"invalid XML in Office entry {entry}: {error}"
    except (OSError, KeyError, zipfile.BadZipFile) as error:
        return f"invalid Office container: {error}"
    return None


def validate_binary_container(path: Path, format_name: str) -> str | None:
    if format_name in {"docx", "xlsx", "pptx"}:
        return validate_office_container(path, format_name)
    if format_name == "pdf":
        try:
            payload = path.read_bytes()
        except OSError as error:
            return f"cannot read PDF: {error}"
        if not payload.startswith(b"%PDF-") or not payload.rstrip().endswith(b"%%EOF"):
            return "invalid PDF header or terminal EOF marker"
        required_markers = (b" obj", b"endobj", b"xref", b"trailer", b"startxref")
        if any(marker not in payload for marker in required_markers):
            return "PDF is missing required object/xref/trailer markers"
    if format_name == "zip":
        try:
            with zipfile.ZipFile(path) as archive:
                for entry in archive.infolist():
                    if safe_relative_path(entry.filename) is None:
                        return f"unsafe ZIP entry {entry.filename!r}"
                bad = archive.testzip()
                if bad:
                    return f"corrupt ZIP entry {bad}"
        except (OSError, zipfile.BadZipFile) as error:
            return f"invalid ZIP: {error}"
    return None


def load_profile(root: Path, issues: list[str]) -> dict[str, Any]:
    profile_path = root / "industrial-package.json"
    try:
        profile = json.loads(profile_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        issues.append("missing industrial-package.json")
        return {}
    except (OSError, json.JSONDecodeError) as error:
        issues.append(f"industrial-package.json cannot be parsed: {error}")
        return {}
    if not isinstance(profile, dict):
        issues.append("industrial-package.json must contain an object")
        return {}
    if profile.get("schema_version") != 1:
        issues.append("industrial-package.json schema_version must be 1")
    if profile.get("profile") != "industrial":
        issues.append("industrial-package.json profile must be 'industrial'")
    project_id = profile.get("project_id")
    if not isinstance(project_id, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]*", project_id):
        issues.append("industrial-package.json project_id must match ^[a-z0-9][a-z0-9-]*$")
    package_version = profile.get("package_version")
    if not isinstance(package_version, str) or not re.fullmatch(r"[0-9A-Za-z][0-9A-Za-z._-]*", package_version):
        issues.append("industrial-package.json package_version must match ^[0-9A-Za-z][0-9A-Za-z._-]*$")
    return profile


def load_large_scale_profile(
    root: Path, industrial_profile: dict[str, Any], issues: list[str]
) -> dict[str, Any]:
    value = industrial_profile.get("large_scale_discipline_profile")
    if value is None:
        return {}
    path = resolve_inside(root, value)
    if path is None or not path.is_file():
        issues.append("industrial-package.json large_scale_discipline_profile is unsafe or missing")
        return {}
    try:
        profile = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        issues.append(f"large-scale-production.json cannot be parsed: {error}")
        return {}
    if not isinstance(profile, dict):
        issues.append("large-scale-production.json must contain an object")
        return {}
    if profile.get("schema_version") != 1 or profile.get("profile") != "large-scale-disciplines":
        issues.append("large-scale-production.json has an unsupported schema_version or profile")
    if profile.get("project_id") != industrial_profile.get("project_id"):
        issues.append("large-scale-production.json project_id must match industrial-package.json")
    families = profile.get("families")
    disciplines = profile.get("disciplines")
    if not isinstance(families, list) or len(families) != 8:
        issues.append("large-scale-production.json must define exactly 8 capability families")
        families = []
    if not isinstance(disciplines, list) or len(disciplines) != 39:
        issues.append("large-scale-production.json must define exactly 39 capabilities")
        disciplines = []
    family_ids = [
        str(item.get("family_id", "")) for item in families if isinstance(item, dict)
    ]
    discipline_ids = [
        str(item.get("discipline_id", "")) for item in disciplines if isinstance(item, dict)
    ]
    if len(family_ids) != 8 or len(set(family_ids)) != 8 or any(not value for value in family_ids):
        issues.append("large-scale-production.json family IDs must be unique and non-empty")
    if len(discipline_ids) != 39 or len(set(discipline_ids)) != 39 or any(not value for value in discipline_ids):
        issues.append("large-scale-production.json discipline IDs must be unique and non-empty")
    for family in families:
        if not isinstance(family, dict):
            issues.append("large-scale-production.json family entries must be objects")
            continue
        index_path = resolve_inside(root, family.get("index_path"))
        if index_path is None or not index_path.is_file():
            issues.append(f"large-scale family index is unsafe or missing: {family.get('index_path')!r}")
        expected = {
            item.get("discipline_id") for item in disciplines
            if isinstance(item, dict) and item.get("family_id") == family.get("family_id")
        }
        declared = set(family.get("discipline_ids", [])) if isinstance(family.get("discipline_ids"), list) else set()
        if declared != expected:
            issues.append(f"{family.get('family_id')}: family discipline_ids differ from catalog entries")
    for field in ("discipline_decomposition", "governance_model", "spec_template", "materialization_tool"):
        target = resolve_inside(root, profile.get(field))
        if target is None or not target.is_file():
            issues.append(f"large-scale-production.json {field} is unsafe or missing")
    required = profile.get("required_registers")
    if not isinstance(required, list) or set(required) != set(LARGE_SCALE_ADDITIONAL_CSV_SCHEMAS):
        issues.append("large-scale-production.json required_registers must exactly declare the large-scale CSV contracts")
    return profile


def validate_structure(root: Path) -> tuple[
    dict[str, Any], dict[str, Any], dict[str, list[dict[str, str]]], list[str], list[str]
]:
    issues: list[str] = []
    warnings: list[str] = []
    profile = load_profile(root, issues)
    large_profile = load_large_scale_profile(root, profile, issues)
    active_schemas = dict(CSV_SCHEMAS)
    if large_profile:
        active_schemas.update(LARGE_SCALE_OVERRIDE_CSV_SCHEMAS)
        active_schemas.update(LARGE_SCALE_ADDITIONAL_CSV_SCHEMAS)

    path_values: list[tuple[str, object, bool]] = []
    for field in ("authority_roots", "source_roots", "required_registers"):
        values = profile.get(field, [])
        if not isinstance(values, list) or not values:
            issues.append(f"industrial-package.json {field} must be a non-empty array")
            continue
        path_values.extend((f"{field}[]", value, field != "required_registers") for value in values)
    for field in ("deliverables_root", "validation_root"):
        path_values.append((field, profile.get(field), True))

    for label, value, must_be_directory in path_values:
        target = resolve_inside(root, value)
        if target is None:
            issues.append(f"industrial-package.json {label} has an unsafe or empty relative path: {value!r}")
        elif must_be_directory and not target.is_dir():
            issues.append(f"industrial-package.json {label} does not resolve to a project directory: {value!r}")

    declared_registers = profile.get("required_registers", [])
    if isinstance(declared_registers, list):
        missing_schema = sorted(set(active_schemas) - set(declared_registers))
        if missing_schema:
            issues.append(f"required_registers omits industrial contracts: {missing_schema}")

    required_paths = list(FIXED_REQUIRED_PATHS)
    if isinstance(declared_registers, list):
        required_paths.extend(value for value in declared_registers if isinstance(value, str))
    for relative in required_paths:
        target = resolve_inside(root, relative)
        if target is None:
            issues.append(f"unsafe required path: {relative!r}")
        elif not target.is_file():
            issues.append(f"missing required file: {relative}")

    tables: dict[str, list[dict[str, str]]] = {}
    for relative, headers in active_schemas.items():
        target = resolve_inside(root, relative)
        if target is None or not target.is_file():
            continue
        rows = read_csv(target, headers, issues)
        tables[relative] = rows
        id_column = headers[0]
        values = [row.get(id_column, "").strip() for row in rows]
        if any(not value for value in values):
            issues.append(f"{relative}: every populated row requires {id_column}")
        duplicates = sorted({value for value in values if value and values.count(value) > 1})
        if duplicates:
            issues.append(f"{relative}: duplicate {id_column} values {duplicates}")

    scan_roots: list[Path] = []
    for relative in profile.get("source_roots", []) if isinstance(profile.get("source_roots"), list) else []:
        target = resolve_inside(root, relative)
        if target and target.exists():
            scan_roots.append(target)
    scan_roots.append(root / "industrial-package.json")
    reusable_template_paths: set[Path] = set()
    if large_profile:
        template_path = resolve_inside(root, large_profile.get("spec_template"))
        if template_path is not None:
            reusable_template_paths.add(template_path)
    seen: set[Path] = set()
    for scan_root in scan_roots:
        candidates = [scan_root] if scan_root.is_file() else scan_root.rglob("*")
        for path in candidates:
            if (
                not path.is_file() or path in seen or path in reusable_template_paths
                or path.suffix.lower() not in TEXT_SUFFIXES
            ):
                continue
            seen.add(path)
            try:
                content = path.read_text(encoding="utf-8-sig")
            except (OSError, UnicodeDecodeError):
                continue
            if re.search(r"\{\{[A-Z0-9_]+\}\}", content):
                issues.append(f"unresolved template placeholder in {path.relative_to(root).as_posix()}")

    if profile.get("status") not in {"Candidate", "Provisional", "Accepted"}:
        warnings.append("industrial-package.json status should normally be Candidate, Provisional, or Accepted")
    if profile.get("status") == "Accepted":
        acceptance_evidence = profile.get("acceptance_evidence")
        if not isinstance(acceptance_evidence, list) or not acceptance_evidence:
            issues.append("industrial-package.json Accepted status requires acceptance_evidence")
        else:
            for value in acceptance_evidence:
                target = resolve_inside(root, value)
                if target is None or not target.is_file():
                    issues.append(f"industrial-package.json acceptance evidence is unsafe or missing: {value!r}")
    requested_formats = profile.get("requested_output_formats")
    if not isinstance(requested_formats, list) or not requested_formats:
        issues.append("industrial-package.json requested_output_formats must be a non-empty array")
    else:
        unsupported = sorted({str(value).lower().lstrip(".") for value in requested_formats} - SUPPORTED_DELIVERY_FORMATS)
        if unsupported:
            issues.append(f"industrial-package.json requests unsupported formats without validators: {unsupported}")
    if large_profile:
        decomposition_relative = str(large_profile.get("discipline_decomposition", ""))
        decomposition = tables.get(decomposition_relative, [])
        expected_ids = {
            str(item.get("discipline_id", ""))
            for item in large_profile.get("disciplines", []) if isinstance(item, dict)
        }
        actual_ids = {row.get("DisciplineID", "") for row in decomposition}
        if actual_ids != expected_ids:
            issues.append("discipline-decomposition.csv rows must exactly match the 39 catalog capabilities")
        known_families = {
            str(item.get("family_id", ""))
            for item in large_profile.get("families", []) if isinstance(item, dict)
        }
        for index, row in enumerate(decomposition, start=2):
            discipline_id = row.get("DisciplineID", "")
            if row.get("FamilyID") not in known_families:
                issues.append(f"{decomposition_relative}:{index}: unknown FamilyID")
            parent = resolve_authority_inside(root, row.get("ParentAuthority"))
            canonical = resolve_authority_inside(root, row.get("CanonicalPath"))
            proposed = resolve_inside(root, row.get("ProposedSpecPath"))
            if parent is None or not parent.is_file():
                issues.append(f"{decomposition_relative}:{index}: ParentAuthority is unsafe or missing")
            if canonical is None or not canonical.is_file():
                issues.append(f"{decomposition_relative}:{index}: CanonicalPath is unsafe or missing")
            if proposed is None or proposed.suffix.lower() != ".md":
                issues.append(f"{decomposition_relative}:{index}: ProposedSpecPath must be a safe Markdown path")
            materialization = row.get("MaterializationStatus")
            if materialization == "Inline":
                if row.get("CanonicalPath") != row.get("ParentAuthority"):
                    issues.append(f"{decomposition_relative}:{index}: Inline row must use ParentAuthority as CanonicalPath")
            elif materialization == "Materialized":
                if row.get("CanonicalPath") != row.get("ProposedSpecPath") or proposed is None or not proposed.is_file():
                    issues.append(f"{decomposition_relative}:{index}: Materialized row must point to an existing ProposedSpecPath")
            else:
                issues.append(f"{decomposition_relative}:{index}: invalid MaterializationStatus {materialization!r}")
            if row.get("NumericalRelationship") not in {"Direct", "Indirect", "None"}:
                issues.append(f"{decomposition_relative}:{index}: invalid NumericalRelationship")
            if row.get("Applicability") not in {"Required", "Review", "Deferred", "Not applicable"}:
                issues.append(f"{decomposition_relative}:{index}: invalid Applicability")
            if not discipline_id:
                issues.append(f"{decomposition_relative}:{index}: missing DisciplineID")
    return profile, large_profile, tables, issues, warnings


def require_fields(relative: str, rows: list[dict[str, str]], fields: list[str], issues: list[str]) -> None:
    for index, row in enumerate(rows, start=2):
        missing = [field for field in fields if not row.get(field, "").strip()]
        if missing:
            issues.append(f"{relative}:{index}: required fields are blank: {missing}")


def load_id_set(root: Path, relative: str, id_column: str, issues: list[str]) -> set[str]:
    target = resolve_inside(root, relative)
    if target is None or not target.is_file():
        issues.append(f"missing reference register: {relative}")
        return set()
    try:
        with target.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            if id_column not in (reader.fieldnames or []):
                issues.append(f"{relative}: missing reference ID column {id_column}")
                return set()
            return {row.get(id_column, "").strip() for row in reader if row.get(id_column, "").strip()}
    except (OSError, csv.Error) as error:
        issues.append(f"{relative}: cannot read reference register: {error}")
        return set()


def validate_id_refs(relative: str, row_number: int, field: str, value: str, known: set[str], issues: list[str]) -> None:
    unknown = sorted(set(split_refs(value)) - known)
    if unknown:
        issues.append(f"{relative}:{row_number}: unknown {field} refs {unknown}")


def validate_id_or_path_refs(root: Path, relative: str, row_number: int, field: str, value: str, known: set[str], issues: list[str]) -> None:
    unknown: list[str] = []
    for ref in split_refs(value):
        if ref in known:
            continue
        target = resolve_inside(root, ref)
        if target is None or not target.is_file():
            unknown.append(ref)
    if unknown:
        issues.append(f"{relative}:{row_number}: unknown or missing {field} refs {sorted(unknown)}")


def validate_evidence_path(root: Path, relative: str, row_number: int, value: str, issues: list[str]) -> None:
    refs = split_refs(value)
    if not refs:
        issues.append(f"{relative}:{row_number}: Verified/Accepted claim requires repository-local evidence refs")
        return
    for ref in refs:
        target = resolve_inside(root, ref)
        if target is None or not target.is_file():
            issues.append(f"{relative}:{row_number}: evidence path is unsafe or missing: {ref!r}")
        elif target.stat().st_size == 0:
            issues.append(f"{relative}:{row_number}: evidence file is empty: {ref!r}")


def graph_cycle(nodes: set[str], edges: dict[str, set[str]]) -> list[str] | None:
    visiting: set[str] = set()
    visited: set[str] = set()
    trail: list[str] = []

    def visit(node: str) -> list[str] | None:
        if node in visiting:
            start = trail.index(node)
            return trail[start:] + [node]
        if node in visited:
            return None
        visiting.add(node)
        trail.append(node)
        for dependency in sorted(edges.get(node, set())):
            found = visit(dependency)
            if found:
                return found
        trail.pop()
        visiting.remove(node)
        visited.add(node)
        return None

    for node in sorted(nodes):
        found = visit(node)
        if found:
            return found
    return None


def validate_large_scale_content(
    root: Path, tables: dict[str, list[dict[str, str]]]
) -> tuple[list[str], list[str]]:
    issues: list[str] = []
    warnings: list[str] = []
    unresolved_marker = "requires project evidence before content acceptance"
    docs_root = root / "docs"
    if docs_root.is_dir():
        for path in docs_root.rglob("*.md"):
            try:
                if unresolved_marker in path.read_text(encoding="utf-8-sig"):
                    issues.append(
                        f"{path.relative_to(root).as_posix()}: unresolved Candidate fields remain before the large-scale content gate"
                    )
            except (OSError, UnicodeDecodeError):
                issues.append(f"{path.relative_to(root).as_posix()}: cannot inspect content-gate text")
    decomposition_path = "data/authoring/discipline-decomposition.csv"
    decomposition = tables.get(decomposition_path, [])
    requirements = tables.get("data/authoring/requirements.csv", [])
    tests = tables.get("data/authoring/qa-cases.csv", [])
    goals = tables.get("data/authoring/product-goals.csv", [])
    systems = tables.get("data/authoring/feature-system-catalog.csv", [])
    families = tables.get("data/authoring/parameter-families.csv", [])
    impacts = tables.get("data/authoring/parameter-impact-matrix.csv", [])
    curves = tables.get("data/authoring/experience-curves.csv", [])
    tuning = tables.get("data/authoring/tuning-experiments.csv", [])
    versions = tables.get("data/authoring/numeric-version-manifest.csv", [])
    parameters = tables.get("data/authoring/parameters.csv", [])
    telemetry = tables.get("data/authoring/telemetry-events.csv", [])
    simulations = tables.get("data/authoring/simulation-scenarios.csv", [])
    datasets = tables.get("data/dataset-registry.csv", [])
    qa_cases = tables.get("data/authoring/qa-cases.csv", [])

    for relative, rows in [
        ("data/authoring/feature-system-catalog.csv", systems),
        ("data/authoring/parameter-families.csv", families),
        ("data/authoring/parameter-impact-matrix.csv", impacts),
        ("data/authoring/experience-curves.csv", curves),
        ("data/authoring/telemetry-events.csv", telemetry),
        ("data/dataset-registry.csv", datasets),
        ("data/authoring/tuning-experiments.csv", tuning),
        ("data/authoring/numeric-version-manifest.csv", versions),
    ]:
        if not rows:
            issues.append(f"{relative}: large-scale content gate requires at least one meaningful row")

    discipline_ids = {row.get("DisciplineID", "") for row in decomposition}
    requirement_ids = {row.get("RequirementID", "") for row in requirements}
    test_ids = {row.get("TestID", "") for row in tests}
    goal_ids = {row.get("ProductGoalID", "") for row in goals}
    system_ids = {row.get("SystemID", "") for row in systems}
    family_ids = {row.get("ParameterFamilyID", "") for row in families}
    parameter_ids = {row.get("ParameterID", "") for row in parameters}
    telemetry_ids = {row.get("EventID", "") for row in telemetry}
    simulation_ids = {row.get("SimulationID", "") for row in simulations}
    curve_ids = {row.get("CurveID", "") for row in curves}
    version_ids = {row.get("VersionID", "") for row in versions}
    version_by_id = {row.get("VersionID", ""): row for row in versions}
    simulation_by_id = {row.get("SimulationID", ""): row for row in simulations}
    experiment_ids = {row.get("ExperimentID", "") for row in tuning}

    for index, row in enumerate(decomposition, start=2):
        applicability = row.get("Applicability", "")
        if applicability == "Review":
            issues.append(f"{decomposition_path}:{index}: content gate requires Applicability resolution")
        if applicability in {"Deferred", "Not applicable"} and not row.get("ApplicabilityRationale", "").strip():
            issues.append(f"{decomposition_path}:{index}: {applicability} requires ApplicabilityRationale")
        if applicability == "Required":
            required_fields = [
                "Purpose", "AuthorityBoundary", "OwnerHat", "ReviewerHats", "DataDomains",
                "UpstreamRefs", "DownstreamRefs", "NumericalRelationship", "NumericalRationale",
                "RequirementRefs", "TestRefs",
            ]
            missing = [field for field in required_fields if not row.get(field, "").strip()]
            if missing:
                issues.append(f"{decomposition_path}:{index}: Required capability has blank fields {missing}")
            validate_id_refs(decomposition_path, index, "RequirementRefs", row.get("RequirementRefs", ""), requirement_ids, issues)
            validate_id_refs(decomposition_path, index, "TestRefs", row.get("TestRefs", ""), test_ids, issues)
            validate_id_refs(decomposition_path, index, "ParameterFamilyRefs", row.get("ParameterFamilyRefs", ""), family_ids, issues)
            validate_id_refs(decomposition_path, index, "ExperienceCurveRefs", row.get("ExperienceCurveRefs", ""), curve_ids, issues)
            numerical_relationship = row.get("NumericalRelationship")
            parameter_refs = row.get("ParameterFamilyRefs", "").strip()
            curve_refs = row.get("ExperienceCurveRefs", "").strip()
            if numerical_relationship == "Direct" and (not parameter_refs or not curve_refs):
                issues.append(f"{decomposition_path}:{index}: Direct numerical relationship requires ParameterFamilyRefs and ExperienceCurveRefs")
            if numerical_relationship == "Indirect" and not (parameter_refs or curve_refs):
                issues.append(f"{decomposition_path}:{index}: Indirect numerical relationship requires a parameter-family or experience-curve reference")
            for field in ("UpstreamRefs", "DownstreamRefs"):
                declaration = row.get(field, "").strip()
                if declaration.lower() != "none":
                    validate_id_refs(decomposition_path, index, field, declaration, discipline_ids, issues)

    require_fields(
        "data/authoring/feature-system-catalog.csv", systems,
        ["SystemID", "DisciplineID", "SystemName", "PlayerOutcomeRefs", "RequirementRefs", "StateOwner", "RuleAuthority", "DataAuthority", "Dependencies", "ReviewerHats", "Status", "Depth", "Acceptance", "TestRefs"],
        issues,
    )
    for index, row in enumerate(systems, start=2):
        validate_id_refs("data/authoring/feature-system-catalog.csv", index, "DisciplineID", row.get("DisciplineID", ""), discipline_ids, issues)
        validate_id_refs("data/authoring/feature-system-catalog.csv", index, "PlayerOutcomeRefs", row.get("PlayerOutcomeRefs", ""), goal_ids, issues)
        validate_id_refs("data/authoring/feature-system-catalog.csv", index, "RequirementRefs", row.get("RequirementRefs", ""), requirement_ids, issues)
        validate_id_refs("data/authoring/feature-system-catalog.csv", index, "ParameterFamilyRefs", row.get("ParameterFamilyRefs", ""), family_ids, issues)
        if row.get("Dependencies", "").strip().lower() != "none":
            validate_id_refs("data/authoring/feature-system-catalog.csv", index, "Dependencies", row.get("Dependencies", ""), system_ids, issues)
        validate_id_refs("data/authoring/feature-system-catalog.csv", index, "TestRefs", row.get("TestRefs", ""), test_ids, issues)
        validate_id_or_path_refs(root, "data/authoring/feature-system-catalog.csv", index, "RuleAuthority", row.get("RuleAuthority", ""), set(), issues)
        validate_id_or_path_refs(root, "data/authoring/feature-system-catalog.csv", index, "DataAuthority", row.get("DataAuthority", ""), parameter_ids | {item.get("DatasetID", "") for item in datasets}, issues)

    require_fields(
        "data/authoring/parameter-families.csv", families,
        ["ParameterFamilyID", "Name", "Domain", "OwnerHat", "CanonicalSource", "PlayerOutcomeRefs", "RequirementRefs", "AffectedDisciplineRefs", "AffectedSystemRefs", "FormulaAuthority", "Units", "TelemetryRefs", "SimulationRefs", "Guardrails", "RollbackValues", "Status", "Version"],
        issues,
    )
    family_edges: dict[str, set[str]] = {}
    for index, row in enumerate(families, start=2):
        family_id = row.get("ParameterFamilyID", "")
        upstream = set(split_refs(row.get("UpstreamFamilyRefs", "")))
        family_edges[family_id] = upstream
        validate_id_refs("data/authoring/parameter-families.csv", index, "UpstreamFamilyRefs", row.get("UpstreamFamilyRefs", ""), family_ids, issues)
        validate_id_refs("data/authoring/parameter-families.csv", index, "DownstreamFamilyRefs", row.get("DownstreamFamilyRefs", ""), family_ids, issues)
        validate_id_refs("data/authoring/parameter-families.csv", index, "AffectedDisciplineRefs", row.get("AffectedDisciplineRefs", ""), discipline_ids, issues)
        validate_id_refs("data/authoring/parameter-families.csv", index, "AffectedSystemRefs", row.get("AffectedSystemRefs", ""), system_ids, issues)
        validate_id_refs("data/authoring/parameter-families.csv", index, "TelemetryRefs", row.get("TelemetryRefs", ""), telemetry_ids, issues)
        validate_id_refs("data/authoring/parameter-families.csv", index, "SimulationRefs", row.get("SimulationRefs", ""), simulation_ids, issues)
        validate_id_or_path_refs(root, "data/authoring/parameter-families.csv", index, "CanonicalSource", row.get("CanonicalSource", ""), set(), issues)
        validate_id_or_path_refs(root, "data/authoring/parameter-families.csv", index, "FormulaAuthority", row.get("FormulaAuthority", ""), set(), issues)
    cycle = graph_cycle(family_ids, family_edges)
    if cycle:
        issues.append(f"data/authoring/parameter-families.csv: dependency cycle {' -> '.join(cycle)}")

    parameter_edges: dict[str, set[str]] = {}
    for index, row in enumerate(parameters, start=2):
        parameter_id = row.get("ParameterID", "")
        dependencies = set(split_refs(row.get("DependsOn", "")))
        parameter_edges[parameter_id] = dependencies
        validate_id_refs("data/authoring/parameters.csv", index, "ParameterFamilyID", row.get("ParameterFamilyID", ""), family_ids, issues)
        validate_id_refs("data/authoring/parameters.csv", index, "DependsOn", row.get("DependsOn", ""), parameter_ids, issues)
        validate_id_refs("data/authoring/parameters.csv", index, "ExperienceCurveRefs", row.get("ExperienceCurveRefs", ""), curve_ids, issues)
        formula_refs = set(re.findall(r"\$\{([^}]+)\}", row.get("Formula", "")))
        undeclared = sorted(formula_refs - dependencies)
        if undeclared:
            issues.append(f"data/authoring/parameters.csv:{index}: Formula references parameters absent from DependsOn {undeclared}")
        numeric_fields = {
            field: row.get(field, "").strip() for field in ("Minimum", "Maximum", "Default", "Value")
        }
        if any(numeric_fields.values()):
            try:
                numeric = {key: float(value) for key, value in numeric_fields.items() if value}
            except ValueError:
                issues.append(f"data/authoring/parameters.csv:{index}: numeric range/value fields must parse as numbers")
            else:
                minimum = numeric.get("Minimum")
                maximum = numeric.get("Maximum")
                if minimum is not None and maximum is not None and minimum > maximum:
                    issues.append(f"data/authoring/parameters.csv:{index}: Minimum exceeds Maximum")
                for field in ("Default", "Value"):
                    value = numeric.get(field)
                    if value is not None and minimum is not None and value < minimum:
                        issues.append(f"data/authoring/parameters.csv:{index}: {field} is below Minimum")
                    if value is not None and maximum is not None and value > maximum:
                        issues.append(f"data/authoring/parameters.csv:{index}: {field} exceeds Maximum")
        if row.get("Status", "").strip().lower() in VERIFIED_STATES:
            validate_evidence_path(root, "data/authoring/parameters.csv", index, row.get("AuditEvidenceRefs", ""), issues)
    cycle = graph_cycle(parameter_ids, parameter_edges)
    if cycle:
        issues.append(f"data/authoring/parameters.csv: dependency cycle {' -> '.join(cycle)}")

    parameter_set_path = root / "data/authoring/parameters.csv"
    parameter_set_hash = sha256(parameter_set_path) if parameter_set_path.is_file() else ""
    for index, row in enumerate(simulations, start=2):
        for field in ("ParameterSetHash", "FormulaSchemaHash"):
            if not re.fullmatch(r"[0-9a-fA-F]{64}", row.get(field, "")):
                issues.append(f"data/authoring/simulation-scenarios.csv:{index}: {field} must be SHA-256")
        if row.get("ParameterSetHash", "").lower() != parameter_set_hash:
            issues.append(f"data/authoring/simulation-scenarios.csv:{index}: ParameterSetHash does not match parameters.csv")
        if row.get("FormulaSchemaVersion", "") not in {
            item.get("FormulaSchemaVersion", "") for item in versions
        }:
            issues.append(f"data/authoring/simulation-scenarios.csv:{index}: FormulaSchemaVersion is not declared by a numeric version")

    require_fields(
        "data/authoring/telemetry-events.csv", telemetry,
        ["EventID", "RequirementRefs", "Trigger", "Properties", "SchemaVersion", "SchemaHash", "PrivacyClass", "ConsentRequirement", "Sampling", "RetentionPolicy", "Version", "OwnerHat", "Status", "Validation"],
        issues,
    )
    for index, row in enumerate(telemetry, start=2):
        if not re.fullmatch(r"[0-9a-fA-F]{64}", row.get("SchemaHash", "")):
            issues.append(f"data/authoring/telemetry-events.csv:{index}: SchemaHash must be SHA-256")
        validate_id_refs("data/authoring/telemetry-events.csv", index, "ExperimentRefs", row.get("ExperimentRefs", ""), experiment_ids, issues)

    require_fields(
        "data/dataset-registry.csv", datasets,
        ["DatasetID", "AuthorityPath", "SchemaHash", "DatasetHash", "Status", "OwnerHat", "Generator", "ValidationCommand", "DriftMetric", "DriftThreshold", "RollbackTarget", "RollbackProcedure"],
        issues,
    )
    for index, row in enumerate(datasets, start=2):
        for field in ("SchemaHash", "DatasetHash"):
            if not re.fullmatch(r"[0-9a-fA-F]{64}", row.get(field, "")):
                issues.append(f"data/dataset-registry.csv:{index}: {field} must be SHA-256")
        authority_path = resolve_inside(root, row.get("AuthorityPath", ""))
        if authority_path is not None and authority_path.is_file() and re.fullmatch(r"[0-9a-fA-F]{64}", row.get("DatasetHash", "")):
            if row.get("DatasetHash", "").lower() != sha256(authority_path):
                issues.append(f"data/dataset-registry.csv:{index}: DatasetHash does not match AuthorityPath")
        if row.get("RollbackTarget", "") not in version_ids:
            issues.append(f"data/dataset-registry.csv:{index}: unknown RollbackTarget {row.get('RollbackTarget')!r}")
        if resolve_inside(root, row.get("DriftReportPath", "")) is None:
            issues.append(f"data/dataset-registry.csv:{index}: DriftReportPath must be a safe project-relative path")

    version_hashes = {
        row.get("VersionID", ""): row.get("ParameterSetHash", "").lower() for row in versions
    }
    for index, row in enumerate(qa_cases, start=2):
        parameter_set_ref = row.get("ParameterSetRef", "").strip()
        parameter_hash = row.get("ParameterSetHash", "").strip().lower()
        if parameter_set_ref:
            if parameter_set_ref not in version_hashes:
                issues.append(f"data/authoring/qa-cases.csv:{index}: unknown ParameterSetRef {parameter_set_ref!r}")
            if not re.fullmatch(r"[0-9a-f]{64}", parameter_hash):
                issues.append(f"data/authoring/qa-cases.csv:{index}: ParameterSetHash must be SHA-256")
            elif parameter_set_ref in version_hashes and parameter_hash != version_hashes[parameter_set_ref]:
                issues.append(f"data/authoring/qa-cases.csv:{index}: ParameterSetHash differs from numeric version")

    require_fields(
        "data/authoring/parameter-impact-matrix.csv", impacts,
        ["ImpactID", "FromParameterID", "ParameterFamilyID", "AffectedDisciplineID", "AffectedSystemID", "Relation", "Direction", "ExpectedPlayerEffect", "Sensitivity", "RiskLevel", "SimulationRefs", "TelemetryRefs", "RegressionTestRefs", "DecisionOwner", "Status"],
        issues,
    )
    for index, row in enumerate(impacts, start=2):
        validate_id_refs("data/authoring/parameter-impact-matrix.csv", index, "FromParameterID", row.get("FromParameterID", ""), parameter_ids, issues)
        validate_id_refs("data/authoring/parameter-impact-matrix.csv", index, "ToParameterID", row.get("ToParameterID", ""), parameter_ids, issues)
        validate_id_refs("data/authoring/parameter-impact-matrix.csv", index, "ParameterFamilyID", row.get("ParameterFamilyID", ""), family_ids, issues)
        validate_id_refs("data/authoring/parameter-impact-matrix.csv", index, "AffectedDisciplineID", row.get("AffectedDisciplineID", ""), discipline_ids, issues)
        validate_id_refs("data/authoring/parameter-impact-matrix.csv", index, "AffectedSystemID", row.get("AffectedSystemID", ""), system_ids, issues)
        validate_id_refs("data/authoring/parameter-impact-matrix.csv", index, "SimulationRefs", row.get("SimulationRefs", ""), simulation_ids, issues)
        validate_id_refs("data/authoring/parameter-impact-matrix.csv", index, "TelemetryRefs", row.get("TelemetryRefs", ""), telemetry_ids, issues)
        validate_id_refs("data/authoring/parameter-impact-matrix.csv", index, "RegressionTestRefs", row.get("RegressionTestRefs", ""), test_ids, issues)

    require_fields(
        "data/authoring/experience-curves.csv", curves,
        ["CurveID", "CurveType", "PlayerSegment", "Window", "Denominator", "HorizontalAxis", "VerticalMetric", "TargetShape", "TargetRange", "ParameterFamilyRefs", "TelemetryMetricRefs", "SimulationRefs", "SuccessGuardrails", "FailureSignals", "OwnerHat", "Status", "Version"],
        issues,
    )
    for index, row in enumerate(curves, start=2):
        validate_id_refs("data/authoring/experience-curves.csv", index, "ParameterFamilyRefs", row.get("ParameterFamilyRefs", ""), family_ids, issues)
        validate_id_refs("data/authoring/experience-curves.csv", index, "TelemetryMetricRefs", row.get("TelemetryMetricRefs", ""), telemetry_ids, issues)
        validate_id_refs("data/authoring/experience-curves.csv", index, "SimulationRefs", row.get("SimulationRefs", ""), simulation_ids, issues)
        if row.get("ObservedValue", "").strip():
            validate_evidence_path(root, "data/authoring/experience-curves.csv", index, row.get("ObservedEvidenceRefs", ""), issues)
        elif row.get("ObservedEvidenceRefs", "").strip():
            issues.append(f"data/authoring/experience-curves.csv:{index}: observed evidence cannot exist without ObservedValue")

    require_fields(
        "data/authoring/tuning-experiments.csv", tuning,
        ["ExperimentID", "Hypothesis", "BaselineVersion", "ParameterSetHash", "FormulaSchemaVersion", "Seed", "IndependentParameterFamily", "Scenarios", "MetricRefs", "SuccessGuardrails", "RegressionTolerance", "StopConditions", "RollbackTrigger", "RollbackValues", "TelemetryRefs", "TestRefs", "OwnerHat", "Status", "Limitations"],
        issues,
    )
    for index, row in enumerate(tuning, start=2):
        baseline_version = row.get("BaselineVersion", "")
        if baseline_version not in version_ids:
            issues.append(f"data/authoring/tuning-experiments.csv:{index}: unknown BaselineVersion {baseline_version!r}")
        elif row.get("FormulaSchemaVersion", "") != version_by_id[baseline_version].get("FormulaSchemaVersion", ""):
            issues.append(f"data/authoring/tuning-experiments.csv:{index}: FormulaSchemaVersion differs from BaselineVersion")
        validate_id_refs("data/authoring/tuning-experiments.csv", index, "IndependentParameterFamily", row.get("IndependentParameterFamily", ""), family_ids, issues)
        validate_id_refs("data/authoring/tuning-experiments.csv", index, "ControlledFamilyRefs", row.get("ControlledFamilyRefs", ""), family_ids, issues)
        validate_id_refs("data/authoring/tuning-experiments.csv", index, "Scenarios", row.get("Scenarios", ""), simulation_ids, issues)
        validate_id_refs("data/authoring/tuning-experiments.csv", index, "TelemetryRefs", row.get("TelemetryRefs", ""), telemetry_ids, issues)
        validate_id_refs("data/authoring/tuning-experiments.csv", index, "TestRefs", row.get("TestRefs", ""), test_ids, issues)
        if not re.fullmatch(r"[0-9a-fA-F]{64}", row.get("ParameterSetHash", "")):
            issues.append(f"data/authoring/tuning-experiments.csv:{index}: ParameterSetHash must be SHA-256")
        elif row.get("ParameterSetHash", "").lower() != parameter_set_hash:
            issues.append(f"data/authoring/tuning-experiments.csv:{index}: ParameterSetHash does not match parameters.csv")
        if row.get("Status", "").strip().lower() in VERIFIED_STATES:
            validate_evidence_path(root, "data/authoring/tuning-experiments.csv", index, row.get("EvidenceRefs", ""), issues)

    require_fields(
        "data/authoring/numeric-version-manifest.csv", versions,
        ["VersionID", "EffectiveStage", "ParameterSetPath", "ParameterSetHash", "FormulaSchemaVersion", "DatasetRefs", "SimulationRefs", "TelemetryRefs", "DriftReportPath", "MigrationPath", "RollbackTarget", "Status", "OwnerHat"],
        issues,
    )
    for index, row in enumerate(versions, start=2):
        parent = row.get("ParentVersion", "").strip()
        rollback = row.get("RollbackTarget", "").strip()
        if parent and parent not in version_ids:
            issues.append(f"data/authoring/numeric-version-manifest.csv:{index}: unknown ParentVersion {parent!r}")
        if rollback and rollback not in version_ids:
            issues.append(f"data/authoring/numeric-version-manifest.csv:{index}: unknown RollbackTarget {rollback!r}")
        if not re.fullmatch(r"[0-9a-fA-F]{64}", row.get("ParameterSetHash", "")):
            issues.append(f"data/authoring/numeric-version-manifest.csv:{index}: ParameterSetHash must be SHA-256")
        parameter_path = resolve_inside(root, row.get("ParameterSetPath", ""))
        validate_id_or_path_refs(root, "data/authoring/numeric-version-manifest.csv", index, "ParameterSetPath", row.get("ParameterSetPath", ""), set(), issues)
        if parameter_path is not None and parameter_path.is_file() and re.fullmatch(r"[0-9a-fA-F]{64}", row.get("ParameterSetHash", "")):
            if row.get("ParameterSetHash", "").lower() != sha256(parameter_path):
                issues.append(f"data/authoring/numeric-version-manifest.csv:{index}: ParameterSetHash does not match ParameterSetPath")
        validate_id_refs("data/authoring/numeric-version-manifest.csv", index, "SimulationRefs", row.get("SimulationRefs", ""), simulation_ids, issues)
        validate_id_refs("data/authoring/numeric-version-manifest.csv", index, "TelemetryRefs", row.get("TelemetryRefs", ""), telemetry_ids, issues)
        validate_id_refs("data/authoring/numeric-version-manifest.csv", index, "DatasetRefs", row.get("DatasetRefs", ""), {item.get("DatasetID", "") for item in datasets}, issues)
        for field in ("DriftReportPath", "MigrationPath"):
            if resolve_inside(root, row.get(field, "")) is None:
                issues.append(f"data/authoring/numeric-version-manifest.csv:{index}: {field} must be a safe project-relative path")
        for simulation_ref in split_refs(row.get("SimulationRefs", "")):
            simulation = simulation_by_id.get(simulation_ref)
            if simulation and simulation.get("FormulaSchemaVersion", "") != row.get("FormulaSchemaVersion", ""):
                issues.append(f"data/authoring/numeric-version-manifest.csv:{index}: FormulaSchemaVersion differs from {simulation_ref}")
        if row.get("Status", "").strip().lower() in VERIFIED_STATES:
            validate_evidence_path(root, "data/authoring/numeric-version-manifest.csv", index, row.get("EvidenceRefs", ""), issues)

    for relative in ("data/authoring/economy-flows.csv", "data/authoring/reward-drops.csv", "data/authoring/monetization-conditions.csv"):
        if not tables.get(relative):
            warnings.append(f"{relative}: empty; keep its capability Deferred/Not applicable or populate it before a dependent gate")
    return issues, warnings


def validate_content(
    root: Path, tables: dict[str, list[dict[str, str]]], large_profile: dict[str, Any] | None = None
) -> tuple[list[str], list[str], dict[str, int]]:
    issues: list[str] = []
    warnings: list[str] = []
    required_nonempty = [
        "data/authoring/product-goals.csv",
        "data/authoring/requirements.csv",
        "data/authoring/parameters.csv",
        "data/authoring/qa-cases.csv",
        "docs/execution-plan/traceability.csv",
    ]
    for relative in required_nonempty:
        if not tables.get(relative):
            issues.append(f"{relative}: content gate requires at least one meaningful row")

    product_goals = tables.get("data/authoring/product-goals.csv", [])
    requirements = tables.get("data/authoring/requirements.csv", [])
    parameters = tables.get("data/authoring/parameters.csv", [])
    content_rows = tables.get("data/authoring/content-register.csv", [])
    qa_cases = tables.get("data/authoring/qa-cases.csv", [])
    telemetry_rows = tables.get("data/authoring/telemetry-events.csv", [])
    simulation_rows = tables.get("data/authoring/simulation-scenarios.csv", [])
    dataset_rows = tables.get("data/dataset-registry.csv", [])
    source_rows = tables.get("data/source-register.csv", [])
    gate_decisions = tables.get("data/authoring/gate-decisions.csv", [])
    traces = tables.get("docs/execution-plan/traceability.csv", [])
    require_fields(
        "data/authoring/product-goals.csv", product_goals,
        ["ProductGoalID", "Type", "Statement", "PlayerObservableOutcome", "Status", "Acceptance", "TestRefs", "Owner", "SourceDocument"],
        issues,
    )
    require_fields(
        "data/authoring/requirements.csv", requirements,
        ["RequirementID", "Module", "Priority", "Status", "Requirement", "Acceptance", "TestRefs", "WorkPackageRefs", "Owner", "SourceDocument"],
        issues,
    )
    require_fields(
        "data/authoring/parameters.csv", parameters,
        (
            ["ParameterID", "ParameterFamilyID", "Module", "Name", "ValueType", "Unit", "Status", "DesignRationale", "SourceAuthority", "ValidationMethod", "OwnerHat", "EffectiveVersion", "Rollback"]
            if large_profile else
            ["ParameterID", "Module", "Name", "Unit", "Status", "DesignRationale", "Source", "ValidationMethod", "Owner"]
        ),
        issues,
    )
    require_fields(
        "data/authoring/qa-cases.csv", qa_cases,
        ["TestID", "RequirementRefs", "Priority", "TestType", "Preconditions", "Steps", "ExpectedResult", "Status", "OwnerHat" if large_profile else "Owner"],
        issues,
    )
    require_fields(
        "data/authoring/content-register.csv", content_rows,
        ["ContentID", "Domain", "ContentType", "SourceRequirementRefs", "ScopeStatus", "ProductionStatus", "Version", "Owner", "Acceptance"],
        issues,
    )
    require_fields(
        "data/authoring/telemetry-events.csv", telemetry_rows,
        ["EventID", "RequirementRefs", "Trigger", "Properties", "PrivacyClass", "Sampling", "OwnerHat" if large_profile else "Owner", "Status", "Validation"],
        issues,
    )
    require_fields(
        "data/authoring/simulation-scenarios.csv", simulation_rows,
        ["SimulationID", "Hypothesis", "ParameterRefs", "Seed", "Iterations", "Scenarios", "Metrics", "SuccessGuardrails", "StopConditions", "EvidenceState", "OwnerHat" if large_profile else "Owner", "Limitations"],
        issues,
    )
    require_fields(
        "data/dataset-registry.csv", dataset_rows,
        ["DatasetID", "AuthorityPath", "Status", "OwnerHat" if large_profile else "Owner", "ValidationCommand"],
        issues,
    )
    require_fields(
        "data/source-register.csv", source_rows,
        ["SourceID", "Domain", "Locator", "Publisher", "AccessedAt", "DataScope", "FactOrInference", "Limitations", "Owner", "Status"],
        issues,
    )
    require_fields(
        "data/authoring/gate-decisions.csv", gate_decisions,
        ["GateDecisionID", "Stage", "Decision", "Status", "DecisionRecordPath", "EvidenceRefs", "Owner", "DecidedAt"],
        issues,
    )
    require_fields(
        "docs/execution-plan/traceability.csv", traces,
        ["TraceID", "PlayerOutcomeRefs", "RequirementRefs", "DesignRefs", "ExecutionPackages", "TestIDs", "Stage", "CoverageStatus"],
        issues,
    )

    product_goal_ids = {row.get("ProductGoalID", "").strip() for row in product_goals}
    requirement_ids = {row.get("RequirementID", "").strip() for row in requirements}
    parameter_ids = {row.get("ParameterID", "").strip() for row in parameters}
    content_ids = {row.get("ContentID", "").strip() for row in content_rows}
    test_ids = {row.get("TestID", "").strip() for row in qa_cases}
    telemetry_ids = {row.get("EventID", "").strip() for row in telemetry_rows}
    dataset_ids = {row.get("DatasetID", "").strip() for row in dataset_rows}
    gate_decision_ids = {row.get("GateDecisionID", "").strip() for row in gate_decisions}
    execution_package_ids = load_id_set(
        root, "docs/execution-plan/work-packages.csv", "ExecutionPackageID", issues
    )
    asset_ids = load_id_set(
        root, "docs/design-materials/registers/asset-register.csv", "AssetID", issues
    )
    ui_component_ids = load_id_set(
        root, "docs/design-materials/registers/ui-component-register.csv", "ComponentID", issues
    )
    audio_ids = load_id_set(
        root, "docs/design-materials/registers/audio-asset-register.csv", "AudioID", issues
    )
    implementation_ids = parameter_ids | content_ids | dataset_ids
    asset_or_ui_ids = asset_ids | ui_component_ids | audio_ids | content_ids
    for index, row in enumerate(product_goals, start=2):
        validate_id_refs(
            "data/authoring/product-goals.csv", index, "TestRefs",
            row.get("TestRefs", ""), test_ids, issues,
        )
        if row.get("Status", "").strip().lower() in VERIFIED_STATES:
            validate_evidence_path(root, "data/authoring/product-goals.csv", index, row.get("EvidenceRefs", ""), issues)
    for relative, rows, ref_field in [
        ("data/authoring/qa-cases.csv", qa_cases, "RequirementRefs"),
        ("docs/execution-plan/traceability.csv", traces, "RequirementRefs"),
    ]:
        for index, row in enumerate(rows, start=2):
            unknown = sorted(set(split_refs(row.get(ref_field, ""))) - requirement_ids)
            if unknown:
                issues.append(f"{relative}:{index}: unknown requirement refs {unknown}")

    for index, row in enumerate(requirements, start=2):
        validate_id_refs(
            "data/authoring/requirements.csv", index, "ProductGoalID",
            row.get("ProductGoalID", ""), product_goal_ids, issues,
        )
        unknown = sorted(set(split_refs(row.get("TestRefs", ""))) - test_ids)
        if unknown:
            issues.append(f"data/authoring/requirements.csv:{index}: unknown test refs {unknown}")
        validate_id_refs(
            "data/authoring/requirements.csv", index, "WorkPackageRefs",
            row.get("WorkPackageRefs", ""), execution_package_ids, issues,
        )
        validate_id_or_path_refs(
            root, "data/authoring/requirements.csv", index, "DataRefs",
            row.get("DataRefs", ""), implementation_ids, issues,
        )
        validate_id_refs(
            "data/authoring/requirements.csv", index, "TelemetryRefs",
            row.get("TelemetryRefs", ""), telemetry_ids, issues,
        )
        if row.get("Status", "").strip().lower() in VERIFIED_STATES:
            validate_evidence_path(root, "data/authoring/requirements.csv", index, row.get("EvidenceRefs", ""), issues)

    for index, row in enumerate(parameters, start=2):
        validate_id_refs(
            "data/authoring/parameters.csv", index, "ImpactRefs",
            row.get("ImpactRefs", ""),
            (
                {item.get("ImpactID", "") for item in tables.get("data/authoring/parameter-impact-matrix.csv", [])}
                if large_profile else requirement_ids
            ),
            issues,
        )
    for index, row in enumerate(content_rows, start=2):
        validate_id_refs(
            "data/authoring/content-register.csv", index, "SourceRequirementRefs",
            row.get("SourceRequirementRefs", ""), requirement_ids, issues,
        )
    for index, row in enumerate(telemetry_rows, start=2):
        validate_id_refs(
            "data/authoring/telemetry-events.csv", index, "RequirementRefs",
            row.get("RequirementRefs", ""), requirement_ids, issues,
        )
    for index, row in enumerate(simulation_rows, start=2):
        validate_id_refs(
            "data/authoring/simulation-scenarios.csv", index, "ParameterRefs",
            row.get("ParameterRefs", ""), parameter_ids, issues,
        )
    for index, row in enumerate(dataset_rows, start=2):
        validate_id_or_path_refs(
            root, "data/dataset-registry.csv", index, "AuthorityPath",
            row.get("AuthorityPath", ""), set(), issues,
        )
    for index, row in enumerate(gate_decisions, start=2):
        validate_id_or_path_refs(
            root, "data/authoring/gate-decisions.csv", index, "DecisionRecordPath",
            row.get("DecisionRecordPath", ""), set(), issues,
        )
        if row.get("Status", "").strip().lower() in VERIFIED_STATES:
            validate_evidence_path(root, "data/authoring/gate-decisions.csv", index, row.get("EvidenceRefs", ""), issues)

    coverage_counts = {state: 0 for state in ("Planned", "Blocked", "Excluded", "Committed", "Complete")}
    full_chain_fields = [
        "PlayerOutcomeRefs", "RequirementRefs", "DesignRefs", "ExecutionPackages",
        "ImplementationOrDataRefs", "AssetOrUIRefs", "TestIDs", "EvidenceRefs", "GateDecision",
    ]
    for index, row in enumerate(traces, start=2):
        status = row.get("CoverageStatus", "").strip()
        if status in coverage_counts:
            coverage_counts[status] += 1
        else:
            issues.append(f"docs/execution-plan/traceability.csv:{index}: invalid CoverageStatus {status!r}")
            continue
        unknown_tests = sorted(set(split_refs(row.get("TestIDs", ""))) - test_ids)
        if unknown_tests:
            issues.append(f"docs/execution-plan/traceability.csv:{index}: unknown test refs {unknown_tests}")
        validate_id_refs(
            "docs/execution-plan/traceability.csv", index, "PlayerOutcomeRefs",
            row.get("PlayerOutcomeRefs", ""), product_goal_ids, issues,
        )
        validate_id_refs(
            "docs/execution-plan/traceability.csv", index, "ExecutionPackages",
            row.get("ExecutionPackages", ""), execution_package_ids, issues,
        )
        validate_id_or_path_refs(
            root, "docs/execution-plan/traceability.csv", index, "DesignRefs",
            row.get("DesignRefs", ""), set(), issues,
        )
        validate_id_or_path_refs(
            root, "docs/execution-plan/traceability.csv", index, "ImplementationOrDataRefs",
            row.get("ImplementationOrDataRefs", ""), implementation_ids, issues,
        )
        validate_id_or_path_refs(
            root, "docs/execution-plan/traceability.csv", index, "AssetOrUIRefs",
            row.get("AssetOrUIRefs", ""), asset_or_ui_ids, issues,
        )
        validate_id_refs(
            "docs/execution-plan/traceability.csv", index, "GateDecision",
            row.get("GateDecision", ""), gate_decision_ids, issues,
        )
        if status in {"Committed", "Complete"}:
            missing = [field for field in full_chain_fields if not row.get(field, "").strip()]
            if missing:
                issues.append(f"docs/execution-plan/traceability.csv:{index}: committed chain is open at {missing}")
            validate_evidence_path(root, "docs/execution-plan/traceability.csv", index, row.get("EvidenceRefs", ""), issues)

    for relative, rows in tables.items():
        for index, row in enumerate(rows, start=2):
            state = (row.get("EvidenceState") or row.get("Status") or "").strip().lower()
            if state not in VERIFIED_STATES:
                continue
            if "EvidenceRefs" in row:
                validate_evidence_path(root, relative, index, row.get("EvidenceRefs", ""), issues)
            elif "OutputPath" in row:
                validate_evidence_path(root, relative, index, row.get("OutputPath", ""), issues)

    for relative in ("data/authoring/telemetry-events.csv", "data/authoring/simulation-scenarios.csv"):
        if not tables.get(relative):
            warnings.append(f"{relative}: empty; confirm the lane is Not applicable or populate it before its dependent gate")

    if large_profile:
        large_issues, large_warnings = validate_large_scale_content(root, tables)
        issues.extend(large_issues)
        warnings.extend(large_warnings)

    return issues, warnings, coverage_counts


def validate_delivery(root: Path, profile: dict[str, Any], tables: dict[str, list[dict[str, str]]]) -> tuple[list[str], list[str], dict[str, int]]:
    issues: list[str] = []
    warnings: list[str] = []
    rows = tables.get("deliverables/deliverable-register.csv", [])
    delivered = [row for row in rows if row.get("Status", "").strip().lower() in DELIVERED_STATES]
    if not delivered:
        issues.append("deliverables/deliverable-register.csv: delivery gate requires delivered rows")

    represented_formats: set[str] = set()
    for index, row in enumerate(delivered, start=2):
        format_name = row.get("Format", "").strip().lower().lstrip(".")
        represented_formats.add(format_name)
        if format_name not in SUPPORTED_DELIVERY_FORMATS:
            issues.append(f"deliverables/deliverable-register.csv:{index}: unsupported format {format_name!r}")
        for field in ("DeliverableID", "Format", "SourceRefs", "OutputPath", "Status", "Generator", "ValidationCommand", "Hash", "Owner"):
            if not row.get(field, "").strip():
                issues.append(f"deliverables/deliverable-register.csv:{index}: {field} is required for delivered output")
        for source_ref in split_refs(row.get("SourceRefs", "")):
            source = resolve_inside(root, source_ref)
            if source is None or not source.is_file():
                issues.append(f"deliverables/deliverable-register.csv:{index}: source path is unsafe or missing: {source_ref!r}")
        output = resolve_inside(root, row.get("OutputPath", ""))
        if output is None or not output.is_file():
            issues.append(f"deliverables/deliverable-register.csv:{index}: output path is unsafe or missing")
            continue
        actual_hash = sha256(output)
        expected_hash = row.get("Hash", "").strip().lower()
        if not re.fullmatch(r"[0-9a-f]{64}", expected_hash) or expected_hash != actual_hash:
            issues.append(f"deliverables/deliverable-register.csv:{index}: SHA-256 does not match output")
        container_issue = validate_binary_container(output, format_name)
        if container_issue:
            issues.append(f"deliverables/deliverable-register.csv:{index}: {container_issue}")

    requested = profile.get("requested_output_formats", [])
    if isinstance(requested, list):
        required_formats = {str(value).lower().lstrip(".") for value in requested} - {"zip"}
        missing_formats = sorted(required_formats - represented_formats)
        if missing_formats:
            issues.append(f"deliverable register does not represent requested formats: {missing_formats}")
    else:
        issues.append("industrial-package.json requested_output_formats must be an array")
    return issues, warnings, {"registered": len(rows), "delivered": len(delivered)}


def main() -> int:
    args = parse_args()
    root = args.root.expanduser().resolve()
    profile, large_profile, tables, issues, warnings = validate_structure(root)
    details: dict[str, Any] = {
        "tables": {relative: len(rows) for relative, rows in tables.items()},
        "limitations": [
            "structural checks do not prove gameplay or product quality",
            "container checks do not replace visual rendering or application review",
            "device, platform, legal, commercial, and release claims require their own evidence",
        ],
    }
    if args.gate in {"content", "delivery"} and not issues:
        content_issues, content_warnings, coverage_counts = validate_content(root, tables, large_profile)
        issues.extend(content_issues)
        warnings.extend(content_warnings)
        details["traceability_coverage"] = coverage_counts
    if args.gate == "delivery" and not issues:
        delivery_issues, delivery_warnings, delivery_counts = validate_delivery(root, profile, tables)
        issues.extend(delivery_issues)
        warnings.extend(delivery_warnings)
        details["deliverables"] = delivery_counts

    report = {
        "pass": not issues,
        "gate": args.gate,
        "root": str(root),
        "project_id": profile.get("project_id"),
        "package_version": profile.get("package_version"),
        "large_scale_disciplines": bool(large_profile),
        "issues": issues,
        "warnings": warnings,
        "details": details,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"Industrial package {args.gate} gate: {'PASS' if report['pass'] else 'FAIL'}")
        for issue in issues:
            print(f"  issue: {issue}")
        for warning in warnings:
            print(f"  warning: {warning}")
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
