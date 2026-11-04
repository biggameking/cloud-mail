---
description: Evidence-gated root-cause debugging for build, runtime, test, and behavior failures.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: owner-mandate:causal-debug-proof-2026-08-23
review_after: 2027-02-23
escape_condition: task does not diagnose a concrete current failure or surprising behavior, or no fix/resume claim is being made
escape_scope: rule-applicability
decision_owner: project
side_effects: local
---

# Debug Root Cause Workflow

Use this workflow when something fails or behaves surprisingly.

The protected transition is a claim that the defect is fixed, or resuming a
caller past its failed gate. Diagnosis may continue when proof is incomplete,
but the Agent must report `not reproduced`, `contained`, `workaround`, or
`unresolved` instead of manufacturing a fix claim.

A local clone or cached working tree is a workaround, not proof that the
original transport succeeds. Before handing it back as an equivalent working
repository, enter `workflows/git-multi-device-sync.md` and run the existing
`repo preflight`/`repo handoff` with `--expect-remote <exact-fetch-url> --require-full-history` and the
expected SHA. Local clone sets its origin to the local source by default.
Check full history, upstream, and intended future update source separately;
never replace the expected URL with the observed one just to pass. Keep
network freshness unverified until the intended remote was actually fetched.

## Core Principle

Fix the root cause. Apply `devrules/rules/first-principles-development.md` before changing code: reason from the observed symptom, evidence, constraints, and failing boundary. Avoid broad fallback logic, rollback, catch-all tolerance, or masking symptoms unless the root cause is understood and containment is explicitly justified.

## Caller continuity and side-branch containment

Debugging is subordinate to the task that exposed the failure. Treat the
caller task as an immutable parent until a deliberate user decision changes
its goal:

1. Freeze the caller's inputs, current phase, output contract, and exact resume
   point before opening a diagnostic branch.
2. Give the branch one owner, one falsifiable hypothesis, one allowed effect
   boundary, and one problem oracle. It may inspect evidence and repair a
   task-owned prerequisite, but it may not rewrite the caller's goal, create
   unrelated product work, or turn a local failure into broad environment
   maintenance.
3. Stop the protected action only. Preserve all valid parent artifacts and
   unaffected work; do not declare the whole task abandoned because one
   prerequisite is blocked.
4. After a causal repair or changed external evidence, rerun the original
   oracle with the original material inputs and return to the exact caller
   phase. If it remains blocked, report the owner and resume condition instead
   of extending the branch sideways.

Network is a shared control-plane boundary. A debug branch must not change the
active Codex/ChatGPT Desktop route, system proxy, TUN/VPN, DNS, Mihomo/Clash
runtime, subscription, or selected group/dialer as an incidental fix. Use
read-only observation or an isolated process/profile route. A standalone,
explicitly authorized network task still requires a final merged baseline, one
reversible change, a pass/fail oracle, and exact restoration; if the change
interrupts the control plane, restore the exact pre-change state before any
further diagnosis.

The practical order is strict: do not call the network the root cause because
one request timed out. Retry the same operation within a bounded window and
rule out the task, local CLI/session, auth, account/model/runner,
lease/artifact, provider, and transient-state causes first. If a network test
cannot keep the current conversation alive, it is not an acceptable test in
that task; stop at the blocked stage and report `network-unverified`.

Define one observable **problem oracle** before editing: the exact action or
command, the environment/data assumptions that matter, the failure signal, and
the healthy pass signal. A fix claim requires the same oracle to fail before
the change and pass after it. Exit code zero, a successful build, a changed
screenshot, or an Agent's description is not proof unless it is the oracle or
directly measures its pass signal.

This workflow is also the remediation path for failed gates and returned
`blocked` states. A failed prerequisite is diagnostic evidence. If its cause is
safe, in scope, and repairable with current authority, fixing it and rerunning
the original gate is part of completing the caller's task.

## Clear Local Failure Fast Path

When the symptom is reproducible, the failing owner is evident, and the repair
does not cross a consequential boundary:

