---
description: Keep a user's own durable goals advancing on an unattended device through the resident operator, without widening authority or duplicating existing continuation owners.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: local
maturity: experimental
evidence_basis: docs/operator-residency/implementation-ledger.md
review_after: 2026-12-29
escape_condition: The request is an ordinary bounded task, a live interactive session with an active Goal already owned by the in-session kernel, or a session in a read-only repository; then the existing owners apply unchanged.
escape_scope: rule-applicability
---

# Resident Operator Supervision

Use this workflow when the user asks for unattended continuation of their own
long-running work on a device — keeping tasks alive, continuing a stalled
session without typing “continue”, or configuring the device-resident operator.
It coordinates existing continuation owners; it does not implement a second
Goal store, a second runner, or new authority.

Runtime truth lives in `scripts/devrules-lib/resident/` and the generated
device-local policy/state. This document owns the contract the Agent must
follow when it reasons about that runtime. Current implementation status and
evidence live in `docs/operator-residency/implementation-ledger.md`.

## Owner map

| Concern | Owner |
| --- | --- |
| Objective, acceptance criteria, waits, progress budget | Goal kernel (`/devrules-goal`, `devrules goal …`) |
| In-session continuation for a live conversation | workflow-liveness runtime and the Goal kernel's continuation tickets |
| Headless adoption of an ownerless session | Goal runner (`devrules goal runner run`) |
| Mission bookkeeping and foreground supervision | Super Watcher |
| Decision authority for bounded internal judgment | `rules/operator-proxy-decision-authority.md` |
| Device-level discovery, presence, scheduling, budgets, cooldown, reporting | `devrules resident` (this workflow) |

## Activation

The workflow activates when the user requests unattended continuation, when a
`devrules resident` command is invoked, or when a resident tick needs an
eligibility decision. It never activates merely because a session is idle.

## Eligibility contract

Adoption is deterministic. Every condition must hold; the first failure is
reported with its stable reason id:

1. the policy is enabled, the operator is not paused, and the current time is
   outside configured quiet hours;
2. the session carries an active durable DevRules goal, or a waiting goal whose
   deadline has passed — an ordinary unfinished turn is not admissible;
3. the session's repository policy is `goal-only`; `read-only` repositories are
   reported but never advanced, and `off` repositories are ignored;
4. presence is ownerless: a live heartbeat blocks adoption; `closed` and stale
   records are adoptable; a session with no heartbeat is adopted only when it
   is allowlisted (`presence-unknown` otherwise);
5. default daily/session/check/mission count caps and successful-run cooldowns
   are absent; any deliberately configured optional cap is respected, and
   repeated real launch failures retain their recovery backoff;
6. no other Goal runner lease is active for the session.

## Execution

Only the existing Goal runner performs adoption. The resident operator supplies
discovery, the presence gate, budget, cooldown, a bounded run time, and
accounting; it must not spawn Pi on a session that a live process still owns,
must not edit session bytes itself, and must not pass `--approve`.

For a live session the resident may place one `operator-check` directive in the
session's mailbox. The host bridge injects a hidden, non-user message that asks
the session to **judge**, not to repeat: if the user's request is fulfilled, say
so briefly and stop; otherwise state the next concrete step with one-line
authority and execute it. The bridge refuses to inject while the session is
busy, has queued messages, carries a durable Goal (the Goal kernel owns
continuation there), or saw user activity within ten minutes; every directive
is single-use, expiring, and receipt-logged. A bare “continue” is never sent.

Automatic issuance is opt-in per repository through `repos.assisted` (or
`devrules resident assist <repo>`). A Goal-less session is checkable only when
it is live in an assisted repository, has a real user request, has been idle
for the configured window (default 20 minutes to 24 hours), and still has
check budget and cooldown; the host bridge independently refuses busy
sessions, queued messages, Goal-backed sessions and recent user activity. A
receipt is reconciled into the next tick's log. With an empty assisted list
the behavior is identical to goal-only.

