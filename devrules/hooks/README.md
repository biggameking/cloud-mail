---
description: Structured routing registry contract for shared, seed, and project-local hooks.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# devrules Hooks

`hooks.json` is a generated compatibility registry. Author shared routes in
`routing/root.json` and `routing/domains/*.json`, then run
`node scripts/routing-catalog.mjs compile --apply`. Project-local overrides
remain authored in `hooks.local.json` and are never compiled into the shared
registry.

This directory separates template-owned and project-owned Agent hook definitions.

Prompt matching requires both the original route predicate and affirmative
request evidence. Explicit exclusions and labeled quoted error messages do not
supply positive task intent. The original predicate still enforces authored
negative guards; actual path, command and event evidence remains independent.
The parser handles bounded explicit Chinese/English exclusions, not arbitrary
semantic negation. Cross-domain paired cases live in
`scripts/routing-intent-precision-corpus.json`; both selected routes and excluded
candidates are checked, along with their completion obligations.

Hooks are agent-mediated routing triggers. They do not install Git hooks, IDE extensions, daemons, or background services by default.

The opt-in `pi-resident-settled-extension.mjs` is a host lifecycle projection,
not a routing trigger: final settlement queues an exact event for the existing
resident, whose policy, budgets and leases own judgment/adoption. It installs
no service and does not depend on a model-callable signal tool. See
[settlement handoff](../docs/operator-residency/settled-handoff.md) and
`scripts/resident-operator-settled-selftest.mjs` for source/runtime limits and proof.

Pi is the host adapter that exposes full automatic bounded context management,
project memory, the optional DevRules Goal runtime, ephemeral
isolated side inquiry, structured review exchange, governed Web acquisition,
and a declarative orchestration gap adapter.
`pi-global-extension-index.ts` is a generated DCME compositor. The authored
module manifests determine its dependency-safe registration order and the
shared installer's exact Pi projection; there is no separate central extension
resource list. Nine small `pi-module-*-registration.ts` bridges normalize the
host signature while the existing routing and capability adapters retain their
own implementations. The shared installer stages those TypeScript files plus
the host-independent `scripts/devrules-lib/goal/` and
`scripts/devrules-lib/side-inquiry/`, `scripts/devrules-lib/review-exchange/`,
`scripts/devrules-lib/web-acquisition/`, and
`scripts/devrules-lib/orchestration/`, `scripts/devrules-lib/project-memory/`,
and `scripts/devrules-lib/context-management/` Kernels into one source-digested managed
directory and records the module catalog and projection-plan digests in its
ownership marker. The extension keeps active Goal
state in Pi custom session entries, never in shared DevRules state. The
separate `devrules goal runner` command is explicit and device-local; it is not
a SessionStart daemon and cannot grant project trust. `/devrules-side` uses a
tool-free in-memory Pi session, leaves the main transcript untouched, and can
only put explicitly selected, source-labelled discussion text into the editor;
reload and session/branch replacement clear it.
The project-memory service reads the current repository's canonical memory
into a bounded loadout and stores only sanitized candidate bundles in a
device-private, project-hash-scoped file. Context automation evaluates settled
complete turns without waiting for a model tool call, projects reversible
historical blocks, and makes Pi native compaction memory-aware. Neither path
promotes a conversation claim into repository truth. Codex keeps native
compaction and transcript ownership, while the managed `UserPromptSubmit` and
`SessionStart` hooks can add one fail-closed `game.production@1` task packet for
an explicit task or a uniquely active task on resume/compact. Generic prompts
and ordinary startup do not auto-inject game state; a content-free receipt
reports selection basis, lane, packet digest, size, retrieval counts, and
limitations.
The Web adapter exposes namespaced tools only during migration, keeps search
provider configuration explicit, blocks private/reserved fetch targets, and
returns passage-level evidence instead of treating search summaries as proof.
The orchestration adapter exposes one namespaced `devrules_orchestration` tool
with start/resume/status/wait/abort/list actions. It accepts only the versioned
JSON DAG contract, resolves an exact capability/tool closure, enforces explicit
graph and node budgets, and isolates every write node in a detached Git
worktree. Worker sessions load no ambient Pi extensions, Skills, prompts,
context, or built-in tools. Arbitrary JavaScript or callback execution is not
part of the contract, and a successful run still leaves acceptance pending its
declared owner.
During Pi shadow migration, the Goal command is likewise namespaced as
`/devrules-goal`; the conflicting `/goal` alias is disabled in the composed
global extension. Side inquiry, review, Web, and orchestration already use
`/devrules-side`, `/devrules-review`, `devrules_web_*`, and
`devrules_orchestration`. Compatibility aliases may activate only after an
exact post-removal readback proves their legacy owner is absent.

`hooks.json` contains the compiled `shared` and `seed` routes. Put
repository-owned hooks (`ownership: local`) in `hooks.local.json`; template sync
never creates, rewrites, or deletes that overlay. Hierarchical runtimes read the
root catalog, selected domain manifests, and the local overlay. A root-domain
card is generated from `routing/root.json`; the flat registry is only the
older-runtime compatibility source.
A local hook with the same ID replaces the shared route behavior while
retaining the selected shared node's routing identity, domain, order, impact,
and dependency metadata needed to keep that loaded graph resolvable.

The project portfolio context Hook performs a bounded, current-project service
check during a user prompt. Project registration, device/location governance,
migration intent, maintenance status, and missing non-secret service-account
identity are written as one device-private deduplicated pending-decision record.
SessionStart stays read-only and emits none of those decisions. Ordinary tasks
receive no inline confirmation request; only a dedicated project-maintenance or
`operator-proxy`/操作者代理 prompt receives the bounded queue context. The task processes
it with `projects pending-decision list|resolve` and the existing portfolio
commands. The check reads only marker existence, package dependency names, and
variable names from example environment files. It never returns token/key
values or sensitive variable names, `.env` contents, cookies, or browser
database contents.

A failed queue read or write stays silent in ordinary business prompts but
returns `status="unavailable"` to the dedicated maintenance consumer. It must
not be mistaken for an empty queue or overwrite damaged records. Per-decision
non-waiting locks protect observation and resolution together, so a competing
observation cannot reopen a completed decision. Lock contention uses the same
maintenance diagnostic; no automatic retry or stale-lock takeover runs.

Ownership answers where a hook is maintained; it does not make the hook active.
Activation and authority are separate:

