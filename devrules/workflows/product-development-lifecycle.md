---
description: Guide cross-phase product-development goals with a stable initiative anchor, evidence-based phase acceptance, risk-based task boundaries, and compact authorized handoff.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
maturity: validated
evidence_basis: retrospective:long-horizon-cross-phase-delivery-2026-08-02
review_after: 2026-11-02
escape_condition: bounded work or evidence-backed in-session progression does not require successor-task creation
escape_scope: rule-applicability
---

# Product Development Lifecycle

Use this workflow for a product-development goal that is broad enough to span
multiple context windows or sessions, or to cover a complete product lifecycle
through launch. It coordinates initiative continuity, phase outcomes, goal
calibration, acceptance evidence, task boundaries, and compact continuation;
specialist workflows retain product, design, architecture, implementation,
platform, provider, security, and release authority.

Do not activate it for a clearly local bug fix, copy adjustment, mechanical
refactor, isolated test, one bounded feature/module, or another task whose
approved product and technical boundary is already clear. A PRD, roadmap,
phase name, acceptance checklist, or request to open a new task does not by
itself make a bounded task a lifecycle initiative.

## Contract Card

- **Trigger:** A product-development goal with material breadth plus expected
  multi-session/context-window work, or an explicit complete-product,
  through-launch outcome. A coherent bounded phase remains in one task.
- **Inputs:** The user-authorized product outcome, direct requirements and
  corrections, repository and product evidence, project-native milestones,
  applicable specialist workflows, current Git state, and known
  external-authority boundaries.
- **Output:** A compact initiative anchor, the active Phase Goal Card,
  acceptance evidence sized to the work, meaningful goal revisions, the phase
  entry Git and devrules runtime identity, and a compact continuation snapshot
  when another authorized macro phase remains.
- **Gate:** Before a next macro phase, accept the current phase, revalidate
  scope, repository/runtime identity, ownership and remaining context capacity.
  Continue in-session when that evidence supports reliable bounded execution.
  A fresh task requires separate task-creation authority and host capability.
- **Done:** Each phase passes with its own fresh evidence. Later phases are not
  claimed complete from plans, effort or tests belonging to earlier phases.

On a resume or a bare “continue”, recover recorded progress before planning:
`devrules lifecycle overview --repo <repo> --json` reports the phase, work,
next actions and waits, including waits admitted in earlier sessions (see
Read-Only Development Flow Overview). A recorded wait stays open until its
resume condition is met. Local waits are visible only on the device that
admitted them; when the work may continue on another device, record the
overview's proposed line in the Active Snapshot `Open waits` field and commit it.

A phase is an acceptance boundary, not an automatic conversation boundary.
Keep one initiative anchor and criterion-linked active Phase Goal Card. Use
same-session compaction/recovery when sufficient; use a fresh task when actual
context pressure, isolation or ownership transfer warrants it. Model names,
elapsed time and a phase counter alone do not decide the boundary.

Treat outcome language such as “compare the PRD and current progress, set goals,
and continue developing or iterating until the complete product is launch-ready,
commercial-grade, or production-ready” as an authorized cross-phase initiative,
even when the prompt does not literally say “cross-phase” or enumerate phases.
This authorizes lifecycle planning and routine progression after each accepted
phase; actual successor-task creation still requires the host capability plus
the current surface policy and user authority described below.

The original task that establishes the complete-product outcome is the
initiative anchor. Phase tasks inherit that anchor and return a compact
acceptance/result summary to it. Never promote a phase task into a new
initiative, and never recursively create “the next phase” from a bounded child
unless the anchor and the continuity-risk gate are both still present.

## Internal versions and build lineage

When internal development versions, release trains or requirement/build trace
are requested, use `product-version-control.md`. Its ledger is project-opt-in;
never initialize it as a side effect of lifecycle inspection or a devrules
upgrade. When present, `devrules lifecycle overview` includes its current
association context and stale-reference status. Preserve the seven independent
identifiers, keep ambiguous active trains explicit, and use the selected train's
context in continuation. Project Truth and release owners retain their facts;
this association layer grants neither QA acceptance nor public-release authority.

