---
description: Always-on index of the cross-cutting engineering invariants; read the named rule only when its trigger applies.
ownership: shared
governs: agent
activation: always
enforcement: advisory
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: docs/work-system-audit-remediation-2026-09.md
review_after: 2026-12-19
escape_condition: None; these are cross-cutting. A specific rule's escape condition applies to that rule only.
escape_scope: rule-applicability
---


> **Enforcement declaration.** `advisory` here is deliberate and means the rule is
> followed by reading it, not blocked by a compiled gate. devrules' enforcement-truth
> audit treats `hard` and `gate` as claims that a compiled entry exists in
> `hooks/gate-registry.json`, and claiming one without it is exactly the gap that audit
> exists to find. Compile a gate first, then raise this declaration.
# Cross-cutting invariants

Seven disciplines apply to essentially every piece of work regardless of domain, so they
would otherwise be selected by every route or by none. The index is always read; the rule
behind an entry is read only when its trigger applies.

| Rule | Trigger — read it when | What it settles |
|---|---|---|
| [`incremental-delivery-discipline.md`](incremental-delivery-discipline.md) | about to commit, push, or close out a session | granularity, message content, push in the same session, what must never enter history |
| [`fix-on-discovery.md`](fix-on-discovery.md) | a defect, inconsistency or blocker is found mid-task | fix it now, verify it, commit it; the one exception is a decision that belongs to the user |
| [`investigation-completeness.md`](investigation-completeness.md) | investigating an external source, or about to conclude something is absent | find the index first, enumerate the entry-point families, and bound the "not found" |
| [`no-over-engineering.md`](no-over-engineering.md) | choosing a frequency, concurrency, scope, retention or an abstraction | lowest setting that meets a stated need; timeliness comes from change detection, not frequency |
| [`failure-disclosure-and-reflection.md`](failure-disclosure-and-reflection.md) | something the agent did or claimed went wrong, or is about to be discovered by the user | say it first, in the reply, with cause, impact and prevention; fix and record the prevention in the same session |
| [`task-stop-reporting.md`](task-stop-reporting.md) | a task stops — completed, blocked, or waiting — or a stage boundary is reported | the four-part stop summary (背景， 需求与原因， 实际做了什么， 下一步或收尾)， its frequency boundary, and keeping the session title truthful |
| [`parallel-session-coordination.md`](parallel-session-coordination.md) | more than one conversation may be working on the same repo or system | check before duplicating, register scope via title + stop summary, route overlap to Jax for 分工 / 暂停其一 / 合并 |

## How to use an entry

1. Recognise the trigger in the work in front of you.
2. **Read that rule before acting**, rather than recalling it.
3. The rule states its own escape condition, which applies to that rule only and never
   widens another rule's scope.

## Why an index rather than routed leaves

Each routed node in the catalog must carry prompt patterns *and* benchmark-corpus evidence
proving it can be selected, because `routing-coverage-selftest` fails when a prompt-driven
route has no corpus case. These disciplines are not selected by the shape of a request;
they apply on every request. Encoding them as routes would either demand invented corpus
cases or push them into the non-prompt-driven set that the coverage contract reserves for
event- and path-driven entries. An always-read index with on-demand detail is the honest
fit.