An ownerless (closed, stale, or explicitly allowlisted) assisted session is
served by the offline lane instead: the resident places the same single-use
directive and launches the session headlessly under a lease and the configured
maximum run time, then waits for the bridge's receipt. Presence is re-checked
immediately before launching, so a session that became live is never spawned
over; a live session is never spawned at all. The offline lane never passes
`--approve` and releases its lease when the bounded run ends.

To bring previously assigned work under monitoring, opt its repository in with
`resident assist <repo>`; a legacy session without a heartbeat additionally
needs `resident allow <session>`. Read-only repositories are never taken over
unless their explicit assisted entry overrides the default. Start with
non-trading repositories.

## Final-settlement handoff

The final assistant supplies a ticket-bound whole-request disposition. The
existing state stores only current user/assistant IDs, status and evidence hash.
A completed request is not checked again, including explicit checks; a new user
request or different current branch reopens it. A pending mailbox or composing
check cannot be duplicated. Continue with changed evidence uses native in-session
continuation under the existing owner and timeout; duplicate final entries or
unchanged evidence cannot loop. Unknown/blocked results are visible, not done.

An explicitly loaded settlement projection automatically queues one exact
user/assistant-bound event at `agent_settled` and re-wakes it at shutdown.
The existing resident and check runner own admission, judgment and adoption;
there is no second scheduler. Unlike idle inference, an observed final event
can be reviewed immediately, while scope, pause, budget and presence gates
remain. Live owners receive hidden single-use messages; closed print/RPC
sessions are recovered through the existing lease. Operator-generated replies
cannot notify themselves forever, and newer branches supersede stale events.

[Source/runtime pairing, commands, proof and limits](../docs/operator-residency/settled-handoff.md)
are the implementation contract. A queued or consumed notification alone does
not prove task completion. Existing loaded hosts need extension reload; source
availability is not a released-runtime or all-device activation claim.

## Keep-alive and self-healing

The resident agent exists to keep work moving, so it must first keep itself alive.
On Linux the release installs a per-user systemd timer (every `schedule.intervalMinutes`,
`Persistent=true`) with `Linger=yes`, so it survives logout and reboot. The service
is hardened: `Restart=on-failure` with `RestartSec=60` retries a crashed tick inside
a minute, and `RuntimeMaxSec=1200` kills a wedged tick so it can never block every
later tick.

`resident ensure-agent --watchdog` optionally installs a root-level system timer that
every ten minutes re-enables linger and restarts the per-user resident timer when the
user manager lost it. The watchdog respects the `agent-disabled` marker: when the
device owner runs `resident uninstall-agent --apply`, the marker is written first and
the watchdog units are removed, so an explicit shutdown is never resurrected by
automation.

## Home-directory conversations

A conversation that lives outside every repository (started in the home working
directory) has no repository policy to consult, so it used to be skipped with
`no-goal` and waited for the user to type again. With `checks.homeSessions` the
same judge-then-continue lane covers it: the directive asks the session to
decide whether the request is complete, take the smallest next step when it is
not, and decline when it is. The usual bounds apply — at least
`checks.minIdleMinutes` of user silence, at most `checks.maxPerDay` directives
per session per day only when explicitly configured (default `null`, unlimited),
optional `checks.cooldownMinutes` between directives (default zero), nothing older
than `checks.maxIdleHours`, and `checks.timeoutMinutes` as the bound for an
offline continuation run. Sessions inside a repository keep their repository
policy, so read-only repositories are unaffected.

`resident check <session-id|session-file>` serves one session on demand: the
idle, cooldown and budget gates give way to the explicit request, while presence
and readability checks still apply (a live session receives a directive in its
mailbox, an ownerless one is served by the bounded offline lane).

## Conversation keep-alive

The interactive Pi conversation is supervised on Linux by the user service
`pi-supervisor.service`, which runs `scripts/resident-pi-supervisor.sh`:

- it owns a tmux session and recreates it with `pi --continue` when Pi exits,
  after a grace period so a deliberate exit is not fought immediately;
- it decides whether Pi is running from the pane's TTY, never from the
  foreground command (a tool call makes bash the foreground process even though
  Pi is alive, which is what a naive check gets wrong), and it never types into
  the pane;
