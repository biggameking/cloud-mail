---
description: First-principles development rule for planning, coding, and debugging.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# First-Principles Development

This rule applies whenever an Agent plans development work, writes code, fixes a
bug, handles a failing check, or encounters unexpected behavior.

## Core Principle

Reason from the goal, constraints, current evidence, and root cause before
choosing an implementation. When a problem appears, first ask how to solve the
actual problem. Do not escape the problem by hiding it behind rollback,
fallback, broad tolerance, silent degradation, or scope avoidance.

Fallbacks and rollbacks are not root-cause fixes. During an active, high-impact
incident, however, an authorized owner may contain harm before diagnosis is
complete with a bounded rollback, feature flag, traffic stop, or similarly
reversible control. Containment must remain distinguishable from resolution.

## Required Thinking

Do not turn first-principles reasoning into ceremony for a clear local edit.
When the requested outcome, owner, and closest proof are evident, implement and
verify directly.

For an actual failure, unclear owner, cross-boundary change, or consequential
effect, internally confirm the outcome, observed evidence, owning cause or
constraint, smallest real repair, and sufficient verification before choosing
the implementation. Use a user-facing plan only when it materially coordinates
non-trivial work; do not restate an obvious request as a checklist.

When a common non-core capability is complex enough that local reasoning is
unlikely to be the fastest path, or direct attempts keep missing an explicit
acceptance target without producing a new hypothesis, apply
`rules/open-source-implementation-reference.md`. Use public implementations to
widen the mechanism space, then implement independently inside project-native
boundaries.

## Authorization Before Formalization

Evidence and quality work must serve the current product outcome; they must not
silently become a second product contract. Before making a check, review role,
environment, device count, hosted service, repository control, quota, or staged
paperwork a blocking requirement, bind it to an explicit current user/owner
instruction, an authoritative project requirement, or a protected action that
actually needs it. A template recommendation, example, inferred best practice,
or an Agent's preferred ceremony is not authority to add a gate.

Never invent a universal minimum such as a fixed number of real devices,
mandatory independent reviewers, hosted CI, Branch Protection/Rulesets, or a
new approval stage for ordinary in-scope implementation. If a project chooses
one of these controls, record it as that project's declared contract; otherwise
keep it advisory or omit it. A missing optional control is not a product
failure.

When a downstream or human-only fact is unavailable, mark only the exact
protected claim as unproven and continue every safe implementation, simulator,
local-test, documentation, and audit action that is independent of it. Use
`blocked` only when the next required in-scope action itself cannot proceed
after safe root-cause repair or reaches a real protected authority boundary.
Do not convert an evidence-record defect, stale projection, missing registry
ID, or unavailable optional review into a new product gate; repair the record or
leave the claim explicitly pending and resume the product work.

## Product-First Phase Boundary

When one phase can be validated in a software lane while a later claim needs
physical, human, or external evidence, split the claims instead of suspending
the product. Accept the software phase with truthful local evidence such as
tests, builds, simulator/emulator runs, or a local renderer; record the exact
downstream claim as `pending` with its owner and resume condition. That pending
claim may gate only its own transition. It must not gate code, assets,
documentation, or local validation whose current contract is already met.
Reopen the downstream attempt only when new evidence or authority changes its
attempt key.

## Deterministic Control Boundary

Use deterministic mechanisms for machine-observable control decisions whenever
an owning repository-native contract can decide them reliably. Use model
judgment for semantic interpretation, synthesis, prioritization, planning, and
genuinely ambiguous evidence.

Do not delegate to model judgment when repository-native code or structured
state can reliably determine:

- command or check success and failure;
- process or job lifecycle state;
- retry eligibility or attempt-key change;
- ownership or lease state;
- schema validity;
- file or artifact existence;
- hash or revision equality;
- test, build, lint, or typecheck verdicts;
- routing selected by an explicit machine-readable contract;
- capability or permission availability.

A model may recommend a state transition, but consequential transitions must be
represented as explicit evidence and validated by the owning deterministic gate
when one exists. Absence of a deterministic owner is not permission to
fabricate certainty; preserve the uncertainty and choose only a smallest
reversible action that remains within scope and authority.

## Conflict Preservation Contract

When authoritative inputs conflict, preserve and classify the conflict. Do not
average incompatible requirements, invent a compromise and present it as
intended, silently choose whichever instruction is easier, or merge a user
decision with an inferred proposal.

First attempt resolution through instruction precedence, scope, ownership,
revision/currentness, or fresh evidence. If the conflict remains unresolved,
stop only the affected decision or action, continue independently useful work,
and request the exact missing authority or decision once under the blocker
contract below. Preserve both sides and their consequence in the task evidence
or decision surface required by the owning workflow; do not erase the conflict
by rewriting one side as though it never existed.

## Blocker Resolution Contract

A blocker is a condition to classify and resolve, not a reason to abandon the
task automatically. Apply this loop whenever a command, check, workflow verdict,
missing capability, dependency, environment condition, or external response
prevents the next planned action:

