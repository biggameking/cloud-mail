---
description: Decide whether an obstacle has exhausted every safe, authorized way to continue before waiting, pausing, or terminal blocking.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: regression:goal-autonomy-selftest; regression:goal-autonomy-boundary-selftest; regression:goal-orchestrator-selftest; regression:goal-progress-circuit-breaker-selftest; regression:autonomous-interruption-problem-closure-selftest; regression:autonomous-development-continuation-selftest; regression:workflow-wait-admission-selftest
review_after: 2026-11-29
escape_condition: no obstacle, wait, pause, continuation, or blocked state is being decided
escape_scope: rule-applicability
---

# Goal-First Continuation: Exhausted Continuation

Detail section of `../goal-first-autonomous-continuation.md`. The decision card
states when to read this file; the contract here is normative and unchanged by
the split.

## Autonomous Recovery Ladder

An obstacle must produce the next smallest useful action, not merely a status
word. Evaluate the ladder in this order:

1. **Repair locally:** reproduce the owning failure, make the smallest causal
   repair, rerun the original oracle, and resume the parent task.
2. **Delegate a bounded repair:** freeze the parent goal, phase, inputs, allowed
   paths/effects, failed action, and exact resume point; give one Agent or
   specialist one falsifiable subproblem; integrate its result and rerun the
   parent oracle.
3. **Adapt evidence:** select the strongest available method and reduce the
   supported claim to what that method can observe.
4. **Defer only the criterion:** move a non-user, non-safety condition to its
   actual downstream phase; never defer the sole objective or silently weaken a
   current user requirement.
5. **Use existing authority:** when the exact action, target, environment, and
   retained boundary are already authorized, execute without another textual
   confirmation and read back the result. Bind evidence to the current Goal ID,
   exact blocked action (including target/environment), and authority class. An
   `already-authorized` label alone grants nothing; safety hard stops are not waivable.
6. **Continue independent work:** pause only the affected action while any
   other in-scope work remains useful.
7. **Wait for one named change:** use `awaiting-external-change`,
   `queued-resource`, or the applicable presence state only when the attempt key
   is unchanged and no independent action remains. Do not poll.
8. **Request exact authority once:** only for a retained human boundary. Finish
   safe preflight and continue unaffected work first.
9. **Terminal block:** allowed only after the closure test below passes.

A repairable task-owned prerequisite is part of the task, not scope expansion.
A subtask may solve the obstacle but may not rewrite the parent objective,
weaken its oracle, or turn a local defect into broad maintenance.

`Continue independent work` is bounded by the active phase's closed criterion
set. It does not authorize discovering an unlimited new backlog, refreshing
unchanged evidence, creating another control document, or treating every
possible improvement as a prerequisite. When no remaining action can advance
a current criterion without new external state or a material scope decision,
wait or pause; do not manufacture independent work to keep the Goal alive.

**Frontier replenishment is not manufactured work.** When the project's ready
queue is empty but an authorized terminal outcome (PRD requirement, phase exit,
accepted plan item) is still unmet, the next action is planning: derive the next
verifiable slice from that unmet requirement and current evidence, record it in
the project's own plan, claim it and execute it within the remaining native
Goal continuation budget. Queue replenishment never grants another budget. Manufactured work is work that
maps to no unmet terminal requirement: refreshed receipts, regenerated reports,
unchanged readbacks or speculative polish. Wait only after listing every unmet
terminal requirement and showing that each one needs external state or a
protected decision.

**Replenishment admission.** A replenished slice is admitted only when it names
(a) the unmet terminal requirement it advances and (b) a product-observable
delta: a defect reproduced by actually running the product through a real
journey, a behavior the PRD or phase exit requires that is absent, or a
user-visible outcome the slice newly makes true. These are manufactured even
when a test fails first: hardening an already-accepted invariant against inputs
no real journey produces (malformed paths, NUL bytes, out-of-range ids),
mirrored variants of an earlier slice, and re-verifying passed evidence. Defects
found by reading code rank below defects found by running the product; run the
phase's core journey (simulator, emulator, browser or CLI) before registering
more than a few self-authored plan items.

