---
description: Governance, existing-content reconciliation, admission, and maintenance rules for devrules rules, workflows, and templates.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
maturity: validated
evidence_basis: hooks/workflow-session-core.mjs
review_after: 2026-12-19
escape_condition: Applies only to the documented owner boundary; unrelated work continues.
escape_scope: rule-applicability
---

# Workflow Management

This document governs how workflows enter, compose, and evolve inside devrules.
It is not a workflow index or a second routing table. Shared routing facts are
authored only in `routing/root.json` and its domain manifests, then compiled
into `hooks/hooks.json` for compatibility and audit. Project-local additions
belong in `hooks/hooks.local.json`.

In this workspace, references to "workflow", "rules", "工作流", or "规则"
mean the devrules workflow/rule system by default. Do not create an unrelated
project workflow system when the right owner is under `devrules/`.

## Durable Runtime State

Written workflow guidance is not host enforcement. `devrules workflow
evaluate` therefore reports `enforced`, `instrumented`, `degraded`, or
`unprotected` from the
actual host capability profile. Only a host with a proven turn/stop completion
gate may report `enforced`; context injection and receipt verification alone
remain `instrumented`. A zero-route result is always `unprotected`; host
capabilities cannot enforce obligations that were never selected.

For a long-running, compaction-prone, or handed-off task, persist the selected
plan before execution:

```bash
devrules workflow session init --repo <repo> --session-ref <stable-ref> --plan <plan.json> --apply --json
```

Record obligation observations, bind any scoped authorization receipts, and
track attempt states through the session commands. `status` and `context`
reload the same device-local state after process or context loss. An unchanged
retry from `awaiting-user-presence`, `awaiting-external-change`,
`queued-resource`, `blocked`, or `succeeded` is refused until a different
privacy-safe evidence reference is supplied. The closed persisted attempt
vocabulary is owned by `hooks/workflow-session-core.mjs` (`ATTEMPT_STATES`).
`awaiting-authority` is a reason for `blocked`, not an additional session state;
`active` describes phase work, not a persisted attempt. A terminal attempt
stops unchanged retries; it does not mean the parent objective is completed.

Before completion, run `workflow session gate`. Missing, stale, or differently
routed evidence blocks completion. On a host without a real completion event,
a passing result is `pass-instrumented`, never `enforced`; it proves the
receipt set but does not pretend the host can intercept an Agent's final
message. `workflow session complete` closes only a session with a current
passing gate.

Codex's automatic `Stop` interception is narrower than the explicit full
session gate. It may interrupt completion only for completion-stage obligations
whose route is explicitly completion-enforced or guards a gated external or
release boundary, and whose accepted proof includes a machine-observable Skill,
command, test, or host-event receipt. Reads, activation-time considerations,
advisory routes, artifacts without executable evidence, and Agent-authored
observation receipts remain visible workflow debt but do not create Hook
feedback. Bind automatic checks to the exact Codex session and persist the
missing-set digest; an unchanged gap may request at most one continuation. A
Codex `Stop` event without a valid exact session identity must fail open for
completion interception rather than scan repository-wide active sessions.
Likewise, injected continuity context may include only the current exact
session. Other-task, stale, completed, or maintenance-queue state remains
available to its explicit inspection owner but cannot interrupt this task.

