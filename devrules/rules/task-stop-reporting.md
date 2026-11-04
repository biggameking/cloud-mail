---
description: End every task stop with a four-part summary — background, need, what was done, next step or closure — concise enough for Jax to act on.
ownership: shared
governs: agent
activation: always
enforcement: advisory
decision_owner: devrules
side_effects: none
escape_condition: Interactions with no task boundary (a quick question, one read-only lookup, a pure clarification exchange) need no stop summary.
escape_scope: rule-applicability
---


> **Enforcement declaration.** `advisory` here is deliberate and means the rule is
> followed by reading it, not blocked by a compiled gate. devrules' enforcement-truth
> audit treats `hard` and `gate` as claims that a compiled entry exists in
> `hooks/gate-registry.json`, and claiming one without it is exactly the gap that audit
> exists to find. Compile a gate first, then raise this declaration.
# Task-stop reporting

The reply that ends a task is also its handoff record. The owner reads it to decide; Jax
(the device resident operator) parses it when coordinating across sessions. Both must be
able to act without re-reading the transcript.

## Four parts, in order

1. **背景** — which repo/system and what the task was. One or two sentences.
2. **需求与原因** — why the task existed; the problem it solves or the feedback it acts on.
3. **实际做了什么** — the concrete outcome with evidence (paths, commands, test results), not a diary of attempts.
4. **下一步或收尾** — exactly one concrete next action and its owner, or an explicit statement that the task is closed. A bare "继续" is not a next step; a blocker names its resume condition, not just its symptom.

## Frequency boundary

One summary per task stop — not per message, not per tool batch. A long task reports at
stage boundaries (a phase lands, a blocker appears), not at every step. Keep it shorter
than the work it summarizes: if reading the summary is not cheaper than reading the
transcript, it is too long.

## Coordination-ready fields

- Name the target explicitly (repo path / system) — this is the key Jax uses for
  cross-session overlap detection (see
  [`parallel-session-coordination.md`](parallel-session-coordination.md)).
- State deliberate scope exclusions honestly, so the coordinating side knows what is
  intentionally left undone.
- Update the session title (`set_session_title`) at the same stop, so the /resume list
  stays a truthful index of active work.