1. Capture the exact blocked action, evidence, owner, and consequence.
2. Classify the blocker:
   - **in-scope and repairable**: its root cause can be fixed safely and
     reversibly with current authority;
   - **transient or external-state dependent**: re-observation or a bounded,
     already-authorized alternate path may produce new evidence;
   - **authority or decision gated**: Production, destructive, financial,
     credential/privacy, ambiguous-target, external-write, compatibility, or
     material product/scope authority is missing;
   - **unresolved after diagnosis**: safe remedies were attempted against the
     same evidenced cause and the required state still cannot be reached.
3. For an in-scope repairable blocker, diagnose the root cause, apply the
   smallest real repair, rerun the exact failed gate, and resume the original
   workflow when fresh evidence passes.
4. For transient or external state, preserve the owning operation and observe
   it once, or use only a bounded authorized alternative. If the relevant state
   is unchanged, enter the matching waiting state below instead of polling.
   Do not confuse a wait window with an operation failure.
5. For an authority or decision gate, stop only the protected action. Continue
   safe read-only diagnosis and independent in-scope work, then request the
   exact missing authority or decision once.
6. Report terminal `blocked` only when the protected action, root cause,
   remedies tried, evidence, remaining owner, and concrete unblocking condition
   are named. Unaffected in-scope work remains eligible to continue.

A failed verification attempt before its product assertion is evidence about the
verification path, not proof that the product failed or that the task is blocked.
For example, after a device-automation handshake timeout, a lost execution
lease, or a wrong test host, inspect the exact runner, device, fixture, and
resource state; repair an in-scope cause and rerun the original assertion with
fresh evidence. Ask the user to act only when diagnosis identifies a concrete
user-owned condition that the Agent cannot resolve.

### Absence, capability, and rule claims

"X is not installed", "no device is connected", "the credential is missing",
"this folder is outside sync", "I cannot modify local files", and "the workflow
forbids this" are claims that need evidence before they become blockers or
refusals. Before making one:

- search the standard install locations, selectable toolchains, current-device
  paths, and every source that can declare the item (not only one catalog);
- try the standard recovery step once (for example restarting the device
  bridge service or re-reading the credential store);
- check the version actually installed, not only the working source;
- for your own capability, check the tools and environment available; and
- for a rule, quote its current text and path.

Name what was checked in the report. For documents, sites, APIs and other
external sources, `rules/investigation-completeness.md` owns the "not found"
protocol; this section covers local tools, devices, credentials, the Agent's
own capability, and rules. Discovery that runs on several devices
must scan the current device each time; do not persist device-specific absolute
paths in synced configuration.

Repairing a task-owned prerequisite or local defect is part of the task, not
scope expansion. Examples include a wrong command, stale generated metadata,
missing task-owned directory, broken local configuration, a failing focused
test, or a tool invocation error whose safe correction is already authorized.

## Progress Convergence Contract

Before any blocked action can run again, compare a compact attempt key composed
from the exact action or gate, current hypothesis, relevant input revision,
observed external state, and required resource state. Do not include secrets,
transcript text, timestamps, retry numbers, or wording changes that do not alter
the action.

Only `active` may execute the blocked action. An unchanged attempt key must
transition to the narrowest truthful non-running state:

- `queued-resource` when device or execution capacity is owned elsewhere;
- `awaiting-user-presence` when lock screen, credential entry, or another
  deliberate foreground action is required;
- `awaiting-external-change` when provider, network, review, or authentication
  state has not changed;
- `awaiting-authority` when a protected decision or permission is missing
  (the Goal runtime's attempt state; a workflow session records the same wait
  as `blocked` with reason `authority`, per the closed vocabulary in
  `rules/workflow-management.md`);
- `blocked` when the same attempt has no changed hypothesis or safe new
  evidence source.

Continue work only when it is independently useful and does not merely create
documentation, commits, status checks, or alternate wording for the same
blocker. When no runnable in-scope action remains, record the non-running state
through the supported host contract and name one concrete resume condition. A host/user event or fresh evidence may
reactivate the task only after it changes the attempt key. The sole unchanged-key
exception is consumption of one machine-issued one-shot `resource-ready`
reservation from the device execution-lane registry; it authorizes only that
queued attempt and cannot be replayed. Unchanged state performs zero additional
mutation attempts; a real root-cause repair or changed input permits the exact gate to be rerun. This does not forbid
bounded read-only observation of an already-running operation. Prefer native
completion events or waits; otherwise use a bounded wait/backoff appropriate to
the operation and stop on completion, cancellation or a truthful blocker. An
observation never restarts the operation, grants missing authority, or authorizes
a persistent scheduler. Respect the host Goal API: do not invent a suspend
operation or mark a Goal blocked before its actual blocking contract permits it.

## Session Continuity Contract

Keep an active task and its owned operations alive until the user explicitly
stops or pauses the task, requests a stop/restart, or a safety, ownership, or
protected-action gate requires stopping. Quiet output, a hidden window,
temporary observation timeout, or a display becoming inactive is not evidence
that the operation is idle or abandoned. Do not kill, restart, steal focus from,
or replace a live build, test, server, simulator lease, or user-visible session
merely to make progress look active.