## Join Phase Progression, Task Handoff, And Runtime Convergence

A real phase boundary answers one product question and one context question:
did the declared outcome pass with current evidence, and can the next outcome
start from a compact, current contract rather than a week of accumulated
conversation state? The existing phase boundary owns both answers; do not add a
parallel control model or another goal layer.

Inside the current phase, choose the lightest useful recovery strategy:

- continue in the same task while its initiative anchor, Phase Goal Card,
  evidence, ownership, and runtime contract remain coherent;
- compact or refresh in place when accumulated detail is distracting but the
  same phase remains active; or
- use a same-phase recovery handoff when interruption, ownership transfer, or
  context pressure materially threatens precision.

After phase acceptance, revalidate alignment and choose in-session progression
or an authorized **lifecycle phase handoff**. For a handoff, record exact
Git identity, the selected devrules runtime reported by
`devrules location audit --json`, the active project-truth and phase-goal
revisions, acceptance evidence, unresolved risks, and the next Phase Goal Card.
The successor reruns the location audit, rereads current authoritative sources,
and revalidates entry evidence before mutation. This makes the fresh-task
boundary the normal convergence point for a newer devrules release or host
contract instead of silently mixing versions inside one long-running task.

If an observable runtime or governing-contract identity changes before the
current phase is accepted, record the change and rerun only the affected entry
and acceptance evidence before continuing. Do not silently reinterpret old
work under a new contract. If a fresh task is required for reliable execution
but unavailable or unauthorized, finish the accepted phase and preserve its
continuation artifact. A host limitation alone does not block an already-
authorized next phase when the in-session revalidation above passes.

### Executable Lifecycle Handoff Adapter

The existing lifecycle owns the transition; the CLI only makes its host-facing
side effect durable and idempotent. It is not another lifecycle, phase model,
goal layer, or project source of truth. The compact `error-continue.md`
artifact remains the handoff authority, while the private `0600` lifecycle
registry records whether one semantic `hostAction` was emitted and what the
host returned.

Only when the selected transition requires a fresh task, use this sequence
after phase acceptance and truth reconciliation:

1. Build one bounded schema-v1 JSON input from the current Phase Goal Card and
   continuation artifact. It declares `cross_phase`, passed acceptance
   evidence, current/next phase IDs, exact repository/Git/devrules-runtime/
   Project-Truth/phase-goal/artifact identities, the successor goal and compact
   prompt, observable host capabilities, and any pending attempt keys.
   Treat a capability as observable only when the host tool exists **and** the
   current surface policy plus user authority permit that invocation. Technical
   presence alone must not set `hostCapabilities.createTask` to true.
2. Run `devrules lifecycle handoff dispatch --input <json> --json` to inspect
   the plan, then add `--apply` once. Apply persists the dispatch receipt before
   returning `create-successor-task`; an unchanged repeat returns
   `awaiting-external-change` and emits no second host action.
3. Map that semantic `hostAction` to the task-creation capability exposed by
   the current Agent surface. Apply the user-approved delivery class in
   `templates/devrules/model-support.md` when the host supports model selection;
   an explicit per-task user choice wins, and a newer model mapping still needs
   the approval defined there. DevRules does not choose a product provider or
   application request model. After the host returns, run
   `devrules lifecycle handoff confirm --input <host-result-json> --apply
   --json`. Confirmation requires the exact dispatch attempt key, a fresh task
   identifier, and the dispatched goal before it tells the current task to
   complete.
4. If creation is unavailable, fails definitively, or returns an ambiguous
   result, run `devrules lifecycle handoff defer --input <host-result-json>
   --apply --json`. This records `continuation-only`, closes the accepted
   current phase, and suppresses unsafe duplicate creation; it does not turn a
   host limitation into permission to execute the next phase in the old task.
5. At successor entry, run `devrules lifecycle handoff enter --input
   <observed-entry-json> --apply --json`. Repository and continuation-artifact
   identity mismatches fail closed. Git, runtime, Project Truth, or phase-goal
   drift returns `revalidation-required`; rerun only affected evidence and
   re-enter with that evidence rather than asking for routine direction.