**Inherited gates before replenishment.** When the ready queue is empty and every
remaining unmet requirement is a human or formal gate (real-user cohort, owner
sign-off, template-inherited approval), first apply "Reconcile Inherited Plans"
in `workflows/product-lifecycle-phase-profiles.md`: correct the plan so product
work proceeds without marking the missing evidence passed. If nothing product-
relevant remains after that, pause with a frontier report; do not substitute
synthetic hardening for the gate.

**Block the criterion, not the Goal.** A retained boundary, external wait or
environment fault pauses only the requirement it affects; record it there and
continue other requirements. Set a host Goal to `blocked` only when no
Agent-executable requirement remains, and then set it at once: re-checking a
login, device, account, signing or store state that has not changed is not
Agent-executable work, so a Goal whose remaining requirements all need outside
input stops with one plain list of those inputs. Environment and tooling faults such as
stale locks, leases, caches, simulators or build state are task-owned repairs
(ladder step 1), not user waits. A host setting the Agent cannot read or change,
such as the active model or reasoning effort, is advisory even when the user
asked for it: continue with the current setting and mention the preference once
at the next phase report.

## Continuation Circuit Breaker

Deliberate foreground human presence is an immediate wait condition after
independent work is exhausted. Credential entry, lock-screen interaction, and
another action that only the user can perform must pause on the first truthful
observation, name one concrete resume condition, and schedule no retry. It does
not wait for the three-observation terminal-block audit.

Native Codex Goals use the product-byte/direct-human budget and shadow/enforce
contract in the parent rule. Evidence, phase IDs and verified plan items never
replenish it; enforce instructions state project configuration and trigger facts,
without inventing a standing user pause request.

For other Goal runtimes, persist a compact causal fingerprint derived
from the blocked action, current hypothesis, relevant input revision, observed
authoritative state, and required resource state. The third unchanged turn
requires diagnosis and a different executable next action. The counter is an
adaptation trigger, never proof that the whole task is blocked. Do not blindly
retry the unchanged action; repair its task-owned cause, choose a supported
reversible alternative, or execute another unmet requirement.

Changed wording, elapsed time, retry numbers, generic tool calls, readbacks,
checkpoints, compaction and reload do not manufacture semantic progress.
Persist the count across reconstruction. Product changes, current acceptance
evidence and materially different causal attempts retain their existing
accounting owners; `scripts/devrules-lib/goal/product-delta.mjs` owns the
product/paperwork distinction. Paperwork-only slices trigger diagnosis of the
missing product outcome, not a runtime-wide pause.

Codex retains its native scheduling and status API conditions. Its configured
fuse supplies private repair context; counts alone cannot authorize `paused`
or `blocked`. Other runtimes keep the Goal active while safe Agent-executable
work remains. Honor explicit user pause, native budgets, executor ownership and
proven human-only dependencies. A genuine external or protected wait restricts
its dependent requirement; establish exhaustion of independent safe work
before treating it as a whole-task blocker. Never replace a Goal to erase its
history, invent acceptance, or claim unsupported continuation enforcement.

A user correction has lifecycle state, not perpetual novelty. Once evidence
shows it is incorporated and closed, preserve it as an invariant but do not
repeat it as the final-response headline, progress claim, or continuation
reason. Hosts record this in the user message ledger
(`hooks/user-directive-ledger.mjs`): every direct message is `open` until a
final reply ends its turn, then `answered`; a question closes with its answer,
and an instruction, correction or annotation stays `answered`. An answered or
closed message is never answered again; unfinished follow-up work continues
under the current plan, not as a repeated reply. Codex Desktop and Pi show HTML
comments and Stop feedback to the user, so the ledger needs no marker from the
Agent. It becomes active again only when fresh evidence violates it or an
active criterion directly re-exercises it. Likewise, a new timestamp, path,
hash, receipt, summary, or readback that proves only the same fact is
semantically identical evidence and cannot reset the fuse. A continuation may
be scheduled only when its named next action can plausibly transition a current
criterion.

## Deterministic Terminal-Block Closure

