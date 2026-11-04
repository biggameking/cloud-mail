#!/usr/bin/env python3
"""Read-only Blender MCP wheel checks. Never import, extract or install the wheel."""
from __future__ import annotations

import argparse
import base64
import configparser
import csv
import hashlib
import io
import json
import re
import stat
import sys
import zipfile
import zlib
from email import policy
from email.parser import BytesParser
from pathlib import Path

MAX_WHEEL_BYTES = 16 * 1024 * 1024
MAX_UNPACKED_BYTES = 64 * 1024 * 1024
MAX_MEMBERS = 512
LOCK_KEYS = {
    "schemaVersion", "upstreamCommit", "version", "filename", "sha256",
    "requiresPython", "requiresDist", "sourceFiles",
}


class InspectionError(ValueError):
    """A stable error code; never echo untrusted archive contents or local paths."""


def require(condition: bool, code: str) -> None:
    if not condition:
        raise InspectionError(code)


def git_blob(data: bytes) -> str:
    # SHA-1 here is Git object identity, not a replacement for artifact SHA-256.
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def safe_member(name: str) -> bool:
    parts = name.rstrip("/").split("/")
    return bool(name and not name.startswith("/") and "\\" not in name
                and ":" not in name and all(p and p not in {".", ".."} for p in parts)
                and not any(ord(c) < 32 or ord(c) == 127 for c in name))


def validate_lock(lock: dict) -> None:
    require(isinstance(lock, dict) and set(lock) == LOCK_KEYS, "lock-shape-invalid")
    require(type(lock["schemaVersion"]) is int and lock["schemaVersion"] == 1,
            "lock-version-invalid")
    for field, pattern in (("upstreamCommit", r"[0-9a-f]{40}"),
                           ("sha256", r"[0-9a-f]{64}"),
                           ("version", r"[0-9]+\.[0-9]+\.[0-9]+")):
        require(isinstance(lock[field], str) and re.fullmatch(pattern, lock[field]) is not None,
                "lock-identity-invalid")
    require(lock["filename"] == f"blender_mcp-{lock['version']}-py3-none-any.whl",
            "lock-filename-invalid")
    require(isinstance(lock["requiresPython"], str) and bool(lock["requiresPython"]),
            "lock-python-invalid")
    deps = lock["requiresDist"]
    require(isinstance(deps, list) and all(isinstance(x, str) and x for x in deps)
            and len(set(deps)) == len(deps), "lock-dependencies-invalid")
    files = lock["sourceFiles"]
    require(isinstance(files, dict) and "blender_mcp/bundled/addon.py" in files,
            "lock-source-map-invalid")
    for name, digest in files.items():
        require(isinstance(name, str) and safe_member(name) and not name.endswith("/")
                and isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{40}", digest) is not None,
                "lock-source-map-invalid")


