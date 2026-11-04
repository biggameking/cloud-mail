---
description: Keep cross-domain long-horizon work aligned to one explicit initiative anchor, bounded phase outcomes, criterion-linked actions, current evidence, and resumable task handoffs.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
maturity: validated
evidence_basis: user-requirement:cross-domain-long-horizon-goal-continuity-2026-08-25
review_after: 2026-11-25
escape_condition: the request is one bounded operation with one acceptance surface and no durable continuation, phase transition, or context-discontinuity risk
escape_scope: rule-applicability
---

# Long-Horizon Goal Continuity

Use this workflow as a coordination overlay only when a request spans material
phases, repositories, modules, datasets, documents, chapters, audit domains, or
delivery surfaces **and** has a credible multi-session/context-discontinuity
risk before its terminal outcome. Product, research, migration, creative,
audit, media, and implementation workflows retain authority over their
specialist work; this workflow owns only initiative continuity, phase
boundaries, alignment, and handoff integrity.

Do not activate it merely because a file is large, one test is slow, one
analysis is difficult, a user mentions a long-term strategy, a PRD or roadmap
lists phases, or a bounded task needs several ordinary implementation steps.

The applicability gate is conjunctive:

- **Material breadth:** the terminal outcome crosses real product, repository,
  module, artifact, dataset, or audit boundaries.
- **Continuity risk:** the work is expected to span multiple context windows or
  sessions (typically multi-day or multi-week work), or the user explicitly
  asks for context compaction, cross-session continuation, or autonomous
  sustained execution.

One small product, one bounded module, one acceptance surface, or one named
macro phase stays in the current task. “PLAN”, “phase”, “macro phase”, “PRD”,
“roadmap”, test count, elapsed time, or an explicit request to create a child
task is not continuity-risk evidence by itself.

## Contract Card

- **Trigger:** The prompt combines a durable terminal outcome with material
  breadth and continuity-risk evidence; explicit child-task creation alone is
  handled by `codex-task-transition.md`, not this overlay.
- **Inputs:** Direct user intent and corrections, authoritative project or work
  sources, current evidence, specialist workflow results, task authority, and
  host capabilities.
- **Output:** One initiative anchor, one active Phase Goal Card, criterion-linked
  execution tranches, acceptance evidence, and a compact continuation snapshot
  whenever context or task ownership changes.
- **Gate:** A material action may begin only while it maps to the current
  objective, phase, and at least one active acceptance criterion. A scope delta
  that changes the terminal outcome, protected authority, or non-goal boundary
  requires user direction before execution.
- **Done:** The terminal outcome is complete only when every active criterion
  has current, claim-appropriate evidence. Plans, elapsed time, token use,
  commits, files, checkpoints, or repeated effort are not completion evidence.

## Compile Macro Direction Before Goal Activation

A broad direction is initiative intent, not yet an executable Goal contract.
Examples include `按规划完美实现产品`, `消除所有风险`, `继续优化直到最好`,
or any request whose success, protected surfaces, or stopping boundary still
depends on material Agent inference. Do not ask the user to perform the
engineering decomposition. The Agent owns a bounded read-only intent and
project discovery pass, then drafts one executable Goal proposal containing:

- the interpreted durable outcome and named baseline;
- one bounded current phase outcome;
- stable acceptance criteria with observable evidence;
- explicit non-goals and protected product surfaces;
- the first execution tranche and its semantic progress oracle;
- pause, exit, and phase-transition conditions; and
- assumptions or material choices that would produce incompatible outcomes.

When that compilation adds material meaning not already explicit in the
user's words, present the proposal for one user confirmation before calling a
native Goal creation control, allowing Goal-initiated material mutation, or
scheduling automatic continuation. The original broad wording is not
confirmation of Agent-inferred criteria. Bind the confirmation to a proposal
revision so later compaction or model changes cannot silently substitute a
different contract.

This gate applies to under-specified macro direction, not to an ordinary clear,
bounded request. When the user already supplied the outcome, acceptance
conditions, protected boundaries, and stopping condition, execute under that
closed contract without a ceremonial confirmation. After one proposal is
confirmed, autonomously execute its admitted criteria without asking for each
routine tranche; return to the user only for a changed durable outcome,
incompatible material choice, protected authority boundary, or proposed scope
expansion.

