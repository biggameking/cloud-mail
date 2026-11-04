---
description: Detect overlapping work across parallel sessions on the same repo or system early, and coordinate (divide, pause one, converge) instead of duplicating.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
escape_condition: Sessions whose targets provably cannot overlap (disjoint repos, disjoint subsystems) need no extra check beyond Jax's normal tick.
escape_scope: rule-applicability
---


> **Enforcement declaration.** `advisory` here is deliberate and means the rule is
> followed by reading it, not blocked by a compiled gate. devrules' enforcement-truth
> audit treats `hard` and `gate` as claims that a compiled entry exists in
> `hooks/gate-registry.json`, and claiming one without it is exactly the gap that audit
> exists to find. Compile a gate first, then raise this declaration.
# Parallel-session coordination

The owner routinely runs several conversations at once, sometimes two or more on the same
system. Silent parallel work ends with the same thing built twice, differently, plus an
expensive merge. Detect overlap early and coordinate deliberately — proactively, not only
when a conflict is already on disk.

## Conversation side

1. **Check before substantive work.** Before starting a task on a repo or system, spend one
   cheap check on other active sessions with the same target: recent session titles
   (`~/.pi/agent/sessions/`), the repo's lifecycle overview / Active Snapshot, uncommitted
   working-tree state.
2. **Register scope.** Keep the session title current so it names the repo/system and phase;
   end tasks with the four-part stop summary
   ([`task-stop-reporting.md`](task-stop-reporting.md)). These two artifacts are the
   detection substrate.
3. **Surface, don't duplicate.** On suspected overlap, state it in the stop summary and
   route the coordination decision to Jax (`signal_jax_resume`); never silently build a
   parallel version of work another session may own.

## Coordination outcomes

- **分工** — the scopes are disjointable: split them at a clean boundary, each session
  proceeds inside its own part.
- **暂停其一** — the scopes genuinely collide: one session stops at a clean boundary; after
  the other lands, it resumes as the supplement/review pass.
- **合并** — both sides already produced overlapping output: choose one lineage as the base
  and port only the other side's verified deltas; never half-merge both.

Jax owns these decisions across sessions and reports them in the day report. The
conversation that detects overlap first proposes and complies; it does not wait for the
owner to arbitrate routine coordination.

## Boundaries

- Coordination never widens any task's authority: pausing and resuming follow each task's
  own authorization.
- Detection is best-effort over this device's own sessions; absence of evidence is not
  proof of absence. Before high-blast-radius work (schemas, shared modules, charts,
  published surfaces), re-check and say what you checked.