For an unfinished authorized outcome, continue safe work in the current turn.
Do not turn every script, test, report, or phase into a final answer and a new
continuation cycle. A host `Stop` hook is a backstop for an attempted early
ending, not a stage scheduler. It must not require a visible progress receipt
after each small increment or expose plan IDs, ticket IDs, evidence references,
or other protocol fields in user-facing prose. Claude Code, Cursor, Pi, and
ordinary Codex tasks use the quiet advisory backstop, which needs no text
receipts: it only nudges once in plain language when the final answer itself
says the requested result is unfinished. An HTML comment is not a hidden channel
(Claude and Codex desktop apps render it). A strict Codex goal records its
receipts through the private `devrules workflow receipt` command, never in the
reply; give the user a plain-language result and exact remaining boundary.
An arbitrary count of productive continuations is not completion or a blocker;
pause an unchanged loop on the existing no-progress fuse. Never create a
heartbeat, scheduled task, or sibling thread merely because the Agent ended a
turn early. A scheduler needs its own direct user request for recurring work.
For ordinary executable requests, route intent only as a hint. Do not turn a
classifier match into a claim that the requested outcome is complete or into
mandatory progress tags. The Codex Stop backstop may interrupt an answer that
explicitly admits the requested work is unfinished; otherwise it releases the
ordinary task without asserting verified acceptance. A fresh unrelated user
request replaces the old task contract. Read-only discussion remains outside
this continuation backstop. This narrow check cannot prove completeness from
prose; the agent must compare the actual deliverable and verification with the
original request before ending its turn.

## Governance Routing

Classify ownership, applicability, authority, and effects separately. Every
Markdown rule, workflow, and profile uses these v3 frontmatter fields:

| Field | Values | Question answered |
| --- | --- | --- |
| `ownership` | `shared`, `seed`, `local` | Where is the canonical document maintained? |
| `governs` | `agent`, `product`, `device`, `release`, `external_service` | Whose behavior or decision is guided? |
| `activation` | `always`, `conditional`, `explicit` | What evidence activates it? |
| `enforcement` | `hard`, `gate`, `advisory`, `example` | What consequence may it impose? |
| `decision_owner` | `devrules`, `project`, `user` | Who makes the underlying choice? |
| `side_effects` | `none`, `local`, `external` | What state can execution change? |

`decision_owner` attributes the underlying choice for routing, review, and
receipts. It never creates a human approval gate, a manual acceptance step, or
a protected assurance profile by itself: those come only from protected facts,
an `explicit_protected` route, or a decision point the governing workflow names
(for example PRD approval). Absent such a point, Agent-owned functions carry
the work under `rules/goal-first-autonomous-continuation.md`.

Routing nodes add one orthogonal `invocation_policy` field. It controls how
readily an already-matched capability is surfaced; it does not change the
document's authority, enforcement, activation evidence, or side effects:

| Lane | Runtime behavior |
| --- | --- |
| `core_invariant` | Always surface inside its matching scope; non-skippable and side-effect-free. |
| `default_standard` | Must be considered for each matching task. It may be skipped with `not_applicable` or `superseded_by_project_authority` recorded as the reason. An equivalent method may fulfill the same obligation when its evidence is recorded; this is fulfillment, not a waiver of hard requirements or gates. |
| `evidence_triggered` | Surface when prompt, path, command, event, or resolved task facts prove applicability. This is the catalog default. |
| `suggested_asset` | Offer a template, example, profile, or style pack as reusable material; no skip receipt is required. |
| `explicit_protected` | Discover the lane automatically, but do not execute its protected mutation without explicit authority. |

“Must consider” is not “must obey.” Project-native code, requirements, design
authority, platform evidence, and narrower applicable rules may prove a
default standard inapplicable or superseded. Keep a required disposition in the
existing task context or workflow session; do not create a separate skip report
or ask for approval of an ordinary method choice. Advisory guidance needs no
waiver receipt. Equivalent proof must still establish the required outcome.

`enforcement` controls the protected action, not whether diagnosis may
continue:

- `hard` requirements cannot be waived by a lower-priority workflow, but a
  failing condition still enters the blocker-resolution contract.
- `gate` pauses the named transition or mutation until its evidence passes. It
  does not terminate safe diagnosis, task-owned remediation, or unaffected
  in-scope work.
- `advisory` and `example` guidance may shape a decision but cannot manufacture
  a blocking verdict.

All blocker states follow `rules/first-principles-development.md`. A workflow
may return `blocked`, but the coordinator must classify it, resolve safe
in-scope causes, rerun the original gate, and continue. Terminal blocking is
valid only when the exact protected action, cause, evidence, remaining owner,
and unblocking condition are explicit.