- `activation: always` is reserved for side-effect-free Agent core behavior.
- `activation: conditional` requires a machine-proven condition.
- `activation: explicit` requires a project or user opt-in.
- `decision_owner` identifies who selects a product, device, release, or
  external-service policy. devrules may enforce safety gates, but does not take
  ownership of those product decisions.

## Workflow Activation Adapters

For simple repository test commands explicitly listed in a project's
`devrules/config/verification-reuse.json`, the managed Codex `PreToolUse` hook
rewrites the command to `codex-verification-runner.mjs`. The runner observes the
real child exit code and saves a successful result in the existing execution
cache only after rechecking inputs and required outputs. A matching later
invocation reports reuse and does not launch the test process. Simultaneous
requests share the existing temporary lock; an unresolved lock never passes.
Codex's opaque `PostToolUse` output is not treated as success evidence.

Schema 1 remains supported with `assumeNoExternalInputs: true` and exact command
strings. It retains conservative whole-repository/Git-state invalidation and
cannot reuse with root `node_modules` or linked inputs. Schema 2 instead binds
one exact command and working directory to a complete project-owned input set:

```json
{
  "schemaVersion": 2,
  "assumeNoExternalInputs": true,
  "commands": [{
    "command": "node --test scripts/check-selftest.mjs",
    "cwd": ".",
    "inputsComplete": true,
    "inputs": ["scripts/check-selftest.mjs", "src", "package-lock.json", "node_modules/fixture"],
    "environment": ["APP_TEST_MODE"],
    "tools": ["node"],
    "outputs": ["test-results/result.json"]
  }]
}
```

The example is a fixture contract, not a default dependency list. All lists are
required; only `inputs` must be nonempty. Paths are literal repository-relative
files/directories, including missing optional inputs; `cwd` is `.` or the exact
repository-relative command directory. Include the test, fixtures, current
source dependency closure, configuration, lockfiles and every used installed
package's actual files. A lockfile alone does not establish installed bytes.
Explicitly scanned dependencies are not skipped merely because their directory
is named `node_modules`. Links, unreadable/unsupported inputs, incomplete scans,
ambiguous declarations and unknown tools cannot produce reusable evidence.

The selected declaration, inputs, required outputs, declared environment and
tool identities determine reuse. PATH, PATHEXT, NODE_OPTIONS, NODE_PATH, LANG,
LC_ALL and TZ are also observed. Tools bind resolved executable filesystem
identity (path, size, mode, timestamps and inode/device), plus wrapper Node
version/platform/architecture; this is not cryptographic binary attestation or
automatic discovery of SDKs, shared libraries or subprocesses. Declare relevant
additional tools/environment and include their other inputs, or leave the check
undeclared. Raw environment values and tool paths are not saved in receipts.
Unrelated Git commits, documents and other command declarations do not invalidate
a scoped check. Outputs must be unlinked regular files, must match their saved
content and cannot overlap input roots. Git/runtime state cannot be scoped
inputs. One stable command/cwd cache key is updated, not one file per attempt.

`inputsComplete` and `assumeNoExternalInputs` are reviewed project assertions,
not facts inferred from command spelling. No declaration authorizes reuse for
changing network services, clocks, credentials, uncontrolled external data or
an acceptance action requiring a fresh observation on every invocation. Keep
those commands outside the reusable set; necessary release/security checks retain
their owning gates. A separately declared, deferrable per-checkpoint check may
use the optional stage binding below; it does not waive those mandatory gates.
A missing/stale runtime capability or unprovable input set leaves the original
check runnable without reusable success. The runner explains unavailable reuse
or unsuccessful result recording without writing another report.

For an existing or halfway-developed project, verify the managed runtime first,
then declare only the next relevant, genuinely repeatable check under normal
project authority. Keep current task state, tests and accepted history intact;
let the next necessary execution populate the existing cache. Do not backfill
all checks, rerun every completed phase, or treat a source merge as installation.
The scoped source regression is `scripts/codex-verification-execution-selftest.mjs`;
installed-host observation remains separate. This is still a Codex simple-command
path, not automatic phase selection, arbitrary shell-composition coverage, or
an implementation of other hosts' interception.

### Optional verification timing from an existing project record

A schema 2 command may add this `stage` field when the project has already
classified the check as deferrable and owns a current JSON phase/task record:

```json
"stage": {
  "source": "docs/execution-plan/current.json",
  "stageField": ["phase", "status"],
  "checkpointField": ["phase", "id"],
  "allowed": ["acceptance"],
  "deferrable": true
}
```

This is a field fragment, not a standalone declaration. Map `source` and the two
field paths to the project's existing owner; the illustrated filename is not a
new required state file. For `{ "phase": { "id": "feature-a", "status":
"implementation" } }`, this check is not launched. At `acceptance`, it may run
and reuse within `feature-a`. A genuinely new checkpoint requires its own
observation. Unrelated fields, progress notes and session changes do not reset
that result. The adapter does not advance phases, infer acceptance or write the
project record. Do not rename a checkpoint to evade reuse or eligibility.

The reader accepts one unlinked regular JSON file up to 65,536 bytes. Field
paths contain 1-8 own property names; selected stage/checkpoint values are
nonempty strings up to 200 characters. The source must be outside the check's
input/output roots, Git/runtime state and reuse declaration. The stage and
checkpoint are checked around evidence selection and after execution; raw
project state is not copied into a new cache or prompt record.

Before the allowed stage, or when its record is missing, invalid, oversized or
unreliable, the wrapper returns exit 75 with a no-test/no-pass explanation.
Early deferral creates no lock/cache/report. Do not loop on the unchanged reason;
continue independent development or repair the existing record. Removing the
optional stage field restores ordinary scoped verification. Invalid declarations
remain uncovered/degraded rather than establishing universal interception.
Required immediate security/data checks must not be labeled deferrable.

A new actual launch retires its previous successful cache entry before starting
the child. A failure or changed input/checkpoint therefore cannot resurrect an
older pass. The same result file is replaced on a later settled success;
reuse and deferral do not rewrite it. Coordination or cache-retirement failure
stops only this governed check with exit 75, never claims success or starts an
uncoordinated duplicate. Repair that check's state or withdraw its optional reuse
declaration under the existing project owner; do not weaken a mandatory gate.