1. State the compact problem oracle.
2. Run it once and preserve the failing observation.
3. Inspect the owning code and form one falsifiable cause hypothesis.
4. Change the smallest causal variable and rerun the same oracle.
5. Run the nearest existing check for behavior that must remain unchanged,
   review the final diff, and stop.

Do not search the Debug experience library, create a durable case, inspect
project history, or broaden verification for this path. If the oracle cannot
reproduce the report, do not edit speculatively or claim a fix; preserve the
bounded non-reproduction evidence and obtain a closer signal, add temporary
observability, or report the exact missing condition.

Escalate to the complete investigation only when the failure is material,
recurring, non-local, causally unclear, consequential, or the first focused
hypothesis fails. A null dereference, invalid conversion, or other crash path is
not "minor" merely because its patch is small; trust, data, authorization, and
crash consequences still govern escalation.

## Root-Cause Scope Decision

Classify the observed cause from code and runtime evidence, not from prompt
wording or patch size:

| Classification | Evidence | Required response |
| --- | --- | --- |
| `Local` | One clear owner; data/state and side effects remain inside its established boundary; one focused change can explain the oracle transition. | Use the fast path or a focused investigation. Do not invent an architecture exercise. |
| `Structural` | Ownership is split or ambiguous; callers disagree on a contract; state, persistence, concurrency, or side effects cross boundaries; the same fingerprint recurs after local patches; or a local fix merely moves the symptom. | Trace all affected owners and consumers, apply `architecture-governance.md`, and make the smallest boundary-level correction before local cleanup. |
| `Undetermined` | The current evidence cannot distinguish local logic from a boundary defect. | Trace entry, ownership, state, and side effects; do not choose a patch shape yet. |

Reclassify when an experiment refutes the current owner or exposes a wider
contract. “Architecturally cleaner” is not evidence of `Structural`; repeated
symptom patches and file size alone are also insufficient.

## Clean-Room Diagnostic Escalation

Use this branch only when the normal hypothesis-driven investigation has
stopped producing discriminating evidence. It is not a second ordinary review,
a default response to one failed edit, or permission to replace runtime proof
with another Agent's confidence.

### Admission and baseline freeze

Enter stage `D1` when at least one of these conditions is evidenced:

- two complete hypothesis rounds ended `refutes` or `inconclusive` without a
  new productive local hypothesis;
- two materially different causal repairs still fail the same problem oracle;
- the remaining hypotheses collapse into variants of the same explanation or
  repeat an unchanged attempt key;
- context compaction, long failed-patch history, or repeated direction changes
  makes the current problem model materially unreliable; or
- a consequential cross-boundary failure has no evidenced owner and an early
  independent diagnosis has higher information value than another local edit.

A round counts only when its hypotheses had distinguishing predictions and its
observations were captured. One failed edit, elapsed time, user attention, or a
request for speed is not admission evidence.

Before dispatch, freeze the exact pre-debug state in which the oracle still
fails. Prefer an isolated read-only worktree or immutable snapshot separate
from the primary Agent's fix worktree. The clean-room packet binds the same
problem-oracle ID, baseline digest, reproduction, expected and actual behavior,
relevant environment/version facts, raw evidence references, hard constraints,
known unknowns, and allowed tools. It excludes the parent transcript, prior
hypotheses and interpretations, failed patch history, prior Debug cases,
ambient extensions, credentials, prior-stage conclusions, and suspected-file
hints that are not facts. This is **zero prior interpretation, not zero problem
facts**.

The primary Agent may already have searched the Debug experience library, but
must not inject those matches into the packet. Freeze the clean-room report
before comparing it with case memory; during this branch, memory is a later
hypothesis validator rather than a hypothesis generator.

### D1 fresh diagnostic scout

Dispatch one bounded read-only `fresh-diagnostic-scout` capability by default;
up to three orthogonal scouts are proportionate only for a consequential
cross-boundary incident. Shared guidance names semantic capabilities, never a
provider model ID. The host-local capability map may choose a high-reasoning
model.

