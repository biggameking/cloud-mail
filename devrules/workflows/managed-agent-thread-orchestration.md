---
description: Keep one main task on the initiative anchor while 1-3 resident themed executor tasks consume non-interrupting work queues and return reviewable receipts.
ownership: shared
governs: agent
activation: explicit
enforcement: gate
decision_owner: user
side_effects: local
---

# Managed Agent Thread Orchestration

Use this workflow when the user explicitly asks one main task to retain product
direction and core implementation while a small number of persistent executor
tasks handle bounded supporting work. This is not a default requirement for
ordinary delegation.

This workflow owns resident lanes, durable FIFO queues, direction ownership,
and main-task acceptance. A bounded one-run fanout/DAG belongs to
`governed-orchestration.md`; Agent Bridge is transport and must not be treated
as that declarative runtime.

## Ownership Contract

The main task is the direction owner, core implementer, integration owner, and
sole acceptance owner. It must retain the initiative anchor, current Phase Goal
Card, dependency direction, core logic, cross-module decisions, integration,
critical-path repair, and final verification. It must record at least one
concrete core implementation responsibility; a main task that only dispatches
and reviews does not satisfy this workflow.

Use one to three resident executor lanes per initiative. Give each lane a
stable theme or module boundary and reuse its task across related work items.
Do not create one task per microtask, exceed the declared executor limit, or
delegate work whose ownership would make the main task lose the core product
or architecture path.

## Queue-First Contract

All ordinary executor work enters the durable lane queue before any host
message is sent. Enqueueing never sends, wakes, redirects, or interrupts a
task. Dispatch only the FIFO head when the lane is idle, its dependencies are
accepted, and its anchor revision, plan revision, and base commit still match.

One lane processes one work item at a time. After an executor reports
completion or a blocker, keep the lane closed in `awaiting-review`; the next
queued item cannot dispatch until the main task accepts or rejects the current
result. A decision request pauses the same active work item. The main task may
answer that request without treating the answer as a new work assignment.

Urgent pause, cancellation, or interruption is a distinct control action with
an explicit safety or scope reason. Never disguise a new work item as an urgent
control message.

## Work Item Contract

Every queued work item identifies:

- initiative, phase, stable work item, and themed lane;
- anchor revision, plan revision, repository/worktree, and base commit;
- bounded goal, in-scope behavior, non-goals, owned paths, and forbidden paths;
- dependencies, done criteria, verification, maximum authorized side effect,
  and stop or escalation conditions.

The executor may implement only the bounded delegated-support outcome. When
evidence requires a broader boundary, different product decision, protected
action, overlapping ownership, or changed base, it reports the mismatch and
waits. It does not silently expand scope or repair the plan itself.

## Receipt And Acceptance Contract

Executor reports are bidirectional coordination messages, not acceptance.
Each report states its status, exact changed paths and Git/base identity,
verification evidence, deviations, risks, and any decision needed. The main
task reads the actual diff or artifact, reruns the declared critical gate, and
then records `accepted` or `rejected`. Executors cannot self-accept.

Treat a mismatched anchor revision, plan revision, base commit, task identity,
or lane ownership as stale and fail closed. Durable registry state and
repository evidence are authoritative; host transcripts and direct messages
are delivery accelerators only.

## Host And Model Adaptation

Keep shared orchestration provider- and model-neutral. Resolve three semantic
roles through the current host capability catalog and a user/device-local
overlay:

- `direction-owner` for planning and material judgment;
- `core-implementer` for main-task core execution;
- `bounded-executor` for resident supporting lanes.

A host adapter declares whether it can create, resume, send, wait, inspect,
and interrupt tasks. It executes only the `hostAction` emitted after a valid
state transition. If a capability or requested model/effort is unavailable,
report the mismatch and obtain an explicit replacement mapping; do not silently
substitute a different route. Shared rules must not contain provider model IDs,
reasoning parameters, prices, or account-specific defaults.

## Operational Interface

Use the private device-local state file through these dry-run-first commands:

```text
devrules agent thread init|register|enqueue|dispatch --input <json> [--apply]
devrules agent thread report|decide|accept|reject --input <json> [--apply]
devrules agent thread status [--input <json>]
```