For halfway-project adoption, map only the current relevant check and existing
record, preserving tests and prior accepted phases. Recheck the installed
runtime and exercise no-launch, checkpoint change, later-session reuse and
failed-run retirement through the actual host before claiming deployed support.
Do not create a phase ledger just to enable this optional adapter. Projects
without a compatible current record retain ordinary scoped reuse and the
existing phase workflow. No cross-host or automatic phase inference is added.

The Codex adapter also owns native child return-channel protection.
`codex-thread-message-guard.mjs` injects native-completion guidance through the
registered `SubagentStart` hook and rejects child app-task writes through
`PreToolUse`. Root `send_message_to_thread` and `create_thread` calls are also
default-deny: they require a concrete necessity envelope, verified sender,
exact target/title binding, fresh one-shot `read_thread` or `list_projects`
readback, and a non-blocking/source-continuity contract. Creation also consumes
a one-shot digest receipt from the current explicit user prompt; discussion is
not authorization. Session context exposes the host-reported current task id
only for exact sender binding; it grants no recipient or write authority.
`PostToolUse` records only content-free readback digests in
a device-private store. On `UserPromptSubmit`, valid advisories bypass routing
and workflow replacement;
misaddressed or malformed ones are quarantined. Inherited addresses never
establish identity or target, and `Stop` retires unused session authority. The
installer distributes the helper and all
required matchers, and source plus installed-hook regressions send no real task
messages. The contract is `workflows/codex-task-transition.md`.

`workflow-activation-core.mjs` is the shared, host-neutral fulfillment runtime.
It validates node activation contracts, expands selected routes into read,
Skill, action, artifact, evidence, and decision obligations, and verifies
privacy-safe completion receipts. `workflow-host-adapters.mjs` declares one
compatibility projection for routing/event consumers. The canonical,
versioned Agent-neutral vocabulary, profile matrix, and public support/evidence
registry live in `host-capability-contract.mjs`, `host-capability-profiles.mjs`,
and `host-capability-registry.mjs`; resolution returns only the requested slice
and fails closed on unknown or unavailable capability identities. The common
event interface is:

`onSessionStart`, `onPrompt`, `onBeforeTool`, `onAfterTool`, `onTurnEnd`, `onAgentSettled`,
`injectContext`, and `appendReceipt`.

Adapters translate only host events and context shapes. A `native` or
`devrules-adapter` declaration requires a conformance evidence reference;
unprobed host-native candidates remain `degraded`. Adapters do not own route
matching, workflow bodies, Skill identity, or acceptance criteria. Codex,
Claude Code, Cursor, Pi, and the generic Agent-entry fallback therefore make
the same route decision and expose the same obligations. Their guarantee level
may differ: Pi currently supports exact required-Skill dispatch and sticky
mid-task evidence context; Codex supports prompt/path injection plus a durable
private Stop acceptance and native Goal tool context; Claude Code supports prompt plus path injection;
Cursor supports its persistent routing card plus path injection;
the generic lane relies on the Agent entry and `devrules workflow` CLI. Missing
capabilities are returned explicitly and never described as equivalent
enforcement.

`workflow-session-core.mjs` orchestrates the session contract while
`workflow-session-store.mjs` owns its private, atomic persistence. Together
they persist the selected plan, bounded evidence,
authorization receipt IDs, retry state, and latest completion-gate result in a
device-local private store. It survives process restart and context compaction;
unchanged terminal attempts are rejected until their evidence reference
changes. Sessions are initialized explicitly by their owning workflow; Codex
prompt and tool hooks neither create nor extend them automatically.
Missing records never block `Stop`; ending a reply neither publishes an action
nor proves acceptance. The explicit `workflow session gate` command remains
available to workflows that require it. Release and protected-action checks
run at those actual boundaries. Ordinary continuation requires an evidenced
hidden host channel; Pi uses its native pre-settlement boundary. Codex, Claude
Code and Cursor currently release ordinary Stop silently. Codex explicit Goals also settle
without visible feedback and retain private acceptance and wait checks; their native
scheduler owns continuation. Hook context does not inject workflow bookkeeping. Explicit CLI
context reads require an exact session identity; repository inventory and
retained legacy sessions never create current-task obligations.

`experience-loop-core.mjs` closes the lesson loop on the shared runtime
(`docs/experience-loop.md`). Stop detects a repair episode (a command that
failed and later passed unchanged) with no `memory/lessons.md` or
`debug/cases/` write for measurement only; it never requests a lesson at Stop. A
selected `failure-root-cause` route reads back at most three relevant project
entries (1 KB). Host parity: Claude Code and Codex read appended transcript
lines at Stop and recall on `UserPromptSubmit`; Cursor folds Shell exit codes
from `postToolUse`/`postToolUseFailure` and, lacking prompt-time injection,
recalls when a failed command routes through the `on_failure` event; Pi and the
generic entry are not wired. The default mode is `off` (no passive transcript
scan or state writes); `DEVRULES_EXPERIENCE_LOOP` or `experienceLoop.mode` in
`runtime.json` explicitly selects optional `shadow` or `active`. `devrules debug loop-metrics` reads
the measurements.

`workflow-activation-engine.mjs` assembles activation plans while
`workflow-activation-verification.mjs` owns plan/evidence validation and
completion-gate evaluation, keeping diagnosis and repair at a narrow boundary.

`authorization-receipt-core.mjs` stores exact-scope, expiring authorization
receipts without raw prompts or secret values. `browser-capability-preflight.mjs`
uses those receipts only after an in-app browser capability gap is proven and
blocks one-time provider actions until a persistent artifact and custody route
are both evidenced. `template-deployment-integrity.mjs` prevents a current
device runtime from masking a stale or partially synchronized project Harness.

Route context uses `required-skills`, `actions`, `evidence`, and `decisions` as
positive fulfillment obligations. A required Skill is resolved by exact
governed id; it is not sent through a second fuzzy query. This prevents a
correct workflow selection from being weakened by a separate Skill matcher.

`workflow-wait-admission.mjs` validates ordinary-workflow waits against the
current session, request generation, criterion and next action, with typed
evidence and an exhausted-independent-work declaration. Rejection preserves
the protected-operation pause and permits bounded diagnosis only. It cannot
authenticate external evidence; reordered evidence and renamed plan labels do
not reset the shared no-progress fuse. Codex receives contextual continuation
guidance without gaining a new scheduler or native Goal guarantee.

