#!/usr/bin/env python3
"""Materialize selected large-scale discipline authorities from the project registry.

Dry-run by default. Only rows already resolved to Required may be materialized.
Uses only the Python standard library and project-local files.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any


DECOMPOSITION_HEADERS = [
    "DisciplineID", "FamilyID", "Capability", "Purpose", "AuthorityBoundary",
    "Applicability", "ApplicabilityRationale",
    "ParentAuthority", "CanonicalPath", "ProposedSpecPath", "MaterializationStatus",
    "OwnerHat", "ReviewerHats", "DataDomains", "UpstreamRefs", "DownstreamRefs",
    "NumericalRelationship", "NumericalRationale", "ParameterFamilyRefs",
    "ExperienceCurveRefs", "Status", "Depth", "RequirementRefs", "TestRefs",
    "EvidenceRefs", "UpdatedAt", "Notes",
]
ALLOWED_APPLICABILITY = {"Required", "Deferred", "Not applicable", "Review"}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path("."), help="Project root")
    parser.add_argument("--discipline", action="append", default=[], help="DisciplineID to materialize; repeatable")
    parser.add_argument("--all-required", action="store_true", help="Materialize every Required row")
    parser.add_argument("--apply", action="store_true", help="Write specifications and update derived indexes/registry")
    parser.add_argument("--json", action="store_true", help="Print machine-readable report")
    return parser.parse_args()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def safe_relative(value: object, *, allow_anchor: bool = False) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    normalized = value.replace("\\", "/").strip()
    if allow_anchor:
        normalized = normalized.split("#", 1)[0]
    pure = PurePosixPath(normalized)
    if pure.is_absolute() or ".." in pure.parts or re.match(r"^[A-Za-z]:", normalized):
        return None
    return pure.as_posix()


def resolve_inside(root: Path, value: object, *, allow_anchor: bool = False) -> Path | None:
    relative = safe_relative(value, allow_anchor=allow_anchor)
    if relative is None:
        return None
    candidate = (root / relative).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    return candidate


def atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="\n", dir=path.parent, delete=False) as handle:
        handle.write(content)
        temporary = Path(handle.name)
    os.replace(temporary, path)


def atomic_write_csv(path: Path, rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="", dir=path.parent, delete=False) as handle:
        writer = csv.DictWriter(handle, fieldnames=DECOMPOSITION_HEADERS)
        writer.writeheader()
        writer.writerows(rows)
        temporary = Path(handle.name)
    os.replace(temporary, path)


def load_json(path: Path) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"cannot read {path.name}: {error}") from error
    if not isinstance(payload, dict):
        raise ValueError(f"{path.name} must contain an object")
    return payload


def load_rows(path: Path) -> list[dict[str, str]]:
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            if (reader.fieldnames or []) != DECOMPOSITION_HEADERS:
                raise ValueError(
                    f"{path.as_posix()} headers differ; expected {DECOMPOSITION_HEADERS}, found {reader.fieldnames or []}"
                )
            return [dict(row) for row in reader]
    except (OSError, csv.Error) as error:
        raise ValueError(f"cannot read decomposition register: {error}") from error


def split_refs(value: str) -> list[str]:
    return [part.strip() for part in re.split(r"[;,|]", value or "") if part.strip()]


def load_id_set(root: Path, relative: str, column: str) -> set[str]:
    path = resolve_inside(root, relative)
    if path is None or not path.is_file():
        raise ValueError(f"missing materialization reference register: {relative}")
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            if column not in (reader.fieldnames or []):
                raise ValueError(f"{relative} is missing {column}")
            return {
                row.get(column, "").strip() for row in reader if row.get(column, "").strip()
            }
    except (OSError, csv.Error) as error:
        raise ValueError(f"cannot read {relative}: {error}") from error


def replace_tokens(content: str, replacements: dict[str, str]) -> str:
    for key, value in replacements.items():
        content = content.replace("{{" + key + "}}", value)
    return content


def family_index(profile: dict[str, Any], family: dict[str, Any], rows: list[dict[str, str]]) -> str:
    family_id = str(family.get("family_id", ""))
    family_rows = [row for row in rows if row.get("FamilyID") == family_id]
    lines = [
        f"# {family.get('title', family_id)} capability index",
        "",
        "Status: Derived  ",
        f"Project ID: `{profile.get('project_id', '')}`  ",
        "Authority: `data/authoring/discipline-decomposition.csv`",
        "",
        "This file is a generated navigation view. Edit applicability, ownership, and authority only in the decomposition register.",
        "",
        "| Discipline ID | Capability | Applicability | Owner | Canonical authority | Materialization | Numerical relationship | Reviewers |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for row in family_rows:
        lines.append(
            "| {DisciplineID} | {Capability} | {Applicability} | {OwnerHat} | `{CanonicalPath}` | "
            "{MaterializationStatus} | {NumericalRelationship} | {ReviewerHats} |".format(**row)
        )
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    args = parse_args()
    root = args.root.expanduser().resolve()
    issues: list[str] = []
    planned: list[dict[str, str]] = []
    written: list[str] = []
    try:
        profile_path = root / "large-scale-production.json"
        profile = load_json(profile_path)
        if profile.get("profile") != "large-scale-disciplines" or profile.get("schema_version") != 1:
            raise ValueError("large-scale-production.json has an unsupported profile or schema_version")
        decomposition_path = resolve_inside(root, profile.get("discipline_decomposition"))
        template_path = resolve_inside(root, profile.get("spec_template"))
        if decomposition_path is None or not decomposition_path.is_file():
            raise ValueError("discipline decomposition path is unsafe or missing")
        if template_path is None or not template_path.is_file():
            raise ValueError("discipline specification template is unsafe or missing")
        rows = load_rows(decomposition_path)
        row_by_id = {row.get("DisciplineID", ""): row for row in rows}
        if len(row_by_id) != len(rows) or "" in row_by_id:
            raise ValueError("discipline decomposition IDs must be unique and non-empty")
        for row in rows:
            if row.get("Applicability") not in ALLOWED_APPLICABILITY:
                issues.append(f"{row.get('DisciplineID')}: invalid Applicability {row.get('Applicability')!r}")
        requirement_ids = load_id_set(root, "data/authoring/requirements.csv", "RequirementID")
        test_ids = load_id_set(root, "data/authoring/qa-cases.csv", "TestID")
        parameter_family_ids = load_id_set(root, "data/authoring/parameter-families.csv", "ParameterFamilyID")
        experience_curve_ids = load_id_set(root, "data/authoring/experience-curves.csv", "CurveID")

        selected_ids = set(args.discipline)
        if args.all_required:
            selected_ids.update(
                row["DisciplineID"] for row in rows if row.get("Applicability") == "Required"
            )
        if not selected_ids:
            issues.append("select at least one --discipline or pass --all-required")
        unknown = sorted(selected_ids - set(row_by_id))
        if unknown:
            issues.append(f"unknown discipline IDs: {unknown}")

        template = template_path.read_text(encoding="utf-8")
        document_payloads: dict[Path, str] = {}
        now = utc_now()
        family_titles = {
            str(item.get("family_id")): str(item.get("title"))
            for item in profile.get("families", []) if isinstance(item, dict)
        }
        for discipline_id in sorted(selected_ids & set(row_by_id)):
            row = row_by_id[discipline_id]
            if row.get("Applicability") != "Required":
                issues.append(
                    f"{discipline_id}: resolve Applicability to Required before materialization"
                )
                continue
            required_fields = [
                "Purpose", "AuthorityBoundary", "OwnerHat", "ReviewerHats", "DataDomains",
                "UpstreamRefs", "DownstreamRefs", "NumericalRelationship", "NumericalRationale",
                "RequirementRefs", "TestRefs",
            ]
            missing = [field for field in required_fields if not row.get(field, "").strip()]
            if missing:
                issues.append(
                    f"{discipline_id}: Required row is not materialization-ready; blank fields {missing}"
                )
                continue
            numerical_relationship = row.get("NumericalRelationship")
            parameter_refs = row.get("ParameterFamilyRefs", "").strip()
            curve_refs = row.get("ExperienceCurveRefs", "").strip()
            if numerical_relationship == "Direct" and (not parameter_refs or not curve_refs):
                issues.append(
                    f"{discipline_id}: Direct numerical relationship requires ParameterFamilyRefs and ExperienceCurveRefs"
                )
                continue
            if numerical_relationship == "Indirect" and not (parameter_refs or curve_refs):
                issues.append(
                    f"{discipline_id}: Indirect numerical relationship requires a parameter-family or experience-curve reference"
                )
                continue
            reference_contracts = [
                ("RequirementRefs", requirement_ids),
                ("TestRefs", test_ids),
                ("ParameterFamilyRefs", parameter_family_ids),
                ("ExperienceCurveRefs", experience_curve_ids),
            ]
            reference_error = False
            for field, known in reference_contracts:
                unknown_refs = sorted(set(split_refs(row.get(field, ""))) - known)
                if unknown_refs:
                    issues.append(f"{discipline_id}: unknown {field} {unknown_refs}")
                    reference_error = True
            for field in ("UpstreamRefs", "DownstreamRefs"):
                declaration = row.get(field, "").strip()
                if declaration.lower() == "none":
                    continue
                unknown_refs = sorted(set(split_refs(declaration)) - set(row_by_id))
                if unknown_refs:
                    issues.append(f"{discipline_id}: unknown {field} {unknown_refs}")
                    reference_error = True
            if reference_error:
                continue
            target = resolve_inside(root, row.get("ProposedSpecPath"))
            if target is None or target.suffix.lower() != ".md":
                issues.append(f"{discipline_id}: ProposedSpecPath must be a safe relative Markdown path")
                continue
            if target.exists() and row.get("CanonicalPath") != row.get("ProposedSpecPath"):
                issues.append(f"{discipline_id}: proposed target already exists outside the registry mapping")
                continue
            if row.get("CanonicalPath") == row.get("ProposedSpecPath") and target.is_file():
                planned.append({"action": "already-materialized", "path": target.relative_to(root).as_posix()})
                continue
            replacements = {
                "PROJECT_NAME": str(profile.get("project_name", "")),
                "PROJECT_ID": str(profile.get("project_id", "")),
                "GENERATED_DATE": datetime.now(timezone.utc).date().isoformat(),
                "DISCIPLINE_ID": discipline_id,
                "FAMILY_ID": row.get("FamilyID", ""),
                "FAMILY_TITLE": family_titles.get(row.get("FamilyID", ""), row.get("FamilyID", "")),
                "CAPABILITY": row.get("Capability", ""),
                "STATUS": "Candidate",
                "VERSION": "0.1",
                "OWNER_HAT": row.get("OwnerHat", ""),
                "REVIEWER_HATS": row.get("ReviewerHats", ""),
                "PURPOSE": row.get("Purpose", ""),
                "AUTHORITY_BOUNDARY": row.get("AuthorityBoundary", ""),
                "PARENT_AUTHORITY": row.get("ParentAuthority", ""),
                "CANONICAL_PATH": row.get("ProposedSpecPath", ""),
                "PROPOSED_SPEC_PATH": row.get("ProposedSpecPath", ""),
                "MATERIALIZATION_STATUS": "Materialized",
                "APPLICABILITY": row.get("Applicability", ""),
                "APPLICABILITY_RATIONALE": row.get("ApplicabilityRationale", ""),
                "REQUIREMENT_REFS": row.get("RequirementRefs", ""),
                "DATA_DOMAINS": row.get("DataDomains", ""),
                "NUMERICAL_RELATIONSHIP": row.get("NumericalRelationship", ""),
                "NUMERICAL_RATIONALE": row.get("NumericalRationale", ""),
                "PARAMETER_FAMILY_REFS": row.get("ParameterFamilyRefs", ""),
                "EXPERIENCE_CURVE_REFS": row.get("ExperienceCurveRefs", ""),
                "TEST_REFS": row.get("TestRefs", ""),
                "EVIDENCE_REFS": row.get("EvidenceRefs", ""),
            }
            rendered = replace_tokens(template, replacements)
            rendered = re.sub(
                r"\{\{([A-Z0-9_]+)\}\}",
                lambda match: (
                    "TBD — " + match.group(1).lower().replace("_", " ")
                    + " requires project evidence before content acceptance"
                ),
                rendered,
            )
            document_payloads[target] = rendered
            planned.append({"action": "create", "path": target.relative_to(root).as_posix()})
            row["CanonicalPath"] = row["ProposedSpecPath"]
            row["MaterializationStatus"] = "Materialized"
            row["Status"] = "Candidate"
            row["UpdatedAt"] = now

        index_payloads: dict[Path, str] = {}
        for family in profile.get("families", []):
            if not isinstance(family, dict):
                issues.append("large-scale-production.json families entries must be objects")
                continue
            index_path = resolve_inside(root, family.get("index_path"))
            if index_path is None:
                issues.append(f"unsafe family index path: {family.get('index_path')!r}")
                continue
            index_payloads[index_path] = family_index(profile, family, rows)

        if args.apply and not issues:
            for target, content in document_payloads.items():
                atomic_write(target, content)
                written.append(target.relative_to(root).as_posix())
            atomic_write_csv(decomposition_path, rows)
            written.append(decomposition_path.relative_to(root).as_posix())
            for target, content in index_payloads.items():
                atomic_write(target, content)
                written.append(target.relative_to(root).as_posix())
    except (OSError, ValueError) as error:
        issues.append(str(error))

    report = {
        "pass": not issues,
        "mode": "apply" if args.apply else "dry-run",
        "root": str(root),
        "selected": sorted(set(args.discipline)),
        "all_required": args.all_required,
        "planned": planned,
        "written": written,
        "issues": issues,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"Large-scale discipline materialization: {'PASS' if report['pass'] else 'FAIL'} ({report['mode']})")
        for item in planned:
            print(f"  {item['action']}: {item['path']}")
        for issue in issues:
            print(f"  issue: {issue}")
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