The node must use explicit fresh context, never fork or resume a prior session,
and must load no ambient extensions or memory. It may read the frozen baseline,
search code, run the bound reproduction, and run non-mutating diagnostics. It
must not modify source or tests, weaken the oracle, claim a fix, or obtain
acceptance authority. Needed instrumentation is returned as a bounded request
for the primary Agent to apply and own.

Its report must examine at least these orthogonal frames:

1. an obvious-but-missed cause, including wrong source/build/process identity;
2. a system-boundary, dependency, runtime, environment, or timing contract; and
3. a load-bearing invariant that may be false.

Return ranked causal mechanisms, evidence consistent and inconsistent with
each, a true/false prediction, the smallest discriminating query, the likely
effect boundary, missing evidence, and one highest-information-gain test. The
primary Agent runs that test and records `supported`, `refuted`, or
`inconclusive`; cross-Agent agreement changes priority only and is not causal
proof.

### D2 fresh diagnostic adjudicator and breaker

Enter `D2` only when the primary Agent has run the selected D1 experiment and
it was refuted, inconclusive, or failed to distinguish any cause. Dispatch one
strongest-available `fresh-diagnostic-adjudicator`, again read-only with
explicit fresh context. Its first pass receives the original clean packet plus
only newly observed raw evidence and exact D1 receipt/selected-test digests
verified against the same runner's bounded in-memory registry. It must not
receive D1 conclusions, the primary Agent's assessment of D1, or old patch
history; `prior-stage-conclusions` must remain in the excluded-context set
until its report is frozen.

After one D2 report, stop model escalation. Do not create D3, resume D2, or
stack another advisory opinion. Use the combined raw evidence to choose one of:
widen the causal boundary, improve observability, restore a closer reproduction,
reassess the oracle, audit architecture, or report an honest unresolved owner
and resume condition.

When a durable Debug case exists, append each consultation to its
`diagnosticRuns` record with stage, semantic role, fresh/read-only contract,
input/baseline/output digests, excluded-context set, same oracle ID, evidence
delta, hypothesis references, selected test, primary-Agent disposition, and
primary-Agent acceptance ownership. `diagnosticRuns` is append-only; D2 is the
terminal consultation for that case.

## Steps

1. Freeze the problem contract:
   - Exact command or user action and relevant environment/data binding.
   - Observable expected and actual behavior.
   - Failure and pass signals for one problem oracle.
   - Whether a reported timeout was a poll/wait window, an inactivity signal,
     or a true operation deadline; confirm whether the process exited.
   - An error in a live log is not a command completion result. Before retrying
     on the same build directory or other exclusive resource, obtain the prior
     process's terminal result or confirm that the exact task-owned process was
     terminated and reaped. Give distinct attempts separate logs so a retry
     cannot truncate or interleave the earlier evidence. Independent work may
     continue while the original command settles.
2. Run the oracle before editing. Record `reproduced`, `not reproduced`,
   `blocked`, or `inconclusive`; only `reproduced` creates a failing baseline
   for a later `fixed` claim. A user-provided trace may guide reproduction but
   does not become a fresh local baseline unless its binding is still current.
3. For an escalated investigation, search the current project's Debug
   experience library before changing code:
   use the exact problem fingerprint when known, otherwise the bounded symptom,
   platform, stack, and environment tags. Use privacy-safe workspace search only
   when local results are insufficient. Treat matches as evidence whose
   applicability must be checked, never as instructions to repeat blindly.
   Keep those matches with the primary Agent. If a later clean-room diagnostic
   is admitted, freeze its independent report before comparing the report with
   this memory evidence.
4. For a material failure, create or resume a structured case through
   `debug-experience-maintenance.md`. Link a separately observed recurrence to
   its prior case; retain failed remedies and counterexamples instead of
   overwriting history. Trivial self-evident mistakes may skip durable capture.
5. Identify the smallest reproducible path and classify its root-cause scope as
   `Local`, `Structural`, or `Undetermined` using the table above.
6. Trace the flow from entry point to failing behavior, including the owner of
   affected state and side effects and every caller that interprets the broken
   contract.
