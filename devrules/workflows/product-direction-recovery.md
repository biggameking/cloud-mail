---
description: Recover product-development direction from durable intent, current product evidence, and the nearest unmet outcome without imposing a rigid retry state machine.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Product Direction Recovery

Use this workflow when product work appears to have lost traceability, begun
oscillating, repeated an unchanged attempt, or produced passing technical
checks while a real product gap remains. It complements
`product-development-lifecycle.md` and `rules/project-truth-continuity.md`.

The purpose is to restore useful Agent judgment, not replace it with arbitrary
counters, timers, or retry quotas. Semantic evidence chooses the next action;
the progress-convergence contract still makes one binary guarantee: the same
attempt key cannot execute twice without changed evidence, except once when it
consumes its machine-issued `resource-ready` reservation.

## Recognize A Real Recovery Need

Pause new mutation long enough to reset direction when one or more of these
conditions is materially supported:

- current work no longer maps to an active requirement, product gap, or
  acceptance item;
- the same hypothesis and action repeat without different evidence;
- implementation alternates between previously rejected approaches;
- the plan, current diff, and observed product state imply different outcomes;
- a recent direct correction or active non-goal is absent from the plan;
- technical checks pass, but an intended user journey or recorded gap remains
  unproven;
- the Agent cannot state the nearest unmet outcome or why the next mutation
  advances it.

Do not infer a loop from duration or repetition alone. A long build, an
evidence-gathering run, a legitimately repeated verification, or several
different root-cause experiments can remain healthy work.

## Evidence Reset

Recover the smallest evidence set needed to choose direction:

1. the current direct instruction and stable initiative anchor;
2. active requirements, preferences, external facts, causal constraints,
   non-goals, and unresolved conflicts from the compact project truth or
   authoritative current sources;
3. the current phase outcome and its observable acceptance evidence;
4. current product/runtime state, owned Git diff, and latest verification or
   failure evidence;
5. the present plan and any meaningful phase-goal revision.

When earlier conversations may contain a missing direct requirement and a
completed private index exists, the Agent may run:

```bash
devrules retrospective project-context --repo <repo> --limit <bounded-value> --json
```

That output is candidate evidence, not authority. Reconcile it with current
instructions, approved project sources, `project-truth.md`, code, runtime
behavior, and fresh verification. Do not start a private transcript backfill,
rewrite the ledger, or change authority, freshness, conflict, or satisfaction
status merely because recovery was triggered.

## Classify The Mismatch

Choose the explanation best supported by current evidence. More than one may
apply, but avoid inventing categories that do not alter the next action.

| Mismatch | Useful response |
| --- | --- |
| Work plan is stale | Replace or reorder the immediate plan; the Agent owns routine plan changes. |
| Phase goal is imprecise | Micro-adjust the observable phase outcome inside the initiative anchor and record only the meaningful revision. |
| Initiative or authorities conflict | Preserve both current authorities and ask the product owner for the material decision. |
| Implementation or evidence is defective | Diagnose the root cause, make the smallest coherent repair, and rerun the original affected gate. |
| Context has degraded | Refresh the plan or compact the evidence in place; use a handoff only when it materially improves precision or ownership. |
| Warning was a false alarm | Continue the current work and retain the evidence that shows why it is still advancing the outcome. |

Changing a label, phase number, task, timeout, or acceptance wording does not
resolve an implementation or evidence defect.

## Material Direction Rejection

A direct correction may reject a bounded detail or invalidate the governing
concept. Treat it as material when the user rejects the intended value,
interaction model, information story, visual strategy, quality bar, or another
premise from which several current outputs were derived. Do not wait for a
fixed number of rejections; decide from the semantic scope of the correction.

For a material rejection:

1. Stop further mutation or generation from the rejected concept.
2. Preserve the direct correction, active negative constraints, positive
   references, and any accepted unaffected work. Mark the rejected concept and
   its dependent plan, variants, and unaccepted outputs superseded; a new label
   does not make them a new direction.
3. Restate the user-visible outcome, why the old concept failed, the new
   governing mechanism or story, and falsifiable acceptance evidence. Inspect
   the current product and canonical specialist owner before proposing another
   concept.
4. Resume with the smallest representative proof of the rebuilt direction,
   then evaluate it against the new outcome and quality bar before producing
   all dependent outputs.

For a bounded correction, keep accepted foundations and repair only the active
part. The distinction is invalidation scope, not emotional wording: do not
discard unrelated accepted work, but do not keep applying local edits when the
premise that selected them has been rejected.

## Select The Recovery Action

1. Identify the nearest unmet product outcome that is still authorized.
2. State how the next bounded action closes that gap and what evidence can
   falsify success.
3. Revise the work plan freely, or micro-adjust the phase goal when the
   initiative anchor remains unchanged.
4. If retrying, change the hypothesis, input, instrumentation, implementation,
   evidence source, external state, or resource state. Do not repeat the same
   attempt key and call it progress. A queued device attempt may consume its
   one-shot `resource-ready` reservation without inventing a new key.
5. Run the smallest relevant verification, then compare the result with the
   actual product gap rather than only the edited files.
6. Continue safe in-scope work while recording any genuinely protected action,
   material decision, or unavailable external state separately.

There is no fixed recovery-attempt quota. Continue while each distinct attempt
key is evidence-bearing and remains inside scope and authority. If no safe
action can produce new evidence, stop mutation, enter the matching non-running
state from `rules/first-principles-development.md`, and name the exact resume
condition.

## Task And Phase Continuity

Recovery does not imply a failed phase, fresh task, or handoff. Continue in the
same task by default when the initiative anchor, owned changes, and next action
inside the current phase are clear.

- Compact in place when stale detail, not ownership, is the problem.
- Use `error-continue.md` when a durable snapshot improves recovery,
  interruption tolerance, or transfer.
- Handoff only when the user requests it, responsibility changes, or context
  pressure materially threatens precision.
- Keep phase acceptance separate: a context change never turns failed or
  unverified evidence into a pass.
- After an accepted real macro phase, return to
  `product-development-lifecycle.md` and create its compact fresh-task phase
  handoff before any next-phase implementation.

## Recovery Acceptance

Recovery is effective when:

- the current action is traceable to the initiative anchor and a live unmet
  requirement or acceptance item;
- direct corrections, active non-goals, current diff, and fresh evidence no
  longer contradict the plan;
- any phase-goal refinement remains inside product authority and has a concise
  evidence-based reason;
- the next action can produce meaningful new evidence;
- acceptance remains Agent-observable wherever practical, without adding a
  human sign-off gate for evidence the Agent can reliably inspect;
- context strategy was chosen for precision or ownership, not as a ritual or
  an escape from a failing gate.

Resume implementation once these conditions are sufficiently clear for the
actual risk. Do not demand a special recovery document, matrix, or approval
ceremony when a concise plan refresh is enough.