Ownership controls the canonical write target; it never implies applicability:

| Ownership | Canonical write target | Installed-project behavior | Propagation rule |
| --- | --- | --- | --- |
| `shared` | Canonical devrules template. | The released template retains authority and may update the installed copy through baseline-verified sync. | Propagate only through an explicit template release/sync phase. |
| `seed` | Shared reusable starter and its released evolution. | The installed copy is project-owned, but every later template change is three-way merged with project customization using the previous released seed as the baseline. | Propagate compatible template evolution, preserve project customization, and require semantic resolution only when both sides change the same region. Never checkpoint the merged result as shared-template residue. |
| `local` | The affected repository's local `devrules/` instance. | It is project-specific from creation and belongs only in that product repository's own commit. | Do not sync back automatically; promote a generalized pattern only on request. |

Do not confuse ownership with hook or routing applicability. In particular,
`scope: universal` says where a hook may apply; it does not turn a `seed` or
`local` artifact into shared-template-owned content. Synchronization,
checkpointing, and conflict decisions use `ownership` plus recorded
`sourceOwnership`, never `scope`.

Infer ownership from the existing document and requested target when clear.
Ask only when ambiguity would change the canonical write target.

Every new devrules artifact must take the ownership route before its write:

1. `shared`: one portable template-owned contract must remain identical across
   projects; project tuning is not an intended extension point.
2. `seed`: the template supplies a reusable baseline and future evolution, while
   each installed project is expected to customize it.
3. `local`: the artifact contains only one project's facts, commands, decisions,
   identifiers, or behavior and never inherits template changes.

The Agent derives this route from the requested semantics and existing owner,
records it in frontmatter, and proceeds without asking when the result is
unambiguous. Path automation supplies a checked default (`templates/**` content
defaults to `seed`, explicit local path conventions to `local`, other portable
rules/workflows to `shared`), while the metadata audit rejects missing/invalid
ownership and rejects `local` documents placed in the shared-template source.

`activation: always` is reserved for side-effect-free Agent conduct such as
safety, protecting user work, and honest evidence. Product, device, release,
and external-service policies are conditional or explicit, and devrules is not
their decision owner. An always-on rule cannot perform local or external side
effects.

Project-owned workflows may name local commands, roots, services, or release
paths. Shared workflows stay portable: no single project's URLs, credentials,
private data, product strategy, device policy, or provider choice may leak
into the template.

Route `read` and `workflows` entries use structured
`target`/`activation`/`condition`/`primary` objects. A node has exactly one
unconditional primary target. Conditional entries load only when their
machine-readable condition is proven. Explicit entries require a recorded
project or user opt-in.

The runtime retains the complete applicable companion set rather than reducing
one node to one filename. Its receipt separates `requiredConsiderations`,
`requiredReads`, `conditionalRoutes`, `suggestedAssets`, `authorityGates`,
`skipPolicy`, and `protectedAction`. Initial prompt routing is followed by a
second pass whenever planned paths, effects, lifecycle events, or task facts
become known; conditional entries must never depend on facts that no caller can
supply.

GitHub Actions is not an allowed devrules or project execution lane. DevRules
does not create, modify, or run hosted workflows, and
`automation.githubActionsPolicy` is permanently normalized to `deny` even when
an older project config says `project-owned`, `allow`, or `inherit`. Existing
workflow files are audit errors and must be removed from the project; GitHub
remains available for source history, backup, synchronization, review metadata,
and development records only. Local verification remains the portable default
for every project and for shared devrules itself.
The deterministic pre-tool and completion behavior is owned by
`rules/hosted-automation-policy.md`; semantic routing is explanatory and never
the enforcement owner for this invariant.

## Existing-Content Reconciliation Gate

A request to “add” a rule, workflow, template, checklist, or system capability
describes the desired outcome. It does not decide the destination file or
authorize a parallel owner. The implementing Agent owns the placement judgment
unless an ownership or product decision genuinely requires the user.

