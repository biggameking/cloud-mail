---
description: Silently turn proven repetitive human or Agent-operated work into a lightweight tool-neutral recipe, with a full resumable run manifest only when the task needs one.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: external
---

# Repeatable Task Automation

Use this workflow when the primary outcome is to perform one semantically
stable action repeatedly, preserve item-level progress, and reuse the action
without rediscovering the procedure on every run.

This is an Agent-readable coordination workflow, not a standalone automation
product, raw mouse-macro recorder, tool bus, browser wrapper, or background
runtime. A demonstration is capture input. The default durable output is a
versioned operation recipe following
`../rules/repeatable-operation-contract.md`; a full run manifest is conditional.

## Operating Modes

Choose the lightest mode that preserves the requested outcome:

| Mode | Use | Durable state |
| --- | --- | --- |
| `recipe-only` | Capture or solidify one reusable procedure for future Agent use. | A project-local copy of `templates/devrules/repeatable-operation.template.md`. |
| `direct-run` | Execute the reviewed recipe once or across a small bounded input set. | The recipe plus a concise task receipt or existing domain evidence. |
| `resumable-batch` | Preserve item-level progress across interruption, duplicate-effect risk, or reconciliation. | One `repeatable-task-run.template.json` manifest referencing the recipe version and fingerprint. |

Do not initialize a batch state machine, database, daemon, external API, or
generic runner for `recipe-only` or `direct-run`. The same semantic recipe may
bind to different capabilities in different repositories or Agent hosts.

## Silent Activation

Select this workflow without asking the user to name or opt into it when
repetition is proven. Do not announce the internal routing decision merely
because the workflow matched. Continue to provide normal task progress and
surface real authority, failure, and verification boundaries.

Silent activation never means:

- hiding work or suppressing progress;
- inferring external, destructive, Production, financial, credential, or
  privacy authority from repetition;
- skipping the first pilot for a new action contract;
- reusing review or authority evidence after a material contract or side-effect
  change;
- treating an opaque screen recording or coordinate sequence as the durable
  automation contract;
- treating a named external tool or paid API as a prerequisite of the shared
  recipe system.

## Activation Evidence

Activate only when at least one recurrence signal is proven:

1. **Multi-item run:** two or more enumerated items can use the same action
   contract and the same success predicate.
2. **Declared recurrence:** the user says the action is used repeatedly, will
   recur, or should be recorded, automated, or solidified for reuse.
3. **Reviewed contract:** an existing manifest contains the same reviewed
   action ID, version, fingerprint, actor/account scope, side-effect class, and
   artifact contract.
4. **Run continuation:** an interrupted run manifest identifies unfinished
   items for the same action contract.
5. **Declared operation capture:** the user asks to preserve changing input,
   pointer, click, typing, pause, correction, or interruption behavior as one
   reusable Agent procedure.

Before activating, prove semantic stability:

- item differences are parameters, not different procedures;
- success can be checked per item without subjective reinterpretation;
- retries can avoid duplicating side effects;
- item identity and existing work can be reconciled.

If recurrence is only suspected, continue with the ordinary task workflow.
Do not create manifests or ask a workflow-selection question merely to discover
whether this workflow might apply.

## Coordinator Boundary

This workflow owns:

- recurrence classification;
- the action contract and its version;
- pilot, review, and retained-authority state;
- the operation recipe and capability-neutral interaction profile;
- one canonical run manifest only in `resumable-batch`;
- item lifecycle, checkpoints, resume, and reconciliation when durable run
  state is required;
- promotion of a stable repeated action into a project-owned reusable contract.

It does not own:

- task authorization, account identity, provider semantics, or credentials;
- domain-specific quality, safety, release, or acceptance rules;
- browser page ownership or browser-bridge repair;
- destructive cleanup, Production mutation, spending, or legal acceptance.

A more specific workflow that already owns an equivalent batch lifecycle
remains the coordinator. For example, production migration, release, provider,
credential, or other domain workflows retain their authorization, identity,
rollout, and final-verification contracts. Do not start a parallel coordinator.

When this workflow is the coordinator, supporting direction is acyclic:

`repeatable-task-automation -> domain prerequisite or browser ownership ->
failure/recovery leaf -> repeatable-task-automation`

Supporting workflows return evidence and never invoke this coordinator.

## Inputs And Prerequisites

Resolve before the first repeated side effect:

- the requested outcome and authority boundary;
- stable inputs and the values that vary between invocations;
- the current host and repository capabilities plus any optional setup
  references;
- the selected interaction profile and whether replay needs a retained seed;
- the stable item source, item ID, ordering, filters, and target count when
  multiple items exist;
- the output/state root and canonical manifest path only for
  `resumable-batch`;