An already-active Goal with an under-specified phase contract must invalidate
pending automatic continuation at the next direct user turn, stop at the next
safe boundary, compile the proposal, and ask once. Read-only inspection needed
to compile it may continue. If the host cannot pause or cancel a different
task's Goal, perform no surrogate handoff, archive, advisory cross-task message,
or synthetic checkpoint and do not claim it was paused; report the exact host
limitation while continuing safe in-scope repair elsewhere.

## Resolve The Initiative Anchor

Before the first material execution tranche, recover and state a compact anchor:

- durable objective and observable terminal condition;
- explicit non-goals and protected authority boundaries;
- authoritative sources and their current revisions;
- macro-phase map and the active phase identifier;
- stable acceptance-criterion identifiers;
- unresolved blockers, assumptions, and external dependencies.

Direct user corrections supersede older inferred intent. Evidence may refine a
phase plan, but it must not silently redefine the durable objective. If sources
conflict, use the applicable truth or specialist workflow to resolve what can
be resolved from evidence; ask only when the remaining choice creates a
materially different outcome.

An ordinary long task does not itself authorize a native persistent Goal. Use
the host's Goal feature only when the user explicitly asks to create, set,
establish, or maintain a goal, or when the surface already has an active
user-created Goal. Otherwise keep this contract in the task plan and workflow
session. Never use Goal persistence as an authority grant.

On Codex, a direct instruction such as “请自行设立目标和验收标准”,
“自行梳理、思考、设立目标和验收标准” or “set a goal and acceptance criteria”
is explicit Goal authority. The user need not repeat `Codex`, `native` or
`/goal`. Recover the actual outcome and constraints, inspect `get_goal`, then
reuse an aligned active Goal or call `create_goal` with a closed contract.
Merely writing a task-plan heading does not fulfill that request. Do not replace
an unfinished unrelated Goal, invent a token budget, or ask again for the same
authorization. Quoted examples, historical reports, negations and requests only
to discuss goal design are not creation authority. Missing host tools are a
capability limitation, not missing consent; preserve the bounded plan honestly.

Before creating or resuming a durable Goal, require a closed execution
contract: one bounded current outcome, at least one falsifiable stopping claim,
the product surfaces that must not change, a named progress oracle, and the
event that causes the run to pause. A phrase such as `all risks are gone`,
`everything is production ready`, `keep improving`, or `finish the backlog`
does not supply that contract. Freeze the risk/finding universe to a named
baseline and phase; newly discovered items are triaged separately and do not
silently enlarge the active Goal. If the host cannot represent or enforce the
contract, use an ordinary bounded task or plan instead of claiming native Goal
continuation conformance.

An already-active native Goal whose creation provenance cannot show an explicit
user request is a legacy/inferred Goal, not a user-created Goal. At the next
direct user turn, invalidate its pending automatic continuation and stop it at
the next safe boundary through the host's pause or cancel control when one is
available. If the host exposes no such control, perform no Goal-initiated
material action, report that host limitation, and do not manufacture
checkpoints to keep the Goal alive.

A replacement Goal for the same initiative does not erase its predecessor.
Carry forward the predecessor Goal ID, cumulative token/time usage, unchanged
attempt keys, unresolved counterevidence, and the reason for replacement. A
fresh counter or reworded objective is not a fresh attempt. If the host cannot
preserve this lineage, stop the predecessor and require a bounded new phase
rather than recreating an equivalent open Goal.

## Codex Native Goal Bridge

An explicit `/goal <objective>` request, an explicit request to use the official
Codex Goal, a direct delegated goal-setting request described above, or a
host-exposed active user-created native Goal activates this
workflow even when the prompt does not repeat the ordinary material-breadth and
continuity-risk wording. The explicit Goal request already establishes durable
continuation intent; it does not establish product scope, completion evidence,
or mutation authority.

On Codex, retain exactly one execution authority:

- the native Goal remains the host-owned persistence, usage-accounting, pause,
  resume, clear, and automatic scheduling carrier;