def read_archive(data: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        require(0 < len(entries) <= MAX_MEMBERS, "archive-member-budget")
        require(sum(i.file_size for i in entries) <= MAX_UNPACKED_BYTES, "archive-size-budget")
        names: set[str] = set()
        files: dict[str, bytes] = {}
        for item in entries:
            name = item.filename
            require(safe_member(name) and name == item.orig_filename, "archive-path-invalid")
            require(name not in names, "archive-duplicate-member")
            names.add(name)
            mode = stat.S_IFMT(item.external_attr >> 16)
            require(mode in (0, stat.S_IFREG, stat.S_IFDIR), "archive-special-file")
            require(not item.flag_bits & 1, "archive-encrypted")
            require(item.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                    "archive-compression-unsupported")
            if item.is_dir():
                require(item.file_size == 0 and mode != stat.S_IFREG, "archive-directory-invalid")
                continue
            require(mode != stat.S_IFDIR, "archive-file-invalid")
            files[name] = archive.read(item)  # ZipFile checks CRC; nothing is extracted.
        return files


def check_record(files: dict[str, bytes], record_name: str) -> None:
    require(record_name in files, "record-missing")
    rows = csv.reader(io.StringIO(files[record_name].decode("utf-8")), strict=True)
    seen: set[str] = set()
    for row in rows:
        require(len(row) == 3, "record-row-invalid")
        name, digest, size = row
        require(name in files and name not in seen, "record-member-invalid")
        seen.add(name)
        if name == record_name:
            require(digest == "" and size == "", "record-self-hash-invalid")
            continue
        require(digest.startswith("sha256=") and re.fullmatch(r"[0-9]+", size) is not None,
                "record-hash-or-size-invalid")
        expected = base64.urlsafe_b64encode(hashlib.sha256(files[name]).digest()).rstrip(b"=").decode()
        require(digest == "sha256=" + expected and int(size) == len(files[name]),
                "record-content-mismatch")
    require(seen == set(files), "record-incomplete")


def normalized_dependency(value: str) -> tuple[str, tuple[str, ...]]:
    # This candidate has unmarked requirements; normalize only specifier ordering.
    compact = re.sub(r"\s+", "", str(value))
    match = re.fullmatch(r"([A-Za-z0-9_.-]+)([^;@\[\]]*)", compact)
    require(match is not None, "dependency-syntax-unsupported")
    return (re.sub(r"[-_.]+", "-", match[1]).lower(), tuple(sorted(match[2].split(","))))


def single_header(message, name: str) -> str:
    values = message.get_all(name, [])
    require(len(values) == 1, "metadata-header-invalid")
    return str(values[0]).strip()


def check_metadata(files: dict[str, bytes], lock: dict, info: str) -> None:
    require(info + "/METADATA" in files and info + "/WHEEL" in files,
            "metadata-missing")
    metadata = BytesParser(policy=policy.default).parsebytes(files[info + "/METADATA"])
    require(not metadata.defects, "metadata-invalid")
    require(re.sub(r"[-_.]+", "-", single_header(metadata, "Name")).lower() == "blender-mcp",
            "package-name-mismatch")
    require(single_header(metadata, "Version") == lock["version"], "package-version-mismatch")
    compact = lambda s: re.sub(r"\s+", "", str(s))
    require(compact(single_header(metadata, "Requires-Python")) == compact(lock["requiresPython"]),
            "package-python-mismatch")
    require(sorted(map(normalized_dependency, metadata.get_all("Requires-Dist", [])))
            == sorted(map(normalized_dependency, lock["requiresDist"])), "package-dependencies-mismatch")
    wheel = BytesParser(policy=policy.default).parsebytes(files[info + "/WHEEL"])
    require(single_header(wheel, "Wheel-Version") == "1.0"
            and single_header(wheel, "Root-Is-Purelib").lower() == "true"
            and single_header(wheel, "Tag") == "py3-none-any", "wheel-format-unsupported")
    require(info + "/entry_points.txt" in files, "entrypoint-missing")
    parser = configparser.ConfigParser(interpolation=None, strict=True)
    parser.read_string(files[info + "/entry_points.txt"].decode("utf-8"))
    require(not parser.defaults() and parser.sections() == ["console_scripts"]
            and dict(parser["console_scripts"]) == {"blender-mcp": "blender_mcp.server:main"},
            "entrypoint-mismatch")


def inspect_wheel(wheel_path: Path, lock: dict) -> dict:
    validate_lock(lock)
    require(wheel_path.name == lock["filename"], "wheel-filename-mismatch")
    require(wheel_path.is_file() and not wheel_path.is_symlink(), "wheel-file-invalid")
    with wheel_path.open("rb") as handle:
        data = handle.read(MAX_WHEEL_BYTES + 1)
    require(len(data) <= MAX_WHEEL_BYTES, "wheel-size-budget")
    observed = hashlib.sha256(data).hexdigest()
    require(observed == lock["sha256"], "wheel-sha256-mismatch")
    files = read_archive(data)
    info = f"blender_mcp-{lock['version']}.dist-info"
    require(all(n.startswith(("blender_mcp/", info + "/")) for n in files),
            "wheel-layout-unsupported")
    check_record(files, info + "/RECORD")
    check_metadata(files, lock, info)
    for name, expected in lock["sourceFiles"].items():
        require(name in files, "source-file-missing")
        require(git_blob(files[name]) == expected, "source-content-mismatch")
    inventory = [{"member": name, "sha256": hashlib.sha256(content).hexdigest(),
                  "sizeBytes": len(content)} for name, content in sorted(files.items())]
    unmapped = [x for x in inventory if x["member"].startswith("blender_mcp/")
                and x["member"] not in lock["sourceFiles"]]
    return {
        "recordType": "blender-mcp-wheel-inspection", "schemaVersion": 1,
        "status": "byte-checks-passed", "wheelSha256": observed,
        "upstreamCommit": lock["upstreamCommit"], "sourceMapMatched": True,
        "configPresent": "blender_mcp/config.py" in files,
        "unmappedPackageFiles": unmapped, "inventory": inventory,
        "reviewRequired": True, "runtimeVerified": False,
        "installationAuthorized": False,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wheel", required=True, type=Path)
    parser.add_argument("--lock", required=True, type=Path)
    args = parser.parse_args(argv)
    try:
        require(args.lock.is_file() and not args.lock.is_symlink(), "lock-file-invalid")
        with args.lock.open("rb") as handle:
            raw = handle.read(65537)
        require(len(raw) <= 65536, "lock-size-budget")
        result = inspect_wheel(args.wheel, json.loads(raw))
    except InspectionError as error:
        result = {"status": "rejected", "code": str(error), "runtimeVerified": False}
    except (OSError, UnicodeError, ValueError, TypeError, zipfile.BadZipFile,
            RuntimeError, EOFError, csv.Error, configparser.Error, zlib.error):
        result = {"status": "rejected", "code": "inspection-input-invalid", "runtimeVerified": False}
    print(json.dumps(result, ensure_ascii=True, sort_keys=True, indent=2))
    return 0 if result["status"] == "byte-checks-passed" else 1


if __name__ == "__main__":
    sys.exit(main())