The adapter carries pending attempt keys across the task boundary and evaluates
them through the existing progress-convergence contract. An unchanged pending
attempt remains suspended; a materially changed key may reactivate only its
own action. The existing one-shot exception remains intact: one machine-issued
`resource-ready` reservation may resume its unchanged resource attempt once,
and `enter` records that event as consumed. Use `--state <path>` only when a
host needs an explicit registry location; otherwise the adapter uses its
private device-local registry.

## Separate Development Phases From Reasoning Lenses

Discovery, definition, de-risking, implementation, release thinking, and
learning are recurring reasoning lenses. Apply the relevant lenses inside
every macro phase; do not use them as the default task boundaries.

For example, a core-loop phase still discovers usability problems, defines
acceptance, de-risks feasibility, implements in small slices, and learns from
tests. That does not turn those activities into six separate development
phases or six mandatory tasks.

Testing, security, privacy, accessibility, performance, cost, observability,
and recovery also begin in the phase that creates the affected behavior. The
later hardening phase broadens and closes their evidence; it is not the first
time they are considered.

Architecture follows the same rule. Establish product, data, ownership, and
dependency boundaries before feature volume makes them expensive to change;
revisit them when a feature crosses a durable boundary, introduces shared
state, changes a public contract, or exposes evidenced structural pressure.
Do not repeat an architecture ceremony for ordinary work that remains inside a
current accepted boundary. The later full-repository audit still performs its
complete architecture review and challenges every applicable boundary. Its
lifecycle role is to verify and close gaps in decisions that should already
exist, not to serve as the first architecture-design pass after implementation
is finished.

### Cost-Aware Module Delivery And Audit Gate

`templates/devrules/model-support.md` is the sole owner of delivery-class
model/effort mappings, foundation breadth, delegation limits and economics
review cadence. Apply it at real work boundaries under current user and host
authority; this workflow owns the module acceptance sequence below.

A **major module** is a coherent product capability with a stable boundary,
meaningful callers/dependencies, and an independently testable outcome. It is
not one file, one small ticket, one implementation slice, or every commit. At
each major-module acceptance boundary:

1. The delivery owner completes the module and runs its focused plus relevant integrated
   evidence.
2. An independent reviewer performs a read-only audit of the full module,
   including contracts and callers, control/data/state flow, error and recovery
   paths, security/privacy, performance, concurrency where applicable, and test
   adequacy.
3. The remediation owner controls triage and final acceptance. It directly
   implements high-consequence logic/contract findings and may delegate only
   explicitly local, mechanical P2/P3 repairs under the canonical profile; every delegated
   edit returns to the same remediation-owned batch.
4. Add or update regression evidence without broadening module scope, then
   rerun the affected focused and integrated proof surface. Accept the module
   only when release-blocking findings are resolved or an authorized owner has
   explicitly dispositioned them.

This gate spends stronger reasoning once per meaningful module boundary, not
continuously. It supplements rather than replaces later full-repository audit,
release, security, or platform gates.

A fresh review context must be independent of the implementing pass. Creating
or dispatching a task requires current user authorization and host support;
the profile itself grants neither. If that route is unavailable, continue safe
preparation and report the independent-review gap. Do not relabel the
implementer's self-review as independent acceptance or silently substitute a
model. Use an authorized independent review path when available.

At acceptance, attach available per-task model/effort/usage, elapsed time,
first-pass evidence, audit yield by severity, remediation owner and effort,
reopened findings, and later escaped defects. Do not manufacture unavailable
cost data. Apply the canonical profile's review cadence; evidence may produce
an approval proposal, never a silent model or effort change.

## Phase Profiles

Product family and surface shape, phase-profile resolution, specialist profile
examples, the Apple beta entry boundary, and the generic 5+1 phases (P0 audit
and execution plan through P5 release, operate and learn) live in
`product-lifecycle-phase-profiles.md`. Read it when resolving, freezing, or
executing a phase profile; continuation, calibration, handoff and acceptance
below do not require it.

