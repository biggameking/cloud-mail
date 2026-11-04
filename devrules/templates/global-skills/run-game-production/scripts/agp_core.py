#!/usr/bin/env python3
"""Core persistence and utility primitives for run-game-production.

The runtime deliberately uses only the Python standard library. Optional packages
(such as jsonschema) improve validation but are not required for basic operation.
"""
from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator
import copy
import hashlib
import json
import os
import secrets
import shutil
import socket
import subprocess
import tempfile
import time

UTC = timezone.utc


class AGPError(RuntimeError):
    """Base exception for deterministic CLI failures."""


class LockError(AGPError):
    """Raised when the durable runtime lock cannot be acquired."""


def utc_now() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_timestamp(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UTC)
    except (ValueError, TypeError) as exc:
        raise AGPError(f"Invalid RFC3339 timestamp: {value!r}") from exc


def add_seconds(value: str | None, seconds: int) -> str:
    base = parse_timestamp(value) if value else datetime.now(UTC)
    assert base is not None
    return (base + timedelta(seconds=seconds)).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def load_json(path: Path, default: Any = None) -> Any:
    if not path.exists():
        if default is not None:
            return copy.deepcopy(default)
        raise AGPError(f"Missing required JSON file: {path}")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise AGPError(f"Invalid JSON in {path}: {exc}") from exc


def atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    tmp = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
        try:
            dir_fd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        except OSError:
            pass
    finally:
        if tmp.exists():
            tmp.unlink(missing_ok=True)


def atomic_write_json(path: Path, data: Any) -> None:
    atomic_write_text(path, json.dumps(data, ensure_ascii=False, indent=2, sort_keys=False) + "\n")