Before creating any new rule, workflow, template, route node, or near-equivalent
sibling section:

1. Resolve the mutable source and preserve the current dirty worktree.
2. Route a representative task prompt to identify the current canonical owner.
3. Search relevant rules, workflows, templates, routes, generated artifacts,
   and in-progress related changes by meaning, responsibility, trigger,
   artifact, and verification—not only by the proposed filename or acronym.
4. Compare the nearest candidates across trigger, decisions, state/lifecycle,
   inputs, outputs/artifacts, authority, failure behavior, verification, and
   callers/consumers.
5. Classify current coverage as `complete`, `partial`, `missing`,
   `duplicated`, `mis-scoped`, or `obsolete`.
6. Choose exactly one structural outcome:

   | Outcome | Use when |
   | --- | --- |
   | `no-change` | An existing owner already satisfies the requested outcome. |
   | `strengthen` | The same owner, trigger, lifecycle, artifacts, and verification need a bounded extension. |
   | `merge` | Several locations partially or repeatedly own one responsibility; consolidate into one canonical body. |
   | `split/extract` | An existing owner is overloaded and the extracted responsibility passes the independent admission test below. |
   | `replace/retire` | Existing guidance is obsolete or mis-scoped; migrate consumers and remove the displaced authority. |
   | `add` | The capability is genuinely missing and a new artifact passes every applicable admission check. |

Prefer the outcome that best satisfies the requested behavior with the least
duplicate authority and routing complexity. Do not create a new file merely
because the user used the word “新增”, because a candidate title is convenient,
or because the current owner is long. Conversely, do not force a distinct,
reusable lifecycle into an unrelated owner merely to reduce file count.

When related uncommitted work already exists, inspect and extend its current
model instead of building a competing version. When strengthening, merging,
replacing, or extracting, update references and remove displaced wording,
routes, generated indexes, or templates in the same coherent change. A new
artifact must state or make inspectable why the nearest existing owner was
insufficient and which owner retains final authority.

The review does not require a new report file for routine maintenance. Record a
concise placement decision in the working update or final result, and preserve
durable boundary rationale in the canonical document when future maintainers
could reasonably reintroduce the overlap.

## Task Plan And Repository Document Lifecycle

A task plan is runtime coordination state, not durable project truth by
default. Keep ordinary checklists, phase progress, and temporary hypotheses in
the current Agent task, goal, or host plan facility. Do not create a tracked
`docs/` file merely because work is non-trivial or has several phases.

A repository plan or continuation document is justified only when at least one
of these conditions is true:

- the repository already treats that exact plan as project or product
  authority;
- continuation must cross sessions, devices, tools, or independent owners and
  no host-native or private handoff record can carry the required state;
- a high-risk change requires a durable reviewed decision or evidence record;
- an external contract explicitly requires the document as an output.

Even then, use the existing project tracker or canonical decision/evidence
owner before adding a new file. Record its owner, authority, active phase,
replacement condition, and removal or retention condition. A completed plan is
closed by extracting stable outcomes into the owning rule, workflow, template,
ADR, catalog, or evidence receipt, then deleting the superseded execution
narrative. Do not create a repository `docs/archive/` as a default substitute
for lifecycle management; Git already retains source history.

The existence of `docs/` does not make it part of the always-read context.
Routing may load a specific document only when a matched contract names it.
Nevertheless, stale plans still create search, indexing, audit, and authority
noise, so exclusion from default reads is not a reason to retain them.

## Workflow Admission And Integration Test

Extending an existing owner is the default. Apply that default only after the
reconciliation gate. A new feature, provider branch, or extra checklist belongs
in an existing workflow/rule/template when it shares that owner's trigger,
decisions, state, and verification. File count is not a measure of modularity.

Create a new workflow only when all applicable checks pass:

1. **Distinct trigger:** a stable task signal narrower than “the parent is
   active.”
2. **Independent contract:** its own inputs, state transitions, output shape,
   failure states, and done criteria.