- the exact-session devrules workflow session owns the closed Phase Goal Card,
  mutation ledger, routed specialist rules, current criterion evidence, and
  completion obligations; and
- do not create a parallel devrules Goal state machine or copy native Goal
  counters into invented state merely to simulate an unavailable host bridge.

The Codex prompt hook routes an explicit Goal creation/use request to this
workflow. When a durable workflow overlay is needed, the Agent initializes it
explicitly and reads it by exact identity. Prompt and path hooks do not create,
extend or inject obligation records; ordinary replies require no such records.
The native Goal continuation owner retains its bound criteria and wait checks.
Pause, resume, clear, and native automatic turn scheduling remain host-owned.

Resolve the observed capability slice before claiming protection. Codex native
`goal.persistence@1` may be used when current evidence supports it;
`goal.continuation@1`, `goal.proof-gate@1`, external wait, managed run, latest-
user alignment interception, and native completion interception remain
degraded unless the host exposes and passes their conformance checks. The
workflow still supplies instruction, task-delta, routing, and independent Stop
instrumentation, but it must report this as a degraded bridge rather than
claiming that devrules controls the native scheduler.

For this degraded Codex boundary, the prompt hook supplies a model-side
fail-closed anti-loop instruction: for the same blocked external or resource
action, allow at most one bounded diagnostic; when current acceptance evidence
and authoritative state remain unchanged, stop that action and emit one compact
wait report naming its owner and one resume condition. This instruction does not
pause the native Goal scheduler, upgrade `goal.continuation@1`, or create a
parallel Goal state machine; it is a bounded fallback, not mechanical host
enforcement.

If the slash-command path does not emit a prompt event, the always-resident
Codex entry must apply the same bridge as soon as the active native Goal becomes
visible. If neither prompt nor active-Goal provenance is observable, do not
infer a user-created Goal and do not launch material work from it.

## Native Goal Turn Discipline

Measured Codex Desktop behavior (2026-09): host Goal continuation turns do not
emit `UserPromptSubmit`. Inside such a turn the only DevRules hooks that run are
SessionStart after compaction, tool hooks and Stop. The always-resident entry,
the compaction context and native tool context therefore carry these rules:

- A Goal continuation is not a new user message. Every earlier user message,
  including response annotations and corrections retained in compacted history,
  was already answered; apply it silently and never answer, apologize for or
  annotate it again. Native first-tool developer context reinforces this once;
  stale annotation replies never create visible Stop feedback.
- An empty ready queue with an unmet terminal requirement admits one bounded
  planning slice only within the remaining continuation budget. It cannot
  replenish that budget by inventing a phase, plan item or evidence artifact
  (see `rules/goal-first-autonomous-continuation.md`).
- Progress is a product change. Receipts, readbacks, evidence notes, audits,
  governance commands and re-checks of unchanged outside state are not. After
  three host Goal turns with unchanged product files the configurable Stop
  fuse (`hooks/codex-goal-product-stall.mjs`) records a would-block event in
  default shadow mode. Enforce mode delivers private repair context on the next
  observed native turn; continue safe executable requirements. Counts alone
  grant no pause/block authority. Host APIs retain their own conditions and
  readback proves a stopped Goal. Private repair context is delivered at most
  twice per episode; the hook cannot terminate the Goal.
- `goalFuse` also bounds same-reason WAIT repetition (2), elapsed parking
  (90 minutes), and external-condition probes after a WAIT (more than 8 in
  30 minutes without product progress). Default strict classes are device-probe,
  publish-gate, xcresult and network; git-read/devrules-cli have no default budget.
  `goalFuse.probeLimits` configures classes independently; exact metadata reads
  are exempt. A fresh probe state
  readback can reset WAIT repetition, never the product stagnation budget.
- Visual/experience acceptance includes a human or supervisor screenshot
  checkpoint before more unattended iteration. At roughly 1 GB of transcript
  or more than 40 compactions, checkpoint and rotate through the existing
  authorized transition workflow; a changed topic starts a new thread. These
  are review checkpoints, not automatic thread-creation authority.
- A blocker pauses its requirement, not the Goal. Mark the host Goal `blocked`
  only when no Agent-executable requirement remains; repair environment faults
  directly; treat unreadable host settings such as the model as advisory.