## Calibrate The Goal Span

Determine only as much phase structure as helps the Agent choose the next
outcome and prove it. The labels below are useful vocabulary, not a required
state machine:

| Span | Meaning | Useful response |
| --- | --- | --- |
| bounded phase | The requested outcome and its acceptance evidence fit one resolved macro phase. | Complete it in the current task without lifecycle ceremony. |
| `cross_phase` | The authorized outcome crosses one or more meaningful phase exits. | Keep the initiative roadmap visible, execute the current phase, then reconcile remaining work. Continue in-session when reliable; use an authorized fresh task only when continuity requires it. |
| `uncertain` | Current evidence cannot place the work without risking the wrong product or implementation boundary. | Perform a bounded read-only audit, recover the nearest authoritative outcome, and refine the plan before broad mutation. |

Moving between work packages, files, modules, or test layers is not by itself a
phase transition. Conversely, calling later work “polish” or “follow-up” does
not keep it in the current phase when it requires a different macro outcome,
candidate identity, external authority, or product decision.

## Initiative Anchor And Goal Calibration

Maintain three different layers so normal development learning does not either
freeze the plan or silently rewrite the product:

Use `rules/project-truth-continuity.md` and the project's compact truth source
when durable requirements need to survive tasks or phases.

1. **Initiative anchor:** the durable user/product outcome, intended users,
   direct requirements, durable constraints, non-goals, and authoritative
   sources. A material change here belongs to the user or named product owner.
2. **Phase goal:** the current outcome and acceptance boundary. The Agent may
   refine it as evidence changes when the refinement remains traceable to the
   initiative anchor and does not contradict a direct requirement, active
   non-goal, protected boundary, or material product decision.
3. **Work plan:** the immediate sequence of implementation, diagnosis, and
   verification. The Agent may revise it freely as better evidence appears.

Record a phase-goal revision only when it changes the observable outcome,
scope, acceptance interpretation, or next direction. A concise before/after,
reason, evidence, and effect is enough. Do not create log noise for ordinary
task-plan edits.

Do not ask the user merely because documents disagree. First apply the
product-level coherence review and resolve stale, derived, unsupported, or
internally inconsistent clauses when current evidence yields one answer inside
the initiative anchor. Ask the user or project owner only when the remaining
choice implies a materially different product outcome, substantive scope
expansion, an irreversible choice, or another protected decision. A minor
correction, implementation discovery, or more precise acceptance criterion
does not require permission merely because the original wording was imperfect.

## Compact Phase Goal Card

For non-trivial work, keep a compact card in the task plan, an existing
project-native tracker, or another durable task artifact. These fields are
prompts rather than a mandatory schema; omit fields that add no decision value.

```text
Initiative anchor:
Direct requirements and current product gaps:
Product outcome:
Phase profile and source:
Current phase outcome:
Goal refinement since the last checkpoint:
Continuation intent: continue across accepted phases | current phase only
Native Goal scope and terminal binding: initiative | phase | none; exact terminal criteria/source
Canonical phase/work mapping: project-native IDs and current evidence revision
Task span: active phase; revalidate before any next phase
Same-phase context strategy: continue same task | compact in place | recovery handoff
Lifecycle transition: none | in-session phase progression | fresh-task phase handoff
Phase-entry Git and devrules runtime identity:
Orchestration mode: single task | managed main plus 1-3 themed executor queues
Delivery class and observed model/effort evidence, when exposed by the host:
Main-task core responsibilities, when managed orchestration is active:
Entry evidence:
In scope and active non-goals:
Highest risks, assumptions, and external-authority boundaries:
Acceptance evidence:
Outcome delta: user/product | behavior/source | evidence-only | none
Candidate delta, when applicable: prior identity -> current identity; user effect; revalidation closure
Major-module economics, when applicable: elapsed/usage; first pass; audit yield; remediation owner/effort; reopened/escaped defects
Unchanged and deferred outcomes with current owner:
Next outcome candidate:
```