3. **Real reuse:** a supporting workflow serves at least three existing
   coordinators or a demonstrably recurring independent task.
4. **Parent focus:** extraction removes a cohesive responsibility instead of
   copying authorization, identity, lifecycle, or verification.
5. **Acyclic dispatch:** prerequisite, coordinator, and leaf direction is
   declared; a leaf returns evidence and never invokes a caller or prerequisite.
6. **Operational interface:** executable commands, structured records,
   artifacts, or an equally testable evidence interface.
7. **Integration proof:** routing and ownership changes replace obsolete
   wording and cover dispatch direction, overlap, and no-cycle behavior.

If a proposal fails one check, integrate it into the nearest owner as a
section, decision table, provider adapter, or operation branch. Promote it
later only after the repeated boundary is visible.

For every admitted workflow:

- name the owner retaining authorization, identity, lifecycle, provider
  semantics, and final verification;
- keep one canonical rule body and references elsewhere;
- update the owning domain and compile the compatibility registry;
- keep leaf signals inside the domain's coarse envelope unless the semantic
  boundary genuinely expands;
- declare the target domain on each permitted cross-domain dependency;
- remove replaced instructions in the same change;
- add DAG/ownership regression coverage for coordinated workflows;
- check the final graph for reverse calls and orphan routes.

## Receipt-Driven Automatic Continuation

Coordinated workflows continue through explicit actions and receipts, not by
letting one coordinator absorb every specialist's work. A completed stage may
automatically select its already-authorized safe successor only when the
successor's entry gate is current and ownership remains unique.

Use these execution modes:

| Mode | Meaning | Automatic behavior |
| --- | --- | --- |
| `machine-command` | A real argv-safe command performs the stated bounded action. | `canAutoRun: true` only for safe local/provider-read boundaries with an actual command. |
| `specialist-handoff` | Another workflow must perform substantive inspection, implementation, audit, or evidence work. | `canAutoContinue: true` may dispatch that owner without another prompt when it remains inside the user's authorized scope; it never exposes a fake completion command. |
| `authority-handoff` | The next action needs authority or evidence not already valid for its exact scope, target, and effects. Human, device, credential, provider-write, financial/legal, destructive, submission, and public-release boundaries require this check. | Pause only the protected action and name the missing approval/evidence. Reuse valid scoped authority; retain any explicit action-time approval requirement. |

These receipt modes do not define a Codex task boundary. Use explicit names for
different transfers: **lifecycle phase handoff** for an authorized fresh-task boundary in
`product-development-lifecycle.md`, **same-phase recovery handoff** for context
recovery through `error-continue.md`, **specialist receipt handoff** and
**authority handoff** for the modes above, and **device/repository handoff** for
`multi-device-registry-handoff.md`. Do not let a generic `handoff` signal route
or govern all five meanings.

Every continuation action names one owning workflow, the expected receipt and
freshness binding, and the original gate command to rerun. A command that only
validates or renders a pre-populated plan belongs in `rerunGate`; it must not be
presented as if it performed the specialist audit, implementation, device
session, or policy decision. The parent resumes only after the expected receipt
exists, passes, and remains bound to the same inputs.

Invalidate the smallest affected closure:

- changed source, binary, entitlement, dependency, or persisted behavior
  reopens affected implementation/audit checks and exact-Build verification;
- changed version/Build or distribution identity reopens TestFlight/device and
  candidate-bound asset checks without discarding unchanged source evidence;
- changed listing, creative, locale, privacy, commerce, policy, or provider fact
  reopens only its dependent specialist and aggregate gates; and
- changed or hand-edited evidence/receipt invalidates its owner receipt and all
  aggregates that consumed its fingerprint.

After the owner returns a current receipt, rerun the parent gate and continue.
Do not recurse into the parent from a leaf, create a second total coordinator,
or ask again for a safe continuation already authorized by the active goal.

## Local By Default, Explicit Diffusion