- Inside a standing initiative, a status or side question, comment, annotation
  or inserted bounded request is handled in-line and keeps the initiative. Only
  a pause, a read-only, review-first or no-implement limit, a phase-only
  narrowing or a new explicit initiative changes it.
- Continuity recovery reads the transcript head for identity and a bounded tail
  (64 MiB) whose latest compaction carries the retained user history, so
  multi-gigabyte Goal transcripts stay recoverable. Authority outside that window
  is never guessed.
- A missing, stale or completed DevRules overlay withholds its own context but
  never stops the host Goal turn. Only a recorded fuse, wait or host resource
  limit vetoes it.

The devrules-owned Goal (Pi; DeepSeek Harness through the same kernel) applies
the same discipline from its own runtime: the kernel continuation prompt and
the Pi system context carry the replay guard, execution discipline and user
message ledger; only continuation-driven runs spend the no-progress window; an
explicit resume, including a direct "继续/continue" message, resumes a stopped
Goal with a fresh bounded window; and `create_goal` rejects acceptance criteria
that merely restate the objective.

## Phase Exit And Native Goal Completion

Initiative owns the authorized finite terminal outcome. Phase owns one
observable acceptance boundary. Native Goal is a host execution carrier, not a
third product plan and not necessarily one Goal per phase. The work plan still
owns the next implementation steps. Bind each phase to stable project-native
work/criterion IDs; a conversation-only phase name or stale summary is not a
second source of progress.

For a finite authorized outcome spanning related phases, prefer one native Goal
whose stopping condition is that outcome; keep one bounded Phase Goal Card
active at a time. Do not shrink the native objective to the easiest current
phase, and do not turn it into an open-ended backlog. If the user authorizes
only one phase, retain that limit. Separate phase Goals remain valid when their
boundaries help execution, but their completion never proves the Initiative.

At each accepted phase exit, before ending the turn or completing a Goal:

1. Verify phase criteria against current source/candidate evidence and resolve
   counterevidence. A host `complete` status supplies no acceptance proof.
2. Reread the authoritative terminal contract, work graph, dependency/decision
   gates and progress; reconcile stale summaries and phase-to-work mappings.
   Reuse `project-lifecycle phase-exit` when that coordinator has the exact
   target and capability mapping; otherwise use the existing project-native
   owner. Do not initialize a competing plan merely to call this helper.
3. Distinguish accepted current phase, complete terminal target, actionable
   remaining work, planning reconciliation, and truthful wait. An empty ready
   queue is not terminal evidence. A default `project.continuable` target does
   not stand for an entire product; all mandatory terminal outcomes must map to
   the explicitly selected target. Deferred work and required external gates
   cannot be erased to obtain completion.
4. When cross-phase authority remains, select the nearest legal outcome and
   prepare its bounded card. Revalidate user intent, source/runtime identity,
   ownership and context before execution. Keep an initiative-scoped Goal
   active until its contract is satisfied; complete a phase-scoped Goal only
   after recording the Initiative's distinct next disposition.
5. Prepare any Goal replacement while the current turn is still running. After
   truthful completion of the old Goal, read back current host state and create
   at most one authorized successor. An ambiguous result requires readback,
   not blind recreation. Preserve lineage and unchanged-attempt accounting.
   Do not assume that marking a Goal complete triggers another turn. Without
   an evidenced host bridge, automatic replacement remains unguaranteed.

The Codex `workflow-liveness-runtime` projection observes acceptance privately
at Stop and adds compact developer context at the first tool of an exactly bound
native Goal turn. Its pending ticket is consumed only after that new turn is
observed. It emits no visible Stop continuation prompt, wakes no idle task and
never treats an active successor Goal as terminal acceptance. The native Goal
owns scheduling; ordinary Desktop continuation still requires a host-provided
same-task control connection. See `docs/codex-phase-continuation.md`.