For a small phase, a concise list of observable acceptance evidence is enough.
Use a **Product Or Feature-Module Acceptance Matrix** when several modules,
journeys, failure modes, or evidence sources would otherwise be hard to track:

| ID | Product capability or module | Phase-specific outcome | In-scope behavior | Acceptance criterion | Evidence or command | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `<stable ID>` | `<user/operator capability or bounded module>` | `<observable result>` | `<included success, denial, failure, recovery, or quality boundary>` | `<falsifiable condition>` | `<repeatable test, build, inspection, or target readback>` | `pending` |

Acceptance must describe observable product behavior or a durable technical
contract, not “implemented,” “works,” file counts, effort, or subjective
confidence. Include integrated evidence when several parts must work together.
Mark genuinely inapplicable evidence `N/A` with a reason; never use `N/A` to
hide a product gap.

At a multi-claim phase boundary, apply
`rules/outcome-evidence-governance.md`. The acceptance matrix defines claims;
the evidence directory only stores candidate observations. Bind each item to
the exact source/candidate/environment it depends on, require an observation
method capable of reaching that item, recompute repository-local artifact
hashes or external readback, and reconcile all claim-scoped counterevidence.
One generic report, one broad `APPROVED`, or the same artifact copied under
several evidence IDs cannot close unrelated product, runtime, UX, data,
security, commercial, or release outcomes.

Continuation intent comes from the user-authorized initiative. “Continue until
complete,” “from PRD to launch,” and equivalent instructions authorize
cross-phase progress without repeatedly asking for routine phase transitions.
They do not authorize Production, destructive, financial, credential/privacy,
public-release, or unresolved material product decisions.

Same-phase context strategy is an Agent judgment, not part of product scope.
Prefer same-task continuation while the current phase anchor and evidence
remain clear; compact in place when stale detail is the problem. That judgment
also applies after accepted macro-phase exit with fresh alignment evidence. The
card guides execution; it does not replace the PRD, architecture, design
system, implementation plan, or release source of truth.

## Read-Only Development Flow Overview

Use `devrules lifecycle overview --repo <repo> --json` when an Agent or owner
needs to recover the current development state without rereading several task
transcripts. The command projects the existing Project Truth Active Snapshot,
lifecycle handoff registry, managed Agent Thread registry, and local Git
identity into one Current Delivery Brief. It does not create a Topic, change a
queue, accept work, dispatch an Agent, or become a second source of truth.

Pass `--initiative <id>` when the exact lifecycle initiative cannot be derived
from one unique managed Agent initiative for the repository. The command must
report ambiguous, missing, invalid, or conflicting source state instead of
guessing. Its waiting items and flow signals are investigation entries, not an
automatic bottleneck diagnosis. A missing machine-readable Phase Goal
acceptance boundary remains explicit data-quality evidence; the overview must
not manufacture one from an outcome label or completed work item.

### Private Recovery Evidence Loop

For a real long-horizon recovery, record one bounded observation around the
work needed to select the next executable action. This is not required for a
small task whose current state is already clear, and it must never become an
always-on transcript logger.

1. Immediately before using the overview and any additional recovery sources,
   start one device-private observation:

   ```bash
   devrules lifecycle observation start --repo <repo> --apply --json
   ```

2. Recover the current state and select the next executable action. Count only
   materials actually consulted for that decision. Use stable material kinds,
   not filenames, paths, titles, prompts, or content.
3. Copy `templates/devrules/lifecycle-observation-finish.template.json` to a
   temporary task file, fill the measured counts and enums, then close the same
   observation:

   ```bash
   devrules lifecycle observation finish --repo <repo> --observation <id> --input <temporary-json> --apply --json
   ```

4. Remove the temporary input after the finish result is read. The private
   observation retains only the hashed repository identity, devrules version,
   timestamps, counts, status categories, and bounded friction enums. It never
   stores raw conversation text, prompts, file paths, source content, user
   identity, or a new product/phase authority.

