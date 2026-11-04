#!/usr/bin/env python3
"""Provision one Cockpit-managed Antigravity account into an isolated macOS CLI HOME.

The helper deliberately emits only a privacy-safe result. OAuth material is
kept in memory, sent to Cockpit's authenticated localhost WebSocket, and then
written to the dedicated macOS Keychain through security(1)'s stdin mode.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import os
from pathlib import Path
import shlex
import socket
import struct
import subprocess
import sys
import uuid


class ProvisionError(Exception):
    """An expected, privacy-safe provisioning failure."""


def result_ok(**fields: object) -> None:
    print(json.dumps({"ok": True, **fields}, separators=(",", ":")))


def result_fail(reason: str) -> None:
    print(json.dumps({"ok": False, "reason": reason}, separators=(",", ":")))
    raise SystemExit(78)


def read_json(path: Path) -> object:
    if path.is_symlink():
        raise ProvisionError("symlink-input")
    try:
        with path.open(encoding="utf-8") as stream:
            return json.load(stream)
    except (OSError, ValueError):
        raise ProvisionError("invalid-json-input") from None


def receive_exact(sock: socket.socket, size: int) -> bytes:
    chunks = bytearray()
    while len(chunks) < size:
        chunk = sock.recv(size - len(chunks))
        if not chunk:
            raise ProvisionError("cockpit-websocket-closed")
        chunks.extend(chunk)
    return bytes(chunks)


def send_frame(sock: socket.socket, opcode: int, payload: bytes) -> None:
    mask = os.urandom(4)
    masked = bytes(value ^ mask[index % 4] for index, value in enumerate(payload))
    size = len(masked)
    if size < 126:
        header = bytes((0x80 | opcode, 0x80 | size))
    elif size < 65536:
        header = bytes((0x80 | opcode, 0x80 | 126)) + struct.pack("!H", size)
    else:
        header = bytes((0x80 | opcode, 0x80 | 127)) + struct.pack("!Q", size)
    sock.sendall(header + mask + masked)


def receive_frame(sock: socket.socket) -> tuple[int, bytes]:
    first, second = receive_exact(sock, 2)
    opcode = first & 0x0F
    size = second & 0x7F
    masked = bool(second & 0x80)
    if size == 126:
        size = struct.unpack("!H", receive_exact(sock, 2))[0]
    elif size == 127:
        size = struct.unpack("!Q", receive_exact(sock, 8))[0]
    mask = receive_exact(sock, 4) if masked else b""
    payload = receive_exact(sock, size)
    if masked:
        payload = bytes(value ^ mask[index % 4] for index, value in enumerate(payload))
    return opcode, payload


def cockpit_accounts(server_path: Path) -> list[dict[str, object]]:
    server = read_json(server_path)
    if not isinstance(server, dict):
        raise ProvisionError("cockpit-server-shape-invalid")
    try:
        port = int(server["ws_port"])
        session_auth = server["auth_token"]
    except (KeyError, TypeError, ValueError):
        raise ProvisionError("cockpit-server-fields-missing") from None
    if not isinstance(session_auth, str) or not session_auth:
        raise ProvisionError("cockpit-session-auth-missing")

    key = base64.b64encode(os.urandom(16)).decode("ascii")
    request_id = str(uuid.uuid4())
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=15) as sock:
            sock.settimeout(15)
            handshake = (
                f"GET / HTTP/1.1\r\n"
                f"Host: 127.0.0.1:{port}\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {key}\r\n"
                "Sec-WebSocket-Version: 13\r\n"
                f"X-Auth-Token: {session_auth}\r\n\r\n"
            ).encode("ascii")
            sock.sendall(handshake)
            header = bytearray()
            while b"\r\n\r\n" not in header:
                header.extend(sock.recv(4096))
                if len(header) > 65536:
                    raise ProvisionError("cockpit-websocket-handshake-too-large")
            if b"101 Switching Protocols" not in header:
                raise ProvisionError("cockpit-websocket-handshake-failed")

            request = {
                "type": "request.get_accounts_with_tokens",
                "payload": {"request_id": request_id, "auth_token": session_auth},
            }
            send_frame(sock, 0x1, json.dumps(request, separators=(",", ":")).encode())
            for _ in range(16):
                opcode, payload = receive_frame(sock)
                if opcode == 0x9:
                    send_frame(sock, 0xA, payload)
                    continue
                if opcode == 0x8:
                    raise ProvisionError("cockpit-websocket-closed")
                if opcode not in (0x1, 0x2):
                    continue
                try:
                    message = json.loads(payload.decode("utf-8"))
                except (UnicodeDecodeError, ValueError):
                    raise ProvisionError("cockpit-response-invalid") from None
                if message.get("type") == "event.ready":
                    continue
                if (
                    message.get("type") == "response.accounts_with_tokens"
                    and message.get("payload", {}).get("request_id") == request_id
                ):
                    accounts = message.get("payload", {}).get("accounts")
                    if not isinstance(accounts, list):
                        raise ProvisionError("cockpit-accounts-shape-invalid")
                    return [entry for entry in accounts if isinstance(entry, dict)]
    except (OSError, socket.timeout):
        raise ProvisionError("cockpit-websocket-unavailable") from None
    raise ProvisionError("cockpit-accounts-response-missing")


def run_security(
    args: list[str],
    env: dict[str, str],
    input_text: str | None = None,
    *,
    allow_failure: bool = False,
) -> None:
    try:
        completed = subprocess.run(
            ["/usr/bin/security", *args],
            input=input_text,
            text=True,
            capture_output=True,
            env=env,
            timeout=20,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        raise ProvisionError("security-command-unavailable") from None
    if completed.returncode != 0 and not allow_failure:
        raise ProvisionError("security-command-failed")


def ensure_dedicated_home(target_home: Path) -> None:
    resolved = target_home.resolve()
    global_home = Path.home().resolve()
    if resolved in (global_home, global_home / ".gemini"):
        raise ProvisionError("dedicated-home-is-global")
    target_home.mkdir(parents=True, exist_ok=True)
    target_home.chmod(0o700)


def provision_macos_keychain(target_home: Path, account: dict[str, object]) -> Path:
    ensure_dedicated_home(target_home)
    keychain_dir = target_home / "Library" / "Keychains"
    keychain_dir.mkdir(parents=True, exist_ok=True)
    keychain_dir.chmod(0o700)
    keychain_path = keychain_dir / "login.keychain-db"
    if keychain_path.is_symlink():
        raise ProvisionError("dedicated-keychain-symlink")

    env = dict(os.environ)
    env["HOME"] = str(target_home)
    env["XDG_CONFIG_HOME"] = str(target_home / ".config")
    if not keychain_path.exists():
        run_security(["create-keychain", "-p", "", str(keychain_path)], env)

    # HOME-scoped Security.framework lookup uses this search/default keychain.
    run_security(["list-keychains", "-s", str(keychain_path)], env)
    run_security(["default-keychain", "-s", str(keychain_path)], env)
    run_security(["unlock-keychain", "-p", "", str(keychain_path)], env)

    try:
        expiry = dt.datetime.fromtimestamp(
            int(account["expires_at"]), dt.timezone.utc
        ).isoformat(timespec="microseconds").replace("+00:00", "Z")
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ProvisionError("account-expiry-invalid") from None

    payload = {
        "token": {
            "access_token": account["access_token"],
            "token_type": "Bearer",
            "refresh_token": account["refresh_token"],
            "expiry": expiry,
        },
        "auth_method": "consumer",
    }
    try:
        payload_json = json.dumps(payload, separators=(",", ":"))
        keychain_value = (
            "go-keyring-base64:"
            + base64.b64encode(payload_json.encode("utf-8")).decode("ascii")
        )
    except (TypeError, ValueError):
        raise ProvisionError("account-token-shape-invalid") from None

    # `security add-generic-password -U` can wait on an existing item in a
    # dedicated keychain. Delete only this exact, isolated item first so
    # repeated explicit provisioning remains deterministic. A missing item is
    # expected on first provisioning.
    run_security(
        [
            "delete-generic-password",
            "-s",
            "gemini",
            "-a",
            "antigravity",
            str(keychain_path),
        ],
        env,
        allow_failure=True,
    )

    command = (
        "add-generic-password -U -s gemini -a antigravity -w "
        + shlex.quote(keychain_value)
        + " -A\n"
    )
    run_security(["-i"], env, command)
    keychain_path.chmod(0o600)
    return keychain_path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--account-email", required=True)
    parser.add_argument("--target-home", required=True)
    parser.add_argument("--cockpit-server", required=True)
    args = parser.parse_args()

    try:
        server_path = Path(args.cockpit_server).expanduser()
        target_home = Path(args.target_home).expanduser()
        accounts = cockpit_accounts(server_path)
        matches = [
            account for account in accounts
            if account.get("email") == args.account_email
        ]
        if len(matches) != 1:
            raise ProvisionError("target-account-match-count")
        account = matches[0]
        for field in ("access_token", "refresh_token", "expires_at"):
            if not account.get(field):
                raise ProvisionError("target-account-field-missing")
        if sys.platform != "darwin":
            raise ProvisionError("platform-keychain-unsupported")
        keychain_path = provision_macos_keychain(target_home, account)
        result_ok(
            backend="dedicated-macos-keychain",
            keychainPath=str(keychain_path),
            accountMatched=True,
            refreshTokenPresent=True,
        )
    except ProvisionError as error:
        result_fail(str(error))
    except Exception:
        # Never turn an unexpected exception into a log containing credentials.
        result_fail("provisioning-unexpected-error")


if __name__ == "__main__":
    main()
