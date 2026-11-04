---
description: Admit only goal-relevant blocking conditions and require autonomous repair, delegation, evidence adaptation, or scoped waiting before terminal blocking.
ownership: shared
governs: agent
activation: always
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: regression:goal-autonomy-selftest; regression:goal-autonomy-boundary-selftest; regression:goal-orchestrator-selftest; regression:goal-progress-circuit-breaker-selftest; regression:autonomous-interruption-problem-closure-selftest; regression:autonomous-development-continuation-selftest; regression:workflow-wait-admission-selftest
review_after: 2026-11-29
escape_condition: none; every governed task may encounter an inferred condition or obstacle
escape_scope: rule-applicability
---

# Goal-First Autonomous Continuation

The user's actual outcome is the task anchor. Rules, plans, checks, role labels,
environment gaps, and implementation preferences serve that outcome; they do not
silently replace it with a broader or stricter definition of done.

This card owns three decisions. Each full contract is normative and lives in
`goal-first-autonomous-continuation/`; read it when its trigger applies.

1. **Blocking authority.** Only an explicit user requirement, a repository or
   platform contract governing the current phase, or a `safety-bottom-line.md`
   gate can block, and only when it directly protects the current outcome.
   Agent inference and internal roles (legal, QA, reviewer, approver) are
   advisory or Agent-performed. Before asking the user, apply the
   continue-reply test: if “continue” would add no decision, evidence, access,
   or authority, do the step now. Read `blocking-authority.md` before
   admitting a blocker, confirming a macro Goal, making user input a dependency,
   or narrowing a claim to missing environment evidence.
2. **Exhausted continuation.** An obstacle yields the next smallest action:
   repair, delegate, adapt evidence, defer only the criterion, use existing
   authority, continue independent work, wait for one named change, request
   exact authority once, and only then terminal block. Block the criterion,
   not the Goal. Read `continuation-exhaustion.md` before waiting, pausing,
   scheduling a continuation, declaring blocked, or finishing a Goal.
3. **Discovered-problem ownership.** Repair task-owned defects; repair admitted
   bounded adjacent defects in the same run; isolate and close different-owner
   bounded defects; report anything else only as its exact boundary. A
   mentioned verified problem needs one closed disposition. Read
   `discovered-problem-closure.md` before acting on a problem found mid-task.

A retained human boundary pauses only its exact protected action; unaffected
work continues and the request is made once.

Codex Goal budgets use project `devrules/config.json: goalFuse`. The
default is `shadow`: record only. Project `enforce` triggers diagnosis after
three comparable unchanged turns, two same-reason WAITs, 90 minutes parked,
or over eight repeats of one external probe in 30 minutes without product
progress after a WAIT is admitted. Identity binds tool, cwd and command;
known unchanged results are required, not just a shared category. First or missing observations require a
baseline, not a stalled-turn count. Unchanged files prompt diagnosis, not proof
that analysis or testing is a dead loop. Default strict classes: device-probe,
publish-gate, xcresult, network. git-read/devrules-cli have no default budget;
`goalFuse.probeLimits` overrides each class. Product bytes or direct human
messages reset budgets; evidence refs, phase IDs and verified plan items do not reset or replenish.
Passed-test growth is reserved but disabled in v1. Metadata-only reads are exempt.

An empty ready queue permits only a bounded next slice within the remaining
budget. Visual and experience acceptance needs a human or supervisor screenshot
review checkpoint before further unattended iteration; self-authored test or
capture receipts cannot substitute for that review. At about 1 GB of transcript
or more than 40 compactions, checkpoint and rotate the thread through the
existing authorized transition workflow; a changed topic starts a new thread.
These thresholds require host metadata or supervisor observation, not guesses.

The Codex Stop hook records configured fuse triggers privately. On the next
observed native Goal turn, tool-hook developer context directs the Agent to
diagnose and repair task-owned causes and continue every safe requirement.
Count thresholds alone authorize neither pausing nor blocking a native Goal:
`paused` requires the user's explicit request; `blocked` retains the native
external-blocker contract. Stop emits no visible continuation prompt and cannot
call the Goal API. Successful Goal-tool readback alone confirms a stopped Goal;
local noncompliance never proves the host stopped. At most two native repair
contexts are delivered per fuse episode, once per observed turn; Stop itself
spends no delivery allowance.
The device-global `goalFuse.mode=off` switch overrides project enforcement.


`first-principles-development.md` still owns causal reasoning,
`debug-root-cause.md` owns diagnosis and repair,
`agent-access-mode-authorization.md` owns reusable scoped authority,
`outcome-evidence-governance.md` owns truthful claim evidence, and
`safety-bottom-line.md` owns the narrow human hard gates. This rule does not
weaken or duplicate those owners.