Existing running tasks without an overlay are adopted at that same Stop boundary
after exact-session transcript recovery proves standing direct-user authority.
No reminder or new Goal is required. Resolve the existing source-of-truth
registry, native plan and current progress before choosing a successor; repair
missing planning in its current owner. Keep one owner per fact, with summaries
as references. A numeric phase label is not a DAG cursor. Changed sources
require reconciliation, and a verified native item advances the finite-plan
continuation allowance without erasing stall history. An old
paused/waiting/fused/completed state, a synthetic Goal instruction or a host
budget limit cannot establish fresh authority. See
`docs/codex-phase-continuation.md` for supported source shapes and the tested
upgrade path.

Every new direct user message invalidates an unconsumed transition decision,
not necessarily the standing Initiative authority. A status question permits
resumption after alignment; an analysis-only instruction limits this turn to
analysis. Recovery rereads canonical state and recomputes the decision rather
than replaying a saved side effect. Changed plans supersede only affected work
and evidence; renamed Goals, new phase labels and refreshed reports do not
reset a stall budget. A real terminal result emits no next work. Resource,
budget, context, contradiction or no-progress interruptions remain incomplete,
and never count as a terminal outcome or an inferred user pause.

Phase acceptance, native Goal completion and creation of another task are three
separate decisions. Use the existing handoff transaction only when a fresh task
is necessary and authorized. No second scheduler, native Goal state store or
implicit task creation is introduced by this workflow.

## Phase Goal Card

Keep exactly one active card:

```text
Initiative: <durable objective>
Proposal revision: <confirmed contract revision and confirmation reference>
Terminal condition and source revision: <finite accepted outcome>
Continuation intent: cross_phase | current_phase_only
Native Goal scope: initiative | phase | none
Phase ID: <stable bounded identifier>
Project-native work/criterion mapping: <canonical IDs, not a second backlog>
Phase outcome: <observable state this phase must create>
Criterion IDs: <criterion-1, criterion-2, ...>
Planned action: <next bounded execution tranche>
Scope delta: none | authorized | requires-user
Evidence required: <claim-appropriate checks and receipts>
Progress oracle: <criterion state transition this tranche can create>
Pause condition: <event that stops automatic continuation>
Exit boundary: <what ends this macro phase>
```

A macro phase changes the work's operating mode, acceptance authority, or
durable output boundary. Do not treat every file, command, chapter, test, or
small batch as a phase. Conversely, do not define a phase so broadly that it
contains several independently acceptable operating modes merely to avoid a
handoff. A phase label is a planning aid, not a task-creation trigger.

## Human-Turn And Execution-Generation Alignment

Every direct user message supersedes a pending automatic continuation ticket.
Before the first tool call and again before the final response, bind the current
turn to the newest user outcome, questions, corrections, and requested action.
An earlier plan or completion sentence may be reused only when it still answers
that newest turn; replaying a prior final answer for a different prompt is a
failed turn, not a concise response.

Role-labeled `user` messages may include host-generated browser context, hook
prompts, delegation envelopes, plugin catalogs, annotations, and other injected
scaffolding. They are execution context, not direct-user authority. Prefer
explicit provenance from the host; otherwise recognize the governed wrappers
and keep the newest human-authored request distinct. A synthetic context block
must never displace or reinterpret the latest direct correction.

Track each direct user correction through an explicit lifecycle:
`active -> incorporated -> closed` or `active -> superseded`. The host-neutral
user message ledger (`hooks/user-directive-ledger.mjs`) persists this per
session as `open -> answered -> closed` with timestamps and no message text:
Codex and Claude Code keep a private per-session file, Pi keeps
`devrules-directive` session entries. It is shown after compaction and on every
devrules-owned Goal continuation. Incorporation
updates the active contract, invariant, or non-goal and records the evidence
that closed it. A closed correction remains binding, but it must not be reused
as the headline of later final responses, counted as new progress, or used as
an automatic-continuation trigger unless fresh evidence violates it or the
current criterion directly exercises it. Every final response leads with the
current criterion transition. If no transition occurred, enter the truthful
pause or wait state instead of replaying an older correction.

Treat a detectable host, model, reasoning-effort, or execution-generation
change as a continuity discontinuity. Record the before/after identity and the
change source when the host exposes them, rebuild the alignment receipt from
the newest direct user turn and authoritative project evidence, and explicitly
mark the source `unknown` when the event schema cannot identify who initiated
the change. A model change may explain a behavior shift, but it does not by
itself prove either a downgrade or the root cause of a bad result.