Codex liveness uses the exact host-provided bounded task directory when the
task starts outside Git, such as a container of several repositories. Only the
continuation store uses this fallback: repository routing, proof gates, project
registration and Git operations still require their own exact root. Missing,
relative, file and filesystem-root cwd values do not admit it; no child
repository is selected. Stop, interruption and the no-progress adaptation trigger keep their
scoped semantics. Outcome classification keeps a permission phrase within its
clause so "may report" cannot consume a later implementation sentence.

For an observable native Codex Goal prompt, that context now includes a bounded
anti-loop instruction: one diagnostic for an unchanged external/resource
blocker, then one wait report when acceptance evidence and authoritative state
remain unchanged. The instruction is intentionally model-side guidance; the
native Goal scheduler remains opaque and `goal.continuation@1` stays degraded.

## Pi Extension Evidence Routing

Pi also composes `workflow-liveness-runtime` after routing and Goal services.
It continues before `agent_before_settle` commits final settlement, with one
hidden custom entry and a metadata-only ticket. It immediately yields
when the durable Goal replay reports an active Goal. See
`docs/host-runtime-v2-cursor-pi-liveness.md` for the activation and receipt
contract.

`hooks/pi-global-routing-extension.ts` delegates evidence handling to
`hooks/pi-evidence-routing-adapter.mjs`, backed by the fast in-process
prefilter (`hooks/pi-routing-fast-match.mjs`) and the scoped state machine
(`hooks/pi-routing-state-machine.mjs`). The matcher
reuses the canonical `globToRegExp` and is a conservative superset of CLI
selection: every hit only schedules an authoritative `devrules routing query`
receipt, never selects guidance on its own. Dormant catalog events map to Pi
host surfaces as follows:

| Catalog event | Pi surface | Derivation |
| --- | --- | --- |
| `before_edit` | `tool_call` | mutation tool (edit/write/multiedit) submits path evidence |
| `after_code_change` | `turn_end` | turn completed with at least one successful mutation tool execution |
| `on_failure` | `turn_end` | turn ended with an error stop reason or failed tool result |

Path/command evidence beyond these events also prefilter directly from
`tool_call` inputs. Selected evidence routes are rendered as a sticky
`<devrules-evidence-routing>` block that the `context` handler re-attaches to
every observed LLM call without Agent cooperation. Replacement and
re-attachment semantics are proven by selftest; real-host `/compact`
survival is verified on the acceptance chain (pre-compaction call → manual
compaction → post-compaction call still carries the sticky block). Each prompt
replaces the current turn's selected routes; verified evidence remains sticky
within the repository. Session start and repository changes reset that bounded
state so routes do not leak across scopes. `/devroutes` reports the state
machine status.
`scripts/pi-routing-fast-match-selftest.mjs` guards matcher parity against the
canonical glob semantics and the end-to-end evidence chain against the real
routing core.

Boundary: the authoritative requery runs concurrently with tool execution.
At `turn_end`, the adapter performs one bounded finalization drain. It records
`pass` when the last receipt settled and `degraded` with pending/in-flight
counts when the bound expires; one-shot execution therefore cannot silently
drop the final receipt.

## Pi Extension Gate Guard

`hooks/pi-gate-guard.mjs` compiles selected gate-rule frontmatter into runtime
interception (execution guarantee M3). Host tool calls first normalize through
`hooks/action-envelope.mjs` into kind, argument shape, paths, effect class,
authority boundary, credential use, and recoverability; gate matching consumes
that host-neutral envelope. The source of truth is the `compile.pi`
block in the rule markdown; `node scripts/gate-compile.mjs --apply` projects it
into the generated `hooks/gate-registry.json` (`--check` verifies freshness).

- Every protect entry carries `tools`, one matcher (`command` regex for bash
  or `path` glob for edit/write), and a remediation string taken from the
  rule body. Path inputs normalize absolute, repository-relative, nested-cwd,
  and common host field forms before matching. Unknown tools, malformed input,
  and unmatched scopes never block.
- `mode: observe` (the default) records a `devrules-gate-audit` session entry
  without blocking. `mode: enforce` returns a Pi `tool_call` block whose reason
  carries the rule, the matched surface, the remediation, and the escape
  condition so the Agent can self-correct. Graduation to enforce is a human
  decision recorded in the rule frontmatter, never in code.
- `scope.source-root-only` arms a rule only when the repo resolves as the
  mutable shared source root (`devrules location source`).
- Hosts evaluate the installed registry that ships beside their hook:
  Codex and Claude Code/WorkBuddy for every tool (`claude-code-safeguard-hook.mjs`,
  which retains bounded diagnosis/repair when its adapter or registry cannot load), Cursor for
  shell commands only, and Pi with the installed registry as a floor. A
  repository copy may add Pi rules but cannot replace or remove installed ones;
  without any registry the core Safeguard still runs. Per-host status is
  `compiledGates` in `hooks/safeguard-host-capabilities.mjs`.

Checker faults hold only unclassified/protected actions. Diagnosis and bounded
repair stay available; shell matchers inspect execution, not quoted data.
Completion gates mark `completion-claim`; missing receipts do not pause work.
Pi recovery stays private. `hook-recovery-continuation-selftest.mjs` proves
fault recovery and retained restrictions through host processes and handlers.

Pilot rules: `rules/safety-bottom-line.md` (destructive commands),
`workflows/git-multi-device-sync.md` (bare force-push),
`workflows/shared-source-safety.md` (authority-surface writes, source-root
scoped). `production-change-governance` was evaluated and left uncompiled: its
protected actions are not precisely recognizable from tool-call surface.

`devrules routing audit --session <path-or-id> [--json]` (M4) summarizes the
devrules entries a session recorded: routing receipts by origin
(turn-start/evidence), gate observations and blocks per rule, and health
failures. Read-only; `scripts/pi-gate-guard-selftest.mjs` guards compiler
strictness, matcher precision (positive and escape cases), scope behavior, the
block-reason contract, and the audit summary.

## Matcher Fields

Each hook may declare machine-checkable matcher fields next to its prose `when` description:

- `promptPatterns`: JavaScript regexes (case-insensitive) matched against the
  user prompt text by prompt-aware runtimes. Codex `UserPromptSubmit` currently
  supports this injection. Cursor `beforeSubmitPrompt` can allow or block but
  cannot inject context, so its always-applied routing card remains the
  prompt-selection fallback.
