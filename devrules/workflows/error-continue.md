---
description: Create one compact continuation snapshot for same-phase recovery or a fresh-task handoff after an accepted macro phase when the lifecycle owner requires one.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Continuation Snapshot Workflow

Use this workflow when a compact durable snapshot will make continuation safer:
a session is interrupted, context needs refreshing, responsibility changes, the
user requests a handoff, or another Agent needs to continue without rereading
the full history. It can support a completed macro-phase transition under
`product-development-lifecycle.md`, which decides whether the next phase
continues in-session or needs a fresh task; a phase boundary alone neither
requires nor authorizes a new task.

## Core Principle

The snapshot is a recovery and transition artifact, not a second architecture
document. Preserve the minimum durable context needed to continue safely:
initiative anchor, direct requirements, current phase goal and revisions,
decisions, repository state, authoritative sources, touched files,
verification, risks, and exact next actions.

A snapshot never manufactures completion. Distinguish the product transition
from the context strategy:

- **same-phase continuation:** the current phase is incomplete and continuation
  resumes the same goal, either in place or elsewhere;
- **next-phase lifecycle handoff:** the current phase passed its declared
  acceptance evidence and the lifecycle owner chose a fresh successor task for
  the next outcome;
- **same-phase recovery handoff:** context or responsibility moves to another
  task or Agent without changing phase identity or acceptance.

A fresh continuation is not a clean-room diagnostic run. Continuation preserves
accepted decisions, completed work, repository state, and next actions so a
successor can resume efficiently. Clean-room diagnosis under
`debug-root-cause.md` intentionally suppresses prior interpretations, failed
patch history, Debug-case memory, and the parent transcript while preserving
only a digest-bound problem fact packet. Do not use this snapshot as the D1 or
D2 packet, and do not treat a new task created by this workflow as proof that
clean-room context isolation occurred.

## Trigger

- The user asks to continue later or hand off the work.
- The conversation is close to losing context.
- The task has meaningful partial implementation that should not be rediscovered.
- A workflow, bug investigation, or refactor needs a durable checkpoint.
- A product-development macro phase passed and another authorized phase
  remains; this is the canonical lifecycle phase-handoff trigger.
- The current task context has become unwieldy even though its phase is not
  complete.
- The Agent detects lost direction, repeated unchanged work, or a mismatch
  between the plan, requirements, evidence, and current diff. Recover the
  nearest unmet outcome through `product-direction-recovery.md` first; create a
  snapshot only when it improves precision or continuity.

## Output Location

Prefer the host's task/goal handoff and the private devrules lifecycle handoff
registry. They preserve continuation without adding project documents. When a
tracked artifact is genuinely required, update a project-specific tracker that
already owns the initiative.

Create `docs/<task-name>-continuation.md` only as a last-resort cross-session,
cross-device, or cross-tool handoff when no host/private record can carry the
required state. Mark its owner, active phase, handoff target, and removal
condition. After the receiver confirms entry, extract any durable decision or
evidence into its canonical owner and delete the snapshot. Routine session
notes, ordinary task plans, and completed checklists do not belong in tracked
`docs/` or durable project memory.

## Snapshot Structure

Use the following sections. Mark lifecycle or technology-specific sections as
`Not applicable` when they do not fit the task.

