"""Profile-local native adapter; all task data travels over bounded stdin."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import subprocess
import stat
import threading
import time
from types import SimpleNamespace
from typing import Any

_FILES = {"__init__.py", "runtime.py", "plugin.yaml", "skills/entry/SKILL.md", "binding.json"}
_ENTRIES = {"integrations/hermes-host/bridge.mjs", "integrations/hermes-host/paths.mjs"}
_LIMIT = 128 * 1024
_UNAVAILABLE = (
    "DevRules adapter unavailable. Run the profile's ownership audit and verify the exact "
    "project context. Read devrules:entry for recovery; do not claim routing, checks or "
    "completion passed. Existing host tools and permissions are unchanged."
)


_DIAGNOSTICS = frozenset({
    "invalid-repository-setting", "profile-session-project-conflict", "session-project-required",
    "configured-working-directory-unavailable", "parent-traversal-rejected", "noncanonical-path",
    "path-unavailable", "installation-drift", "bridge-entry-drift", "bridge-unavailable",
    "installation-changed-start-new-session", "invalid-bridge-response", "prompt-over-budget",
    "request-over-budget", "bridge-timeout", "bridge-output-or-pipe-failed",
    "partial-project-authority", "operating-contract-empty", "project-discovery-over-budget",
})


def _failure_context(error) -> str:
    code = str(error) if isinstance(error, ValueError) and str(error) in _DIAGNOSTICS else "adapter-validation-failed"
    return f"{_UNAVAILABLE} Reason: {code}."


def _path(raw: Any, *, directory: bool = True) -> Path:
    if not isinstance(raw, (str, Path)) or not str(raw) or any(ord(c) < 32 for c in str(raw)):
        raise ValueError("invalid-path")
    value = Path(raw)
    if ".." in value.parts:
        raise ValueError("parent-traversal-rejected")
    if not value.is_absolute() or any(p.is_symlink() for p in (value, *value.parents)):
        raise ValueError("noncanonical-path")
    if not (value.is_dir() if directory else value.is_file()):
        raise ValueError("path-unavailable")
    return value.resolve(strict=True)


def _read(file: Path) -> bytes:
    file = _path(file, directory=False)
    before = file.stat()
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    fd = os.open(file, flags)
    with os.fdopen(fd, "rb") as source:
        opened = os.fstat(source.fileno())
        if not stat.S_ISREG(opened.st_mode) or (before.st_dev, before.st_ino) != (opened.st_dev, opened.st_ino):
            raise ValueError("file-identity-changed")
        result = source.read(_LIMIT + 1)
        after = os.fstat(source.fileno())
    if len(result) > _LIMIT:
        raise ValueError("file-over-budget")
    current = _path(file, directory=False).stat()
    if (after.st_size, after.st_mtime_ns, after.st_ctime_ns) != (current.st_size, current.st_mtime_ns, current.st_ctime_ns):
        raise ValueError("file-identity-changed")
    if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns, opened.st_ctime_ns) != (
            current.st_dev, current.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns):
        raise ValueError("file-identity-changed")
    return result


def _run_bridge(argv, *, input, cwd, env, timeout=8, limit=_LIMIT):
    """Bound both pipes while reading; never spool raw task data to disk.

    The known bridge spawns no subprocesses. Cleanup owns this exact child, not
    a user session or a process-name match; this is not a general runner/sandbox.
    """
    payload = input.encode("utf-8")
    if len(payload) > 64 * 1024:
        raise ValueError("request-over-budget")
    if not 0 < timeout <= 8 or type(limit) is not int or not 0 < limit <= _LIMIT:
        raise ValueError("invalid-transport-budget")
    process = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.PIPE, cwd=cwd, env=env, shell=False, bufsize=0,
                               **({"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {}))
    failure = threading.Event()
    output = bytearray()

    def read_pipe(pipe, retain):
        total = 0
        try:
            while chunk := pipe.read(4096):
                total += len(chunk)
                if total > limit:
                    failure.set()
                    return
                if retain:
                    output.extend(chunk)
        except (OSError, ValueError):
            failure.set()
        finally:
            pipe.close()

    def write_input():
        try:
            offset = 0
            while offset < len(payload):
                count = process.stdin.write(payload[offset:])
                if not count:
                    raise BrokenPipeError()
                offset += count
        except (OSError, ValueError):
            failure.set()
        finally:
            process.stdin.close()

    threads = [threading.Thread(target=read_pipe, args=(process.stdout, True), daemon=True),
               threading.Thread(target=read_pipe, args=(process.stderr, False), daemon=True),
               threading.Thread(target=write_input, daemon=True)]
    deadline = time.monotonic() + timeout
    try:
        for thread in threads:
            thread.start()
        while process.poll() is None or any(thread.is_alive() for thread in threads):
            if failure.is_set():
                raise ValueError("bridge-output-or-pipe-failed")
            if time.monotonic() >= deadline:
                raise ValueError("bridge-timeout")
            time.sleep(0.01)
        if failure.is_set():
            raise ValueError("bridge-output-or-pipe-failed")
        return SimpleNamespace(returncode=process.returncode, stdout=output.decode("utf-8"))
    finally:
        if process.poll() is None:
            process.kill()
        process.wait(timeout=1)
        for thread in threads:
            if thread.ident is not None:
                thread.join(timeout=0.2)


def _keys(value: Any, names: set[str]) -> None:
    if not isinstance(value, dict) or set(value) != names:
        raise ValueError("invalid-contract")


class Adapter:
    def __init__(self, directory: Path, context: Any):
        self.directory = _path(directory)
        self.context = context
        self.binding = self._binding()

    def _binding(self) -> dict:
        receipt = json.loads(_read(self.directory / "installation.json"))
        _keys(receipt, {"schemaVersion", "owner", "files"})
        if type(receipt["schemaVersion"]) is not int or receipt["schemaVersion"] != 1 or receipt["owner"] != "devrules/hermes-host":
            raise ValueError("unowned-installation")
        _keys(receipt["files"], _FILES)
        for name, digest in receipt["files"].items():
            if hashlib.sha256(_read(self.directory / name)).hexdigest() != digest:
                raise ValueError("installation-drift")
        binding = json.loads(_read(self.directory / "binding.json"))
        _keys(binding, {"schemaVersion", "templateRoot", "nodePath", "entryHashes"})
        if type(binding["schemaVersion"]) is not int or binding["schemaVersion"] != 1:
            raise ValueError("unsupported-binding")
        root = _path(binding["templateRoot"])
        _path(binding["nodePath"], directory=False)
        _keys(binding["entryHashes"], _ENTRIES)
        for name, digest in binding["entryHashes"].items():
            if hashlib.sha256(_read(root / name)).hexdigest() != digest:
                raise ValueError("bridge-entry-drift")
        return binding

    def _repository(self, platform: str = "", session_cwd: str = "", explicit_repo: str = "") -> Path:
        configured = self.context.get_config("repository", "")
        if not isinstance(configured, str):
            raise ValueError("invalid-repository-setting")
        # Hermes' context-local resolver is essential for multiplexed gateways.
        # Do not take a process-global cwd as a gateway's project identity.
        if not session_cwd:
            from agent.runtime_cwd import resolve_context_cwd, scope_terminal_cwd
            resolved = resolve_context_cwd()
            if resolved is not None:
                session_cwd = str(resolved)
            elif scope_terminal_cwd():
                raise ValueError("configured-working-directory-unavailable")
        observed = _path(session_cwd) if session_cwd else None
        if explicit_repo and configured and _path(explicit_repo) != _path(configured):
            raise ValueError("profile-session-project-conflict")
        if explicit_repo or configured:
            selected = _path(explicit_repo or configured)
            if observed is not None and observed != selected and selected not in observed.parents:
                raise ValueError("profile-session-project-conflict")
            if observed is not None:
                for parent in (observed, *observed.parents):
                    if parent == selected:
                        break
                    if (parent / ".git").exists() or (parent / ".git").is_symlink():
                        raise ValueError("profile-session-project-conflict")
                return observed
            return selected
        if observed is not None:
            return observed
        if platform == "cli":
            return _path(os.getcwd())
        raise ValueError("session-project-required")

    def entry_context(self, info: Any) -> str:
        # Native Hermes freezes this small pointer. Rule bodies remain canonical,
        # and per-turn context carries their current digest instead of editing a
        # cached system prompt or retained conversation messages.
        return (
            "Use DevRules as the shared work-system authority below host/user instructions. "
            "Load skill_view('devrules:entry') and read the complete operating contract at "
            "the exact path supplied by the per-turn DevRules context. Select only routed "
            "workflows and live Skills; never copy or auto-promote their sources. "
            "The adapter supplies instructions and routing, not a sandbox, permission grant "
            "or proof of completion. On missing context or adapter errors, use the canonical "
            "DevRules CLI and report unavailable evidence. Keep native memory, provider "
            "and project state owners separate; no background work is enabled here."
        )

    def _call(self, operation: str, repo: Path, prompt: str = "") -> dict:
        if not isinstance(prompt, str) or len(prompt.encode("utf-8")) > 48 * 1024:
            raise ValueError("prompt-over-budget")
        if self._binding() != self.binding:
            raise ValueError("installation-changed-start-new-session")
        root = Path(self.binding["templateRoot"])
        request = {"schemaVersion": 1, "operation": operation, "repo": str(repo), "prompt": prompt}
        # Do not forward provider keys, NODE_OPTIONS, PYTHONPATH or Hermes secrets.
        allowed = {"PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"}
        environment = {key: value for key, value in os.environ.items() if key.upper() in allowed}
        result = _run_bridge(
            [self.binding["nodePath"], str(root / "integrations/hermes-host/bridge.mjs")],
            input=json.dumps(request, ensure_ascii=False), cwd=repo, env=environment, timeout=8,
        )
        if len(result.stdout.encode("utf-8")) > _LIMIT:
            raise ValueError("bridge-unavailable")
        response = json.loads(result.stdout)
        if result.returncode != 0:
            if (isinstance(response, dict) and type(response.get("schemaVersion")) is int
                    and response.get("schemaVersion") == 1 and response.get("host") == "hermes"
                    and response.get("status") == "unavailable" and response.get("reason") in _DIAGNOSTICS):
                raise ValueError(response["reason"])
            raise ValueError("bridge-unavailable")
        if (not isinstance(response, dict) or type(response.get("schemaVersion")) is not int
                or response.get("schemaVersion") != 1
                or response.get("host") != "hermes" or response.get("repo") != str(repo)
                or response.get("operation") != operation
                or response.get("status") not in {"ready", "degraded"}
                or not isinstance(response.get("context"), str)
                or len(response["context"]) > 6500):
            raise ValueError("invalid-bridge-response")
        return response

    def before_turn(self, user_message="", platform="", **kwargs):
        try:
            repo = self._repository(platform=platform)
            return {"context": self._call("route", repo, user_message)["context"]}
        except Exception as error:
            return {"context": _failure_context(error)}

    def command(self, raw_args: str = "") -> str:
        usage = 'Usage: /devrules status | /devrules route <task>; optional --repo "<absolute path>" after the verb. No mutating command passthrough.'
        try:
            text = raw_args.strip() or "status"
            verb, _, tail = text.partition(" ")
            if verb not in {"status", "route"}:
                return usage
            tail = tail.lstrip()
            explicit = ""
            if tail.startswith("--repo "):
                explicit, end = json.JSONDecoder().raw_decode(tail[7:].lstrip())
                if not isinstance(explicit, str) or not explicit:
                    return usage
                remaining = tail[7:].lstrip()[end:]
                if remaining and not remaining[0].isspace():
                    return usage
                tail = remaining.lstrip()
            if (verb == "status" and tail) or (verb == "route" and not tail):
                return usage
            # Native slash callbacks do not identify a CLI surface. An explicit
            # path is a read-only recovery option, not a process-global cwd guess.
            repo = self._repository(explicit_repo=explicit)
            response = self._call(verb, repo, tail)
            return json.dumps(response, ensure_ascii=False, indent=2)
        except Exception as error:
            return _failure_context(error)