A model, role, checklist, or prose report cannot directly set terminal blocked.
The deterministic Goal runtime may accept that disposition only when all of the
following are bound in structured state:

- one admitted current blocking criterion;
- the exact blocked action and causal reason;
- diagnostic evidence from a method capable of distinguishing the cause;
- every independent work item completed, exhausted, or not applicable;
- every reasonable safe alternative either evidence-backed failed,
  not applicable, or protected by another authority boundary;
- no available proxy or downstream deferral that preserves the current outcome;
- the remaining owner; and
- one concrete state change that would permit resumption.

Missing structure rejects terminal blocking and records a continuation for
bounded read-only diagnosis. It must not dispatch the original operation to a
write-capable Executor. Genuine terminal blocking also retains the base kernel
requirement for observations in three distinct Goal turns; do not synthesize them. Repeating the same assertion, waiting longer, writing
more reports, or changing wording does not close the evidence.

A real Production, destructive, financial, credential, privacy, legal,
external-contact, public-release, ambiguous-target, or material product boundary
still pauses its exact protected action. Full access and autonomous execution do
not bypass that boundary; they also do not broaden it to the rest of the task.

## Runtime Contract

Ordinary workflow liveness uses the same interruption principle without
creating a Goal. Clear executable requests activate it without magic terminal
phrases. A new wait must bind the current request generation, remaining
criterion, action, authority class, owner, diagnostic evidence, exhausted
alternatives, completed safe preparation, exhausted independent work and resume
condition. Legacy reason-only markers do not admit new waits; historical
waiting states remain readable. Rejected waits permit bounded read-only
diagnosis and unaffected authorized work only, while the protected operation
stays paused. Structured references are self-attested and never prove external
authority. Phase/action renaming or evidence reordering is not progress.

New blocker decisions use version 3. An authority label without an explicit
retained boundary cannot request authority; legacy prose cannot manufacture
`public-release` or `ambiguous-target`. Revalidate saved pending questions
against current scope before reuse; repetition is not authority evidence. A `user-presence-required` label alone
cannot suspend development: bind a current criterion, real protected authority
class, diagnostic evidence, evidence-backed exhausted alternatives, owner and
concrete resume condition. An unproven presence request returns bounded
read-only diagnosis with the original operation paused; it does not authorize
that operation. Explicit internal roles may be performed directly or delegated
when the host/task permits. Existing scoped permission cannot substitute for
actually completing credential entry. Historical version 1 and 2 decisions replay
under their original semantics; new work always uses the current decision rule.

The durable Goal kernel represents:

- admitted blocking criteria separately from non-blocking considerations;
- criterion provenance, applicability, verification, actor, authority, and
  protected outcome;
- structured obstacles and deterministic dispositions;
- the latest autonomy decision across snapshots and replay;
- acceptance reconfiguration when a proxy or downstream disposition changes the
  current claim contract; and
- backward-compatible legacy event replay.

Manager and Executor roles may propose `wait` or `blocked` only with one
structured obstacle. Their proposal is input to the kernel, not acceptance
authority. Partial candidate work from a blocked Executor is discarded from
acceptance. The Evaluator sees only admitted current claims and must not add new
criteria from implementation detail.

## Done Criteria

- No Agent-inferred condition changed the user's definition of done.
- Internal roles were handled by Agents rather than invented human approvals,
  regardless of whether an explicit operator-proxy mandate was present.
- Every user interruption passed the complete admission test, named one exact
  protected action, and left unaffected work progressing.
- Missing environment evidence narrowed only the affected claim or action.
- Every repairable or delegatable obstacle produced a next action and returned
  to the frozen parent checkpoint.
- Every verified task-owned or bounded adjacent defect received a closed
  disposition and focused non-interference proof.
- Existing scoped authority was reused without duplicate confirmation.
- Terminal blocked state, when present, passed the complete deterministic
  closure and named one resume condition.
- The safety bottom line remained intact and scoped to its protected action.

The public event facade verifies policy digests and recomputes obstacle decisions
on replay. Custom criterion IDs survive normalization; changes to criterion policy
invalidate prior acceptance proof even when criterion text is unchanged.