Use `devrules lifecycle observation summary --repo <repo> --json` to compare
descriptive cohorts by devrules version: recovery duration, material count,
clarifications, repeated questions, recovery clarity, next-action disposition,
continuation outcome, and observed friction. A version difference is evidence
for review, not proof of causation. It cannot diagnose a bottleneck, rewrite a
workflow, dispatch work, or promote a template change automatically.

The future diagnosis and process-optimization layers must be derived from
these real observations plus authoritative project evidence. Do not implement
them from synthetic examples, and do not add a visualization layer unless a
separate product need justifies one.

## User-Visible Phase And Candidate Delta

At a phase checkpoint, acceptance, or candidate transition, summarize the net
outcome in terms the product owner can audit without reading the phase ledger.
Keep the structured evidence behind it, but state explicitly:

- what changed for the user, operator, or product behavior;
- what source, configuration, candidate, or dependency input changed;
- what changed only in tests, receipts, audit documents, or other control-plane
  evidence and therefore did **not** change the product;
- what important behavior remained unchanged or deferred, with its current
  owner and consequence;
- which risk or requirement closed, and why another real macro phase is or is
  not necessary.

When an exact candidate changes, compare the prior and current identities and
record the source/behavior/user-visible delta plus the smallest evidence closure
that must be rerun. If no product behavior changed, say so plainly. A phase
number, elapsed time, file count, commit count, test count, repeated build, or
long gate list cannot substitute for this delta. Evidence refreshes and
control-plane-only fixes stay inside the owning phase unless the protected
product outcome or authority actually changes.

## Execution And Phase Acceptance

1. Recover the initiative anchor, the latest direct requirements and
   corrections, current Git/product evidence, and the nearest unmet outcome.
   Resolve the phase profile and any source conflict only to the depth needed
   for safe action; do not let dependent mutation begin from incompatible
   contracts.
2. Keep the current phase outcome explicit while retaining the cross-phase
   roadmap. If work overlaps phases, assign evidence to the outcome it proves
   instead of claiming several phases from one undifferentiated result.
3. Refine the phase goal or work plan when evidence warrants it. Keep
   refinements inside the initiative anchor or escalate the material conflict.
4. Break the work into small, independently verifiable packages. Apply
   specialist workflows only to affected boundaries and preserve their owners.
   When the user explicitly activates managed task orchestration, apply
   `managed-agent-thread-orchestration.md`: keep core logic and integration in
   the main task, and place only bounded supporting packages into one to three
   resident themed queues.
5. Test inside each package and run the declared acceptance evidence before
   claiming the phase outcome. When a material failure appears, use
   `debug-root-cause.md`: search the project Debug library before changing
   code, maintain the structured case through resolution or explicit open
   risk, and do not discard a recurrence or failed historical remedy.
6. Compare fresh evidence with the acceptance list or matrix. Classify material
   criteria honestly as `passed`, `failed`, `deferred`, or justified `N/A`;
   effort and partial progress are not substitutes. Cross-check exact identity,
   claim coverage, evidence modality, current bytes/readback, and contradictions
   before allowing a phase transition.
7. Review the diff, decisions, verification, regressions, unresolved
   requirements, remaining risk, and affected Debug cases. Repair in-scope
   failures, rerun the original gate, audit the case library, and distill any
   architecture, test, observability, automation, or shared-workflow signal.
8. Render the user-visible phase and candidate delta. Reconcile product/source
   changes separately from evidence-only changes, and name unchanged or
   deferred outcomes with their current owners.
9. When the phase passes, apply the phase-exit reconciliation in
   `long-horizon-goal-continuity.md` before completing the native Goal or ending
   the turn. Derive whether the terminal contract is met, another authorized
   outcome remains, planning needs reconciliation, or a truthful wait applies.
   Use the existing project-native planner; `project-lifecycle phase-exit` is
   available for exact lifecycle target/capability mappings. An empty ready
   queue or completed phase Goal never proves the Initiative complete.
   Reconcile the phase, corrections, revisions, and current gaps in
   `devrules/memory/project-truth.md`. If managed executor queues are active,
   accept or reject every returned result, stop new dispatch, and leave their
   exact queue/ownership state in the handoff instead of carrying ambiguous
   in-flight work across the boundary.