- `Restart=always` plus linger and `WantedBy=default.target` mean a crash or a
  device reboot brings the same conversation back;
- the log is `~/.pi/agent/pi-supervisor.log` and the explicit off switch is
  `~/.pi/agent/pi-supervisor-disabled`.

The layers compose: the supervisor keeps the conversation the operator is
watching alive, the resident's home-session lane continues conversations nobody
is watching, and the mission lane keeps repository work moving.

Interactive turns must not run multi-minute blocking commands; long work is
split or detached, and `resident check <session>` serves one session on demand.

## Model policy and owner decisions

Daily mission runs use `zai-coding-cn/glm-5.3-flash` and retry once inside the
same tick on `openai-codex/gpt-6-luna` when the primary provider reports an
exhausted quota or an error; deep analysis and planning use
`openai-codex/gpt-6.1-sol`. Local models on an idle device are configured by the
external gateway later, so the resident does not route between providers itself.
`missions.priority` decides which repository runs first when several missions
are eligible.

`missions.allowedModels` is a hard device constraint enforced in code: every
GPT model must go through the OAuth provider, and the API provider is limited to
the models the owner allows it to serve. A configured pair outside the allowlist
blocks mission advancement with a `model-not-allowed` plan and one escalation
instead of running and discovering the violation afterwards.

`resident decide <repo> "<decision>"` records an owner decision in the device
state and closes the matching ask-once entries. The next mission run for that
repository receives the decision as a constraint in its prompt, so the agent
does not ask the same question again.

## Mission advancement

The understanding ledger records in-flight work (WIP branches, open pull
requests, dirty trees, plan and ledger documents) for every local repository.
When `missions.enabled` is set, the tick advances it: for an assisted
repository whose mission has no live session, the resident starts one bounded
headless pi run carrying the mission context (repository, evidence, operator
profile excerpt, and the standing instruction to take the smallest verifiable
next step and report what it did, its evidence, and the next step).

The lane keeps the existing gates: `missions.maxPerTick` per tick,
`missions.maxPerDay` per repository and day, `missions.cooldownMinutes` between
runs, `missions.maxConcurrent` runs at a time (a repository whose lease is held
reports `mission-running` and every other candidate reports
`mission-concurrency-limit` instead of being silently skipped), a goal-runner
lease on the repository so two runs never overlap, presence re-checked through
the plan's live sessions, and the configured
`provider`/`model`/`thinking`/`timeoutMinutes` bound. It never passes
`--approve`, and a run that failed to start (for example a missing binary in
the service PATH) is recorded without consuming budget or cooldown. Every
spawned pi process receives an explicit `PATH` (the node runtime directory and
the pi launcher directory ahead of the service PATH), because a systemd user
service starts without either. Results
land in the resident log and `state.missions[repo]` with the run status and a
summary; `resident missions` shows candidates with their blocking reason and
`resident mission-run <repo>` runs one on demand.

## Monitored scope

With `repos.autoAssistOwned` the resident widens its own scope: every local
clone whose origin is one of the operator's own private GitHub repositories is
added to `repos.assisted` and removed from the blanket read-only list, and a
repository in the development workspace without a GitHub origin is included as
`local-only`. Public repositories and repositories owned by someone else stay
out.

The sweep is dynamic: on every tick it compares the workspace directories with
the understanding record and examines only the new or disappeared ones, so a
fresh clone costs one `gh repo view` call and enters scope on the next tick
instead of waiting for the full scan. A repository that just entered the scope
is rescanned immediately, otherwise it would keep a stale clean record and
never become a mission. The full signal refresh runs every six hours
(`portfolio.intervalHours`) and `resident understanding scan --apply --force`
refreshes it on demand. `resident assist-owned [--apply]`
runs the same sweep on demand and it is idempotent.

Sessions carry no repository (they all start in the home directory), so the
mission ledger — WIP branches, open pull requests, dirty trees, plan and ledger
documents — is what marks in-flight work. Scope decides eligibility only;
every run still passes the mission, session, budget, cooldown and concurrency
gates.

