---
ownership: shared
---

# Context and behavior evaluation owner

This directory is the single shared owner for model-facing evaluation
contracts that measure context quality or Agent behavior without changing
production rules.

- `experiment.mjs`, `benchmark.mjs`, `pi-runner.mjs`, and `telemetry.mjs` retain
  the existing context-memory experiment contract.
- `behavior-contract.mjs` validates closed, privacy-safe domain-neutral
  scenario/trial records and grades semantic checks plus forbidden effects.
- `behavior-adapter.mjs` defines the host-neutral callback boundary, sanitizes
  malformed output, and keeps infrastructure failure separate from behavioral
  failure.
- `behavior-statistics.mjs` aggregates repeated trials.
- `segment-trace.mjs` provides an explicit opt-in metadata producer plus
  validation, deterministic replay, and bounded summaries for admit/use/evict/
  checkpoint lifecycle events.
- `efficiency.mjs` compares native compaction, fixed handoff and adaptive handoff
  on matched work, including execution, handoff, recovery and rework costs.
- `segment-source-check.mjs` rechecks bounded exact file bytes; its structured
  handoff path also verifies HEAD and the complete dirty-path set.
- `codex-rollout.mjs` observes explicit bounded native rollouts as metadata only;
  it deduplicates cumulative usage and keeps archive size separate from context.
- `recovery-pilot.mjs` grades independently authored real-task fact recovery and
  accounts for the three matched arms without activating a rotation policy.
- `native-codex-client.mjs` is an opt-in foreground ephemeral transport; no live
  Desktop task, repository work, Goal or sidebar entry is touched.

`context efficiency`, `context capacity`, `context handoff-build` and
`context handoff-check` are explicit read-only surfaces. Their
[contract](../../../docs/context-handoff-efficiency.md) separates packet
preparation, source/entry verification, descriptive pilot observations and
unproven automatic host/Goal behavior.

The behavior modules are compatible siblings. They do not reinterpret existing
context fields, launch a coding agent, install a plugin, select a provider, or
modify a rule/Skill. Static tests use fake adapters; trusted live adapters remain
explicit and default-off.

`scripts/context-rollout-observe.mjs` reads only explicit native rollout paths.
`scripts/context-recovery-live-pilot.mjs --execute --input <private recipe>
--output <new private directory> --binary <native codex>` invokes a pinned native
model in isolated read-only ephemeral threads. Recipes and responses stay in
private local evidence; source routing and production behavior are unaffected.
The native compact context estimate is rejected as consumption when its total
does not equal reported input plus output. Unknown compact cost remains null.
`scripts/context-recovery-pilot-selftest.mjs` challenges this distinction,
private-text leakage, bounded malformed lines, oracle leakage and fresh entry.
The private recipe supplies exact per-case repository roots; actual source
hashes are rechecked before model work, before entry and after recovery.
Optional growing `contextLevels` repeat the same oracle/three arms and retain
original source authority. Results group levels by task; model effective input
is measured separately from source bytes. Admission fingerprints the binary,
recipe and implementation files, including uncommitted experiment changes.
Failed operations retain completed paid stages and an explicit incomplete-stage
receipt with unknown consumption when unreported. No automatic replay occurs.

Segment traces reject prompt bodies, messages, model output, tool output,
private reasoning, and arbitrary payload fields. A `context.use` event records
only an externally observable association; it is not proof of model causality.
Unused-segment output is diagnostic evidence, never deletion, ranking, or
eviction authority.

## Behavior evaluation boundary

Domain-neutral behavior evaluation is an inert cold path under the existing
context-evaluation and evidence-governance owners. Closed suite/trial records,
deterministic final-state and forbidden-effect grading, sanitized adapter
failures, and read-only live-run admission produce evaluation evidence only;
they do not launch an Agent, mutate production routing, or authorize a rule or
Skill change.
