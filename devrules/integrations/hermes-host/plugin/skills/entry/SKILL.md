---
name: entry
description: Enter the canonical DevRules work system.
ownership: shared
---

# DevRules on Hermes

This is a host adapter, not a copy of DevRules rules or a replacement Skill library.

## Entry

Read the complete `always-readme.md` at the exact authority path in the current
DevRules turn context. Follow the official project `AGENTS.md` and nearest
structural README. A project's `devrules/` authority takes precedence over the
shared fallback for its routing data. Do not recursively read all rules.

Use the canonical CLI argv prefix from `/devrules status` with normal Hermes
terminal tools. Resolve workflows with `workflow evaluate --repo <project>
--prompt <task> --host hermes --json`; for projects without an initialized
`devrules/`, the host turn context gives the shared routing query root.
Resolve required Skills by exact governed ID using `skills dispatch resolve
--skill <id> --json`, retaining the sealed receipt. Use `skills route --repo
<project> --query <task> --json` only for additional discovery. Read the returned
live source completely; a fuzzy match cannot replace a required Skill. Registration, discovery and source reading
are not adoption, execution or publication authorization.

## Working

Use native Hermes tools to carry out the selected workflow within inherited
scope. Keep code-change verification, debugging, delivery, project truth,
knowledge promotion, Goal and Super Watcher with their existing DevRules owners.
The existing `devrules watcher` CLI remains available; this adapter does not
start or own a runner. Do not interpret elapsed time, a tool call, a model's
answer or a saved memory as proof that the user's acceptance criteria passed.

Do not configure writable `skills.external_dirs` for DevRules or jax-skills.
This plugin's namespaced Skill is read-only through Hermes Skill management;
that does not sandbox native terminal/file tools. Keep project facts local and
route any durable Skill change to the actual owner. Never import personal
memory, full conversations or credentials into the shared rules.

## Recovery

`/devrules status` and `/devrules route <task>` are read-only. A gateway needs an
exact native session working directory or `plugins.entries.devrules.settings.repository`.
For read-only recovery without that context, use `/devrules status --repo "<absolute path>"`
or `/devrules route --repo "<absolute path>" <task>`; the path is a JSON string.
This cannot override another live session or a conflicting profile binding.
Starting inside `src/` still selects the nearest project authority, stopping at
the first `.git` directory or linked-worktree marker.
Missing/ambiguous project identity must not fall back to another session's cwd.
On installation drift, run `node <devrules-root>/integrations/hermes-host/install.mjs
audit --hermes-home <profile-root> --json`. Resolve conflicts before explicit
reinstallation; start a new session afterwards. Never reset or kill an active
session to make the adapter appear healthy.

Hermes plugin discovery/enablement, source installation, current route health,
real-host conformance and task acceptance are different facts. Report the
observed level only. No model, credential, network, production, publication or
background-execution authority is added by this plugin.