```markdown
# <Task Name> Continuation Snapshot

## Initiative And Goal
- Stable initiative anchor and intended users.
- Latest direct requirements, corrections, and unresolved product gaps.
- Current phase outcome, meaningful goal revision, and why it changed.
- Active non-goals, constraints, and protected decisions.

## Lifecycle Context
- Phase profile and authoritative source:
- Continuation kind: same-phase recovery / next-phase lifecycle handoff / non-lifecycle recovery
- Continuation intent: continue across accepted phases / current phase only
- Same-phase context strategy: continue same task / compact in place / recovery handoff
- Lifecycle transition: none / fresh-task phase handoff
- Current task and host capability identity, when observable:
- Current Git identity and selected devrules runtime identity:
- Successor revalidation required: Git / devrules runtime / Project Truth / phase entry evidence
- Managed orchestration, when active: main task ID and core responsibilities;
  registry path; anchor/plan revisions; executor lane IDs, themes, task IDs,
  states, active work item, and queued work item IDs
- Completed or current phase ID and name:
- Phase Goal Card:
- Acceptance evidence or matrix, when useful:
- Exit evidence status by criterion: passed / failed / deferred / N/A, with reasons
- Next phase candidate:
- Next-phase Phase Goal Card and acceptance evidence:

## Current State
- What is already implemented or discovered.
- What is partially complete.
- What is intentionally untouched.

## Repository State
- Repository and worktree:
- Branch:
- HEAD commit:
- Upstream and ahead/behind:
- Clean/dirty state and exact owned changes:
- Last coherent commit/push or release identity:

## Authoritative Sources
| Source | Authority | What the next task must read |
|--------|-----------|------------------------------|
| `path/to/source` | PRD / execution plan / design / architecture / stage gate / other | concise scope |

## Decisions
- YYYY-MM-DD - Decision title: reason and tradeoff.

## Files And Areas
| Path | Status | Notes |
|------|--------|-------|
| `path/to/file` | changed / inspected / planned | concise note |

## Domain Notes
- Data model, API, UI, CLI, mobile, desktop, infra, or package details that matter.
- Use `Not applicable` for irrelevant domains.

## Verification
- Commands run and result.
- Manual checks performed.
- Checks still needed.
- Phase exit criteria and their exact evidence.

## Risks
- Known uncertainty.
- Integration concern.
- Integration, versioning, or data transition issue.
- Protected action, owner, and unblocking evidence for any real blocker.

## Next Task Entry
- Required same-phase or next-outcome entry conditions.
- First bounded outcome and acceptance evidence. A next-phase outcome begins in
  the confirmed fresh task; same-phase recovery may resume in place.
- [ ] First concrete next step.
- [ ] Second concrete next step.

## Ready-To-Use Continuation Prompt
Continue `<initiative>` using this snapshot as compact authority. Read
`<authoritative sources>`, verify repository state against `<branch/SHA>`, and
resume `<phase ID/name or next accepted phase>`. Run
`devrules location audit --json`, reconcile its selected runtime and current
Project Truth with the recorded identities, then revalidate `<entry evidence>`.
Goal: `<outcome>`. Latest direct requirements: `<requirements>`. Acceptance
evidence: `<evidence>`. Preserve `<decisions/non-goals>`. Run `<checks>`. Stop
and create the next lifecycle phase handoff before executing another accepted
macro phase.
```

## Steps

1. Reconstruct the initiative anchor, latest direct requirements and
   corrections, current goal, meaningful goal revisions, done criteria, and
   applicable Phase Goal Card from the latest repository evidence.
2. Decide whether the work resumes the same phase or starts an accepted next
   phase. Choose in-place recovery versus recovery handoff only for the same
   phase; an accepted next phase uses the lifecycle fresh-task handoff. Never
   advance a failed phase by changing its label or moving context.
3. Read the current Git state. Record the exact branch and full HEAD SHA when
   available; distinguish committed/pushed state from local owned or unrelated
   work without copying secrets or machine-only noise.
4. Name the few authoritative sources the next task must read. Do not paste
   their full bodies into the snapshot.
5. Record decisions only when they will prevent future re-litigation.
6. List touched files and directories with status, not full code dumps.
7. Include only domain notes that are relevant to the repository.
8. Record verification and phase-exit evidence with exact commands when
   available. Mark unverified claims honestly.
9. For an accepted next phase, derive its Phase Goal Card and proportionate
   acceptance evidence from the initiative anchor, unresolved requirements,
   current evidence, and authoritative roadmap. Do not make later work
   rediscover its target.
10. End with entry conditions, concrete next actions, and one continuation
    prompt for same-phase recovery or a confirmed fresh successor.

## Choose Same-Phase Recovery Or Lifecycle Dispatch

The initiative's continuation intent and the task's context strategy are
different decisions:

- **Continue same task** when the current phase, anchor, evidence, ownership,
  and next action remain clear.
- **Compact in place** when accumulated detail is the problem. Use this
  snapshot as the new compact authority without creating another task.
- **Same-phase recovery handoff** when the user requested it, another owner or
  authority takes over, or context pressure materially threatens precision.
- **Next-phase lifecycle handoff** when an accepted macro phase has another
  authorized phase remaining and `product-development-lifecycle.md` finds that
  it cannot continue reliably in-session (actual context pressure, isolation,
  or ownership transfer).