- `pathPatterns`: glob-like patterns matched against edited or referenced file paths.
- `commandPatterns`: JavaScript regexes matched against shell commands.
- `routingPriority`: optional safe integer used only when more hooks match than
  a runtime can surface. Higher values are surfaced first; registry order breaks
  ties. It changes neither workflow authority nor the hook's primary target.
  Use it sparingly to keep a specific coordinator from being displaced by a
  generic prerequisite.

The prose `when` explains the trigger for people. It does not prove a
conditional route by itself. Matcher fields let runtime trigger layers (Codex
`SessionStart`/`UserPromptSubmit` hooks, Cursor hooks, scripts) surface a hook
without reading every orchestration document. Shared hierarchical runtimes
first match coarse domain signals and then evaluate leaf matcher fields inside
only those domains. A hook with no matcher fields is judgment-only and is
surfaced through the generated routing card instead.

## Structured Route Entries

In schema v3, every item in `read` and `workflows` is an object:

```json
{
  "target": "revenuecat-integration.md",
  "activation": "always",
  "primary": true
}
```

- `target` is the exact document or workflow target.
- `activation` is `always`, `conditional`, or `explicit`. Here, `always` means
  whenever this hook has matched; it does not make the hook globally active.
- `condition` is required for `conditional` entries and must use structured
  facts or predicates. `route.*.*` facts are declarative semantic identifiers;
  no current runtime layer populates or infers their values. A prose `note`
  explains when an Agent should evaluate the route but cannot make a condition
  true.
- Every hook has exactly one `primary: true` target, and that target uses
  `activation: always`. It is the hook's sole primary route.
- Runtime hooks auto-inject only that primary target, subject to each runtime
  event's hook-count budget. They do not auto-inject conditional or explicit
  targets.
- Conditional targets form a secondary Agent-mediated catalog. After reading
  the primary, the Agent evaluates relevant entries using their structured
  conditions and `note` text as semantic guidance; this is not runtime fact
  inference.
- Explicit targets require explicit user or project authority. They are never
  auto-selected, even when their structured identifier or prose appears
  relevant.

Template `hooks.json` uses v3 objects. Legacy strings remain readable only in a
project-local override; a legacy string with trailing natural-language
conditions is treated conservatively and cannot become the automatic primary.

## Routing Card

`scripts/routing-card.mjs` renders the stable root domains from
`routing/root.json` into a managed block inside `.cursor/rules/devrules.mdc`.
Project-local routes from `hooks.local.json` remain visible in a separate
`local:` section. Shared leaf matchers, targets, and read/run lists stay cold
inside domain manifests; projects without a routing catalog retain the legacy
flat-card fallback. Successful template sync refreshes configured entries and
this card; use `devrules repo refresh-entries` when no sync is needed.

```bash
node devrules/scripts/routing-card.mjs --repo <repo> --apply
```

Common events:

- `session_start`: read entry context and project profile.
- `before_edit`: route to workflows and nearest README anchors.
- `after_code_change`: run the closest sufficient existing proof; use the
  touched-file code-health ratchet only when it is an applicable repository gate
  or current evidence shows health pressure.
- `user_facing_product_input`: conditionally review product architecture before
  the affected design or technical boundary; the project owns product choices.
- `ios_account_data_model_decision`: route an applicable iOS/iPadOS account and
  data decision without selecting an identity, storage, sync, or regional
  strategy for the project.
- `file_change`: update documentation, memory, or checks when relevant.
- `on_failure`: switch to root-cause debugging.
- `game_development_work`: route game planning and Godot work through the
  reusable starter workflows and templates when the repository adopts them.
- `release_request`: run release readiness.
- `payment_or_subscription_work`: run RevenueCat/subscription/store-credential workflow.
- `external_developer_service_configuration`: resolve account/project identity,
  select the provider coordinator, and let it invoke the encrypted
  capture/activation leaf only when credential value handling is required.
- `after_decision_or_repeated_lesson`: update memory.
- `after_task_feedback`: capture durable project feedback or template evolution suggestions.
- `devrules_workspace_initialization`: initialize or upgrade sibling Git repositories from a shared template.
- `script_automation`: add, change, or run scripts under `devrules/scripts/`.
- `repeatable_task_or_workflow_capture`: silently route proven repeated
  item/run actions or recurring-use solidification into a pilot, manifest,
  resume, and reconciliation contract.
- `git_pre_edit_publish_or_device_handoff`: capture a scoped baseline before local writes; fetch-backed clean/equal
  state protects synchronization, publication and device handoff.
- `codex_browser_automation_request_or_failure`: route all ChatGPT web work
  directly to the Chrome profile paired with the current Codex login; require
  the Desktop in-app browser first for other sites and an evidenced exact-profile
  fallback when needed. Route actual helper/network failures into bounded repair.
- `apple_developer_api_operation`: resolve account-level `.p8` references and
  project-level Apple IDs, then route supported work through API/CLI/Transporter
  before any classified browser exception.
- `ui_design_work`: route UI/design tasks to the design-system workflows and gates.
- `short_story_docx_output`: use the shared Chinese short-story DOCX editorial
  layout when Word/DOCX is requested and no other reference controls the design.

`codex-global-code-health-hook.mjs` is the portable source asset used by
`scripts/global-devrules.mjs`. The installer copies it into the user's Codex
home and registers `SessionStart`, `UserPromptSubmit`, and bounded `Stop`
handlers without replacing unrelated hook configuration. It routes coding
context and any explicit
registry prompt route, including non-coding browser-automation requests; it does
not edit a repository or replace repository-local `AGENTS.md` discovery. The
prompt hook initializes matched durable workflow state. For Codex delegation,
the hook admits only the first explicitly authorized envelope in a session and
blocks repeats, source/input conflicts, and missing or unreadable transition
state before routing or workflow initialization. Stop records acceptance privately
and emits no visible continuation prompt. The first tool of an exactly bound
native Goal turn acknowledges pending tickets and adds compact developer context
once. `codex-goal-product-stall.mjs` observes effective product bytes with the
Goal kernel classifier. Shadow mode records only; enforce mode sends a private
repair instruction on the next native turn and keeps actual probe denials.
Counts alone do not authorize pausing/blocking the host Goal. Only successful
Goal API readback proves it stopped; the hook cannot call that API itself.

The executable remains a thin compatibility wrapper; event orchestration and
context preparation live in `codex-global-code-health-hook-runtime.mjs` and
`codex-global-code-health-context.mjs`. Keeping those responsibilities separate
lets a browser/session recovery change stay bounded without tightening the
portable hook's stdin/output contract.