`enqueue` never emits a host action. `dispatch` emits a non-interrupting
`send-work-item` action only after FIFO admission. Reports route decisions or
review requests back to the main task. Acceptance releases the lane but does
not automatically dispatch the next item.

## Local Agent Bridge

Use the Agent Bridge when the executor is a separate local CLI or app, such as
Cursor or Claude Code, and the host has no verified API for non-interrupting
native push. The bridge extends this workflow; it does not replace its queue,
ownership, revision, review, or acceptance rules.

The transport is deliberately pull-based:

1. The main task dispatches the FIFO head and receives
   `sync-agent-bridge-delivery`.
2. `sync-dispatch` copies that exact governed action into the private bridge
   state. It does not inject text into a terminal or wake another app.
3. The bound executor explicitly claims and acknowledges the delivery through
   CLI or MCP, then reports completion, a blocker, or a decision request.
4. The main task runs `sync-report`, reads the actual diff/evidence, and either
   decides, accepts, or rejects.
5. `sync-decision` resumes the same action; `sync-review` returns the final
   main-task outcome. Neither command dispatches the next queued item.

Bridge state and per-agent handle files live under
`~/.config/devrules/agent-bridge/` by default. Directories are `0700`; state
and handle files are `0600`. Handles are stored hashed in state, never printed
by the public CLI, never passed as MCP tool arguments, and must not be checked
into a repository. Symlinked, malformed, or broadly readable state and handle
files fail closed.

### Main-task commands

```text
devrules agent bridge adapters --json
devrules agent bridge register --input <agent-registration.json> --apply --json
devrules agent bridge sync-dispatch --input <work-identity.json> --apply --json
devrules agent bridge sync-report --input <work-identity.json> --apply --json
devrules agent bridge sync-decision --input <work-identity.json> --apply --json
devrules agent bridge sync-review --input <work-identity.json> --apply --json
devrules agent bridge recover --apply --json
devrules agent bridge status --json
```

`agent-registration.json` binds one helper identity to an exact repository,
worktree, and base commit. A typical Cursor helper registration is:

```json
{
  "agentId": "cursor-product-detail",
  "surface": "cursor",
  "semanticRole": "bounded-executor",
  "repo": "/absolute/path/to/product",
  "worktree": "/absolute/path/to/cursor-worktree",
  "baseSha": "<40-or-64-character-git-object-id>",
  "threadRef": "cursor-product-detail-window",
  "capabilities": {
    "pull": true,
    "push": false,
    "acknowledge": true,
    "report": true,
    "heartbeat": true
  }
}
```

Register the matching agent-thread lane with the same `bridgeAgentId` and
absolute `worktree`. Set `hostCapabilities` to observed host-native facts. A
bridge lane may truthfully set every host-native capability to `false`; its
dispatch/decision/review actions will be bridge sync actions instead of native
send actions.

`work-identity.json` contains only:

```json
{
  "initiativeId": "product-initiative",
  "laneId": "product-detail",
  "workItemId": "detail-polish-1"
}
```

### Helper CLI and MCP

The helper may use `claim`, `ack`, `report`, and `heartbeat`. Each command
requires its registration JSON fields such as `agentId` or report data, but
loads the secret from `--handle-file` (or the default handle path):

```text
devrules agent bridge claim --input <claim.json> --apply --json
devrules agent bridge ack --input <ack.json> --apply --json
devrules agent bridge report --input <report.json> --apply --json
devrules agent bridge heartbeat --input <identity.json> --apply --json
```

For an app or CLI that supports local MCP stdio, start:

```text
node /absolute/path/to/devrules/scripts/agent-bridge-mcp.mjs
```

Provide these process environment variables in the local MCP configuration:

```text
DEVRULES_AGENT_ID=<registered-agent-id>
DEVRULES_AGENT_HANDLE_FILE=<absolute-private-handle-path>
DEVRULES_AGENT_BRIDGE_STATE=<absolute-bridge-state-path>  # optional
```

The MCP server exposes only `agent_bridge_status`, `agent_bridge_claim`,
`agent_bridge_ack`, `agent_bridge_report`, and `agent_bridge_heartbeat`.
Governance mutations are intentionally absent.