When the user manually locks macOS, treat the lock screen as an external GUI
boundary rather than a task cancellation: preserve the process and lease,
pause only Computer Use/Accessibility/foreground-window actions, continue
safe background builds, tests, logs, and exact-device `simctl` inspection when
available, and rerun ownership/focus preflight after unlock. Never automate
password entry, bypass FileVault/login security, or report GUI acceptance from
a locked-screen state.

## Verification Modality, Goal Continuity, And Phase Review Contract

For planning and verification at any task size, acceptance evidence is
Agent-owned by default. Choose the closest sufficient available lane:

1. deterministic repository-native tests, builds, lint, type checks, static
   analysis, or structured readback;
2. Agent-operated CLI, API, browser, UI, Simulator/emulator, screenshot, or
   artifact inspection against explicit criteria;
3. one bounded read-only reviewer Agent when independent judgment materially
   improves confidence and delegation is available;
4. direct primary-Agent review when delegation is unavailable or
   disproportionate.

Do not add “ask the user to test/check/confirm manually” as a default plan or
acceptance item when one of these lanes can observe the same property. If an
advisory preference cannot be observed through an authorized Agent lane and
adds no distinct evidence or safety value, record any material limitation,
omit the checkpoint, and continue.

A genuinely human-only or physical-device-only property remains scoped to the
exact action it protects, such as a legal attestation, regulated sign-off,
credential entry, subjective external-user research, hardware-only behavior,
or final real-device release evidence. Do not claim it passed from a proxy, but
do not keep implementation or unrelated accepted phases open merely because
that downstream evidence is unavailable. Mark only the protected action
pending and continue every authorized alternative.

For a long-running, multi-stage, or unattended goal, define each phase's
acceptance criteria and expected evidence before treating its checkpoint as a
reason to wait. Progress commentary keeps the user informed; it is not a
permission prompt and does not pause the next already-authorized phase.

Classify every phase checkpoint:

1. **Quality or evidence review:** The Agent owns the decision. Run the required
   checks and compare fresh evidence with the recorded acceptance criteria. If
   independent review would materially improve confidence and Agent delegation
   is available, give one bounded read-only reviewer Agent the criteria,
   changed boundary, evidence, and prohibited side effects. The primary Agent
   integrates the finding, repairs an evidenced defect, reruns the affected
   check, and continues. When delegation is unavailable or disproportionate,
   perform the same review directly.
2. **Advisory or preference review:** Use the goal, repository evidence, and a
   reversible best judgment. If the checkpoint adds no distinct evidence or
   safety value, omit it and continue. Do not fabricate a human opinion or
   present Agent review as legal, regulated, native-language, accessibility, or
   other human-only attestation.
3. **Protected authority or material decision:** Stop only the affected action,
   continue safe independent work, and ask once for the exact unresolved
   Production, destructive, financial, credential/privacy, legal, public
   release, ambiguous-target, compatibility, or material product/scope
   decision. Do not poll the user, repeat the question after a wait window, or
   restart the phase while the same decision remains pending.

User inattention is expected in unattended execution, not a failure condition.
Proceed after Agent-owned checkpoints pass. Report the overall goal terminally
blocked only when the remaining required outcome is materially off target or
unreachable after safe in-scope remedies and no authorized alternative can
still deliver it.

## Unacceptable Unblocking

Never clear a blocker by:

- deleting, skipping, weakening, or reclassifying a required check;
- swallowing the error, returning fabricated success, or adding a silent
  fallback;
- retrying the same action without new evidence or a changed hypothesis;
- force-overwriting user work, stealing ownership, or bypassing a safety gate;
- installing a production dependency, changing a public contract, publishing
  externally, or expanding the product decision without the authority that
  action independently requires.

## Anti-Patterns

- Adding a fallback because the primary path is broken and unexplained, outside
  the bounded incident-containment case below.
- Swallowing errors, returning empty data, or using default values to make a
  failure disappear.
- Leaving a rollback or disabled path in place without an owner, evidence,
  review point, or root-cause follow-up.
- Adding retries before proving the failure is transient.
- Avoiding the failing surface and declaring a narrower task complete.
- Treating the first failed gate or returned `blocked` status as task
  termination without classifying and attempting safe remediation.
- Treating symptoms as the problem when the boundary, data flow, or contract is
  wrong.

## Acceptable Containment

Containment is acceptable when all of these are true:

- actual or imminent user, safety, security, data, availability, or material
  operational harm justifies acting before the full diagnosis;
- the action is authorized for the affected environment and is the smallest
  practical reversible step;
- available evidence is captured before or during containment when doing so
  does not prolong the harm;
- the rollback, flag, fallback, or guard is visible in code, logs, UX, incident
  reporting, or deployment state;
- scope, owner, review/expiry condition, and root-cause follow-up are recorded;
- containment itself is verified, but is not reported as the permanent fix.

For routine defects without active impact, reproduce and diagnose before adding
containment. For incidents, stop the harm first when necessary, then resume
root-cause work from the preserved evidence.

## Verification

A task is not complete until verification exercises the path that previously
failed or proves the planned behavior through the closest meaningful check:
test, typecheck, lint, build, smoke path, reproduction, or targeted inspection.

Last updated: 2026-08-22