When the newest prompt digest differs from the prompt answered by the previous
final response, an identical or materially unrelated replay is a stale-output
failure. Do not publish it. Rebuild the final response from the current turn's
requested outcomes and fresh execution evidence.

## Mutation Ledger

Before the first material mutation in a multi-stage or long-horizon task,
capture the repository/source revision, the starting dirty-path snapshot, the
task-owned change surface, protected user-visible invariants, and explicit
non-goals. Use the repository's existing task-delta lifecycle when available;
do not create a parallel plan document. A clean commit alone is insufficient
when the worktree already contains user or other-task changes.

Bookkeeping is not acceptance progress. Run mutation-ledger and task-delta
readbacks with a bounded attempt; if a helper stalls, stop that helper, preserve
the last durable checkpoint, and use direct Git/checkpoint evidence while the
helper is diagnosed. Never keep refreshing or summarizing protocol state merely
to make the execution look active.

After every material tranche and after compaction or handoff, reconcile the
current changed paths against that starting snapshot. Each task-owned path or
user-visible behavior change must map to an active criterion and a recorded
reason. Preserve pre-existing changes byte-for-byte unless the user explicitly
put them in scope. An unexplained task-added path or product behavior is scope
drift; stop that tranche and recover only the task-owned delta through a
reviewable, reversible operation.

A direct report of a material regression, data loss, broken navigation,
runtime failure, or unexplained user-visible change is hard counterevidence
against the current execution generation. Freeze further broad mutation,
preserve the current bytes, compare against the recorded baseline, and enter a
bounded recovery tranche. Passing static checks, generated receipts, or an
updated audit board do not clear this freeze; the reported behavior must be
reproduced or disproved through a capable observation method and the
task-owned regression must be repaired or reversibly isolated.

## Alignment Receipt

Immediately before each material execution tranche, and again after resume,
compaction, handoff, user correction, source revision, or material
counterevidence, validate:

1. the initiative objective digest still matches the current anchor;
2. the Phase ID is still active;
3. every cited criterion ID exists in the active contract;
4. the planned action advances those criteria;
5. the scope delta is `none` or already `authorized`;
6. the required authority and specialist workflow are present.

Record the receipt through the native Goal checkpoint surface when one is
active and supports these fields. Pi and the maintained DeepSeek Harness
adapter require the objective digest, Phase ID, criterion IDs, planned action,
and scope delta. Codex and hosts without that structured checkpoint surface
must carry the same receipt in their plan, workflow session, or continuation
snapshot. A checkpoint without a current alignment receipt does not reset a
stall guard and is not proof of goal progress.

Tool calls, files, checkpoints, changed wording, elapsed time, and generated
status documents do not reset a continuation stall budget. For native Codex Goal accounting only effective configured product-path bytes
or a direct human message do. Evidence references, plan-item verification and
new phase IDs do not replenish the continuation window. The optional growing
passed-test-set interface is reserved and disabled in v1. Other Goal runtimes
retain their causal-attempt accounting. The causal attempt key contains the
blocked action, current hypothesis, relevant input revision, observed state,
and required resource state; it excludes wording, timestamps, retry counters,
and generic activity. The third causally unchanged no-evidence turn requires diagnosis and a
different executable approach in those runtimes. Counts alone cannot pause
the Goal; continue independent unmet requirements while an exact action waits. Native
Codex uses the project-explicit `goalFuse.noProgressTurns` value (default 3).

Progress is a semantic transition in an active criterion, not the production
of another artifact. A new timestamp, file path, hash, receipt, summary, or
device readback that establishes only the same fact is evidence-identical and
records no progress. Schedule automatic continuation only when one named next
action can plausibly change a current criterion's state; otherwise pause or
wait on its exact resume condition.

Persist the no-evidence count and its last qualifying evidence identity in the
Goal event lineage. Reconstruction, compaction, reload, model change, pause,
blocked status, or equivalent Goal recreation must not reset it implicitly.
For native Codex Goals only a product-path content transition or a direct human
message opens a fresh progress window; evidence artifacts and new plan items
never grant more automatic turns. Other Goal runtimes retain the causal-attempt
and explicit-resume contract. Turns that answer a direct user message do not spend it. Each new causal attempt receives the same bounded fuse; it is
not permission to cycle superficial variants.

