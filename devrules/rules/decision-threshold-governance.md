---
description: Global rules for time, count, age, retry, and staleness signals whose expiry may trigger failure or a disruptive action.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
maturity: validated
evidence_basis: audit:devrules-agent-system-2026-07-31
review_after: 2026-10-31
escape_condition: task has no threshold that changes outcome or authorizes mutation
escape_scope: rule-applicability
decision_owner: devrules
side_effects: none
---

# Decision Threshold Governance

Apply this rule whenever a timeout, elapsed time, count, age, retry limit,
heartbeat, sample, budget, or staleness signal can change the task outcome or
authorize mutation.

## Name The Signal Before Using It

Do not use the generic word `timeout` for several different contracts. Classify
the value first:

| Signal | Meaning when reached | Default consequence |
| --- | --- | --- |
| Poll / wait / yield window | The current observation call should return control. | Re-observe the same process or session. |
| Inactivity / staleness window | Fresh evidence has not arrived recently. | Classify as `UNKNOWN`; inspect ownership and progress. |
| Operation deadline | The operation is no longer allowed to run. | Valid only when the user, project, or an evidenced platform contract defines it. |
| Retention / idle age | A resource is old enough to be considered for reclamation. | Produce a candidate; revalidate immediately before mutation. |
| Retry / sample budget | More attempts or samples require a new decision. | Stop or defer; do not upgrade uncertainty into success, failure, or abandonment. |

A host or tool wait limit is not an operation deadline. In particular, a
240-second wait/yield window means "return and inspect again"; it does not mean
that an Xcode build, test suite, dependency resolve, migration, render, or other
long-running operation failed or may be killed.

## Long-Running Operations

- Keep the exact task-owned process or session handle and poll it in bounded
  observation windows. Do not relaunch the same command merely because one
  observation window returned no completion.
- Treat output growth, phase changes, active child processes, CPU or I/O
  activity, result-bundle growth, and task-owned artifact timestamps as progress.
  Silence alone is not proof of a stall; linking, installation, UI-test worker
  creation, and integration tests can be quiet for long periods.
- While a process is alive and progress is evidenced, continue waiting. Reset or
  extend inactivity accounting when progress appears.
- Prefer a progress-aware inactivity policy over a wall-clock ceiling. When a
  wrapper requires a total deadline, derive it from the slowest credible
  measured or documented case plus margin. Only when a genuinely long-running
  build or test lane has no usable baseline, allow at least 30 minutes and
  extend it for broad, UI, integration, archive, dependency-download, or
  first-run work. Do not apply that fallback floor to bounded status probes,
  syntax checks, linters, focused unit tests, or commands with an evidenced
  shorter contract.
- Size the no-progress window to the operation. For a bounded short operation,
  pass its evidenced upper bound plus margin and confirm the unchanged state
  across at least three observations. For an unknown long-running build, test,
  migration, render, or dependency lane, use at least 15 minutes without
  credible progress across at least three observations. Before terminating
  even a task-owned process, inspect its process tree, logs/result bundle,
  prompts, locks, and ownership one final time.
- Credential or privacy prompts use the prompt workflow. Do not turn a quiet
  authorization wait into blind retries or a process-wide kill.
- A poll expiry, infrastructure worker timeout, or host wait limit is not a test
  assertion failure. Preserve the distinction in reports and automation status.

Project measurements, explicit user deadlines, and documented platform limits
override the fallback floors above when they provide a safer, more accurate
budget. Record which authority supplied a true deadline.

## Match Evidence To Consequence

The larger the consequence, the stronger and more sustained the evidence must
be:

1. **Observation, warning, or defer:** one threshold may be enough, provided the
   result remains informational or `UNKNOWN`.
2. **Scoped reversible action:** require the threshold plus corroborating state,
   exact target ownership, and an immediate pre-action recheck.
3. **Disruptive, destructive, broad, or hard-to-recover action:** require a
   sustained window, at least two independent signals, absence of conflicting
   ownership, exact bounded targets, recoverability or explicit authority, and
   an apply-time recheck. Limit the first action or batch so the result can be
   observed before continuing.

Actions in the third class include process termination, Simulator shutdown or
deletion, cache/artifact deletion, app or service restart, scheduler replacement,
runtime rollback, schema contraction, broad cleanup, and taking over an expired
lease or lock. Age, count, elapsed time, a missing heartbeat, one failed status
probe, or one quiet wait window never authorizes one of these actions by itself.
Likewise, an explicit task release starts any configured reuse grace; it does
not mean that a recently warm Simulator, process, page, or cache should be
reclaimed in the same pass.

If apply-time evidence differs from planning evidence, defer. Do not argue that
the earlier threshold already granted durable authority.

## Choosing And Changing Thresholds

- Start from measured healthy duration or age distributions when available.
  Include cold starts, clean caches, dependency downloads, queueing, slow
  machines, and broad test variants—not only the fastest recent run.
- Use margin proportional to consequence. A warning can be sensitive; a kill,
  delete, restart, rollback, takeover, or compatibility break must be
  conservative.
- Make floors and ceilings explicit. Prefer "at least" for observation/grace
  windows and "at most" for mutation batch size.
- Keep thresholds configurable when environments legitimately differ, but
  validate types and ranges. Missing, malformed, or unavailable policy must
  fail closed for mutation rather than restore destructive defaults.
- Test the boundary on both sides, progress after a wait window, changed state
  between plan and apply, unavailable evidence, and another owner appearing.

## Completion Check

Before shipping a threshold-backed decision, state:

- the signal type and authority;
- the consequence it can trigger;
- the healthy worst case and safety margin;
- corroborating evidence and ownership proof;
- apply-time revalidation and recovery behavior;
- what happens when evidence is missing or changes.