def append_jsonl(path: Path, record: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n"
    with path.open("a", encoding="utf-8") as handle:
        handle.write(line)
        handle.flush()
        os.fsync(handle.fileno())


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def safe_relpath(path: Path, root: Path) -> str:
    try:
        return str(path.resolve().relative_to(root.resolve())).replace(os.sep, "/")
    except ValueError:
        return str(path.resolve())


def git_info(project_root: Path) -> dict[str, Any]:
    def run(args: list[str]) -> str:
        try:
            return subprocess.check_output(args, cwd=project_root, stderr=subprocess.DEVNULL, text=True).strip()
        except (subprocess.CalledProcessError, FileNotFoundError):
            return ""

    sha = run(["git", "rev-parse", "HEAD"])
    branch = run(["git", "branch", "--show-current"])
    status = run(["git", "status", "--porcelain"])
    return {"git_sha": sha, "branch": branch, "dirty": bool(status)}


def deep_get(data: Any, dotted_path: str, default: Any = None) -> Any:
    current = data
    for part in dotted_path.split("."):
        if isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return default
    return current


def percentile(values: list[float], q: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return float(ordered[0])
    index = (len(ordered) - 1) * q
    low = int(index)
    high = min(low + 1, len(ordered) - 1)
    fraction = index - low
    return float(ordered[low] * (1 - fraction) + ordered[high] * fraction)


@dataclass
class RuntimeLock:
    path: Path
    ttl_seconds: int = 300
    wait_seconds: float = 0.0
    token: str = ""

    @staticmethod
    def _pid_is_alive(pid: Any) -> bool:
        try:
            value = int(pid)
            if value <= 0:
                return False
        except (TypeError, ValueError, OverflowError):
            return False

        if os.name == "nt":
            # On Windows os.kill(pid, 0) calls TerminateProcess rather than the
            # POSIX existence probe. Use a query-only process handle and fail
            # closed when Windows will not let us prove the owner is gone.
            try:
                import ctypes

                process_query_limited_information = 0x1000
                kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
                handle = kernel32.OpenProcess(process_query_limited_information, False, value)
                if handle:
                    kernel32.CloseHandle(handle)
                    return True
                return ctypes.get_last_error() == 5  # ERROR_ACCESS_DENIED
            except (AttributeError, OSError):
                return True

        try:
            os.kill(value, 0)
            return True
        except ProcessLookupError:
            return False
        except PermissionError:
            return True
        except (OSError, OverflowError):
            return False

    def acquire(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        deadline = time.monotonic() + max(0.0, self.wait_seconds)
        self.token = secrets.token_hex(16)
        while True:
            now = datetime.now(UTC)
            payload = {
                "token": self.token,
                "pid": os.getpid(),
                "host": socket.gethostname(),
                "created_at": utc_now(),
                "expires_at": (now + timedelta(seconds=self.ttl_seconds)).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            }
            try:
                fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as handle:
                    json.dump(payload, handle, ensure_ascii=False)
                    handle.flush()
                    os.fsync(handle.fileno())
                return
            except FileExistsError:
                try:
                    existing = load_json(self.path, {})
                    expiry = parse_timestamp(existing.get("expires_at"))
                except (AGPError, OSError):
                    raise LockError(f"Runtime lock is unreadable and cannot be safely reclaimed: {self.path}")
                expired = expiry is not None and expiry <= now
                same_host = existing.get("host") == payload["host"]
                owner_alive = self._pid_is_alive(existing.get("pid")) if same_host else True
                if expired and same_host and not owner_alive:
                    try:
                        self.path.unlink()
                    except FileNotFoundError:
                        pass
                    continue
                if time.monotonic() >= deadline:
                    raise LockError(f"Runtime is locked by another process: {self.path}")
                time.sleep(0.1)

    def release(self) -> None:
        if not self.path.exists():
            return
        try:
            existing = load_json(self.path, {})
            if existing.get("token") == self.token:
                self.path.unlink(missing_ok=True)
        except (AGPError, OSError):
            # Never remove a lock we cannot prove we own.
            return

    def __enter__(self) -> "RuntimeLock":
        self.acquire()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.release()


class RuntimeStore:
    """File-backed runtime store with atomic writes and an append-only audit log."""

    def __init__(self, project_root: Path, skill_root: Path | None = None):
        self.project_root = project_root.resolve()
        self.skill_root = (skill_root or Path(__file__).resolve().parents[1]).resolve()
        self.runtime_dir = self.project_root / "docs" / "production-runtime"
        self.evidence_dir = self.project_root / "docs" / "production-evidence"
        self.memory_dir = self.project_root / "docs" / "production-memory"
        self.audit_path = self.runtime_dir / "audit" / "events.jsonl"
        self.lock_path = self.runtime_dir / ".runtime.lock"

    @property
    def templates_dir(self) -> Path:
        return self.skill_root / "templates"

    @property
    def schemas_dir(self) -> Path:
        return self.skill_root / "schemas"

    def path(self, name: str) -> Path:
        return self.runtime_dir / name

    def read(self, name: str, default: Any = None) -> Any:
        return load_json(self.path(name), default)

    def write(self, name: str, data: Any) -> None:
        atomic_write_json(self.path(name), data)

    @contextmanager
    def locked(self, ttl_seconds: int = 300, wait_seconds: float = 0.0) -> Iterator[RuntimeLock]:
        with RuntimeLock(self.lock_path, ttl_seconds=ttl_seconds, wait_seconds=wait_seconds) as lock:
            yield lock

    def ensure_dirs(self) -> None:
        for path in [
            self.runtime_dir / "audit",
            self.runtime_dir / "task-results",
            self.runtime_dir / "incidents",
            self.runtime_dir / "reports",
            self.runtime_dir / "context",
            self.runtime_dir / "snapshots",
            self.runtime_dir / "locks",
            self.evidence_dir,
            self.memory_dir,
        ]:
            path.mkdir(parents=True, exist_ok=True)

    def copy_template(self, template_name: str, destination_name: str | None = None, *, overwrite: bool = False) -> Path:
        source = self.templates_dir / template_name
        if not source.exists():
            raise AGPError(f"Missing packaged template: {source}")
        destination = self.path(destination_name or template_name)
        if destination.exists() and not overwrite:
            return destination
        destination.parent.mkdir(parents=True, exist_ok=True)
        if source.suffix == ".json":
            atomic_write_json(destination, load_json(source))
        else:
            atomic_write_text(destination, source.read_text(encoding="utf-8"))
        return destination

    def record_event(
        self,
        action: str,
        actor: str,
        *,
        entity_type: str = "runtime",
        entity_id: str = "project",
        before: Any = None,
        after: Any = None,
        details: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        state_path = self.path("run-state.json")
        state = load_json(state_path, {})
        sequence = int(state.get("last_event_seq", 0)) + 1
        record = {
            "schema_version": "1.0.0",
            "seq": sequence,
            "event_id": f"EVT-{sequence:08d}",
            "at": utc_now(),
            "actor": actor,
            "action": action,
            "entity_type": entity_type,
            "entity_id": entity_id,
            "before": before,
            "after": after,
            "details": details or {},
        }
        append_jsonl(self.audit_path, record)
        if state:
            state["last_event_seq"] = sequence
            state["updated_at"] = record["at"]
            atomic_write_json(state_path, state)
        return record

    def refresh_build_identity(self) -> dict[str, Any]:
        state = self.read("run-state.json")
        build = state.setdefault("build", {})
        info = git_info(self.project_root)
        build.update(info)
        config_path = self.path("runtime-config.json")
        if config_path.exists():
            config = load_json(config_path)
            build["engine_version"] = config.get("project", {}).get("engine_version", "")
        state["updated_at"] = utc_now()
        self.write("run-state.json", state)
        return build

    def runtime_files(self) -> list[Path]:
        if not self.runtime_dir.exists():
            return []
        return sorted(p for p in self.runtime_dir.rglob("*") if p.is_file() and p.name != ".runtime.lock")

    def clean_runtime_copy(self, target: Path) -> None:
        target.mkdir(parents=True, exist_ok=True)
        for source in self.runtime_files():
            relative = source.relative_to(self.runtime_dir)
            destination = target / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, destination)


def json_print(data: Any) -> None:
    print(json.dumps(data, ensure_ascii=False, indent=2))
