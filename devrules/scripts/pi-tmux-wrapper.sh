#!/bin/bash
# Run Pi inside tmux so an SSH disconnect never ends the conversation.
#
# Interactive Pi used to run directly in the login shell: closing the SSH
# connection killed it. This wrapper is installed ahead of the real launcher on
# PATH and gives every invocation its own tmux session, so the conversation
# keeps running on the machine and can be re-attached at any time.
#
# The tmux *server* is started through the systemd user service `tmux.service`
# when possible: a server started from an SSH shell lives in ssh.service's
# cgroup, and restarting sshd would take every session with it. The resident
# pi-supervisor keeps those sessions alive and resumes them with --continue.
set -u

REAL_PI="${PI_REAL_BIN:-$HOME/.pi/agent/bin/pi}"

# Already inside tmux: behave exactly like the real launcher.
if [ -n "${TMUX:-}" ]; then
  exec "$REAL_PI" "$@"
fi
if ! command -v tmux >/dev/null 2>&1; then
  exec "$REAL_PI" "$@"
fi

# Prefer a server owned by the systemd user manager (SSH-independent).
if command -v systemctl >/dev/null 2>&1; then
  systemctl --user start tmux.service >/dev/null 2>&1 || true
fi

name="pi-$(date +%m%d-%H%M%S)"
command_line="$(printf '%q ' "$REAL_PI" "$@")"
if ! tmux new-session -d -s "$name" -c "$PWD" "$command_line" 2>/dev/null; then
  # tmux refused (no server, duplicate name, ...): fall back to a plain run.
  exec "$REAL_PI" "$@"
fi
exec tmux attach-session -t "$name"