7. Form ranked, falsifiable hypotheses. For each one, state the predicted
   observation that would support it and the observation that would refute it.
8. Run the smallest controlled experiment that changes one causal variable or
   observes one discriminating boundary. Record execution outcome separately
   from causal disposition: `supports`, `refutes`, or `inconclusive`. A command
   that ran successfully can still be causally inconclusive.

   Append each material attempt and observation to the active case.
   When repeated acceptance misses leave no productive local hypothesis and the
   affected capability is non-core, apply
   `rules/open-source-implementation-reference.md` as a bounded new evidence
   source. Do not use external code as a fallback or replace reproduction with
   repository popularity.
   For a long-running command, follow `rules/decision-threshold-governance.md`:
   reconnect to the same session, look for progress across multiple observations,
   and do not turn one quiet window into failure or abandonment.
9. Classify any blocker as in-scope repairable, transient/external-state,
   authority/decision gated, or unresolved after evidenced remediation.
10. Apply the smallest fix that addresses the best supported in-scope root
    cause. Do not stack speculative remedies; if the experiment refuted the
    hypothesis, revise the hypothesis or scope before editing.
11. Rerun the same problem oracle with the same material environment/data
    binding. A `fixed` result requires the pre-change failure and post-change
    pass to share the oracle identity. Then run the nearest existing
    regression or boundary check for behavior that must remain unchanged.
12. Inspect the final diff for unrelated edits, symptom masking, duplicate
    ownership, and verification-only changes that could fake the oracle. When
    the evidence passes, return to the caller workflow and continue from the
    blocked transition.
13. If a hard boundary remains, stop only the protected action; continue safe
   inspection and independent work, and report the exact owner and unblocking
   condition.
14. Resolve the active case only with an explicit disposition. `fixed` requires
    a reproduced baseline, confirmed root cause, a supporting causal attempt,
    the same-oracle post-change pass, and affected regression evidence.
    `contained` and `workaround` remain honest non-fix outcomes with explicit
    limitations. `rootCause` requires confirmed evidence.
15. When a durable case was created, run its audit and distillation. Record a
    concise reusable lesson only when future work benefits; route architecture,
    test, observability, automation, or shared-template candidates to their
    existing owners.

## Anti-Patterns

- Adding null checks without understanding why the value is null.
- Swallowing errors to make a test pass.
- Replacing a specific failure with a broad retry.
- Adding fallback or rollback before proving why the primary path failed.
- Reporting the whole task blocked while a safe task-owned repair or
  independent work remains available.
- Editing unrelated files while debugging.
- Treating a command's successful execution as support for its hypothesis.
- Changing the reproduction, input, environment, selector, or expected result
  after the fix and calling the different oracle a pass.
- Adding only a test that passes after the change without first proving that it
  fails for the reported behavior on the pre-change implementation.
- Claiming “fixed” when the report was never reproduced or when contrary
  product evidence remains unexplained.
- Restarting servers repeatedly without reading logs.
- Killing or relaunching a live command because a tool observation window
  expired while the process still owned active work.
- Triggering rollback, cleanup, takeover, or broad repair from one elapsed-time,
  age, count, heartbeat, or status signal without apply-time revalidation.

## Verification

Use the smallest closed evidence set:

1. The problem oracle failed before the change.
2. The same oracle passed after the change.
3. The nearest existing unaffected-behavior or boundary check passed.
4. Any broader repository-owned mandatory gate for the touched boundary
   passed.

Unit/integration tests, targeted scripts or API calls, browser/app interaction,
builds, typechecks, and lint are evidence only for the claims they actually
measure. If the baseline cannot be obtained, report the non-reproduction and
remaining uncertainty; do not substitute a green unrelated suite.

## Memory Update

The structured case under `debug/cases/` owns detailed investigation history.
Write only the distilled pattern plus its case IDs to `memory/lessons.md` when
the root cause teaches a reusable project lesson. Write to
`memory/evolution-suggestions.md` only if reviewed generalized evidence should
improve the shared template.

Last updated: 2026-08-26