10. If context recovery or a fresh task is needed, create the compact
    `error-continue.md` lifecycle phase handoff. Otherwise retain the next card
    in the current task's existing contract. Bind continuation to
   exact Git identity, selected devrules runtime identity, authoritative-source
   revisions, current acceptance evidence, and the next Phase Goal Card. Do not
   copy the full transcript or replace the existing three goal layers.
11. Only when reliable progression requires a fresh task, continuation intent
    covers later phases, and task creation is authorized and supported, use
    `devrules lifecycle handoff dispatch`, execute its one semantic host action,
    then `confirm` the returned task identifier and goal and complete the current
    task. The successor uses `enter` to revalidate runtime, repository, truth,
    phase-goal, continuation, and carried attempt identity before implementation.
12. If task creation or handoff is unavailable, present the ready continuation
    artifact, name the capability limitation, complete the accepted current
    phase. Do not claim a successor exists. If reliable execution requires that
    successor, stop at this boundary; otherwise revalidate before continuing
    already-authorized work in-session.

Automatic continuation applies only while at least one current action is
`active`. When all remaining phase actions are `queued-resource`,
`awaiting-user-presence`, `awaiting-external-change`, or
`blocked` (including an exact missing-authority reason), preserve the initiative and evidence using the supported host
non-running state; never invent a Goal API operation.
Resume from a user/host/resource/external-state event only after it changes the
affected attempt key. The only unchanged-key resource event is a one-shot
`resource-ready` reservation issued by the device execution-lane registry; its
consumption resumes that queued action once. Do not create documentation,
commits, status polling, or new phase labels solely to keep the Goal active.

A full-transcript fork is rarely useful because it preserves all accumulated
context. Prefer an in-place refresh or compact evidence snapshot when context
reduction is needed.

## Failure And Blocker Behavior

- An unresolved core-source or phase-profile conflict blocks only execution
  whose correct product contract, dependency, phase, or authority depends on
  that conflict. Resolve evidence-backed defects and update affected sources
  first; continue read-only diagnosis and unaffected bounded work while a
  genuinely material owner decision waits.
- Failed acceptance evidence blocks only the unsupported completion claim and
  transition that depends on it, not safe repair or unrelated evidence work.
- Missing authority for Production, credentials, purchases, public release,
  destructive operations, or a material product decision blocks only that
  protected action. Record the owner and unblocking evidence.
- If the Agent appears to oscillate, repeat an unchanged attempt, lose
  traceability to an active requirement, or pass tests while a product gap
  remains, pause new mutation and follow
  `product-direction-recovery.md`: reset from the initiative anchor, unmet
  requirements, phase evidence, and current diff before refining the goal or
  plan.
- Context pressure or interruption may justify a same-phase snapshot or
  recovery handoff; it never manufactures acceptance. An accepted real
  macro-phase transition requires fresh acceptance and alignment evidence.

## Done Criteria

- The current outcome remains traceable to the initiative anchor and latest
  direct requirements.
- Meaningful goal refinements stayed within that anchor or received the proper
  product-owner decision.
- One active macro outcome remained explicit; each phase transition had fresh
  acceptance and alignment evidence.
- Acceptance evidence is proportionate, fresh, Agent-observable where
  possible, honestly classified, bound to the exact claims and current inputs,
  and free of unresolved counterevidence.
- The user-visible phase/candidate delta separates product behavior, source
  inputs, evidence-only changes, unchanged outcomes, and deferred ownership;
  phase or activity counts never stand in for that result.
- Specialist owners, external-authority boundaries, and active non-goals were
  preserved.
- Same-task continuation, in-place compaction, recovery and fresh-task handoff
  followed observed continuity needs and their applicable authority.
- A normal bounded task finished without unnecessary lifecycle ceremony. When
  fresh-task creation was necessary but unavailable, the accepted phase closed
  with a ready continuation artifact. Otherwise authorized progression continued
  after in-session revalidation.