Codex, Claude Code, and Cursor runtime adapters share
`fractal-routing-runtime.mjs`, its recovery/support modules, and
`cursor-routing-core.mjs`. `fractal-routing-cards.mjs` renders the per-domain
leaf cards (shared with the catalog compiler) and bounds their injection for
uncertain or unresolved prompt routes; `fractal-routing-selection.mjs` applies
an Agent's `--select` choice and the measured `hint` prompt-selection mode
while keeping path, command, event and explicit protected hits hard. They also share `project-portfolio-core.mjs`, its
focused `project-portfolio-records.mjs` validation/lookup module, and
`project-portfolio-metadata.mjs` identity/location helpers, which
resolves the current runtime device through the manual global portfolio,
advises when the project or current exact path is unregistered or active
elsewhere, and
captures cross-device development language into a private device-local intent
receipt. The receipt stores a prompt hash, never prompt or source content, and
must be reconciled into the append-only Git-authoritative migration history.
See `workflows/multi-device-project-portfolio.md`.

The companion `project-service-account.mjs` contract validates the
non-secret provider-login ledger carried by each project record. It permits
only account/login landmarks and logical browser references; provider tokens,
keys, cookies, passwords, and browser database paths are not project metadata.

`project-activity-core.mjs` remains installed as a compatibility observation
lane, but it is disabled by default and its record/read operations are no-ops
unless the caller explicitly enables observation. The updater never reads that
ledger or repository discovery when selecting projects; only the manual global
portfolio may define project scope and device assignment. They also share the read-only
`device-maintenance-bootstrap-core.mjs`: SessionStart reports private baseline and
speech-table health without refreshing either file, while prompt-capable
surfaces apply only confirmed unambiguous speech corrections before route
matching. The shared installer copies and audits the complete
runtime dependency set beside each adapter. Prompt and
post-tool results include a concise route receipt; use
`node devrules/scripts/routing-query.mjs --repo <repo> ... --json` for a
standalone diagnostic receipt.

Template update selection defaults to maintained projects assigned to the
current logical device in the global portfolio. Hook-health reporting remains
available when the explicit activity compatibility lane is selected; it never
activates every repository or repairs a host configuration without the normal
explicit global installer action.

The receipt uses invocation lanes independently from activation and
enforcement. A matched route carries its primary target, required companion
reads, proven conditional routes, suggested assets, authority gates, and skip
policy. Callers may pass repeated `--fact key=value` and `--event event-name`
arguments to reroute after task facts or lifecycle events become known.

Codex, Cursor, and Claude Code SessionStart hooks import
`device-maintenance-bootstrap-core.mjs`. On Windows/macOS the default is the
read-only `agent-status --json` check. SessionStart does not install, repair, or
rewrite a scheduler, including when an ambient environment variable is present.
A user may run `ensure-agent --apply --json` as a separate explicit maintenance
action. Unsupported, slow, or failed status checks emit project fallback
guidance instead of killing processes or blocking session startup. The Cursor
SessionStart hook allows 30 seconds around the inner 12-second read-only probe so
the outer host deadline cannot preempt the child first.

At Stop (Cursor: stop; Pi: agent-settled), the same bootstrap support resolves
the selected runtime cleanup owner and advances only explicitly released
artifacts belonging to the exact native task ID, at most four per pass. Missing
or incompatible runtimes defer to maintenance. Hook invocation never releases
active material, promotes memory, rewrites histories or proves task completion.

Released-template updates use a separate device scheduler documented in
`workflows/template-auto-update.md`. SessionStart neither installs nor invokes
that updater. Its status is observed with `devrules template auto-update
status` and `agent-status`; installation requires an independent explicit
`template auto-update ensure-agent --apply` opt-in.

`cursor-global-routing-hook.mjs` is the portable source asset for the Cursor
runtime trigger layer. The same bundle serves the Cursor IDE and the
`cursor-agent` / `agent` CLI because both read `~/.cursor/hooks.json`. Install
or refresh it with the shared installer:

```bash
node devrules/scripts/global-devrules.mjs install --surface cursor --apply
node devrules/scripts/global-devrules.mjs audit --surface all
```

The installer copies the hook, its side-effect-free routing core, and the
device-maintenance bootstrap and workflow-liveness cores to `~/.cursor/hooks/` and
registers it in `~/.cursor/hooks.json` for `sessionStart`, `postToolUse`
(matcher `Write|StrReplace|EditNotebook|Shell`), `postToolUseFailure` (matcher
`Shell`, experience-loop failure evidence), `beforeSubmitPrompt`, and
`stop` without replacing unrelated Cursor hooks. All installed hook commands
use absolute paths from the configured Cursor home, so invoking Cursor from a
project directory or an empty window still finds the installed entrypoint.
The hook injects a devrules orientation context at session start and surfaces
matching hooks (via
`pathPatterns`/`commandPatterns`) as `additional_context` after edits and shell
commands with per-conversation dedupe, and resolves the product repository from
edited file paths so multi-repo parent workspaces still trigger correctly.
The Claude Code safeguard entrypoint also resolves directory aliases through
the canonical file path.
Cursor's current `beforeSubmitPrompt` response does not support arbitrary
route-context injection; the generated always-applied routing card gives the
Agent the autonomous task-to-primary-target path instead. For an explicitly
terminal executable workflow only, `beforeSubmitPrompt` also starts or consumes
a device-private metadata-only liveness ticket and `stop` either accepts
closed-criterion evidence, releases a real wait boundary, requests diagnosis and a changed next action after three unchanged turns, or emits Cursor's native `followup_message`. Every new direct
user message invalidates the older ticket. Bounded edits, read-only requests,
and Goal requests never activate this loop. `postToolUse` may additionally
write best-effort per-conversation dedupe state after it injects a concrete
route.

The hook resolves the device runtime profile from `DEVRULES_RUNTIME_CONFIG`
when set, `%LOCALAPPDATA%/devrules/runtime.json` on Windows, and
`$XDG_CONFIG_HOME/devrules/runtime.json` or `~/.config/devrules/runtime.json`
elsewhere.