When a handoff is the chosen strategy and the Agent surface exposes task
creation or handoff:

1. Prefer a compact snapshot over a full-transcript fork.
2. Set the successor goal to the same-phase recovery or next accepted outcome
   and carry only the acceptance evidence needed to enter it.
3. Deliver authoritative-source pointers, exact Git identity, direct
   requirements, meaningful goal revisions, decisions, risks, and the first
   bounded action.
4. Confirm the host-returned task identifier and goal before claiming the
   handoff exists.

For a next-phase lifecycle handoff, prefer one fresh successor over a
full-transcript fork. Create it only under the lifecycle gate: the user has
authorized task creation and the host exposes it
(`long-horizon-goal-continuity.md`). Then confirm the returned task identifier
and goal before completing the current task. Do not ask the user to copy, paste, or
recreate a task the host can create under that authority. The cross-phase
instruction alone does not authorize task creation, protected actions, or
unresolved material decisions.

"Host supports task creation" means both that the capability is technically
exposed and that the current surface policy plus user authority allow it now.
A tool that requires an explicit new-task request remains unavailable until
that request exists; its mere presence is not authorization.

For an Agent surface that can execute local commands, make that sequence
idempotent through the existing lifecycle adapter:

1. `devrules lifecycle handoff dispatch --input <snapshot-json> --apply --json`
   persists one dispatch receipt and returns at most one semantic host action.
2. Invoke the surface's task-creation capability only when that result contains
   `hostAction`; never reconstruct an action from prose or repeat an unchanged
   dispatch.
3. Record the exact returned task identifier and goal with `devrules lifecycle
   handoff confirm --input <host-result-json> --apply --json`, or record an
   unavailable, failed, or ambiguous host outcome with `defer`.
4. In the confirmed successor, run `devrules lifecycle handoff enter --input
   <observed-entry-json> --apply --json` before mutation. Revalidate ordinary
   Git/runtime/truth/phase-goal drift with affected evidence; stop on a wrong
   repository, continuation artifact, task identifier, or successor goal.

The adapter's private state is a side-effect and attempt receipt, not a fourth
goal layer and not a replacement for this compact snapshot. Pending attempt
keys are carried into `enter`, so unchanged provider, user-presence, resource,
or local-failure attempts cannot regain permission merely because the task is
fresh. Only the existing one-shot machine-issued `resource-ready` reservation
may resume an unchanged resource attempt, and entry consumes it once.

The same transaction supports context-pressure recovery inside an unfinished
phase with `continuationIntent=same_phase`. Retain current/next phase identity
and the canonical objective, use `acceptance=null`, and carry the structured
packet plus a capacity observation recommending handoff at a safe boundary.
It never fabricates phase acceptance or resets failures/counters. Missing or
failed host creation retains current work; ambiguous creation suspends the
transfer without a second request and accepts later exact confirmation. Fresh
availability can admit the first creation only if none was emitted before,
retaining the same record and carried state. The existing host/user creation authority
and native Goal capability limits still apply. The full input and entry
contract is in `docs/context-handoff-efficiency.md`.

For same-phase recovery, do not create a new task merely because the host can;
continue or compact in place while that remains precise. When the lifecycle
gate supports in-session continuation, continue the next phase in the same task.
If next-phase task creation is unavailable when a fresh task is necessary,
present the ready continuation prompt, name the capability limitation, and
finish the accepted current phase without beginning the successor phase. A new context reduces context; it never changes
acceptance status.

## Safety Rules

- Do not invent completed work.
- Do not call a phase passed when any required exit evidence is failed,
  deferred without acceptance, or unverified.
- Do not quote private or credential-like content.
- Record secret references or variable names, never values.
- Preserve unrelated work and state its ownership without absorbing it into the
  handoff.
- Automatic task creation does not broaden product scope or authorize protected
  external actions.
- Do not require database, frontend, TypeScript, hooks, or deployment sections unless they apply.
- Prefer short, durable facts over narrative.

## Memory Update

After creating a durable continuation file, add a one-line pointer to
`devrules/memory/interaction-log.md` when the project has a devrules instance.
Do not create a second memory entry solely because the same snapshot was used
for an in-place refresh or delivered to a confirmed handoff.