## Bounded autonomous research (source slice)

For a user-authorized research intent, use the existing `resident research`
commands to record the intent, explicit assumptions and finite experiment,
wall-time and data-cost budgets. The resident then plans at least two falsifiable
routes, reserves one experiment before execution, records a real local artifact,
reviews it, and retains only a scoped candidate lesson with invalidation terms.
The existing mission ledger alone supplies repository paths; assisted opt-in,
presence, leases, model policy, daily rounds and cooldown remain unchanged.
Neither a vague desire nor this mode grants financial or publication authority.

Use `research-only`; never convert the sample profit target into a guaranteed
return or a live trading mandate. Trading semantics belong to the routed trading-domain authority. Stop
for elapsed time, consumed experiments, unavailable evidence or no credible edge;
do not recreate the same request to reset its budget. Do not assume an artifact
hash proves the model's interpretation true. Independently review important
conclusions and preserve rejected candidates instead of promoting them to rules.

[Schema, commands, verified behavior and limits](../docs/operator-residency/autonomous-research.md)
are the exact first-slice owner. No new Goal, scheduler or perpetual thought loop
is introduced. Source CLI availability is separate from released host routing.

## Evidence-triggered discrepancy review (unreleased source slice)

When actual evidence overturns a task Agent's expectation and changes its
judgment, it may report a bounded redacted event through `resident surprise
report --file <event.json> --apply`. Only the expectation, observation, corrected
judgment, proposed scope and evidence references are submitted; never internal
reasoning, transcripts or credentials. Reports are candidates, not instructions.

The source inbox joins pending events to existing repository missions (including
a review-only mission for a clean known repository). The existing admission,
lease, cooldown, budget, concurrency and model policy still govern execution.
The resident verifies evidence and records `observe`, `task-only`,
`knowledge-candidate`, `memory-candidate`, `mechanism-candidate` or `dismissed`
through `resident surprise review`. No capture callback promotes knowledge or
changes mechanisms. Repeated settled events do not reopen review.

[Exact schema, source commands, proof and installation limits](../docs/operator-residency/surprise-learning.md)
are owned by the first-slice contract. This does not yet instrument every live
Agent or update an installed immutable runtime.

## Reporting and escalation

Each tick records metadata-only audit entries (session key, repository, goal
status before/after, launches, duration, error summary). It never stores prompt
text or model output. Real human-only boundaries (credentials, payments,
publication, destructive actions) continue to escalate through the operator
proxy instead of being executed.

## External agents and notifications

Mature external agents on the device stay the owners of their capability
suites. The resident only invokes them, device-locally and on explicit
configuration (`~/.config/devrules/resident/agents.json`), and never copies
their logic, accounts, or credentials:

- `hermes` adapter: runs `hermes send` inside the Hermes workload through the
ewisting kubeconfig. Platform credentials remain in Hermes' own config; the
resident passes only the notification text on stdin.
- generic `command` adapter: any external agent that reads a message from stdin
can be bound with `{ "kind": "command", "command": ..., "args": [...] }`.

Notifications are opt-in and fail-open: a disabled config, a missing target,
an unreachable external agent, or a non-zero exit is logged and never blocks
adoption, the brief, or the tick. External output is untrusted evidence, never
authority. `resident notify --target <platform[:chat]>` selects the delivery
target, `resident notify --list` asks the external agent for its targets, and
`resident notify <message>` sends one bounded manual message. The daily brief
is sent automatically once a target exists.

## External models via Pi

Model access for agents on this device goes through **Pi's providers**, not
separate per-CLI logins. Pi holds the OAuth/API-key credentials once:

- Providers verified ready on this device: `openai-codex` (OAuth, models
  such as `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-*`), `zai-coding-cn` (GLM),
  `opencode-go`, `deepseek`.
- Readiness check without emitting credentials:
  `pi auth check --provider <id> --json --no-refresh`.