New nodes use `impactScope: local` by default. Local means the node changes
only selection inside its owning domain; it cannot depend on another domain or
silently alter unrelated task routes.

A genuinely broad concern may use `cross-domain` or `global`. This is the
exception path, not an error and not a loophole. It requires:

1. a concrete `impactRationale` naming the shared invariant or protected
   boundary;
2. an explicit decision owner and enforcement level;
3. directed `{id, domain}` dependencies for every external prerequisite;
4. bounded outputs and side effects, with no reverse call into an active
   coordinator;
5. corpus evidence for intended reach and negative evidence for unrelated
   routes; and
6. catalog compile, DAG, architecture, and cross-surface parity verification.

Use `cross-domain` when a reusable prerequisite or gate is consumed by a known
set of domains. Reserve `global` for a true system invariant that must affect
every task family. Broad reach never implies eager loading: the runtime still
starts at the smallest matched domain and follows only declared dependency
edges.

If several domains need the same behavior but not the same state or lifecycle,
prefer separate local nodes over one broad coordinator. If they share a real
invariant, extract a narrow prerequisite and let each coordinator retain final
verification.

## Workflow Selection

Use the direct path in `workflows/code-change.md` for clear local work: read the
owner, make the authorized change, verify the outcome, review the diff, and stop.
This section adds no mandatory plan, classification table, or receipt to that path.

When actual uncertainty or consequences require more structure, read the selected
workflow as a proposed method and check that its prerequisites serve the current
outcome. Load each applicable dependency once. Adding or restructuring governance
still uses the existing-content reconciliation gate; local work does not become
governance maintenance merely because a workflow was consulted.

At an obstacle, distinguish a defective deliverable, missing necessary evidence,
and internal bookkeeping. Apply the constraint-admission owner in
`rules/goal-first-autonomous-continuation.md` before repairing the bookkeeping.
Name its causal effect on this outcome before allowing it to block. Keep tool
maintenance outside the business critical path unless the defect makes the
current action unsafe or its proof unreliable. Do not add a diagnostic report
for this reasoning or waive an admitted safety, platform, or user requirement.

Keep the accepted done criteria stable. Reopen only criteria whose inputs changed
or whose evidence was contradicted; a new session or report timestamp alone is
not invalidation. Optional improvements stay outside the current task's completion
conditions. A passing outcome ends the task without an extra workflow ceremony.

After editing:

1. Run the closest sufficient repository-native check. Run `code-health.mjs
   audit` only when the repository declares it as an applicable gate or current
   evidence shows touched-file health pressure.
2. Update README anchors when structure or interfaces changed.
3. Update memory only for durable decisions, repeated lessons, or reusable
   project feedback.
4. Propagate shared-template changes only through an explicit release/sync
   phase.
5. Report verification and remaining risks.

## Workflow Document Contract

Each workflow includes:

- complete v3 governance frontmatter;
- purpose, trigger, inputs, prerequisites, and execution steps;
- outputs, verification, memory/documentation updates, and when not to use it;
- For any `blocked` or failed-gate outcome, the protected action, remediation
  owner, retry/re-observation boundary, unaffected in-scope work, and terminal
  unblocking condition.

Keep documents focused. Move stack-specific implementation examples into
templates when they distract from the general procedure.

## Maintaining The Catalog

When a workflow is added, renamed, moved, or removed:

1. update exactly one owning domain declaration;
2. classify `kind`, `impactScope`, dependencies, outputs, and verification;
3. compile and audit the generated compatibility registry;
4. run routing architecture, benchmark, and cross-surface parity checks;
5. update nearby documentation without creating a second leaf index; and
6. record a decision only when the change affects future Agent behavior.

The runtime receipt is the answer to “why was this loaded?” It records matched
and loaded domains, evaluated and loaded node counts, catalog bytes read,
selected routes, dependency closure, exclusions, and unresolved references.
Use it for routing diagnosis before expanding signals or impact scope.

Last updated: 2026-07-28