`claude-code-global-routing-hook.mjs` is the Claude Code runtime asset. The
same installer copies it and `cursor-routing-core.mjs` into
`~/.claude/hooks/`, then registers command handlers in
`~/.claude/settings.json` for `SessionStart`, `UserPromptSubmit`, and
`PostToolUse` (`Write|Edit`). The installer preserves unrelated settings and
hook groups, fails closed on malformed JSON or invalid event containers, and
uses Claude Code's event → matcher group → handler schema. The hook reads
`hook_event_name`, resolves the concrete repository's devrules instance when
present, and returns route context through
`hookSpecificOutput.additionalContext`. Prompt and supported write/edit events
refresh only the private repository-activity marker; it performs no repository
or scheduler writes.

```bash
node devrules/scripts/global-devrules.mjs install --surface claude-code --apply
node devrules/scripts/global-devrules.mjs audit --surface claude-code
```

### WorkBuddy

`hooks/claude-code-global-routing-hook.mjs` and `claude-code-safeguard-hook.mjs` are also the
WorkBuddy runtime sources, because WorkBuddy command hooks speak the same protocol. They are
**projected**, not copied: `--surface workbuddy` installs them under WorkBuddy-correct
filenames (`devrules-workbuddy-routing-hook.mjs`, `devrules-workbuddy-safeguard-hook.mjs`) and
registers single shell-string handlers in `~/.workbuddy/settings.json` — WorkBuddy has no
`args` array, and its `timeout` is authored in seconds and converted to milliseconds at
execution.

Host identity is resolved (`DEVRULES_HOST_SURFACE` → `DEVRULES_HOST` → entry filename →
`claude-code`) rather than hardcoded, in both the routing hook and the safeguard adapter's
receipts, so existing Claude Code installs are unchanged.

WorkBuddy is deliberately excluded from `--surface all`; it requires an explicit surface.
Offline conformance evidence lives in `integrations/workbuddy-host/selftest.mjs`.

```bash
node devrules/scripts/global-devrules.mjs install --surface workbuddy --workbuddy-home ~/.workbuddy --apply
node devrules/scripts/global-devrules.mjs audit --surface workbuddy --workbuddy-home ~/.workbuddy
node integrations/workbuddy-host/selftest.mjs
```

## Design System Git Hooks (declared exception)

The UI design subsystem (entry: `devrules/design-readme.md`) additionally ships real Git-level gates. They are opt-in and never installed automatically:

- `design-pre-commit.mjs`: commit gate — design-lint (when DESIGN.md is staged) + design-sync `--check` + design-guard `--staged`.
- `design-githooks/pre-commit`: the shim Git invokes via `core.hooksPath`.
- `design-install-hooks.mjs`: opt-in installer (`node devrules/hooks/design-install-hooks.mjs`); detects husky and does not overwrite an existing hooks path.
- GitHub Actions templates are intentionally not shipped. Design checks run
  locally through repository-native commands and opt-in local Git hooks.

Agent-mediated routing for design tasks stays in `hooks.json` (`ui-design-standards`); the Git hooks are only installed when a repository adopts the design system via its workflows.

The Design Hub module overlay targets root registry JSON files explicitly.
Catalogs and evaluation data under its domain children do not activate the
whole hub merely through directory ancestry or a path mentioned in a prompt.

Safe-search content reads in `safeguard-safe-io.mjs` bind an opened regular file
to the observed path and ancestor identities before reading. Reads are bounded
to the admitted size plus one byte, and `maxFiles` also applies within one
directory. `scripts/safeguard-safe-search-boundary-selftest.mjs` uses synthetic
replacement/growth fixtures and verifies handle closure; these portable checks
are not an atomic filesystem snapshot against coordinated repeated replacement.

Secret-bearing path names have one owner, `safeguard-sensitive-paths.mjs`.
The kernel, the Claude Code and Cursor adapters, safe I/O and the action
envelope import it instead of keeping private copies;
`scripts/safeguard-sensitive-paths-selftest.mjs` runs one probe matrix
through every adapter and rejects a reintroduced private list.

Shell commands are judged per parsed segment in `safeguard-shell-segments.mjs`:
heredoc bodies, search patterns, messages and interpreter code are data unless
a shell runs them. `scripts/safeguard-command-segments-selftest.mjs` replays the
observed false blocks and their dangerous neighbours through the full Claude
Code hook chain.

`safeguard-python-file-edit.mjs` recognizes only complete static
`pathlib.Path` / `read_text` / known-string `replace` / `write_text` edits.
The kernel checks actual Path operands and aliases, while replacement text is
inert data. Unsupported, dynamic, escaped or incomplete syntax retains the
conservative scan. The focused selftest keeps real `.key` and environment-file
reads blocked; there is no general exemption for source-looking path names.

## Super Watcher native source boundary

The Pi Goal adapter and registration keep exact-session strict static-analysis
proof with the existing Goal and Orchestration owners. Storage restoration and
recovery reconciliation keep missions paused and historical acceptance demoted.
Source conformance fixtures do not certify installed model transport, broader
test/build/runtime/UI observers or operating-system wake and restart behavior.

Declared verification reuse binds verified Codex helper identities rather than
the random per-session `tmp/arg0/codex-arg0*` directory name. Only owned,
non-writable-by-others directories containing the known symlinks to one exact
Codex executable qualify. PATH order, unknown entries, actual tool identities,
helper changes and declared environment values retain their invalidation effect.

Computer Use uses `pi-module-computer-use-registration.ts` to register the shared kernel before `pi-computer-use-extension.ts` exposes its native tools. The installer projects the module resources; permission and browser ownership policy stay in the common owner.

## Delegated project context continuity

`delegated-task-intent.mjs` compiles the bounded, non-secret project context
carried into an explicitly authorized Codex child task, while
`workflows/codex-task-transition.md` owns its create-ready-enter transport and
entry revalidation contract. The packet snapshots logical project, canonical
root, logical device, checkout role, and registered service-account landmarks;
it neither carries credentials nor replaces the project portfolio and developer
service registries as current authorities.

The Codex communication state also records when a task itself arrived through a
recognized creation envelope. That provenance blocks another task creation from
the inherited payload. Only a later direct user request can clear it, after
which the existing exact-target and one-shot readback gates still apply; the
marker never grants creation authority by itself.

`project-portfolio-core.mjs` and `scripts/devrules-lib/project-portfolio-claim.mjs`
preserve the identity boundary on entry: a linked task worktree is a checkout of
its canonical project, not a new logical project, and cannot be auto-claimed
without an explicit exact project decision. Delegation tests verify packet
continuity and portfolio tests verify the fail-closed worktree claim path.

## SessionStart portfolio and scheduler checks

