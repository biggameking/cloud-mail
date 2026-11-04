---
description: Ratchet rule requiring each code change to preserve or improve code health.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Change Health

Every code change must leave the touched system no harder to understand,
change, test, or operate than before. Perfection is not required; negative
health drift is not accepted silently.

## Change Classification

For a non-local change or an evidenced health-pressure review, identify whether
the change will:

- reuse an existing responsibility;
- extend an existing public boundary;
- replace an obsolete path;
- merge duplicated behavior;
- isolate a provider, platform, or side effect;
- refactor a pressured boundary before adding behavior.

A clear local change proceeds without this classification when the
responsibility is evident and no structural debt is added.

## Supporting Change Admission

The canonical admission and safety boundary for fallbacks, guards, retries,
configuration, abstraction, compatibility, tests, and gates lives in
`workflows/code-change.md`. Health review must reject a supporting change that
cannot name one of those current admission facts. It must also reject
"simplification" that removes contract-required validation, trust-boundary
checks, authorization, data-integrity protection, or visible crash/error
handling.

## No-Patch Ratchet

- Reproduce failures and identify the root cause before changing behavior.
- Do not stack a new condition, fallback, retry, flag, cache, or duplicate state
  on top of an unexplained design problem.
- When another special case appears for the same concept, reconsider the data
  representation or owning boundary.
- Delete superseded paths in the same change, or record a bounded migration and
  deletion condition.
- Separate behavior-preserving refactoring from feature/bug behavior when the
  combined diff would hide either one.
- Keep changes self-contained and reviewable. Line count is not the goal; one
  coherent intent is.
- Treat the smallest root-cause repair needed to clear an applicable task gate
  as part of the coherent change. Do not use “unrelated cleanup” as a reason to
  abandon a repairable blocker; keep that repair bounded to the failed
  prerequisite or behavior owner.
- Treat numeric size and complexity budgets as review signals, not automatic
  refactor orders. Prefer a documented cohesive exception over artificial
  splitting, compressed readability, duplicated glue, or lost behavior.

## Legacy Debt

Do not require an unrelated whole-repository cleanup before useful work. Apply
an incremental ratchet:

- no new lint or type errors;
- no new dependency cycle or forbidden cross-boundary import;
- no increase in an over-budget file without an explicit exception;
- no duplicated business rule or silent failure path;
- touched complexity stays level or decreases unless the added behavior and
  verification justify it;
- new files and modules meet the current standard immediately.

## Completion Gate

Before declaring completion:

1. Review the final diff for accidental scope and dead paths.
2. Run the closest relevant checks and read fresh output.
3. Run the repository's code-health audit only when it is an applicable project
   gate or current evidence shows touched-file health pressure.
4. Confirm changed comments, tests, contracts, and README anchors match the new
   shape; do not inventory untouched surfaces.
5. Report material accepted exceptions, unverified affected surfaces, and any
   explicit follow-up.

An emergency containment may temporarily violate the normal shape only when
the user impact requires it, the root cause is understood, the containment is
visible, and the real correction has an owner and exit condition.