- existing artifacts or prior manifests that may prevent duplicate work;
- the action demonstration or previously reviewed contract;
- item-level and run-level acceptance predicates;
- the execution lane, identity/session/profile, target service, and environment;
- retry, concurrency, time, cost, and storage budgets where material.
- one registered task-artifact root and cleanup finalizer when repeated items
  share material local build, copy, download, generation, or staging output.
- a named evidence trigger before any deep artifact inventory. Routine per-item
  execution uses only preflight, exact registration, heartbeat, and reuse; one
  threshold never authorizes cleanup or termination.

For `recipe-only` and `direct-run`, copy
`templates/devrules/repeatable-operation.template.md` into the consuming
repository's nearest project-owned workflow or template owner.

When the starting evidence is an approved recorder analysis, optionally compile
only its selected, privacy-safe semantic JSON through
`scripts/repeatable-operation-intake.mjs`. Run the default dry-run first and
apply only to a new repository-local Markdown path. Treat the generated file as
an unresolved recipe draft: it cannot enter `direct-run` or `resumable-batch`
until every reported gap is reviewed and the recipe passes the same authority,
capability, pilot, and acceptance gates as a manually authored recipe. Never
feed the compiler a raw recording or use its output as replay authority.

For `resumable-batch`, use the user's requested root when one exists. Otherwise
choose one task-owned, visible location and report it. A recommended manifest
name is:

`<task-root>/<job-id>.repeatable-task.json`

Copy the schema from `templates/devrules/repeatable-task-run.template.json` and
bind it to the operation recipe ID, version, and fingerprint. One batch job has
one canonical manifest. Filesystem contents and remote readback are evidence;
they do not replace that manifest.

## Action Contract

Compile the demonstration through
`../rules/repeatable-operation-contract.md` and
`../templates/devrules/repeatable-operation.template.md`. The recipe separates
stable procedure from dynamic content, media, files, items, and account/profile
references, then records:

- stable action ID, version, and fingerprint;
- required item input schema and idempotency key;
- actor/account/profile, target, and environment preconditions;
- abstract required and optional capabilities with project-local bindings or
  optional `setupRef` values;
- one coherent interaction profile covering tempo, patience, low-risk bursts,
  pointer behavior, typing and correction style, and interruption/resume;
- semantic `observe -> decide -> act -> verify` steps using selectors, labels,
  observable landmarks, commands, or project-local coordinates when necessary;
- success predicate for every step;
- expected artifacts and post-processing;
- validation checks and completion predicate;
- retryable and non-retryable error classes;
- partial-artifact, cancellation, cleanup, and user-recovery behavior;
- explicit allowed and forbidden side effects.

A material change creates a new action version and invalidates prior review and
authority evidence.
Material changes include actor/account scope, target type, side-effect class,
step semantics, artifact format, completion predicate, or an execution-lane
change that can alter quality or effects. Changing only the item list does not
change the action version, but a material scale or cost increase still requires
the applicable authority check.

## Capability Binding

Bind the recipe to the smallest already-available local, repository, or host
capability set that satisfies the contract:

1. inventory the current Agent host and repository capabilities;
2. map abstract recipe capabilities to available semantic browser, pointer,
   keyboard, clipboard, file, application, CLI, or local-script actions;
3. omit optional interaction variation that the selected capability cannot
   express while preserving the semantic action and verification;
4. use a project-local `setupRef` only when a missing required capability needs
   explicit installation or configuration;
5. use a paid or remote API only when the consuming project deliberately
   selects it, never as the shared default;
6. combine capabilities only when one bounded hybrid is simpler than
   rediscovering the procedure.

When a browser lane is selected in Codex or ChatGPT Desktop, apply
`../rules/browser-execution-lane.md` and
`../rules/browser-automation-page-ownership.md` conditionally. These browser
rules govern the selected execution lane; they are not dependencies of a
recipe that uses another capability.

## Conditional Batch State Model

The full state enum belongs to
`../templates/devrules/repeatable-task-run.template.json` and applies only to
`resumable-batch`. A reusable recipe does not acquire a state machine merely
because it is multi-step. Preserve one invariant: `artifactReady` is not
completion; the item reaches `completed` only after its artifact and domain
predicates pass.

## Workflow

### 1. Prove Recurrence And Select The Owner

Record the exact activation evidence in the recipe, or in the manifest when
`resumable-batch` applies. Reject this workflow when the task is merely
multi-step, not repetitive, or when each item needs a different judgment or
procedure. Keep a more specific lifecycle workflow as coordinator when it
already owns the same state.

Classify the durable scope:

- `run-only`: one finite direct or batch run;
- `project-capability`: a repeated action should remain discoverable and
  reusable in this project;
- `shared-candidate`: the same generalized action pattern has independent
  cross-project evidence and may enter devrules evolution review.