SessionStart reads project portfolio records asynchronously in batches of at
most 16 files per record directory. The sync and async readers share decoding,
cross-record validation and result ordering; registration retains the same
exact project/device authority. This prevents registry I/O from blocking the
other session checks without caching away drift or omitting historical checks.
The idle scheduler check reads template configuration and the device-local
`idle-resource-override.json` through the existing idle policy resolver, matching
the installer's configuration. Invalid policy remains an unknown check;
SessionStart never repairs or rewrites scheduler state.

## Host profiles, assurance depth and Stop backstops

Grok uses the entry-only host profile in `hooks/host-capability-registry.mjs`.
Its shared host identity permits entry routing; that registration alone does
not establish native completion hooks or live provider availability.

Adaptive assurance consumes the existing route/activation evidence and chooses
`guide`, `evaluate`, `guarded`, or `protected` depth. It can suppress only
supplemental dependency or Skill evidence; direct obligations, hard gates,
protected transitions, and unknown state remain fail-closed. Quiet ordinary-task continuation is shared by `hooks/workflow-liveness-core.mjs`
and the host adapters. Only Pi currently opts into its hidden native delivery
surface. It consumes bounded tickets without visible protocol receipts;
strict Codex Goal and completion-proof gates
retain their own owners. `hooks/safeguard-core.mjs` classifies command and output
boundaries, and the Claude adapter preserves native Read structure when replacing
quarantined content. Focused negative fixtures are indexed in `scripts/README.md`.
Cursor automatic workflow messages reuse the existing plan without lexical rerouting;
the liveness core validates tickets and is the authority for returned context,
including an empty context for rejected or replayed continuations.

The hidden Pi continuation context asks the model to judge the stopped situation and
perform its next authorized action: execute a named next step, compare and choose
supported options, repair a task-owned blocker and rerun its check, or finish
unaffected preparation before an exact protected/external wait. A generic
acknowledgement, repeated plan or request to type continue is insufficient.
Named next steps, generic permission hand-backs, option hand-backs and pending item-by-item disposition can trigger
this recheck; optional work after reported completion does not enlarge scope.
An empty acknowledgement can be retried; a completed reply that needs no new
tool call settles quietly. `scripts/pi-workflow-liveness-runtime-smoke.mjs`
proves the native transport with local repair/check fixtures.

Pi returns `continue: true` with one `display: false` custom entry from
`agent_before_settle`. The native owner commits the entry and makes the next
provider request within the same run; no follow-up user message is sent.
Actual `tool_result` input/result digests supply its causal observation. Repeated
identical checks cannot reset the unchanged-progress fuse; new observations
do not certify acceptance. Interrupted/failed runs and another continuation
owner are left to the native host. Short read-only or stop directions preempt
automatic work. The adapter is shared across Linux, macOS and Windows; macOS
native execution is evidenced, Windows execution still needs a live check.

Codex's native empty-input app-server turn was verified separately, but the
current desktop Stop hook has no supported connection to that exact live owner.
Explicit Goal Stop also stays silent: native first-tool observation supplies developer
context once and acknowledges only the actual new turn. See
`docs/codex-phase-continuation.md` for the boundary and explicit synthetic
probe. Do not claim full hidden desktop continuation from schema support or
use visible Stop feedback as its fallback. The old exact-transcript action
observer remains available to its existing owners; ordinary Stop does not use
it as a reason to launch another visible turn.
This is a synchronous host hook, not a background wakeup service. The existing
Git-private carry-over store owns retained, candidate and released dispositions.
For a task outside Git, Codex liveness binds to the host's exact bounded cwd;
repository routing, proof gates and child repositories retain their separate
identity and authority. Permission-question classification cannot cross a
clause boundary and erase an independent implementation request.

`goal-fuse-progress.mjs` computes the configurable effective product tree for
Codex Goal accounting. It excludes media and paperwork by default, protects
private filenames, and keeps identical staged/committed bytes at one identity.
Git listings and changed file content are streamed, so a large repository does
not overflow an aggregate output buffer. Complete product observations happen
at turn completion; probes and native resume reuse the last completed observation.
The first observation establishes a baseline. Missing observations break the
comparison chain and never prove a stalled turn. Unchanged product files are a
diagnostic signal, not proof that analysis, testing or acquisition is a dead loop.
`goal-fuse-policy.mjs` is the pure rule owner; `codex-goal-product-stall.mjs`
connects that policy to the exact current host transcript and private device ledger.
`safe-files.mjs` is a generated mirror of `scripts/devrules-lib/safe-files.mjs`,
refreshed by `scripts/dsh-build.mjs` and included in each global hook projection.
The product-stall selftest requires byte equality and exercises concurrency,
legacy residue, dead-owner recovery and real-hook contention.


Goal fuse settings live in project `devrules/config.json: goalFuse`: mode
`shadow|enforce|off`, noProgressTurns=3, waitRepeatLimit=2, waitMaxMinutes=90,
probeLimit=8, probeWindowMinutes=30, and progressPaths include/exclude globs.
Only `device-probe`, `publish-gate`, `xcresult` and `network` use the strict
default budget, after a WAIT establishes an external-condition wait. Repetition
is counted separately for the exact tool, working directory and command, using
an opaque hash; different targets or commands never share a retry count.
Category or command repetition alone cannot deny a probe: its successful
observable state must be known. Changed results refresh repetition; missing
results are unknown. Only completed result observations count; a pre-tool
attempt cannot claim that the condition stayed unchanged. `git-read`
and `devrules-cli` have no default budget. Optional `probeLimits` overrides
individual categories, e.g. `{"device-probe":8,"git-read":40}`; null disables
a category. The legacy `probeLimit` still supplies unspecified external-class
limits. Every budget also requires no product progress in its rolling window.
The default excludes documentation, governance, tests, build output and media;
explicit includes can select shipped media. A growing passed-test set is reserved
but disabled in v1. The device switch `~/.config/devrules/goal-fuse.json` with
`{"goalFuse":{"mode":"off"}}` or `DEVRULES_GOAL_FUSE_MODE=off` overrides projects.
No global setting can enable enforcement. Private state/events are metadata-only
under the device's `~/.local/share/devrules/goal-fuse-v1/` with hashed identities;
no prompt, response, command, real path or evidence content is persisted.
Parking duration is evaluated when a hook event occurs, never by a new scheduler.
Probe-result credit accepts only structured observable state from a successful
PostToolUse response; timestamp/log/file churn is not such evidence.