For a Cursor helper, add the stdio command and environment to the applicable
`.cursor/mcp.json` or user MCP configuration. For a Claude Code helper, use
`claude mcp add --scope user <name> --env KEY=value -- node <server-path>`.
For Codex, local clients share `config.toml` MCP configuration and support
`codex mcp add <name> --env KEY=value -- <server-command>`. In the recommended
Codex-main topology, do not register the main task as a bounded helper merely
to expose these tools; the main task operates the governance and sync commands
directly.

Cursor stdio entry:

```json
{
  "mcpServers": {
    "devrules-agent-bridge": {
      "command": "node",
      "args": ["/absolute/path/to/devrules/scripts/agent-bridge-mcp.mjs"],
      "env": {
        "DEVRULES_AGENT_ID": "cursor-product-detail",
        "DEVRULES_AGENT_HANDLE_FILE": "/absolute/private/path/cursor-product-detail.json",
        "DEVRULES_AGENT_BRIDGE_STATE": "/absolute/private/path/state.json"
      }
    }
  }
}
```

Claude Code user-scoped registration:

```text
claude mcp add --scope user devrules-agent-bridge \
  --env DEVRULES_AGENT_ID=claude-product-detail \
  --env DEVRULES_AGENT_HANDLE_FILE=/absolute/private/path/claude-product-detail.json \
  --env DEVRULES_AGENT_BRIDGE_STATE=/absolute/private/path/state.json \
  -- node /absolute/path/to/devrules/scripts/agent-bridge-mcp.mjs
```

Optional Codex helper registration uses the same process boundary:

```text
codex mcp add devrules-agent-bridge \
  --env DEVRULES_AGENT_ID=codex-bounded-helper \
  --env DEVRULES_AGENT_HANDLE_FILE=/absolute/private/path/codex-bounded-helper.json \
  --env DEVRULES_AGENT_BRIDGE_STATE=/absolute/private/path/state.json \
  -- node /absolute/path/to/devrules/scripts/agent-bridge-mcp.mjs
```

After configuration, use each host's MCP status/list surface and run
`agent_bridge_status`. Configuration presence is not proof of native push or
automatic wake. `devrules agent bridge adapters` therefore reports those
capabilities as false unless a future adapter can verify them.

### Migration and recovery

- Existing native resident lanes remain valid and continue to emit
  `send-work-item`, `send-decision`, and `send-review-result` only when their
  declared host capabilities satisfy the native contract.
- Convert one lane at a time by registering its bridge agent, then adding
  `bridgeAgentId` and `worktree` to the lane registration. Do not rewrite
  already active work or reconstruct identity from chat text.
- An executor crash before acknowledgement expires the claim lease; governance
  may run `recover`, after which the same action returns to FIFO pending state
  with an incremented delivery attempt on the next claim.
- A `needs-decision` report resumes the same immutable action after
  `sync-decision`; it is not a new assignment.
- This implementation is clean-room and dependency-free. External projects,
  including ufoo, are architectural evidence only: no source copying, terminal
  injection, hidden daemon, or automatic next-item dispatch is introduced.

## Acceptance

- The initiative records non-empty main-task core responsibilities.
- Executor lane registration is limited to the declared value from one to
  three, with stable themes and task identities.
- Enqueueing while a lane is active changes only durable queue state and emits
  no host action.
- Dispatch cannot skip FIFO order, unresolved dependencies, an active/reviewing
  lane, or stale revisions/base.
- Executor scope is path- and effect-bounded; only the owning executor reports.
- Completion closes the lane until fresh main-task review evidence accepts or
  rejects it; no executor self-acceptance exists.
- The registry is atomically written under a lock with mode `0600`, and dry-run
  performs no write.
- Bridge credentials, agent identity, repository/worktree/base commit, paths,
  effects, acknowledgement, reports, and reviews fail closed under mismatch,
  insecure permissions, symlinks, duplicate conflicts, and concurrent claims.
- At least one real initiative pilot demonstrates main core implementation,
  queued executor support, bidirectional receipt handling, and main acceptance.

## Failure Behavior

If durable state is missing, malformed, symlinked, locked, stale, or conflicts
with repository evidence, stop the affected dispatch or acceptance. Preserve
the queue and continue safe main-task core work. Do not reconstruct authority
from partial conversation text or bypass the gate by directly messaging an
executor.