- Headless model call (prompt on stdin, no session file):
  `printf '<prompt>' | pi --no-session --provider <id> --model <model> --thinking <level>`.
  Use the absolute launcher path for schedulers
  (`$HOME/.pi/agent/bin/pi`).

This lane is the default for any extra model a task needs; a dedicated CLI
(including the codex CLI) is only relevant when its own *session state* must be
continued, not for model access.

## Host support is per-device

The shared template ships every host lane; each device enables only the hosts it
actually has. "This device has only Pi" is a device-local fact, never a template
fact: another device may run Codex, Claude Code, or Cursor and keep the
corresponding lane. A host whose CLI or login is absent is dormant by design
(the adapter reports `unavailable` instead of failing), and no device's removal
decision deletes another device's capability.

Concretely, on this device: Pi is the only active host (codex CLI not installed,
models via Pi providers); the Codex host lane stays in the template and reports
unavailable here. On a device with Codex installed and logged in, the same lane
discovers sessions and can resume them after a bounded operator-check.

## Platform matrix

Adoption behavior is universal; only the scheduler installation is
platform-conditional. Device policy, operator profile, state, presence
heartbeats and `runtimeEntry` are always device-local customizations.

| Layer | Linux | macOS | Windows |
| --- | --- | --- | --- |
| CLI, discovery, presence reader, eligibility, budgets, portfolio, brief, directive protocol | universal (Node) | universal (Node) | universal (Node) |
| Pi presence bridge and operator-check mailbox (Pi extension) | universal (Pi supports all three hosts) | universal | universal |
| Device scheduler (`ensure-agent`, `agent-status`, `uninstall-agent`) | systemd user timer/service (implemented and verified on this device) | launchd LaunchAgent with `StartInterval` (implemented; fixture-verified, real-device run pending) | Task Scheduler task with a repeating interval, hidden VBS launcher (implemented; fixture-verified, real-device run pending) |
| State/config paths | XDG + `~/.config`/`~/.local/share` | `~/.config`/`~/.local/share` (native) | same XDG-style config root plus the platform-aware launcher under `%LOCALAPPDATA%` |
| Device policy, profile, `repos.readOnly`/`repos.assisted`, `runtimeEntry` | device-local customization | device-local customization | device-local customization |
| External-agent invocation (notify) | universal mechanism (argv + stdin); the Hermes binding is device-local | same mechanism; Hermes binding only where Hermes runs | same mechanism; Hermes binding only where Hermes runs |

An explicit `repos.assisted` entry overrides the blanket `repos.readOnly` default
for that one repository; every other repository keeps the read-only default.
When a macOS or Windows scheduler is added, follow the existing
`*-agent-platforms.mjs` precedent so the projection, registration readback and
selftests stay equivalent across platforms. All three schedulers now exist:
launchd uses `launchctl print`/`bootstrap`/`bootout` and a `StartInterval`
plist; Task Scheduler uses a repeating `CalendarTrigger` with a hidden VBS
launcher and `schtasks /Create|Query|Delete`; both are covered by deterministic
fixtures in `resident-operator-agent-selftest.mjs`, while a real macOS/Windows
run remains an explicitly deferred validation.

## Commands

```text
devrules resident status|scan|plan|report
devrules resident tick [--apply]
devrules resident pause|resume
devrules resident assist <repo> / unassist <repo>
devrules resident allow <session-id|key|path> / disallow …
devrules resident check <session-id|key|file>
devrules resident portfolio scan [--apply]
devrules resident notify [--target <platform[:chat]>] [--list] [--subject <line>] [--file <path>] [message]
devrules resident ensure-agent [--apply] | agent-status | uninstall-agent
```

`tick` is a dry run without `--apply`. `ensure-agent` installs the device-local
systemd user timer and the presence heartbeat bridge; both are opt-in and
removable with `uninstall-agent`.

## Done criteria

- No live session was adopted; no session bytes were written outside Pi itself.
- Every adoption ran through the Goal runner with a fresh presence and budget
  decision, and every skip carries its stable reason id.
- Read-only repositories stayed read-only; no protected boundary was executed.
- Audit entries remain metadata-only and the device policy remains user-owned.