### 2. Initialize State Before Work

For `recipe-only`, write or update the project-local recipe and stop when the
request does not include execution.

For `direct-run`, retain the reviewed recipe and use the current task's normal
progress/evidence contract. Do not create a batch manifest merely to prove that
work started.

For `resumable-batch`, create the canonical manifest before the first item
action. Record the target set or its stable snapshot, counts, ordering, recipe
version and fingerprint, current item, timestamps, authority evidence, and
acceptance predicates.

The resumable batch has not started if no durable state exists. Do not report
batch progress from an empty target directory or an in-memory list alone.

Use atomic writes where the environment supports them: write a task-owned
temporary file, validate it, then replace the manifest. Never leave two
competing manifests.

### 3. Inventory And Deduplicate

For a multi-item direct run or resumable batch, enumerate stable item IDs and
import existing work as `discovered`. Validate existing artifacts before
setting `skippedExisting`; directory or filename presence alone is
insufficient.

Reject duplicate item IDs, missing required fields, unstable ordering, and
manifest schema drift before repeated effects begin. Migrate an older manifest
explicitly or block it; do not hide missing fields behind broad fallbacks.

### 4. Capture And Compile One Demonstration

Observe or follow the user's one-item procedure. Capture semantic steps,
preconditions, expected state transitions, artifacts, validation, dynamic input
schema, capability needs, and one coherent interaction profile rather than
only pointer coordinates and delays.

Sample or select the interaction profile once per run. Retain its seed when
replayable diagnosis matters. A step may override the profile when its own
semantics require additional observation or verification. Preserve the
demonstrated output contract regardless of the current capability binding.

If the demonstration arrived through the strict recorder intake, confirm that
the compiler reports `executionEligible=false`, preserve its deterministic
input and recipe fingerprints as provenance, and resolve every listed
`UNRESOLVED` field in the project-owned recipe before selecting an execution
mode.

### 5. Pilot One Representative Item

Run exactly one representative item end to end:

1. verify preconditions and identity;
2. execute the action;
3. wait on observable conditions rather than arbitrary sleeps;
4. finish post-processing;
5. run artifact and domain validation;
6. checkpoint the item and pilot evidence.

Set the action state to `pilotPassed` only after the item reaches validated
completion.

### 6. Review The Pilot And Resolve Authority

For a new or materially changed action contract, review the completed pilot
against the recorded acceptance predicates before scaling. Do not wait for user
acknowledgement merely because the contract is new.

When an independent pass would materially improve confidence and Agent
delegation is available, give one bounded read-only reviewer Agent the contract,
pilot evidence, acceptance predicates, and forbidden side effects. The
coordinator owns integration and remediation. Otherwise perform the same review
directly. Record `delegatedReview` or `agentReviewed`, the evidence, reviewer,
decision time, and bound scope fingerprint, then continue automatically when
the current request and access mode already authorize the repeated effects.

If a documented human checkpoint is advisory rather than a protected authority
boundary, apply its explicit criteria through Agent review or omit the
checkpoint when it adds no distinct evidence. Do not claim a legal, regulated,
native-language, accessibility, or other human-only attestation.

Ask once only when scaling reaches a retained Production, destructive,
financial, credential/privacy, legal, public-release, ambiguous-target,
compatibility, or material product/scope boundary not already authorized by the
current request. Record `authorityRequired`, set `awaitingAuthority`, continue
safe unaffected work, and do not poll or repeat the question.

Existing review or authority evidence may be reused silently only when all
bound fields match:

- action ID, version, and fingerprint;
- actor/account/profile and environment;
- side-effect class and forbidden-effect list;
- artifact and completion contract;
- execution lane when it affects quality or behavior.

Record the decision source and status with evidence and the bound scope
fingerprint. Never rely on conversation memory alone. A prior authority
approval cannot substitute for fresh contract review, and Agent review cannot
create authority across a retained boundary.

### Verification-First Browser Batches

When one repeated browser action spans forms or sites that may present login,
email confirmation, CAPTCHA, passkey, or another native verification boundary,
preflight the bounded shard read-only before entering mutable fields. Surface
the earliest native safeguard without bypassing, outsourcing, or weakening it,
then place unresolved item steps into one item-scoped user-presence queue.
Preserve their checkpoints and continue unaffected eligible items.

After user presence returns, re-observe each affected surface, confirm the
verification or token is still valid, and process short-lived verified states
before they expire. A preflight result does not grant domain quality,
credential, terms, form-filling, or final-action authority. A stale page,
expired challenge, or ambiguous final action returns to reconciliation; it is
never replay authority.

### 7. Execute The Bounded Loop

For each queued item:

1. revalidate item identity and task authority;
2. check the idempotency key and existing artifacts;
3. set `running`, current item, and checkpoint time;
4. execute only the current action step;
5. record the resulting artifact or readback;
6. transition through `artifactReady` and `validating`;
7. set `completed` only after every predicate passes;
8. atomically checkpoint the manifest before the next item in
   `resumable-batch`, or retain the normal task evidence in `direct-run`.

Choose concurrency from real isolation evidence. Browser downloads, one signed-
in account, shared application state, rate limits, or one output namespace
normally require serialization. Parallelism must not make item ownership or
reconciliation ambiguous.

### 8. Recover Without Hiding Failure

Classify failures before retrying:

- transient and retryable;
- validation failure;
- authentication or permission failure;
- target/schema drift;
- missing protected authority or material product decision;
- non-retryable or unsafe.

Use the task-specific attempt budget. No infinite or hidden retries. Preserve
partial artifacts, exact failed step, evidence, and next action. On resume,
read and validate the recipe first, then the manifest when one exists;
re-observe the current surface, reconcile any artifact created after the last
checkpoint, and avoid replaying the side effect.

An unavailable capability or lane-specific user-presence transition affects
only its current step. Preserve the checkpoint, continue unaffected work, and
resume after fresh observable state. Do not add a universal
`PAUSED_NEEDS_USER` branch to every operation recipe.

Use `error-continue.md` when a cross-session handoff needs extra narrative
context. When a batch manifest exists, keep item truth there rather than in
handoff prose.

### 9. Reconcile And Accept

For `direct-run`, prove the recipe completion predicate, expected artifacts,
and applicable readback.

For `resumable-batch`, additionally prove:

- planned count equals the unique item set;
- every item is `completed` or validated `skippedExisting`;
- no item remains queued, running, artifact-ready, retryable-failed,
  waiting-authority, blocked, or quarantined;
- required artifacts exist and pass validation;
- manifest, filesystem, and applicable external readback agree;
- no task-owned partial download, temporary output, or orphan artifact remains;
- every registered task artifact was removed or explicitly released with a
  bounded diagnostic-retention reason and cleanup condition;
- dependency or migration snapshots kept after completion have deterministic
  recovery inputs, an owner, a bounded retention deadline, and an explicit
  acceptance event that ends retention;
- summary counts reconcile with item records.

If a required invariant fails, do not report the affected run or item as
completed. Preserve its last verified state and exact next action.

### 10. Solidify Only The Proven Boundary

For `run-only`, keep the reviewed operation recipe in the project-owned task
root or nearest existing workflow owner. Retain a run manifest only when the
selected mode needed it.

For `project-capability`, preserve the generalized project-owned procedure in
the nearest project documentation, workflow, or automation owner. Add a
project-local hook only when a stable prompt signal exists. Follow
`devrules-script-automation.md` when a script under `devrules/scripts/` is
actually justified; do not create a generic runner for one unproven action.

For `shared-candidate`, write an evolution suggestion first. Shared promotion
still requires explicit template maintenance and independent reuse evidence.

## Progress Contract

Silent routing is compatible with visible execution. Progress reports should
name, when applicable:

- planned, completed, existing, failed, blocked, and remaining counts;
- current item and last durable checkpoint;
- whether the run is reviewing a pilot, awaiting protected authority, paused,
  or reconciling;
- any exact authority or material decision that blocks safe continuation.

For `resumable-batch`, do not claim that work has started before the manifest
exists. In every mode, do not claim completion before the selected recipe and
domain predicates pass.

## Verification

- Activation evidence proves real repetition.
- One project-local recipe validates against the operation template.
- The recipe contains no mandatory external runtime, vendor tool, paid API, or
  consuming-repository name.
- Required capabilities bind in the current host; unsupported optional
  variation degrades without changing the semantic result.
- A full manifest exists only when the selected mode needs durable batch state.
- A new action version has one successful pilot and recorded Agent review.
- Reused review or authority evidence matches the exact bound scope
  fingerprint.
- Routine review never waits for user attention; `awaitingAuthority` names a
  retained hard boundary and one unblocking condition.
- Every item transition has artifact or readback evidence.
- Retry and resume preserve idempotency and do not duplicate effects.
- Final item counts, artifacts, and external state reconcile.
- Supporting workflows do not call back into this coordinator.

## When Not To Use

- A one-off action with no declared or evidenced recurrence.
- A multi-step task whose steps are different rather than repeated.
- A batch where each item requires independent creative or domain judgment.
- Monitoring or waiting without a repeated item action.
- A specialized workflow already owns equivalent batch, migration, rollout, or
  provider state.
- Repetition is being used to imply destructive, Production, financial,
  credential, privacy, or broader external authority.

Last updated: 2026-07-31
