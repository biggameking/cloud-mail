#!/usr/bin/env python3
"""Run repeatable black-box checks for the game-production Skill scripts."""

from __future__ import annotations

import csv
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
LEDGER_HEADERS = [
    "BatchID", "BoardID", "SourceIDs", "BoardTitle", "PlannedFilename",
    "Status", "OutputPath", "QAStatus", "Reviewer", "Evidence",
    "BlockedReason", "NextAction", "Notes", "UpdatedAt",
]


def run(script: str, *args: str, expected: int = 0) -> dict[str, object]:
    completed = subprocess.run(
        [sys.executable, str(SCRIPT_DIR / script), *args, "--json"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1"},
        check=False,
    )
    if completed.returncode != expected:
        raise AssertionError(
            f"{script} returned {completed.returncode}, expected {expected}\n"
            f"stdout: {completed.stdout}\nstderr: {completed.stderr}"
        )
    return json.loads(completed.stdout)


def run_python(path: Path, *args: str, expected: int = 0) -> dict[str, object]:
    completed = subprocess.run(
        [sys.executable, str(path), *args, "--json"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1"},
        check=False,
    )
    if completed.returncode != expected:
        raise AssertionError(
            f"{path.name} returned {completed.returncode}, expected {expected}\n"
            f"stdout: {completed.stdout}\nstderr: {completed.stderr}"
        )
    return json.loads(completed.stdout)


def write_ledger(path: Path, rows: list[dict[str, str]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=LEDGER_HEADERS)
        writer.writeheader()
        writer.writerows(rows)


def write_csv(path: Path, headers: list[str], rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=headers)
        writer.writeheader()
        writer.writerows(rows)


def write_office_fixture(path: Path, format_name: str) -> None:
    entries = {
        "docx": {"[Content_Types].xml": "<Types/>", "word/document.xml": "<document/>"},
        "xlsx": {"[Content_Types].xml": "<Types/>", "xl/workbook.xml": "<workbook/>"},
    }[format_name]
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for name, content in entries.items():
            archive.writestr(name, content)


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_state(path: Path, work_items: list[dict[str, object]], gate_status: str = "accepted") -> None:
    state = {
        "schema_version": 1,
        "project_id": "self-test",
        "project_name": "Self Test",
        "current_stage": "Prototype",
        "gate_status": gate_status,
        "canonical_registry": "docs/canonical-docs.md",
        "work_items": work_items,
        "next_actions": [],
        "updated_at": "2026-07-13T00:00:00Z",
    }
    path.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def work_item(item_id: str, status: str, dependencies: list[str] | None = None, evidence: list[str] | None = None) -> dict[str, object]:
    return {
        "id": item_id,
        "lane": "system",
        "status": status,
        "goal": f"Validate {item_id}",
        "scope": [item_id],
        "out_of_scope": [],
        "acceptance": [f"{item_id} accepted"],
        "evidence": evidence or [],
        "dependencies": dependencies or [],
        "owner": "Solo developer — system design hat",
    }


def main() -> int:
    checks: list[str] = []
    try:
        prompt_root = SCRIPT_DIR.parent / "assets" / "prompts"
        prompt_contracts = {
            "01-new-game-production-system-bootstrap-zh.md": [
                "$plan-game-production",
                "--complete-package --production-system",
                "--industrial-package",
                "--large-scale-disciplines",
                "--external-integrations",
                "--3d-production",
                "$develop-game",
                "$run-game-production",
                "data/external-tools-register.csv",
                "Candidate evidence",
                "New",
                "Adopt",
                "唯一持久状态",
                "docs/design-materials",
                "GateDecision",
            ],
            "02-stage-gated-continuous-development-zh.md": [
                "$plan-game-production",
                "Continue",
                "Change",
                "Gate",
                "Handoff",
                "WorkItemID/PackageID",
                "唯一状态",
                "Evidence",
                "--large-scale-disciplines",
                "--external-integrations",
                "--3d-production",
                "$develop-game",
                "$run-game-production",
                "Candidate evidence",
            ],
        }
        for filename, required_tokens in prompt_contracts.items():
            content = (prompt_root / filename).read_text(encoding="utf-8")
            missing = [token for token in required_tokens if token not in content]
            assert not missing, f"{filename} is missing prompt contracts: {missing}"
            assert "{{PROJECT_" not in content
            assert not re.search(r"(?<![A-Za-z0-9_])(?:[A-Z]:[\\/]|/Users/|/home/)", content)
        specialist_routing = (SCRIPT_DIR.parent / "references" / "specialist-routing.md").read_text(encoding="utf-8")
        assert "game-system-designer" in specialist_routing
        skill_text = (SCRIPT_DIR.parent / "SKILL.md").read_text(encoding="utf-8")
        assert "Keep the Skill project-agnostic" in skill_text
        checks.append(
            "reusable prompts and routing preserve generic production contracts without local project identity"
        )

        with tempfile.TemporaryDirectory(prefix="plan-game-production-") as temporary:
            root = Path(temporary)
            project = root / "new-project"
            dry = run("init_game_production.py", str(project), "--name", "Self Test", "--complete-package")
            assert len(dry["planned"]) == 26 and not dry["issues"]
            applied = run("init_game_production.py", str(project), "--name", "Self Test", "--complete-package", "--apply")
            assert len(applied["written"]) == 26 and not applied["issues"]
            run("validate_game_state.py", str(project / "project-state/game-production-state.json"))
            run("init_game_production.py", str(project), "--name", "Self Test", "--complete-package", expected=1)
            checks.append("initializer creates exactly 26 files, validates state, and blocks overwrite")

            minimal_production_project = root / "minimal-production-project"
            minimal_production = run(
                "init_game_production.py",
                str(minimal_production_project),
                "--name",
                "Minimal Production Self Test",
                "--project-id",
                "minimal-production-self-test",
                "--production-system",
                "--apply",
            )
            assert len(minimal_production["written"]) == 46
            minimal_report = run_python(
                minimal_production_project / "tools/validate_game_production_workspace.py",
                str(minimal_production_project),
            )
            assert minimal_report["pass"]
            assert minimal_report["details"]["production_compilers"]["complete"]
            assert (minimal_production_project / "docs/game/00_governance/game-intent.json").is_file()
            assert (minimal_production_project / "docs/game/03_content/art-direction.json").is_file()
            assert (minimal_production_project / "docs/execution-plan/vertical-slice-contract.md").is_file()
            assert not (
                minimal_production_project / "docs/game/01_design/combat-interaction.md"
            ).exists()
            checks.append(
                "production-system extension works independently of the complete discipline package"
            )

            production_project = root / "production-project"
            production_dry = run(
                "init_game_production.py",
                str(production_project),
                "--name",
                "Production Self Test",
                "--project-id",
                "production-self-test",
                "--complete-package",
                "--production-system",
            )
            assert production_dry["production_system"]
            assert len(production_dry["planned"]) == 57 and not production_dry["issues"]
            production_apply = run(
                "init_game_production.py",
                str(production_project),
                "--name",
                "Production Self Test",
                "--project-id",
                "production-self-test",
                "--complete-package",
                "--production-system",
                "--apply",
            )
            assert len(production_apply["written"]) == 57
            assert not (production_project / "docs/game/03_content/data/asset-register.csv").exists()
            assert (production_project / "docs/design-materials/registers/asset-register.csv").is_file()
            validator_path = production_project / "tools/validate_game_production_workspace.py"
            production_report = run_python(validator_path, str(production_project))
            assert production_report["pass"]
            assert production_report["details"]["git_repository"] is False
            state = json.loads(
                (production_project / "project-state/game-production-state.json").read_text(
                    encoding="utf-8"
                )
            )
            operations = next(
                item for item in state["work_items"] if item["id"] == "WORK-OPS-001"
            )
            assert operations["execution_package_refs"] == ["PKG-OPS-001"]
            rendered_text = "\n".join(
                path.read_text(encoding="utf-8")
                for path in production_project.rglob("*.md")
            )
            assert "{{PROJECT_" not in rendered_text
            checks.append(
                "production-system initializer creates execution, asset, portable-validation, and handoff layers without duplicate art authorities"
            )

            three_d_project = root / "three-d-project"
            three_d_dry = run(
                "init_game_production.py",
                str(three_d_project),
                "--name",
                "3D Production Self Test",
                "--project-id",
                "three-d-production-self-test",
                "--3d-production",
            )
            assert three_d_dry["three_d_production"] and three_d_dry["production_system"]
            assert not three_d_dry["complete_package"] and not three_d_dry["external_integrations"]
            assert len(three_d_dry["planned"]) == 56 and not three_d_dry["issues"]
            three_d_apply = run(
                "init_game_production.py",
                str(three_d_project),
                "--name",
                "3D Production Self Test",
                "--project-id",
                "three-d-production-self-test",
                "--3d-production",
                "--apply",
            )
            assert len(three_d_apply["written"]) == 56
            three_d_validator = three_d_project / "tools/validate_game_production_workspace.py"
            three_d_report = run_python(three_d_validator, str(three_d_project))
            assert three_d_report["pass"] and three_d_report["details"]["three_d_production"]["enabled"]
            three_d_state = json.loads((three_d_project / "project-state/game-production-state.json").read_text(encoding="utf-8"))
            assert any(item["id"] == "WORK-3D-001" and item["dependencies"] == ["WORK-OPS-001"] for item in three_d_state["work_items"])

            asset_path = three_d_project / "docs/design-materials/registers/asset-register.csv"
            with asset_path.open("r", encoding="utf-8", newline="") as handle:
                asset_headers = list(csv.DictReader(handle).fieldnames or [])
            asset_row = {header: "" for header in asset_headers}
            asset_row.update({"AssetID": "ASSET-3D-001", "Domain": "3D", "DeliverableType": "mesh", "State": "Candidate", "ScopeStatus": "Candidate", "ProductionStatus": "Planned"})
            write_csv(asset_path, asset_headers, [asset_row])
            three_d_register_root = three_d_project / "docs/design-materials/3d/registers"
            graph_headers = ["NodeID", "AssetID", "NodeType", "ParentNodeIDs", "SourcePath", "ContentDigest", "ToolVersion", "Owner", "LicenseRef", "GeneratedBy", "Status", "EvidenceRefs", "Notes"]
            graph_rows = [
                {"NodeID": "NODE-SOURCE", "AssetID": "ASSET-3D-001", "NodeType": "authored-source", "ParentNodeIDs": "", "SourcePath": "source/3d/model.blend", "ContentDigest": "sha256:" + "a" * 64, "ToolVersion": "Candidate", "Owner": "Technical Art hat", "LicenseRef": "PROV-001", "GeneratedBy": "", "Status": "Candidate", "EvidenceRefs": "", "Notes": "Fixture"},
                {"NodeID": "NODE-EXPORT", "AssetID": "ASSET-3D-001", "NodeType": "derived-export", "ParentNodeIDs": "NODE-SOURCE", "SourcePath": "runtime/3d/model.glb", "ContentDigest": "sha256:" + "b" * 64, "ToolVersion": "Candidate", "Owner": "Technical Art hat", "LicenseRef": "PROV-001", "GeneratedBy": "export-recipe", "Status": "Candidate", "EvidenceRefs": "", "Notes": "Fixture"},
            ]
            write_csv(three_d_register_root / "source-derived-asset-graph.csv", graph_headers, graph_rows)
            mesh_headers = ["MeshID", "AssetID", "SourceNodeID", "Role", "Unit", "Scale", "UpAxis", "ForwardAxis", "OriginPolicy", "TriangleBudget", "VertexBudget", "MaterialSlots", "UVSets", "NormalsTangents", "TopologyStatus", "RepresentativeDistance", "Owner", "Status", "EvidenceRefs", "Notes"]
            mesh_row = {header: "" for header in mesh_headers}
            mesh_row.update({"MeshID": "MESH-001", "AssetID": "ASSET-3D-001", "SourceNodeID": "NODE-SOURCE", "Role": "runtime", "Owner": "Technical Art hat", "Status": "Candidate"})
            write_csv(three_d_register_root / "mesh-register.csv", mesh_headers, [mesh_row])
            acceptance_headers = ["AcceptanceID", "AssetID", "Category", "Criterion", "Budget", "TargetProfile", "Scenario", "EvidenceRef", "Reviewer", "Status", "WaiverDecisionRef", "Notes"]
            acceptance_row = {header: "" for header in acceptance_headers}
            acceptance_row.update({"AcceptanceID": "3D-ACC-001", "AssetID": "ASSET-3D-001", "Category": "structural", "Criterion": "Source graph closes", "TargetProfile": "Candidate", "Scenario": "Fixture", "Reviewer": "QA hat", "Status": "Pass"})
            write_csv(three_d_register_root / "3d-acceptance-matrix.csv", acceptance_headers, [acceptance_row])
            populated_three_d = run_python(three_d_validator, str(three_d_project))
            assert populated_three_d["pass"] and populated_three_d["counts"]["three_d_graph_nodes"] == 2

            graph_rows[0]["ParentNodeIDs"] = "NODE-EXPORT"
            write_csv(three_d_register_root / "source-derived-asset-graph.csv", graph_headers, graph_rows)
            cycle_report = run_python(three_d_validator, str(three_d_project), expected=1)
            assert any(issue["code"] == "THREE_D_GRAPH_CYCLE" for issue in cycle_report["issues"])
            graph_rows[0]["ParentNodeIDs"] = ""
            write_csv(three_d_register_root / "source-derived-asset-graph.csv", graph_headers, graph_rows)
            mesh_row["AssetID"] = "UNKNOWN-ASSET"
            write_csv(three_d_register_root / "mesh-register.csv", mesh_headers, [mesh_row])
            bad_asset_report = run_python(three_d_validator, str(three_d_project), expected=1)
            assert any(issue["code"] == "THREE_D_ASSET_REF" for issue in bad_asset_report["issues"])
            mesh_row["AssetID"] = "ASSET-3D-001"
            write_csv(three_d_register_root / "mesh-register.csv", mesh_headers, [mesh_row])
            acceptance_row["Status"] = "Waived"
            write_csv(three_d_register_root / "3d-acceptance-matrix.csv", acceptance_headers, [acceptance_row])
            waiver_report = run_python(three_d_validator, str(three_d_project), expected=1)
            assert any(issue["code"] == "THREE_D_WAIVER" for issue in waiver_report["issues"])
            acceptance_row.update({"Status": "Pass", "WaiverDecisionRef": ""})
            write_csv(three_d_register_root / "3d-acceptance-matrix.csv", acceptance_headers, [acceptance_row])
            assert run_python(three_d_validator, str(three_d_project))["pass"]
            checks.append(
                "3D overlay adds ten conditional contracts, validates source-to-runtime identities, and rejects graph cycles, unknown assets, and unowned waivers"
            )

            external_baseline_project = root / "external-baseline-project"
            external_baseline = run(
                "init_game_production.py",
                str(external_baseline_project),
                "--name",
                "External Overlay Self Test",
                "--project-id",
                "external-overlay-self-test",
                "--production-system",
                "--apply",
            )
            assert len(external_baseline["written"]) == 46
            baseline_state = json.loads(
                (external_baseline_project / "project-state/game-production-state.json").read_text(
                    encoding="utf-8"
                )
            )

            external_project = root / "external-project"
            external_dry = run(
                "init_game_production.py",
                str(external_project),
                "--name",
                "External Overlay Self Test",
                "--project-id",
                "external-overlay-self-test",
                "--external-integrations",
            )
            assert external_dry["external_integrations"]
            assert external_dry["production_system"]
            assert not external_dry["industrial_package"] and not external_dry["large_scale_disciplines"]
            assert len(external_dry["planned"]) == 50 and not external_dry["issues"]
            external_apply = run(
                "init_game_production.py",
                str(external_project),
                "--name",
                "External Overlay Self Test",
                "--project-id",
                "external-overlay-self-test",
                "--external-integrations",
                "--apply",
            )
            assert len(external_apply["written"]) == 50 and not external_apply["issues"]
            overlay_paths = [
                external_project / "docs/execution-plan/external-integrations.md",
                external_project / "data/external-tools-register.csv",
                external_project / "docs/execution-plan/external-capability-bindings.csv",
                external_project / "data/integrations.lock.json",
            ]
            assert all(path.is_file() for path in overlay_paths)
            assert (external_project / "data/external-tools-register.csv").read_text(encoding="utf-8").splitlines()[0] == (
                "ToolID,CapabilityID,IntegrationID,RepositoryURL,ReviewedCommit,AdapterID,Decision,LicenseStatus,EnvironmentRef,LockRef,Notes"
            )
            assert (external_project / "docs/execution-plan/external-capability-bindings.csv").read_text(encoding="utf-8").splitlines()[0] == (
                "BindingID,ToolID,StateWorkItemID,ExecutionPackageID,WriteBoundary,EvidenceDestination,ApprovalBoundary,BindingDecision,Notes"
            )
            overlay_state_path = external_project / "project-state/game-production-state.json"
            overlay_state_before = digest(overlay_state_path)
            overlay_state = json.loads(overlay_state_path.read_text(encoding="utf-8"))
            state_contract = lambda value: {
                key: item
                for key, item in value.items()
                if key not in {"project_id", "project_name", "updated_at"}
            }
            assert state_contract(overlay_state) == state_contract(baseline_state)
            empty_overlay_report = run_python(
                external_project / "tools/validate_game_production_workspace.py",
                str(external_project),
            )
            assert empty_overlay_report["pass"]
            assert empty_overlay_report["counts"]["external_tool_rows"] == 0
            assert empty_overlay_report["details"]["external_integrations"]["empty_selection"]

            external_tools_headers = [
                "ToolID", "CapabilityID", "IntegrationID", "RepositoryURL", "ReviewedCommit",
                "AdapterID", "Decision", "LicenseStatus", "EnvironmentRef", "LockRef", "Notes",
            ]
            external_binding_headers = [
                "BindingID", "ToolID", "StateWorkItemID", "ExecutionPackageID", "WriteBoundary",
                "EvidenceDestination", "ApprovalBoundary", "BindingDecision", "Notes",
            ]
            external_tool_row = {
                "ToolID": "TOOL-001", "CapabilityID": "CAP-001", "IntegrationID": "INT-001",
                "RepositoryURL": "https://github.com/example/external-tool", "ReviewedCommit": "a" * 40,
                "AdapterID": "adapter.example", "Decision": "approved", "LicenseStatus": "reviewed",
                "EnvironmentRef": "env:external-tool", "LockRef": "data/integrations.lock.json",
                "Notes": "Mechanical fixture; no runtime claim.",
            }
            external_tool_rows = [external_tool_row]
            external_binding_row = {
                "BindingID": "BIND-001", "ToolID": "TOOL-001", "StateWorkItemID": "WORK-OPS-001",
                "ExecutionPackageID": "PKG-OPS-001", "WriteBoundary": "staging/external-tool",
                "EvidenceDestination": "docs/game/evidence/integrations", "ApprovalBoundary": "",
                "BindingDecision": "allowed", "Notes": "Planning authorization only.",
            }

            def write_external_contracts() -> None:
                write_csv(
                    external_project / "data/external-tools-register.csv",
                    external_tools_headers,
                    external_tool_rows,
                )
                write_csv(
                    external_project / "docs/execution-plan/external-capability-bindings.csv",
                    external_binding_headers,
                    [external_binding_row],
                )
                (external_project / "data/integrations.lock.json").write_text(
                    json.dumps(
                        {
                            "schema_version": 1,
                            "project_id": "external-overlay-self-test",
                            "catalog_digest": "",
                            "generated_at": "2026-08-10T00:00:00Z",
                            "integrations": [
                                {
                                    "tool_id": row["ToolID"],
                                    "capability_id": row["CapabilityID"],
                                    "integration_id": row["IntegrationID"],
                                    "repository_url": row["RepositoryURL"],
                                    "reviewed_commit": row["ReviewedCommit"],
                                    "adapter_id": row["AdapterID"],
                                    "constraints": {},
                                }
                                for row in external_tool_rows
                            ],
                        },
                        ensure_ascii=False,
                        indent=2,
                    )
                    + "\n",
                    encoding="utf-8",
                )

            def external_failure(token: str) -> None:
                report = run_python(
                    external_project / "tools/validate_game_production_workspace.py",
                    str(external_project),
                    expected=1,
                )
                assert any(token in issue["detail"] for issue in report["issues"]), (token, report["issues"])
                assert digest(overlay_state_path) == overlay_state_before

            write_external_contracts()
            valid_overlay_report = run_python(
                external_project / "tools/validate_game_production_workspace.py",
                str(external_project),
            )
            assert valid_overlay_report["pass"]
            assert valid_overlay_report["counts"]["external_tool_rows"] == 1
            assert valid_overlay_report["counts"]["external_binding_rows"] == 1

            second_external_tool_row = {
                "ToolID": "TOOL-002", "CapabilityID": "CAP-002", "IntegrationID": "INT-001",
                "RepositoryURL": "https://github.com/example/external-tool", "ReviewedCommit": "b" * 40,
                "AdapterID": "adapter.example.second", "Decision": "approved", "LicenseStatus": "reviewed",
                "EnvironmentRef": "env:external-tool", "LockRef": "data/integrations.lock.json",
                "Notes": "Same integration family, distinct capability pin.",
            }
            external_tool_rows.append(second_external_tool_row)
            write_external_contracts()
            duplicate_integration_report = run_python(
                external_project / "tools/validate_game_production_workspace.py",
                str(external_project),
            )
            assert duplicate_integration_report["pass"]
            assert duplicate_integration_report["counts"]["external_tool_rows"] == 2
            second_external_tool_row["ToolID"] = "TOOL-001"
            write_external_contracts()
            external_failure("duplicate ToolID")
            second_external_tool_row["ToolID"] = "TOOL-002"
            external_tool_rows.pop()
            write_external_contracts()

            external_tool_row["Decision"] = "rejected"
            write_external_contracts()
            external_failure("Decision must be approved or pilot")
            external_tool_row["Decision"] = "approved"
            write_external_contracts()
            lock_path = external_project / "data/integrations.lock.json"
            lock_payload = json.loads(lock_path.read_text(encoding="utf-8"))
            lock_payload["integrations"] = []
            lock_path.write_text(json.dumps(lock_payload, indent=2) + "\n", encoding="utf-8")
            external_failure("has no matching lock entry")
            write_external_contracts()

            external_binding_row["ToolID"] = "UNKNOWN-TOOL"
            write_external_contracts()
            external_failure("unknown ToolID")
            external_binding_row["ToolID"] = "TOOL-001"
            external_binding_row["StateWorkItemID"] = "UNKNOWN-STATE"
            write_external_contracts()
            external_failure("unknown StateWorkItemID")
            external_binding_row["StateWorkItemID"] = "WORK-OPS-001"
            external_binding_row["ExecutionPackageID"] = "UNKNOWN-PACKAGE"
            write_external_contracts()
            external_failure("unknown ExecutionPackageID")
            external_binding_row["ExecutionPackageID"] = "PKG-OPS-001"
            external_binding_row["WriteBoundary"] = "C:\\outside"
            write_external_contracts()
            external_failure("must be project-relative")
            external_binding_row["WriteBoundary"] = "../outside"
            write_external_contracts()
            external_failure("must not contain '..'")
            external_binding_row["WriteBoundary"] = "staging/external-tool"
            external_binding_row["BindingDecision"] = "pilot"
            external_binding_row["ApprovalBoundary"] = ""
            write_external_contracts()
            external_failure("pilot binding requires ApprovalBoundary")

            outside_path = root / "external-overlay-outside"
            outside_path.mkdir()
            symlink_path = external_project / "external-link"
            try:
                symlink_path.symlink_to(outside_path, target_is_directory=True)
            except OSError as error:
                raise AssertionError(f"selftest requires symlink escape fixture: {error}") from error
            external_binding_row["BindingDecision"] = "allowed"
            external_binding_row["WriteBoundary"] = "external-link/output"
            external_binding_row["ApprovalBoundary"] = ""
            write_external_contracts()
            external_failure("symlink escape")
            assert digest(overlay_state_path) == overlay_state_before
            checks.append(
                "external-integrations overlay adds exactly four files, validates empty and selected contracts, preserves state/work items, and blocks unsafe or unauthorized bindings"
            )

            industrial_project = root / "industrial-project"
            industrial_dry = run(
                "init_game_production.py",
                str(industrial_project),
                "--name",
                "Industrial Self Test",
                "--project-id",
                "industrial-self-test",
                "--industrial-package",
            )
            assert industrial_dry["industrial_package"]
            assert industrial_dry["complete_package"] and industrial_dry["production_system"]
            assert len(industrial_dry["planned"]) == 77 and not industrial_dry["issues"]
            industrial_apply = run(
                "init_game_production.py",
                str(industrial_project),
                "--name",
                "Industrial Self Test",
                "--project-id",
                "industrial-self-test",
                "--industrial-package",
                "--apply",
            )
            assert len(industrial_apply["written"]) == 77
            industrial_validator = industrial_project / "tools/validate_industrial_package.py"
            structure_report = run_python(
                industrial_validator,
                str(industrial_project),
                "--gate",
                "structure",
            )
            assert structure_report["pass"]
            content_failure = run_python(
                industrial_validator,
                str(industrial_project),
                "--gate",
                "content",
                expected=1,
            )
            assert not content_failure["pass"]
            assert any("requires at least one meaningful row" in issue for issue in content_failure["issues"])
            industrial_state = json.loads(
                (industrial_project / "project-state/game-production-state.json").read_text(encoding="utf-8")
            )
            industrial_item = next(item for item in industrial_state["work_items"] if item["id"] == "WORK-IND-001")
            assert industrial_item["dependencies"] == ["WORK-001", "WORK-002", "WORK-OPS-001"]

            write_csv(
                industrial_project / "data/authoring/product-goals.csv",
                [
                    "ProductGoalID", "Type", "Statement", "PlayerObservableOutcome", "Status",
                    "Acceptance", "TestRefs", "EvidenceRefs", "Owner", "SourceDocument", "Notes",
                ],
                [{
                    "ProductGoalID": "PILLAR-001", "Type": "Pillar", "Statement": "Candidate state clarity",
                    "PlayerObservableOutcome": "The player can observe the candidate state change.",
                    "Status": "Candidate", "Acceptance": "TEST-001 passes", "TestRefs": "TEST-001",
                    "EvidenceRefs": "", "Owner": "Product hat",
                    "SourceDocument": "docs/game/00_governance/project-brief.md", "Notes": "Self-test fixture",
                }],
            )
            write_csv(
                industrial_project / "data/authoring/requirements.csv",
                [
                    "RequirementID", "ProductGoalID", "Module", "Priority", "Release", "Status",
                    "UserStory", "Requirement", "Dependencies", "DataRefs", "UIStateRefs",
                    "TelemetryRefs", "Acceptance", "TestRefs", "WorkPackageRefs", "EvidenceRefs",
                    "Owner", "SourceDocument", "Notes",
                ],
                [{
                    "RequirementID": "REQ-001", "ProductGoalID": "PILLAR-001", "Module": "core",
                    "Priority": "Must", "Release": "Candidate", "Status": "Candidate", "UserStory": "Candidate",
                    "Requirement": "The candidate interaction has an observable state change.", "Dependencies": "",
                    "DataRefs": "PAR-001", "UIStateRefs": "", "TelemetryRefs": "", "Acceptance": "TEST-001 passes",
                    "TestRefs": "TEST-001", "WorkPackageRefs": "PKG-OPS-001", "EvidenceRefs": "",
                    "Owner": "System design hat", "SourceDocument": "docs/game/00_governance/project-brief.md", "Notes": "",
                }],
            )
            write_csv(
                industrial_project / "data/authoring/parameters.csv",
                [
                    "ParameterID", "Module", "Name", "Value", "Unit", "Minimum", "Maximum", "Default",
                    "Formula", "Status", "DesignRationale", "Source", "ImpactRefs", "Sensitivity",
                    "ValidationMethod", "Owner", "LastChangedVersion",
                ],
                [{
                    "ParameterID": "PAR-001", "Module": "core", "Name": "candidate_window", "Value": "1",
                    "Unit": "second", "Minimum": "0", "Maximum": "", "Default": "1", "Formula": "",
                    "Status": "Candidate", "DesignRationale": "Self-test fixture", "Source": "REQ-001",
                    "ImpactRefs": "REQ-001", "Sensitivity": "Planned", "ValidationMethod": "TEST-001",
                    "Owner": "Balance hat", "LastChangedVersion": "0.1.0",
                }],
            )
            write_csv(
                industrial_project / "data/authoring/qa-cases.csv",
                [
                    "TestID", "RequirementRefs", "Priority", "TestType", "Preconditions", "Steps",
                    "ExpectedResult", "Automation", "Platform", "Seed", "EvidenceRefs", "Status", "Owner",
                ],
                [{
                    "TestID": "TEST-001", "RequirementRefs": "REQ-001", "Priority": "High", "TestType": "Contract",
                    "Preconditions": "Fixture loaded", "Steps": "Apply candidate action", "ExpectedResult": "State changes",
                    "Automation": "Planned", "Platform": "Project-selected", "Seed": "", "EvidenceRefs": "",
                    "Status": "Candidate", "Owner": "QA hat",
                }],
            )
            write_csv(
                industrial_project / "docs/execution-plan/traceability.csv",
                [
                    "TraceID", "PlayerOutcomeRefs", "RequirementRefs", "DesignRefs", "ExecutionPackages",
                    "ImplementationOrDataRefs", "AssetOrUIRefs", "TestIDs", "EvidenceRefs", "GateDecision",
                    "Stage", "CoverageStatus", "Notes",
                ],
                [{
                    "TraceID": "TRACE-001", "PlayerOutcomeRefs": "PILLAR-001", "RequirementRefs": "REQ-001",
                    "DesignRefs": "docs/game/00_governance/project-brief.md", "ExecutionPackages": "PKG-OPS-001",
                    "ImplementationOrDataRefs": "data/authoring/parameters.csv", "AssetOrUIRefs": "",
                    "TestIDs": "TEST-001", "EvidenceRefs": "", "GateDecision": "", "Stage": "Intake",
                    "CoverageStatus": "Planned", "Notes": "Self-test fixture remains unverified",
                }],
            )
            content_report = run_python(
                industrial_validator,
                str(industrial_project),
                "--gate",
                "content",
            )
            assert content_report["pass"]
            assert content_report["details"]["traceability_coverage"]["Planned"] == 1

            requirement_path = industrial_project / "data/authoring/requirements.csv"
            with requirement_path.open("r", encoding="utf-8", newline="") as handle:
                requirement_reader = csv.DictReader(handle)
                requirement_headers = list(requirement_reader.fieldnames or [])
                requirement_rows = list(requirement_reader)
            requirement_rows[0]["Status"] = "Accepted"
            requirement_rows[0]["EvidenceRefs"] = "validation"
            write_csv(requirement_path, requirement_headers, requirement_rows)
            directory_evidence_failure = run_python(
                industrial_validator, str(industrial_project), "--gate", "content", expected=1
            )
            assert any("evidence path is unsafe or missing" in issue for issue in directory_evidence_failure["issues"])
            requirement_rows[0]["Status"] = "Candidate"
            requirement_rows[0]["EvidenceRefs"] = ""
            write_csv(requirement_path, requirement_headers, requirement_rows)

            trace_path = industrial_project / "docs/execution-plan/traceability.csv"
            with trace_path.open("r", encoding="utf-8", newline="") as handle:
                trace_reader = csv.DictReader(handle)
                trace_headers = list(trace_reader.fieldnames or [])
                trace_rows = list(trace_reader)
            trace_rows[0]["CoverageStatus"] = "Committed"
            write_csv(trace_path, trace_headers, trace_rows)
            open_chain_failure = run_python(
                industrial_validator, str(industrial_project), "--gate", "content", expected=1
            )
            assert any("committed chain is open" in issue for issue in open_chain_failure["issues"])
            empty_evidence = industrial_project / "validation/empty-evidence.txt"
            empty_evidence.write_bytes(b"")
            trace_rows[0].update({
                "PlayerOutcomeRefs": "FAKE-OUTCOME",
                "AssetOrUIRefs": "FAKE-ASSET",
                "GateDecision": "FAKE-GATE",
                "EvidenceRefs": "validation/empty-evidence.txt",
            })
            write_csv(trace_path, trace_headers, trace_rows)
            semantic_chain_failure = run_python(
                industrial_validator, str(industrial_project), "--gate", "content", expected=1
            )
            assert any("unknown PlayerOutcomeRefs" in issue for issue in semantic_chain_failure["issues"])
            assert any("unknown or missing AssetOrUIRefs" in issue for issue in semantic_chain_failure["issues"])
            assert any("unknown GateDecision" in issue for issue in semantic_chain_failure["issues"])
            assert any("evidence file is empty" in issue for issue in semantic_chain_failure["issues"])
            trace_rows[0]["CoverageStatus"] = "Planned"
            trace_rows[0].update({
                "PlayerOutcomeRefs": "PILLAR-001",
                "AssetOrUIRefs": "",
                "GateDecision": "",
                "EvidenceRefs": "",
            })
            write_csv(trace_path, trace_headers, trace_rows)

            output_payloads = {
                "deliverables/compiled-prd.md": b"# Compiled candidate PRD\n",
                "deliverables/compiled-data.csv": b"ID,Value\nROW-001,Candidate\n",
                "deliverables/compiled-data.json": b'{"status":"Candidate"}\n',
                "deliverables/compiled.schema.json": b'{"type":"object"}\n',
                "deliverables/compiled.pdf": b"%PDF-1.4\n1 0 obj<<>>endobj\nxref\n0 2\ntrailer<<>>\nstartxref\n0\n%%EOF\n",
            }
            for relative, payload in output_payloads.items():
                (industrial_project / relative).write_bytes(payload)
            write_office_fixture(industrial_project / "deliverables/compiled.docx", "docx")
            write_office_fixture(industrial_project / "deliverables/compiled.xlsx", "xlsx")
            formats = [
                ("DELIV-MD", "md", "deliverables/compiled-prd.md"),
                ("DELIV-CSV", "csv", "deliverables/compiled-data.csv"),
                ("DELIV-JSON", "json", "deliverables/compiled-data.json"),
                ("DELIV-SCHEMA", "schema", "deliverables/compiled.schema.json"),
                ("DELIV-DOCX", "docx", "deliverables/compiled.docx"),
                ("DELIV-XLSX", "xlsx", "deliverables/compiled.xlsx"),
                ("DELIV-PDF", "pdf", "deliverables/compiled.pdf"),
            ]
            deliverable_headers = [
                "DeliverableID", "Format", "SourceRefs", "OutputPath", "RequiredAtGate", "Status",
                "Generator", "ValidationCommand", "Hash", "EvidenceRefs", "Owner", "Notes",
            ]
            deliverable_rows = [{
                "DeliverableID": deliverable_id, "Format": format_name,
                "SourceRefs": "docs/game/00_governance/project-brief.md", "OutputPath": relative,
                "RequiredAtGate": "Delivery", "Status": "Validated", "Generator": "self-test fixture",
                "ValidationCommand": "validate_industrial_package.py --gate delivery",
                "Hash": digest(industrial_project / relative), "EvidenceRefs": "", "Owner": "Delivery hat",
                "Notes": "Mechanical fixture only",
            } for deliverable_id, format_name, relative in formats]
            deliverable_register = industrial_project / "deliverables/deliverable-register.csv"
            write_csv(
                deliverable_register,
                deliverable_headers,
                deliverable_rows,
            )
            docx_path = industrial_project / "deliverables/compiled.docx"
            with zipfile.ZipFile(docx_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                archive.writestr("[Content_Types].xml", "not xml")
                archive.writestr("word/document.xml", "not xml")
            docx_row = next(row for row in deliverable_rows if row["Format"] == "docx")
            docx_row["Hash"] = digest(docx_path)
            write_csv(deliverable_register, deliverable_headers, deliverable_rows)
            invalid_office_report = run_python(
                industrial_validator, str(industrial_project), "--gate", "delivery", expected=1
            )
            assert any("invalid XML in Office entry" in issue for issue in invalid_office_report["issues"])
            write_office_fixture(docx_path, "docx")
            docx_row["Hash"] = digest(docx_path)

            md_row = next(row for row in deliverable_rows if row["Format"] == "md")
            md_row["Format"] = "exe"
            write_csv(deliverable_register, deliverable_headers, deliverable_rows)
            unsupported_format_report = run_python(
                industrial_validator, str(industrial_project), "--gate", "delivery", expected=1
            )
            assert any("unsupported format" in issue for issue in unsupported_format_report["issues"])
            md_row["Format"] = "md"
            pdf_path = industrial_project / "deliverables/compiled.pdf"
            valid_pdf = pdf_path.read_bytes()
            pdf_path.write_bytes(valid_pdf + b"GARBAGE")
            pdf_row = next(row for row in deliverable_rows if row["Format"] == "pdf")
            pdf_row["Hash"] = digest(pdf_path)
            write_csv(deliverable_register, deliverable_headers, deliverable_rows)
            invalid_pdf_report = run_python(
                industrial_validator, str(industrial_project), "--gate", "delivery", expected=1
            )
            assert any("terminal EOF" in issue for issue in invalid_pdf_report["issues"])
            pdf_path.write_bytes(valid_pdf)
            pdf_row["Hash"] = digest(pdf_path)
            write_csv(deliverable_register, deliverable_headers, deliverable_rows)
            delivery_report = run_python(
                industrial_validator,
                str(industrial_project),
                "--gate",
                "delivery",
            )
            assert delivery_report["pass"]
            builder = industrial_project / "tools/build_industrial_package.py"
            build_dry = run_python(builder, str(industrial_project))
            assert build_dry["pass"] and not build_dry["written"]
            build_applied = run_python(builder, str(industrial_project), "--apply")
            assert build_applied["pass"] and len(build_applied["archive_sha256"]) == 64
            archive_path = industrial_project / str(build_applied["output"])
            first_archive_hash = digest(archive_path)
            run_python(builder, str(industrial_project), "--apply", expected=1)
            replaced = run_python(builder, str(industrial_project), "--apply", "--replace")
            assert digest(archive_path) == first_archive_hash == replaced["archive_sha256"]
            profile_path = industrial_project / "industrial-package.json"
            profile = json.loads(profile_path.read_text(encoding="utf-8"))
            profile["package_version"] = "0.2.0"
            profile_path.write_text(json.dumps(profile, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            next_version_dry = run_python(builder, str(industrial_project))
            assert next_version_dry["source_file_count"] == build_dry["source_file_count"]
            profile["package_version"] = "../escape"
            profile_path.write_text(json.dumps(profile, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            unsafe_version = run_python(builder, str(industrial_project), expected=1)
            assert any("package_version" in issue for issue in unsafe_version["issues"])
            checks.append(
                "industrial profile preserves base modes, passes staged validation, and builds a deterministic evidence-bounded package"
            )

            large_project = root / "large-scale-project"
            large_dry = run(
                "init_game_production.py",
                str(large_project),
                "--name",
                "Large Scale Self Test",
                "--project-id",
                "large-scale-self-test",
                "--large-scale-disciplines",
            )
            assert large_dry["large_scale_disciplines"]
            assert large_dry["industrial_package"] and large_dry["complete_package"]
            assert large_dry["production_system"] and len(large_dry["planned"]) == 99
            assert not large_dry["issues"]
            large_apply = run(
                "init_game_production.py",
                str(large_project),
                "--name",
                "Large Scale Self Test",
                "--project-id",
                "large-scale-self-test",
                "--large-scale-disciplines",
                "--apply",
            )
            assert len(large_apply["written"]) == 99
            large_profile = json.loads(
                (large_project / "large-scale-production.json").read_text(encoding="utf-8")
            )
            assert len(large_profile["families"]) == 8
            assert len(large_profile["disciplines"]) == 39
            assert "Large-scale discipline layer" in (large_project / "README.md").read_text(encoding="utf-8")
            assert "Large-scale discipline extension" in (
                large_project / "docs/industrial-package/README.md"
            ).read_text(encoding="utf-8")
            model_text = (
                large_project / "docs/game/00_governance/large-scale-discipline-model.md"
            ).read_text(encoding="utf-8")
            assert "catalog at `large-scale-production.json`" in model_text
            assert "FamilyAuthority" not in model_text and "`Inline`" in model_text
            large_validator = large_project / "tools/validate_industrial_package.py"
            large_structure = run_python(
                large_validator, str(large_project), "--gate", "structure"
            )
            assert large_structure["pass"] and large_structure["large_scale_disciplines"]
            large_content_scaffold = run_python(
                large_validator, str(large_project), "--gate", "content", expected=1
            )
            assert any("Applicability resolution" in issue for issue in large_content_scaffold["issues"])
            assert any("parameter-families.csv" in issue for issue in large_content_scaffold["issues"])

            decomposition_path = large_project / "data/authoring/discipline-decomposition.csv"
            with decomposition_path.open("r", encoding="utf-8", newline="") as handle:
                readiness_reader = csv.DictReader(handle)
                readiness_headers = list(readiness_reader.fieldnames or [])
                readiness_rows = list(readiness_reader)
            selected_readiness = next(
                row for row in readiness_rows if row["DisciplineID"] == "DISC-SYSTEMS-001"
            )
            selected_readiness["RequirementRefs"] = "REQ-001"
            selected_readiness["TestRefs"] = "TEST-001"
            selected_readiness["UpstreamRefs"] = "None"
            selected_readiness["DownstreamRefs"] = "None"
            selected_readiness["ParameterFamilyRefs"] = "PF-001"
            selected_readiness["ExperienceCurveRefs"] = "CURVE-001"
            write_csv(decomposition_path, readiness_headers, readiness_rows)
            for relative, id_column, id_value in [
                ("data/authoring/requirements.csv", "RequirementID", "REQ-001"),
                ("data/authoring/qa-cases.csv", "TestID", "TEST-001"),
                ("data/authoring/parameter-families.csv", "ParameterFamilyID", "PF-001"),
                ("data/authoring/experience-curves.csv", "CurveID", "CURVE-001"),
            ]:
                register_path = large_project / relative
                with register_path.open("r", encoding="utf-8", newline="") as handle:
                    register_headers = list(csv.DictReader(handle).fieldnames or [])
                write_csv(register_path, register_headers, [{id_column: id_value}])

            materializer = large_project / "tools/materialize_game_discipline.py"
            materialize_dry = run_python(
                materializer, str(large_project), "--discipline", "DISC-SYSTEMS-001"
            )
            assert materialize_dry["pass"] and not materialize_dry["written"]
            materialize_apply = run_python(
                materializer,
                str(large_project),
                "--discipline",
                "DISC-SYSTEMS-001",
                "--apply",
            )
            assert materialize_apply["pass"]
            assert (large_project / "docs/game/disciplines/systems/product-experience.md").is_file()
            blocked_materialization = run_python(
                materializer,
                str(large_project),
                "--discipline",
                "DISC-SYSTEMS-003",
                expected=1,
            )
            assert any("resolve Applicability to Required" in issue for issue in blocked_materialization["issues"])

            with decomposition_path.open("r", encoding="utf-8", newline="") as handle:
                decomposition_reader = csv.DictReader(handle)
                decomposition_headers = list(decomposition_reader.fieldnames or [])
                decomposition_rows = list(decomposition_reader)
            unsafe_row = next(
                row for row in decomposition_rows if row["DisciplineID"] == "DISC-SYSTEMS-002"
            )
            safe_proposed_path = unsafe_row["ProposedSpecPath"]
            unsafe_row["ProposedSpecPath"] = "../escape.md"
            unsafe_row["RequirementRefs"] = "REQ-001"
            unsafe_row["TestRefs"] = "TEST-001"
            unsafe_row["UpstreamRefs"] = "None"
            unsafe_row["DownstreamRefs"] = "None"
            unsafe_row["ParameterFamilyRefs"] = "PF-001"
            unsafe_row["ExperienceCurveRefs"] = "CURVE-001"
            write_csv(decomposition_path, decomposition_headers, decomposition_rows)
            unsafe_materialization = run_python(
                materializer,
                str(large_project),
                "--discipline",
                "DISC-SYSTEMS-002",
                expected=1,
            )
            assert any("safe relative Markdown path" in issue for issue in unsafe_materialization["issues"])
            unsafe_row["ProposedSpecPath"] = safe_proposed_path
            for row in decomposition_rows:
                if row["Applicability"] == "Review":
                    row["Applicability"] = "Deferred"
                    row["ApplicabilityRationale"] = "Self-test scope defers this conditional capability."
                if row["Applicability"] == "Required":
                    row["RequirementRefs"] = "REQ-001"
                    row["TestRefs"] = "TEST-001"
                    row["UpstreamRefs"] = "None"
                    row["DownstreamRefs"] = "None"
                    row["ParameterFamilyRefs"] = "PF-001"
                    row["ExperienceCurveRefs"] = "CURVE-001"
            write_csv(decomposition_path, decomposition_headers, decomposition_rows)
            for markdown_path in (large_project / "docs").rglob("*.md"):
                markdown = markdown_path.read_text(encoding="utf-8")
                markdown = re.sub(
                    r"TBD — [^\r\n]*? requires project evidence before content acceptance",
                    "Candidate — resolved mechanical self-test field",
                    markdown,
                )
                markdown_path.write_text(markdown, encoding="utf-8")

            write_csv(
                large_project / "data/authoring/product-goals.csv",
                [
                    "ProductGoalID", "Type", "Statement", "PlayerObservableOutcome", "Status",
                    "Acceptance", "TestRefs", "EvidenceRefs", "Owner", "SourceDocument", "Notes",
                ],
                [{
                    "ProductGoalID": "PILLAR-001", "Type": "Pillar",
                    "Statement": "Candidate experience remains measurable.",
                    "PlayerObservableOutcome": "A representative state change is visible.",
                    "Status": "Candidate", "Acceptance": "TEST-001 passes", "TestRefs": "TEST-001",
                    "Owner": "Product hat", "SourceDocument": "docs/game/00_governance/project-brief.md",
                }],
            )
            write_csv(
                large_project / "data/authoring/requirements.csv",
                [
                    "RequirementID", "ProductGoalID", "Module", "Priority", "Release", "Status",
                    "UserStory", "Requirement", "Dependencies", "DataRefs", "UIStateRefs",
                    "TelemetryRefs", "Acceptance", "TestRefs", "WorkPackageRefs", "EvidenceRefs",
                    "Owner", "SourceDocument", "Notes",
                ],
                [{
                    "RequirementID": "REQ-001", "ProductGoalID": "PILLAR-001", "Module": "core",
                    "Priority": "Must", "Release": "Candidate", "Status": "Candidate",
                    "Requirement": "The representative state change is deterministic.",
                    "DataRefs": "PAR-001", "Acceptance": "TEST-001 passes", "TestRefs": "TEST-001",
                    "WorkPackageRefs": "PKG-OPS-001", "Owner": "Systems hat",
                    "SourceDocument": "docs/game/01_design/core-design.md",
                }],
            )
            write_csv(
                large_project / "data/authoring/qa-cases.csv",
                [
                    "TestID", "RequirementRefs", "Priority", "TestType", "Preconditions", "Steps",
                    "ExpectedResult", "Automation", "Platform", "Seed", "ParameterSetRef",
                    "ParameterSetHash", "MetricRefs", "Tolerance", "RollbackCheck", "EvidenceRefs",
                    "Status", "OwnerHat", "AuditEvidenceRefs", "Notes",
                ],
                [{
                    "TestID": "TEST-001", "RequirementRefs": "REQ-001", "Priority": "High",
                    "TestType": "Contract", "Preconditions": "Candidate fixture loaded",
                    "Steps": "Apply the representative transition", "ExpectedResult": "State changes once",
                    "Automation": "Planned", "Platform": "Project-selected", "Seed": "7",
                    "MetricRefs": "candidate_metric", "Tolerance": "0", "RollbackCheck": "Planned",
                    "Status": "Candidate", "OwnerHat": "QA hat",
                }],
            )
            write_csv(
                large_project / "docs/execution-plan/traceability.csv",
                [
                    "TraceID", "PlayerOutcomeRefs", "RequirementRefs", "DesignRefs", "ExecutionPackages",
                    "ImplementationOrDataRefs", "AssetOrUIRefs", "TestIDs", "EvidenceRefs", "GateDecision",
                    "Stage", "CoverageStatus", "Notes",
                ],
                [{
                    "TraceID": "TRACE-001", "PlayerOutcomeRefs": "PILLAR-001",
                    "RequirementRefs": "REQ-001", "DesignRefs": "docs/game/01_design/core-design.md",
                    "ExecutionPackages": "PKG-OPS-001", "ImplementationOrDataRefs": "PAR-001",
                    "TestIDs": "TEST-001", "Stage": "Intake", "CoverageStatus": "Planned",
                }],
            )
            write_csv(
                large_project / "data/authoring/feature-system-catalog.csv",
                [
                    "SystemID", "DisciplineID", "SystemName", "PlayerOutcomeRefs", "RequirementRefs",
                    "StateOwner", "RuleAuthority", "DataAuthority", "ParameterFamilyRefs", "UIRefs",
                    "ContentRefs", "TechnicalRefs", "Dependencies", "ReviewerHats", "Status", "Depth",
                    "Acceptance", "TestRefs", "EvidenceRefs", "Notes",
                ],
                [{
                    "SystemID": "SYS-001", "DisciplineID": "DISC-SYSTEMS-001",
                    "SystemName": "Representative state system", "PlayerOutcomeRefs": "PILLAR-001",
                    "RequirementRefs": "REQ-001", "StateOwner": "Systems hat",
                    "RuleAuthority": "docs/game/01_design/core-design.md",
                    "DataAuthority": "data/authoring/parameters.csv", "ParameterFamilyRefs": "PF-001",
                    "Dependencies": "None", "ReviewerHats": "QA hat", "Status": "Candidate", "Depth": "Outline",
                    "Acceptance": "TEST-001 passes", "TestRefs": "TEST-001",
                }],
            )
            write_csv(
                large_project / "data/authoring/parameter-families.csv",
                [
                    "ParameterFamilyID", "Name", "Domain", "OwnerHat", "CanonicalSource",
                    "PlayerOutcomeRefs", "RequirementRefs", "UpstreamFamilyRefs", "DownstreamFamilyRefs",
                    "AffectedDisciplineRefs", "AffectedSystemRefs", "FormulaAuthority", "Units",
                    "TelemetryRefs", "SimulationRefs", "Guardrails", "RollbackValues", "Status",
                    "Version", "EvidenceRefs", "Notes",
                ],
                [{
                    "ParameterFamilyID": "PF-001", "Name": "Representative response window",
                    "Domain": "systems", "OwnerHat": "Balance hat",
                    "CanonicalSource": "data/authoring/parameters.csv", "PlayerOutcomeRefs": "PILLAR-001",
                    "RequirementRefs": "REQ-001", "AffectedDisciplineRefs": "DISC-SYSTEMS-001",
                    "AffectedSystemRefs": "SYS-001", "FormulaAuthority": "data/authoring/parameters.csv",
                    "Units": "second", "TelemetryRefs": "TEL-001", "SimulationRefs": "SIM-001", "Guardrails": "0..2",
                    "RollbackValues": "PAR-001=1", "Status": "Candidate", "Version": "NUM-001",
                }],
            )
            write_csv(
                large_project / "data/authoring/parameters.csv",
                [
                    "ParameterID", "ParameterFamilyID", "Module", "Name", "ValueType", "Value", "Unit",
                    "FormulaID", "Precision", "Rounding", "Clamp", "DependsOn", "Guardrail", "Baseline",
                    "Rollback", "EffectiveVersion", "Evidence", "Minimum", "Maximum", "Default", "Formula",
                    "Status", "DesignRationale", "SourceAuthority", "ImpactRefs", "Sensitivity",
                    "ValidationMethod", "OwnerHat", "LastChangedVersion", "ExperienceCurveRefs",
                    "AuditEvidenceRefs", "Notes",
                ],
                [{
                    "ParameterID": "PAR-001", "ParameterFamilyID": "PF-001", "Module": "core",
                    "Name": "candidate_window", "ValueType": "number", "Value": "1", "Unit": "second",
                    "FormulaID": "FORM-001", "Precision": "1", "Rounding": "half-up", "Clamp": "0..2",
                    "Guardrail": "0..2", "Baseline": "1", "Rollback": "1",
                    "EffectiveVersion": "NUM-001", "Minimum": "0", "Maximum": "2", "Default": "1",
                    "Status": "Candidate", "DesignRationale": "Self-test fixture",
                    "SourceAuthority": "docs/game/01_design/balance-data.md", "ImpactRefs": "IMP-001",
                    "Sensitivity": "Planned", "ValidationMethod": "TEST-001", "OwnerHat": "Balance hat",
                    "LastChangedVersion": "NUM-001", "ExperienceCurveRefs": "CURVE-001",
                }],
            )
            parameter_set_hash = digest(large_project / "data/authoring/parameters.csv")
            write_csv(
                large_project / "data/authoring/telemetry-events.csv",
                [
                    "EventID", "RequirementRefs", "Trigger", "Properties", "SchemaVersion", "SchemaHash",
                    "MetricRefs", "ExperimentRefs", "PrivacyClass", "ConsentRequirement", "Sampling",
                    "RetentionPolicy", "Version", "OwnerHat", "Status", "Validation", "AuditEvidenceRefs", "Notes",
                ],
                [{
                    "EventID": "TEL-001", "RequirementRefs": "REQ-001",
                    "Trigger": "representative transition", "Properties": "candidate_metric:number",
                    "SchemaVersion": "1", "SchemaHash": "1" * 64, "MetricRefs": "candidate_metric",
                    "ExperimentRefs": "EXP-001", "PrivacyClass": "none",
                    "ConsentRequirement": "Not applicable — local mechanical fixture", "Sampling": "all fixture runs",
                    "RetentionPolicy": "ephemeral self-test", "Version": "1", "OwnerHat": "Analytics hat",
                    "Status": "Candidate", "Validation": "TEST-001",
                }],
            )
            write_csv(
                large_project / "data/dataset-registry.csv",
                [
                    "DatasetID", "AuthorityPath", "ExportCsv", "ExportJson", "SchemaPath", "SchemaHash",
                    "DatasetHash", "Status", "OwnerHat", "Generator", "ValidationCommand", "DriftMetric",
                    "DriftThreshold", "DriftReportPath", "RollbackTarget", "RollbackProcedure",
                    "AuditEvidenceRefs", "Notes",
                ],
                [{
                    "DatasetID": "DATASET-001", "AuthorityPath": "data/authoring/parameters.csv",
                    "ExportCsv": "data/authoring/parameters.csv",
                    "SchemaPath": "docs/game/01_design/data/balance-table-schema.md",
                    "SchemaHash": "1" * 64, "DatasetHash": parameter_set_hash, "Status": "Candidate",
                    "OwnerHat": "Configuration data hat", "Generator": "authoring workflow",
                    "ValidationCommand": "tools/validate_industrial_package.py --gate content",
                    "DriftMetric": "sha256", "DriftThreshold": "0",
                    "DriftReportPath": "validation/numeric-drift-report.md", "RollbackTarget": "NUM-001",
                    "RollbackProcedure": "Restore the NUM-001 parameter set and rerun TEST-001.",
                }],
            )
            write_csv(
                large_project / "data/authoring/simulation-scenarios.csv",
                [
                    "SimulationID", "Hypothesis", "ParameterRefs", "ParameterSetHash", "InputRefs",
                    "InputHash", "FormulaSchemaVersion", "FormulaSchemaHash", "Seed", "Iterations",
                    "Scenarios", "Metrics", "BaselineVersion", "BaselineMetricRefs", "Tolerance",
                    "SuccessGuardrails", "StopConditions", "RollbackTrigger", "RollbackValues", "ScriptPath",
                    "InputPath", "OutputPath", "EvidenceState", "OwnerHat", "AuditEvidenceRefs", "Limitations",
                ],
                [{
                    "SimulationID": "SIM-001", "Hypothesis": "The candidate window stays in guardrails.",
                    "ParameterRefs": "PAR-001", "ParameterSetHash": parameter_set_hash,
                    "FormulaSchemaVersion": "FORM-001", "FormulaSchemaHash": "1" * 64,
                    "Seed": "7", "Iterations": "100", "Scenarios": "representative",
                    "Metrics": "candidate_metric", "BaselineVersion": "NUM-001",
                    "BaselineMetricRefs": "candidate_metric", "Tolerance": "0.1",
                    "SuccessGuardrails": "0..2", "StopConditions": "outside guardrail",
                    "RollbackTrigger": "regression", "RollbackValues": "PAR-001=1",
                    "EvidenceState": "Candidate", "OwnerHat": "Numerical analysis hat",
                    "Limitations": "Mechanical self-test fixture; no product-quality claim.",
                }],
            )
            write_csv(
                large_project / "data/authoring/parameter-impact-matrix.csv",
                [
                    "ImpactID", "FromParameterID", "ToParameterID", "ParameterFamilyID",
                    "AffectedDisciplineID", "AffectedSystemID", "Relation", "Direction", "Condition",
                    "ExpectedPlayerEffect", "Sensitivity", "RiskLevel", "CompensatingFamilyRefs",
                    "GuardrailRefs", "SimulationRefs", "TelemetryRefs", "RegressionTestRefs",
                    "DecisionOwner", "Status", "EvidenceRefs", "Notes",
                ],
                [{
                    "ImpactID": "IMP-001", "FromParameterID": "PAR-001",
                    "ParameterFamilyID": "PF-001", "AffectedDisciplineID": "DISC-SYSTEMS-001",
                    "AffectedSystemID": "SYS-001", "Relation": "controls", "Direction": "positive",
                    "Condition": "representative state", "ExpectedPlayerEffect": "observable timing changes",
                    "Sensitivity": "medium", "RiskLevel": "medium", "SimulationRefs": "SIM-001",
                    "TelemetryRefs": "TEL-001", "RegressionTestRefs": "TEST-001",
                    "DecisionOwner": "Balance hat", "Status": "Candidate",
                }],
            )
            write_csv(
                large_project / "data/authoring/experience-curves.csv",
                [
                    "CurveID", "CurveType", "PlayerSegment", "Window", "Denominator", "HorizontalAxis",
                    "VerticalMetric", "TargetShape", "TargetRange", "ObservedValue", "ObservedEvidenceRefs",
                    "MilestoneRefs", "ParameterFamilyRefs", "ContentRefs", "TelemetryMetricRefs",
                    "SimulationRefs", "SuccessGuardrails", "FailureSignals", "OwnerHat", "Status",
                    "Version", "Notes",
                ],
                [{
                    "CurveID": "CURVE-001", "CurveType": "response", "PlayerSegment": "representative",
                    "Window": "prototype", "Denominator": "attempt", "HorizontalAxis": "attempt index",
                    "VerticalMetric": "candidate_metric", "TargetShape": "stable", "TargetRange": "0..2",
                    "ParameterFamilyRefs": "PF-001", "TelemetryMetricRefs": "TEL-001",
                    "SimulationRefs": "SIM-001",
                    "SuccessGuardrails": "0..2", "FailureSignals": "outside guardrail",
                    "OwnerHat": "Balance hat", "Status": "Candidate", "Version": "NUM-001",
                }],
            )
            write_csv(
                large_project / "data/authoring/tuning-experiments.csv",
                [
                    "ExperimentID", "Hypothesis", "BaselineVersion", "ParameterSetHash",
                    "FormulaSchemaVersion", "Seed", "IndependentParameterFamily", "ControlledFamilyRefs",
                    "Scenarios", "PlayerSegments", "MetricRefs", "SuccessGuardrails",
                    "RegressionTolerance", "StopConditions", "RollbackTrigger", "RollbackValues",
                    "ScriptPath", "InputPath", "OutputPath", "TelemetryRefs", "TestRefs", "OwnerHat",
                    "Status", "EvidenceRefs", "Limitations",
                ],
                [{
                    "ExperimentID": "EXP-001", "Hypothesis": "The baseline preserves the target guardrail.",
                    "BaselineVersion": "NUM-001", "ParameterSetHash": parameter_set_hash,
                    "FormulaSchemaVersion": "FORM-001", "Seed": "7",
                    "IndependentParameterFamily": "PF-001", "Scenarios": "SIM-001",
                    "PlayerSegments": "representative", "MetricRefs": "candidate_metric",
                    "SuccessGuardrails": "0..2", "RegressionTolerance": "0.1",
                    "StopConditions": "outside guardrail", "RollbackTrigger": "regression",
                    "RollbackValues": "PAR-001=1", "TelemetryRefs": "TEL-001", "TestRefs": "TEST-001",
                    "OwnerHat": "Numerical analysis hat", "Status": "Candidate",
                    "Limitations": "Mechanical self-test fixture; no observed-player evidence.",
                }],
            )
            write_csv(
                large_project / "data/authoring/numeric-version-manifest.csv",
                [
                    "VersionID", "ParentVersion", "EffectiveStage", "ParameterSetPath", "ParameterSetHash",
                    "FormulaSchemaVersion", "DatasetRefs", "SimulationRefs", "TelemetryRefs",
                    "DriftReportPath", "MigrationPath", "RollbackTarget", "Status", "OwnerHat",
                    "EvidenceRefs", "Notes",
                ],
                [{
                    "VersionID": "NUM-001", "EffectiveStage": "Prototype",
                    "ParameterSetPath": "data/authoring/parameters.csv", "ParameterSetHash": parameter_set_hash,
                    "FormulaSchemaVersion": "FORM-001", "DatasetRefs": "DATASET-001",
                    "SimulationRefs": "SIM-001", "TelemetryRefs": "TEL-001",
                    "DriftReportPath": "validation/numeric-drift-report.md",
                    "MigrationPath": "validation/numeric-migration-plan.md",
                    "RollbackTarget": "NUM-001", "Status": "Candidate", "OwnerHat": "Balance hat",
                    "Notes": "Initial candidate version self-references its rollback baseline.",
                }],
            )
            large_content_pass = run_python(
                large_validator, str(large_project), "--gate", "content"
            )
            assert large_content_pass["pass"]

            telemetry_path = large_project / "data/authoring/telemetry-events.csv"
            with telemetry_path.open("r", encoding="utf-8", newline="") as handle:
                telemetry_reader = csv.DictReader(handle)
                telemetry_headers = list(telemetry_reader.fieldnames or [])
                telemetry_rows = list(telemetry_reader)
            write_csv(telemetry_path, telemetry_headers, [])
            missing_telemetry = run_python(
                large_validator, str(large_project), "--gate", "content", expected=1
            )
            assert any("telemetry-events.csv: large-scale content gate requires" in issue for issue in missing_telemetry["issues"])
            write_csv(telemetry_path, telemetry_headers, telemetry_rows)

            system_path = large_project / "data/authoring/feature-system-catalog.csv"
            with system_path.open("r", encoding="utf-8", newline="") as handle:
                system_reader = csv.DictReader(handle)
                system_headers = list(system_reader.fieldnames or [])
                system_rows = list(system_reader)
            valid_rule_authority = system_rows[0]["RuleAuthority"]
            system_rows[0]["RuleAuthority"] = "../../outside-authority.md"
            write_csv(system_path, system_headers, system_rows)
            unsafe_authority = run_python(
                large_validator, str(large_project), "--gate", "content", expected=1
            )
            assert any("unknown or missing RuleAuthority" in issue for issue in unsafe_authority["issues"])
            system_rows[0]["RuleAuthority"] = valid_rule_authority
            write_csv(system_path, system_headers, system_rows)

            tuning_path = large_project / "data/authoring/tuning-experiments.csv"
            with tuning_path.open("r", encoding="utf-8", newline="") as handle:
                tuning_reader = csv.DictReader(handle)
                tuning_headers = list(tuning_reader.fieldnames or [])
                tuning_rows = list(tuning_reader)
            tuning_rows[0]["BaselineVersion"] = "NUM-UNKNOWN"
            write_csv(tuning_path, tuning_headers, tuning_rows)
            unknown_baseline = run_python(
                large_validator, str(large_project), "--gate", "content", expected=1
            )
            assert any("unknown BaselineVersion" in issue for issue in unknown_baseline["issues"])
            tuning_rows[0]["BaselineVersion"] = "NUM-001"
            write_csv(tuning_path, tuning_headers, tuning_rows)

            parameter_path = large_project / "data/authoring/parameters.csv"
            with parameter_path.open("r", encoding="utf-8", newline="") as handle:
                parameter_reader = csv.DictReader(handle)
                parameter_headers = list(parameter_reader.fieldnames or [])
                parameter_rows = list(parameter_reader)
            parameter_rows[0]["Minimum"] = "2"
            parameter_rows[0]["Maximum"] = "1"
            write_csv(parameter_path, parameter_headers, parameter_rows)
            invalid_range = run_python(
                large_validator, str(large_project), "--gate", "content", expected=1
            )
            assert any("Minimum exceeds Maximum" in issue for issue in invalid_range["issues"])
            assert any("ParameterSetHash does not match ParameterSetPath" in issue for issue in invalid_range["issues"])
            parameter_rows[0]["Minimum"] = "0"
            parameter_rows[0]["Maximum"] = "2"
            parameter_rows[0]["DependsOn"] = "PAR-001"
            parameter_rows[0]["Formula"] = "${PAR-001}"
            write_csv(parameter_path, parameter_headers, parameter_rows)
            cyclic_parameters = run_python(
                large_validator, str(large_project), "--gate", "content", expected=1
            )
            assert any("parameters.csv: dependency cycle" in issue for issue in cyclic_parameters["issues"])
            parameter_rows[0]["DependsOn"] = ""
            parameter_rows[0]["Formula"] = "${PAR-UNKNOWN}"
            write_csv(parameter_path, parameter_headers, parameter_rows)
            undeclared_formula = run_python(
                large_validator, str(large_project), "--gate", "content", expected=1
            )
            assert any("Formula references parameters absent from DependsOn" in issue for issue in undeclared_formula["issues"])
            checks.append(
                "large-scale overlay creates the governed package, covers 8 families and 39 capability lanes, materializes Required authorities on demand, and validates numerical dependencies, ranges, curves, versions, and rollback contracts"
            )

            state_path = root / "work-state.json"
            accepted = work_item("W01", "accepted", evidence=["evidence/review.md"])
            ready = work_item("W02", "ready", dependencies=["W01"])
            ready["goal"] = "验证 W02 中文输出"
            write_state(state_path, [accepted, ready])
            selected_work = run("next_work_item.py", str(state_path))
            assert selected_work["work_item"]["id"] == "W02"
            legacy_console = subprocess.run(
                [sys.executable, str(SCRIPT_DIR / "next_work_item.py"), str(state_path), "--json"],
                capture_output=True,
                text=False,
                env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "0", "PYTHONIOENCODING": "cp1252"},
                check=False,
            )
            assert legacy_console.returncode == 0, legacy_console.stderr.decode("utf-8", errors="replace")
            assert json.loads(legacy_console.stdout.decode("utf-8"))["work_item"]["goal"] == "验证 W02 中文输出"
            before_state = digest(state_path)
            transition = run("transition_work_item.py", str(state_path), "W02", "in_progress")
            assert not transition["written"] and digest(state_path) == before_state

            invalid_state = root / "invalid-state.json"
            write_state(invalid_state, [accepted, ready], gate_status="invalid_gate")
            run("validate_game_state.py", str(invalid_state), expected=1)
            run("next_work_item.py", str(invalid_state), expected=1)
            run("transition_work_item.py", str(invalid_state), "W02", "in_progress", expected=1)

            unmet_state = root / "unmet-state.json"
            unmet_dependency = work_item("W01", "ready")
            write_state(unmet_state, [unmet_dependency, ready])
            run("transition_work_item.py", str(unmet_state), "W02", "in_progress", expected=1)

            supersede_state = root / "supersede-state.json"
            write_state(supersede_state, [accepted])
            run("transition_work_item.py", str(supersede_state), "W01", "superseded", expected=1)
            run("transition_work_item.py", str(supersede_state), "W01", "superseded", "--change-decision-evidence", "evidence/review.md", expected=1)
            run("transition_work_item.py", str(supersede_state), "W01", "superseded", "--change-decision-evidence", "evidence/decision.md", "--apply")
            run("validate_game_state.py", str(supersede_state))
            superseded = json.loads(supersede_state.read_text(encoding="utf-8"))["work_items"][0]
            assert superseded["change_decision_evidence"] == ["evidence/decision.md"]
            checks.append("work-item commands validate state, dependencies, atomic preview, and supersede evidence")

            ledger = root / "art-batches.csv"
            rows = [
                {header: "" for header in LEDGER_HEADERS},
                {header: "" for header in LEDGER_HEADERS},
            ]
            rows[0].update({"BatchID": "B01", "BoardID": "BOARD-01", "Status": "Planned", "PlannedFilename": "board-01.png"})
            rows[1].update({"BatchID": "B02", "BoardID": "BOARD-02", "Status": "Planned", "PlannedFilename": "board-02.png"})
            write_ledger(ledger, rows)
            selected = run("next_art_batch.py", str(ledger))
            assert selected["selection"]["batch_id"] == "B01"
            rows[0]["BlockedReason"] = "provenance unresolved"
            write_ledger(ledger, rows)
            blocked = run("next_art_batch.py", str(ledger), expected=2)
            assert blocked["reason"] == "unresolved_blocked_reason"
            rows[0]["BlockedReason"] = ""
            write_ledger(ledger, rows)
            checks.append("batch selector respects ordering and non-empty BlockedReason")

            before = digest(ledger)
            preview = run("transition_art_batch.py", str(ledger), "BOARD-01", "BriefReady")
            assert not preview["written"] and digest(ledger) == before
            run("transition_art_batch.py", str(ledger), "BOARD-01", "BriefReady", "--apply")
            run("transition_art_batch.py", str(ledger), "BOARD-01", "InProgress", "--apply")
            run("transition_art_batch.py", str(ledger), "BOARD-01", "ReviewNeeded", expected=1)
            run("transition_art_batch.py", str(ledger), "BOARD-01", "ReviewNeeded", "--output-path", "outputs/board-01.png", "--apply")
            run("transition_art_batch.py", str(ledger), "BOARD-01", "Accepted", "--reviewer", "art-reviewer", expected=1)
            run("transition_art_batch.py", str(ledger), "BOARD-01", "Accepted", "--reviewer", " ", "--review-evidence", " ", expected=1)
            with ledger.open(newline="", encoding="utf-8") as handle:
                preaccepted_rows = list(csv.DictReader(handle))
            preaccepted_rows[0]["Evidence"] = "review:evidence/existing-review.md"
            write_ledger(ledger, preaccepted_rows)
            run("transition_art_batch.py", str(ledger), "BOARD-01", "Accepted", "--reviewer", "art-reviewer", "--review-evidence", "evidence/existing-review.md", expected=1)
            run("transition_art_batch.py", str(ledger), "BOARD-01", "Accepted", "--reviewer", "art-reviewer", "--review-evidence", "evidence/art-review.md", "--apply")
            run("transition_art_batch.py", str(ledger), "BOARD-01", "Imported", "--reviewer", "engine-reviewer", "--qa-status", "Passed", expected=1)
            with ledger.open(newline="", encoding="utf-8") as handle:
                preimport_rows = list(csv.DictReader(handle))
            preimport_rows[0]["Evidence"] += ";in-engine:evidence/existing-engine.png"
            write_ledger(ledger, preimport_rows)
            run("transition_art_batch.py", str(ledger), "BOARD-01", "Imported", "--reviewer", "engine-reviewer", "--qa-status", "Passed", "--engine-evidence", "evidence/existing-engine.png", expected=1)
            run("transition_art_batch.py", str(ledger), "BOARD-01", "Imported", "--reviewer", "engine-reviewer", "--qa-status", "Passed", "--engine-evidence", "evidence/in-engine.png", "--apply")
            selected = run("next_art_batch.py", str(ledger))
            assert selected["selection"]["batch_id"] == "B02"
            with ledger.open(newline="", encoding="utf-8") as handle:
                final_rows = list(csv.DictReader(handle))
            final_rows[0]["QAStatus"] = "Failed"
            final_rows[0]["Evidence"] = "review:evidence/art-review.md"
            write_ledger(ledger, final_rows)
            run("next_art_batch.py", str(ledger), expected=1)
            final_rows[0].update({"Status": "Accepted", "QAStatus": "", "Evidence": ""})
            write_ledger(ledger, final_rows)
            run("transition_art_batch.py", str(ledger), "BOARD-01", "Imported", "--reviewer", "engine-reviewer", "--qa-status", "Passed", "--engine-evidence", "evidence/in-engine.png", expected=1)
            checks.append("art transitions are atomic and evidence-gated through Imported")

            try:
                from PIL import Image
            except ImportError as error:
                raise AssertionError("Pillow is required for the image-inspection self-test") from error
            opaque = root / "opaque.png"
            transparent = root / "transparent.png"
            Image.new("RGB", (4, 4), (255, 0, 0)).save(opaque)
            Image.new("RGBA", (4, 4), (255, 0, 0, 0)).save(transparent)
            run("inspect_art_board.py", str(opaque), "--require-alpha", expected=1)
            run("inspect_art_board.py", str(transparent), "--min-transparent-ratio", "-0.1", expected=1)
            passed_image = run("inspect_art_board.py", str(transparent), "--require-alpha", "--cols", "2", "--rows", "2")
            assert passed_image["manual_review_required"] and len(passed_image["sha256"]) == 64
            run("inspect_art_board.py", str(transparent), "--expected-name", "wrong.png", expected=1)
            checks.append("image checker fails opaque input and preserves manual-review boundary")
    except (AssertionError, OSError, ValueError, json.JSONDecodeError) as error:
        print(json.dumps({"status": "FAILED", "checks": checks, "error": str(error)}, ensure_ascii=False, indent=2))
        return 1

    print(json.dumps({"status": "OK", "checks": checks}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
