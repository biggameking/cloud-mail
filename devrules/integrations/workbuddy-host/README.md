---
description: WorkBuddy host entry — canonical routing, safeguard gating and workflow liveness on Tencent's WorkBuddy surface.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: external
---

# WorkBuddy host

WorkBuddy (Tencent desktop + CLI) is an explicit DevRules agent surface. This directory is
its host entry: the offline conformance regression plus the boundary statement for what the
surface may and may not claim.

**This directory does not copy DevRules rules, skills, or the task-supervision system.**
WorkBuddy reads the same operating contract, the same routing catalog, and the same Safeguard
policy as every other surface. It gains no model, memory, evidence, or publication authority.

## Why the adapter is a projection, not a runtime

WorkBuddy command hooks speak the Claude Code hook protocol byte-for-byte: the same event
names, the same stdin/stdout JSON contract, the same matcher semantics, and the same
exit-code meaning. Two host facts differ, and both are encoded in
`scripts/devrules-lib/global-workbuddy-hooks.mjs`:

| Host fact | Claude Code | WorkBuddy |
| --- | --- | --- |
| Command handler | `{type, command: 'node', args: [path], timeout}` | `{type, command: 'node "<path>"', timeout}` — **no `args` array** |
| User settings | `~/.claude/settings.json` | `~/.workbuddy/settings.json` (`WORKBUDDY_CONFIG_DIR` overrides) |

Two further facts keep the surface honest:

- `timeout` is authored in **seconds** and converted to milliseconds at execution.
- `Stop` and `SubagentStop` carry `last_assistant_message`, so ordinary-workflow liveness is
  not silently defeated on this host.

Everything else is shared, which is why this is a projection of the existing runtime rather
than a second implementation.

## Host identity

`hooks/claude-code-global-routing-hook.mjs` and `hooks/claude-code-safeguard-adapter.mjs`
resolve their host from `DEVRULES_HOST_SURFACE`, then `DEVRULES_HOST`, then the entry
filename, and only then the historical `claude-code` default. The installer projects the
shared sources under WorkBuddy-correct filenames
(`devrules-workbuddy-routing-hook.mjs`, `devrules-workbuddy-safeguard-hook.mjs`) so a
WorkBuddy install reports `workbuddy` even without an environment variable.

## Install

WorkBuddy is **not** included in `--surface all`. A newly onboarded host is not silently folded
into device-wide installs; it requires an explicit surface:

```bash
# dry-run first
node devrules/scripts/global-devrules.mjs install --surface workbuddy --workbuddy-home ~/.workbuddy

# then apply
node devrules/scripts/global-devrules.mjs install --surface workbuddy --workbuddy-home ~/.workbuddy --apply

# audit
node devrules/scripts/global-devrules.mjs audit --surface workbuddy --workbuddy-home ~/.workbuddy
```

Only devrules-managed hook entries are touched. The user's other hooks, plugins and settings
keys are preserved.

## What is registered

| Event | Lane | Matcher |
| --- | --- | --- |
| `SessionStart` | routing | `startup` |
| `UserPromptSubmit` | routing | — |
| `PostToolUse` | routing | `Write\|Edit\|write_to_file\|replace_in_file` |
| `PostToolUse` | safeguard | tool aliases (both families) |
| `PreToolUse` | safeguard | tool aliases (both families) |
| `Stop` | routing (liveness) | — |

The safeguard matcher accepts both tool-name families WorkBuddy uses — CLI style
(`Bash`, `Read`, `Write`, `Edit`, …) and IDE style (`execute_command`, `read_file`,
`write_to_file`, `replace_in_file`, …) — because the name a hook receives depends on the
runtime that dispatched it.

## Capability claim

`devrules workbuddy` and the explicit global `--surface workbuddy` branch own
WorkBuddy home installation, audit and removal. `scripts/devrules-lib/global-workbuddy.mjs`
owns the projection and installation; `global-workbuddy-hooks.mjs` owns the event
table and settings container (one shell-string handler per registration). Every
receipt records the surface that actually ran.

```text
explicit surface installation + attached host bridge
 -> installed runtime hook bound to the immutable release root
 -> existing routing receipt + activation obligations + safeguard decision
 -> WorkBuddy-native tools under inherited scope
 -> existing verification, Goal, Watcher, Skill and delivery authorities
```

Module projection carries the same closure as the Claude Code surface. The host
registry therefore claims prompt routing, context injection, path routing,
receipt verification and workflow continuation only; completion interception,
sealed Skill dispatch and supervision remain unavailable, not native parity. A
partial project authority, unsafe path or source-entry drift produces explicit
degraded guidance, never truncated obligations or a passed task. The adapter
installs no scheduler and exposes no credentials.

## Verification

```bash
node integrations/workbuddy-host/selftest.mjs
```

This is the `conformance.evidence` cited by `HOSTS.workbuddy`. It asserts the host
declaration in both places it is declared, the capability profile shape and required-event
subset, registry validity, projection completeness (including `workflow-liveness-core.mjs` and
`safeguard-core.mjs`), absence of an `args` array, seconds-based timeouts, the dual-family
safeguard matcher, idempotent ownership-scoped projection, and host identity resolution.

**Boundary.** This proves the offline host contract only. A live WorkBuddy agent lifecycle,
account state, model sessions, and any claim that real work became more conformant are
separate acceptance layers that a local selftest cannot substitute.

## Diagnostic note

When staging a scratch `--workbuddy-home` for manual testing, do not use `/tmp` on macOS. It is
a symlink to `/private/tmp`, and the safeguard hook compares `process.argv[1]` against
`import.meta.url`; the mismatch suppresses output and mimics a hook that ran and decided
nothing.
