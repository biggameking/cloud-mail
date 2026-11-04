---
description: A Claude planner owns direction, slicing and acceptance while Codex executors run one bounded work package each through codex exec, without Goal mode.
ownership: shared
governs: agent
activation: explicit
enforcement: advisory
decision_owner: user
side_effects: local
---

# Codex Executor Dispatch

Use this workflow when the user asks a Claude session (Opus) to direct product
work that Codex executes. The planner decides what to build next and when to
stop; each Codex run implements one bounded package and exits. Evidence for the
split is in `docs/codex-goal-spin-retrospective-2026-10.md`: long Codex Goals
drifted into receipts and re-checks when they had to choose their own next
step, while the same models delivered quickly on bounded packages.

Runtime: `node scripts/codex-conductor.mjs` (library
`scripts/devrules-lib/codex-conductor.mjs`). Run records live under
`~/.local/share/devrules/codex-conductor/runs/<run-id>/`: the package, the exact
schema, `events.jsonl`, `result.json` and `run.json`, which records the files
that actually changed, classified as product, test or paperwork.

## Planner loop

1. **Read the product state.** PRD or plan, current code, and what the user can
   run today. Pick the next unmet product requirement. Receipts, audits and
   re-checking outside state are not candidates.
2. **Write one package** (template below). It must be finishable in one run
   and name the acceptance commands the planner will run.
3. **Dispatch.** `node scripts/codex-conductor.mjs dispatch --repo <dir> --package <file> --label <name>`.
   Add `--isolate` when another task is active in the same repository; the run
   then gets a short-lived worktree lane on branch `codex/<run-id>`.
   While it runs, `codex-conductor.mjs progress --run <id>` shows the commands
   so far, the latest executor message and the files changed so far.
4. **Accept yourself.** Read the diff, run the acceptance commands and, for
   user-visible behavior, run the product (simulator, emulator, browser or
   CLI). The executor's `result.json` is a claim; `run.json.observed` shows what
   actually changed (files already modified before the run are marked
   `preexisting`), and `claimMismatch` lists claimed files that did not.
5. **Close the package.**
   - Accepted: commit in the lane (and for an isolated lane, rebase onto the
     default branch, merge fast-forward, then `devrules repo tidy-lanes --repo . --apply`),
     push per `workflows/git-multi-device-sync.md`, then
     `codex-conductor.mjs accept --run <id> --note "<what you ran>"`.
   - Not accepted: `codex-conductor.mjs followup --run <id> --message "<exact failure and expected result>"`
     reworks in the same Codex session and lane.
6. **Stop** when every remaining requirement needs the user or an outside
   party. Report what is built and the exact inputs needed, once.

The planner never hands its own judgment to the executor: product choices,
scope changes and protected actions (signing, store submission, payments,
account changes) stay with the planner and the user.

## Model choice

| Tier | Model / effort | Use for |
| --- | --- | --- |
| `routine` (default) | gpt-6.1-sol / medium | UI wiring, data, tests, ordinary fixes |
| `hard` | gpt-6-luna / max | architecture, concurrency, hard debugging, or after a routine run fails acceptance once |

`--model` and `--effort` override the tier when the user asks for a specific
model.

## Package template

```markdown
## Goal
One sentence: the product behavior that should exist after this package.

## Context
Where the relevant code lives, current behavior, links to the PRD item.

## Scope
Files or modules expected to change. Anything else is out of scope.

## Acceptance
Commands the planner will run, each with the expected result:
- `<build or test command>` exits 0
- `<run command>` shows <observable behavior>

## Out of scope
What not to touch (other features, governance, release steps).
```

## Existing Codex threads

- `codex-conductor.mjs status --thread <id>` reads the native Goal row and the
  latest turn without writing anything.
- `codex-conductor.mjs send --thread <id> --message <text>` queues a planner
  message into that session through `codex queue`. To stop a spinning Goal,
  send an instruction to call `update_goal` with status `blocked` and report
  what is built and what is missing; then direct further work as packages.

## Limits

- Codex still loads its global hooks and `AGENTS.md`; the executor preamble tells
  it the planner owns governance for the package, but this is an instruction,
  not enforcement.
- The executor is told not to commit; `run.json.observed.executorCommitted`
  shows when it did anyway.
- Runs use the user's Codex quota and run with full local access and no
  approval prompts, like the user's Desktop threads.
