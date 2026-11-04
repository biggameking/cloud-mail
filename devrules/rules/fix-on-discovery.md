---
description: Fix a discovered defect in the same session, verify it, commit it, and report the numbers.
ownership: shared
governs: agent
activation: always
enforcement: advisory
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: docs/work-system-audit-remediation-2026-09.md
review_after: 2026-12-19
escape_condition: The finding needs product, security, funding or credential authority to resolve; surface it as a decision instead.
escape_scope: rule-applicability
---


> **Enforcement declaration.** `advisory` here is deliberate and means the rule is
> followed by reading it, not blocked by a compiled gate. devrules' enforcement-truth
> audit treats `hard` and `gate` as claims that a compiled entry exists in
> `hooks/gate-registry.json`, and claiming one without it is exactly the gap that audit
> exists to find. Compile a gate first, then raise this declaration.
# Fix on discovery

A defect found while making progress is fixed while making progress. Not asked about,
not queued, not "recorded for the user to raise later".

## In scope

- Code, script and configuration defects: cannot write, cannot read, fails silently,
  inconsistent defaults.
- Blocking constraints: the suite does not finish, a process does not exit, install or
  build fails, a dependency is unusable.
- **Bugs in the tooling itself** — local scripts, gates, checkers, CI equivalents.
- Documentation that contradicts the implementation.
- A missing local capability that makes the workflow impossible.
- **Pre-existing defects the current task exposed, even though it did not introduce them.**

## Discipline

1. Find the root cause. Do not ship a patch that merely appears to pass, and put the root
   cause in the commit message.
2. Verify immediately and record the **measured** difference, before and after. "Reads
   better" is not verification.
3. Commit and push in the same session (see `incremental-delivery-discipline`). Do not
   accumulate fixes for one later commit.
4. For tooling, prefer fixing the mechanism over the instance, so the next person does not
   have to remember.
5. Do not widen scope: fixing A is not licence to refactor B.

## The one exception: a decision that belongs to the user

Not fixing, but handing back explicitly, when the change:

- needs product, security, funding or credential authority to choose a direction;
- alters an existing contract or outward behaviour;
- needs credentials, an external account, or another party;
- conflicts with a safety boundary.

State "this is a decision that needs you", give the options and a recommendation, and
record it in the owning project's durable notes. Silently deferring is forbidden;
deciding on the user's behalf is also forbidden.