A blocker whose next state requires deliberate foreground human presence enters
`awaiting-user-presence` on its first truthful observation after independent
work is exhausted. Name one resume condition and schedule no retry or poll.
This immediate wait is distinct from the three-observation evidence required
for terminal `blocked`.

Keep one canonical current ledger and one receipt per distinct observed state.
An unchanged provider readback, hash refresh, report rewrite, timestamped copy,
or execution-board regeneration reuses the existing identity and records no
progress. Control-plane churn must not invalidate unchanged product evidence or
create more work merely because another artifact now exists.

Side inquiries, opportunistic cleanups, and newly discovered improvements may
inform the plan but do not replace the active card. Route them through their
own bounded lane, defer them, or record them as follow-up work unless they are
necessary for an active criterion. Repeated work that cannot map to an active
criterion is drift, not persistence.

Do not convert an advisory review, internal checkpoint, quality check, or
already-authorized routine action into a user approval gate. Ask once only when
the next exact action crosses a retained Production, destructive, financial,
credential/privacy, external-contact, compatibility-breaking, or materially
expanded scope boundary. A full-access host mode removes routine technical
permission prompts but never broadens the task itself.

## Context And Task Boundaries

Within one coherent macro phase, compact or refresh the task when context
pressure materially harms precision. Rebuild the alignment receipt from
authoritative sources after compaction instead of trusting a summary alone.
For structured continuation use the read-only `devrules context handoff-build`
and `handoff-check` surfaces described in `docs/context-handoff-efficiency.md`.
Maintain requirements, user corrections, failures, workspace identity and
cumulative accounting in the existing task/phase artifact. Rebuild from current
authorities; never reset stalls or retry unchanged failed inputs by renaming a
task. `context capacity` predicts next-work plus handoff headroom; it is advisory
and cannot establish an empirically optimal threshold or creation authority.

At an accepted macro-phase boundary, first re-check the applicability gate. If
the remaining work is now a bounded package or fits one coherent task, keep it
under the existing initiative task and do not manufacture a successor. If a
fresh task is genuinely warranted, prepare a compact continuation snapshot:

- initiative anchor and objective digest;
- completed and active Phase IDs;
- criterion status with exact current evidence;
- authoritative source and repository revisions;
- user corrections and approved scope deltas;
- unresolved risks, external blockers, and the next Phase Goal Card.

Create or hand off to a fresh task only when the user has authorized task
creation, the continuity-risk gate still passes, and the host exposes that
capability. The original initiative task remains the stable anchor; a phase
task is an execution container, not a new initiative and not a reason to
recursively create another phase task. Carry one sanitized compact payload and
the anchor identity. Otherwise keep the accepted phase evidence under the
anchor. Revalidate scope, source/runtime identity, ownership and context
capacity; an already-authorized next phase may continue in-session when those
checks support reliable execution. Stop at the boundary only when a fresh task
is necessary and unavailable or unauthorized. Never create a task implicitly.

## Acceptance Audit

For a product with an operable user surface, enter
`product-experience-review.md` at the first representative journey, before
dependent expansion, after material interaction changes, and on cross-attempt
no-outcome drift. Use independent first-use observations and a criterion
challenge; the producer's own narrative is not external acceptance. Feed the
result into the existing lifecycle next-work boundary. Preserve this workflow's
native Goal capability limitations; an initialized local experience gate does
not establish control of a host-native scheduler.

Before claiming a phase or initiative complete:

- audit every criterion individually;
- distinguish observed outcome evidence from generated records;
- reconcile material counterevidence;
- run the applicable specialist tests, review, and release gates;
- confirm that the final delta matches the initiative anchor and non-goals;
- confirm that the response answers every material question in the newest
  direct user turn rather than an earlier prompt;
- reconcile task-owned changed paths against the starting dirty snapshot and
  report any unresolved ownership;
- report anything unverified and the exact residual risk.

If work remains, preserve the same initiative identity and continue from the
next bounded card. A budget or usage stop is an operational interruption, never
acceptance evidence.
