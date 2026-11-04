#!/usr/bin/env python3
"""Build a deterministic industrial documentation ZIP after delivery validation."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any


EXCLUDED_NAMES = {
    ".git", ".hg", ".svn", "__pycache__", ".pytest_cache", ".mypy_cache",
    ".ruff_cache", ".DS_Store", "Thumbs.db",
}
ROOT_FILES = ("industrial-package.json", "README.md", "AGENTS.md", ".gitignore", ".gitattributes")
MANIFEST_RELATIVE = "validation/MANIFEST_SHA256.txt"
INTEGRITY_RELATIVE = "validation/PACKAGE_INTEGRITY.json"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path("."), help="Project root")
    parser.add_argument("--apply", action="store_true", help="Write manifest, archive, and integrity report")
    parser.add_argument("--replace", action="store_true", help="Replace an existing archive")
    parser.add_argument("--json", action="store_true", help="Print machine-readable report")
    return parser.parse_args()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def safe_relative(value: object) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    normalized = value.replace("\\", "/").strip()
    pure = PurePosixPath(normalized)
    if pure.is_absolute() or ".." in pure.parts or (len(normalized) > 1 and normalized[1] == ":"):
        return None
    return pure.as_posix()


def resolve_inside(root: Path, value: object) -> Path | None:
    relative = safe_relative(value)
    if relative is None:
        return None
    candidate = (root / relative).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    return candidate


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="\n", dir=path.parent, delete=False) as handle:
        handle.write(content)
        temporary = Path(handle.name)
    os.replace(temporary, path)


def run_delivery_validator(root: Path) -> dict[str, Any]:
    validator = root / "tools" / "validate_industrial_package.py"
    completed = subprocess.run(
        [sys.executable, str(validator), str(root), "--gate", "delivery", "--json"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1"},
        check=False,
    )
    try:
        report = json.loads(completed.stdout)
    except json.JSONDecodeError as error:
        raise RuntimeError(
            f"delivery validator did not return JSON (exit {completed.returncode}): {completed.stderr}"
        ) from error
    if completed.returncode != 0 or not report.get("pass"):
        raise RuntimeError("delivery gate failed: " + "; ".join(report.get("issues", [])))
    return report


def load_profile(root: Path) -> dict[str, Any]:
    try:
        profile = json.loads((root / "industrial-package.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f"cannot load industrial-package.json: {error}") from error
    if not isinstance(profile, dict):
        raise RuntimeError("industrial-package.json must contain an object")
    return profile


def collect_files(root: Path, profile: dict[str, Any], output_relative: str) -> list[Path]:
    relative_roots = list(profile.get("source_roots", []))
    deliverables_root = profile.get("deliverables_root")
    if deliverables_root:
        relative_roots.append(deliverables_root)
    candidates: set[Path] = set()
    for relative in relative_roots:
        source_root = resolve_inside(root, relative)
        if source_root is None or not source_root.exists():
            raise RuntimeError(f"declared source root is unsafe or missing: {relative!r}")
        if source_root.is_file():
            candidates.add(source_root)
            continue
        for path in source_root.rglob("*"):
            if not path.is_file() or any(part in EXCLUDED_NAMES for part in path.relative_to(root).parts):
                continue
            if path.suffix.lower() == ".zip" and "-industrial-package-" in path.name:
                continue
            candidates.add(path)
    for filename in ROOT_FILES:
        path = root / filename
        if path.is_file():
            candidates.add(path)

    excluded_relatives = {output_relative, INTEGRITY_RELATIVE, MANIFEST_RELATIVE}
    return sorted(
        (path for path in candidates if path.relative_to(root).as_posix() not in excluded_relatives),
        key=lambda path: path.relative_to(root).as_posix(),
    )


def manifest_text(root: Path, files: list[Path]) -> str:
    return "".join(
        f"{sha256(path)}  {path.relative_to(root).as_posix()}\n"
        for path in files
    )


def deterministic_write(archive: zipfile.ZipFile, source: Path, archive_name: str) -> None:
    info = zipfile.ZipInfo(archive_name, date_time=(1980, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    archive.writestr(info, source.read_bytes())


def verify_archive(archive_path: Path, prefix: str, root: Path, files: list[Path]) -> None:
    expected = {
        f"{prefix}/{path.relative_to(root).as_posix()}": sha256(path)
        for path in files
    }
    try:
        with zipfile.ZipFile(archive_path) as archive:
            bad = archive.testzip()
            if bad:
                raise RuntimeError(f"archive contains a corrupt entry: {bad}")
            names = set(archive.namelist())
            missing = sorted(set(expected) - names)
            extra = sorted(names - set(expected))
            if missing or extra:
                raise RuntimeError(f"archive entry mismatch; missing={missing}, extra={extra}")
            for name, expected_hash in expected.items():
                if hashlib.sha256(archive.read(name)).hexdigest() != expected_hash:
                    raise RuntimeError(f"archive hash mismatch for {name}")
    except zipfile.BadZipFile as error:
        raise RuntimeError(f"archive is invalid: {error}") from error


def main() -> int:
    args = parse_args()
    root = args.root.expanduser().resolve()
    issues: list[str] = []
    report: dict[str, Any] = {
        "mode": "apply" if args.apply else "dry-run",
        "root": str(root),
        "pass": False,
        "issues": issues,
    }
    try:
        delivery_report = run_delivery_validator(root)
        profile = load_profile(root)
        project_id = str(profile.get("project_id", ""))
        version = str(profile.get("package_version", ""))
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", project_id):
            raise RuntimeError("project_id must match ^[a-z0-9][a-z0-9-]*$")
        if not re.fullmatch(r"[0-9A-Za-z][0-9A-Za-z._-]*", version):
            raise RuntimeError("package_version must match ^[0-9A-Za-z][0-9A-Za-z._-]*$")
        deliverables_root = resolve_inside(root, profile.get("deliverables_root"))
        if deliverables_root is None:
            raise RuntimeError("deliverables_root is unsafe or missing")
        output_name = f"{project_id}-industrial-package-{version}.zip"
        output_relative = (PurePosixPath(str(profile.get("deliverables_root"))) / output_name).as_posix()
        output_path = resolve_inside(root, output_relative)
        if output_path is None:
            raise RuntimeError("computed archive path escapes the project root")
        if output_path.exists() and not args.replace:
            raise RuntimeError(f"output already exists; pass --replace to replace it: {output_relative}")

        source_files = collect_files(root, profile, output_relative)
        manifest_path = root / MANIFEST_RELATIVE
        package_prefix = f"{project_id}-industrial-package-{version}"
        report.update({
            "project_id": project_id,
            "package_version": version,
            "delivery_gate": delivery_report.get("pass"),
            "output": output_relative,
            "manifest": MANIFEST_RELATIVE,
            "source_file_count": len(source_files),
        })

        if args.apply:
            atomic_write(manifest_path, manifest_text(root, source_files))
            packaged_files = sorted([*source_files, manifest_path], key=lambda path: path.relative_to(root).as_posix())
            deliverables_root.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile("wb", suffix=".zip", dir=deliverables_root, delete=False) as handle:
                temporary_archive = Path(handle.name)
            try:
                with zipfile.ZipFile(temporary_archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
                    for path in packaged_files:
                        archive_name = f"{package_prefix}/{path.relative_to(root).as_posix()}"
                        deterministic_write(archive, path, archive_name)
                verify_archive(temporary_archive, package_prefix, root, packaged_files)
                os.replace(temporary_archive, output_path)
            finally:
                if temporary_archive.exists():
                    temporary_archive.unlink()

            integrity = {
                "schema_version": 1,
                "project_id": project_id,
                "package_version": version,
                "archive": output_relative,
                "archive_sha256": sha256(output_path),
                "entry_count": len(packaged_files),
                "manifest": MANIFEST_RELATIVE,
                "verified_at": utc_now(),
                "limitations": delivery_report.get("details", {}).get("limitations", []),
            }
            atomic_write(root / INTEGRITY_RELATIVE, json.dumps(integrity, ensure_ascii=False, indent=2) + "\n")
            report.update({
                "written": [MANIFEST_RELATIVE, output_relative, INTEGRITY_RELATIVE],
                "archive_sha256": integrity["archive_sha256"],
                "entry_count": integrity["entry_count"],
            })
        else:
            report["written"] = []
        report["pass"] = True
    except (OSError, RuntimeError, ValueError) as error:
        issues.append(str(error))

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"Industrial package build: {'READY' if report['pass'] else 'FAIL'} ({report['mode']})")
        if report.get("output"):
            print(f"  output: {report['output']}")
        for issue in issues:
            print(f"  issue: {issue}")
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
