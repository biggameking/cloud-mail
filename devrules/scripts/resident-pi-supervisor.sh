#!/bin/bash
# Keep every interactive Pi conversation alive.
#
# Pi used to run inside a plain SSH shell: a dropped connection or any process
# exit ended the conversation and nothing brought it back. This supervisor owns
# tmux sessions instead and restarts Pi with --continue, so the same
# conversation resumes after a crash, a disconnect or a device reboot. It
# manages the default `pi` session and every `pi-*` session the launcher wrapper
# creates.
#
# Detection is by the pane's TTY, not by the foreground command: while a tool
# call runs, the pane's foreground process is bash even though Pi is alive.
# The supervisor never types into a pane; it only recreates a session whose Pi
# is gone (after a grace period, so a deliberate exit is not fought instantly).
#
# Explicit off switch: create the marker file (default
# ~/.pi/agent/pi-supervisor-disabled) and the loop stops at its next pass.
set -u

HOME_DIR="${PI_SUPERVISOR_HOME:-$HOME}"
SESSION="${PI_SUPERVISOR_SESSION:-pi}"
PI_BIN="${PI_SUPERVISOR_PI:-$HOME_DIR/.pi/agent/bin/pi}"
INTERVAL="${PI_SUPERVISOR_INTERVAL:-15}"
GRACE="${PI_SUPERVISOR_GRACE:-2}"
MARKER="${PI_SUPERVISOR_MARKER:-$HOME_DIR/.pi/agent/pi-supervisor-disabled}"
LOG="${PI_SUPERVISOR_LOG:-$HOME_DIR/.pi/agent/pi-supervisor.log}"

log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG" >/dev/null
}

pi_running_in_session() {
  local tty
  tty="$(tmux display-message -p -t "$1" '#{pane_tty}' 2>/dev/null || true)"
  [ -n "$tty" ] || return 1
  ps -t "${tty#/dev/}" -o comm= 2>/dev/null | grep -qx 'pi'
}

managed_sessions() {
  tmux list-sessions -F '#{session_name}' 2>/dev/null | grep -E "^${SESSION}$|^${SESSION}-" || true
}

declare -A missed=()
log "supervisor start (session=$SESSION interval=${INTERVAL}s grace=${GRACE})"
while :; do
  if [ -e "$MARKER" ]; then
    log "disabled marker present; supervisor stops"
    exit 0
  fi
  if ! command -v tmux >/dev/null 2>&1; then
    log "tmux is unavailable; retrying"
    sleep "$INTERVAL"
    continue
  fi
  sessions="$(managed_sessions)"
  if [ -z "$sessions" ]; then
    tmux new-session -d -s "$SESSION" -c "$HOME_DIR" "$PI_BIN --continue" 2>/dev/null \
      && log "started tmux session $SESSION with --continue" \
      || log "could not start tmux session $SESSION"
    sleep "$INTERVAL"
    continue
  fi
  for s in $sessions; do
    if pi_running_in_session "$s"; then
      missed["$s"]=0
      continue
    fi
    missed["$s"]=$(( ${missed["$s"]:-0} + 1 ))
    log "no pi process on $s (check ${missed["$s"]}/$GRACE)"
    if [ "${missed["$s"]}" -ge "$GRACE" ]; then
      cwd="$(tmux display-message -p -t "$s" '#{pane_current_path}' 2>/dev/null || true)"
      [ -n "$cwd" ] || cwd="$HOME_DIR"
      tmux kill-session -t "$s" 2>/dev/null || true
      tmux new-session -d -s "$s" -c "$cwd" "$PI_BIN --continue" 2>/dev/null \
        && log "restarted $s in $cwd and resumed the conversation" \
        || log "could not restart $s"
      missed["$s"]=0
    fi
  done
  sleep "$INTERVAL"
done
