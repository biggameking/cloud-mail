---
name: run-game-production
description: Supervise and resume an already-planned game production run through a durable operational queue, leases, bounded dispatch, evidence reconciliation, incidents, costs, snapshots, and cross-session handoff. Use for 运行游戏生产、推进已接受工作包、调度多个独立执行包、恢复中断制作、汇总候选证据 or operating a long-running game milestone after $plan-game-production has created canonical work identities. Do not use to invent or accept the game plan, implement a package directly, absorb or promote an external tool, pass a project gate, or release without separate authority.
metadata: {"ownership":"shared","governs":"agent","activation":"conditional","enforcement":"advisory","decision_owner":"project","side_effects":"local"}
---

# Run game production

Operate the durable middle layer between an accepted game plan and bounded
implementation. Keep production moving without creating a second source of
truth or silently gaining implementation, Git, provider, spend, release, or
acceptance authority.

## Authority chain

| Skill | Owns | Handoff |
| --- | --- | --- |
| `$plan-game-production` | Canonical game facts, stage profile, StateWorkItemID, ExecutionPackageID, readiness, project transitions, and gate decisions. | Supplies an accepted, hashed production handoff. |
| `$run-game-production` | Operational queue projection, leases, dispatch attempts, recovery, incidents, snapshots, costs, context, and candidate-evidence reconciliation. | Dispatches one accepted package at a time and returns a candidate bundle to the owning plan/gate. |
| `$develop-game` | Implementation, repair, asset work, or verification for exactly one accepted execution package. | Returns a validated game execution receipt and raw candidate evidence. |
| `$integrate-game-production-tools` | External-source assessment, Capability Packs/adapters, lifecycle, immutable locks, and project binding. | Supplies only validated and authorized capability identities. |

The runtime may say that an operational task is `CANDIDATE_READY`. It must
never write `accepted`, pass a stage gate, change the canonical game stage, or
promote a capability. Its `run-state.json` is a recoverable projection, not
project truth.

### Outcome and maturity boundary

Every package declares an `OutcomeClass`: `player_visible`, `enabling`,
`risk_reduction`, or `maintenance`. A `player_visible` package also carries
the plan-owned `PlayableDeltaID`, which names the player-observable change it
is meant to produce. The other classes must declare that they produce no
player-visible delta and name the later integration checkpoint that will use
their result. They are useful work, but they cannot claim a player-facing
milestone or advance product maturity.

The plan owns the current and target artifact maturity. The shared ladder is
`NO_RUNNABLE_ARTIFACT`, `MACHINE_RUNNABLE`, `DEVELOPER_PLAYABLE`,
`OWNER_ONE_CLICK_PLAYABLE`, `EXTERNAL_PLAYTEST_READY`,
`VERTICAL_SLICE_CANDIDATE`, and `RELEASE_CANDIDATE`. Run may record an
observed candidate maturity and the evidence that supports it; it must never
promote the plan's maturity, even when the evidence looks complete.

## Entry contract

Require all of the following before dispatch:

- a real project ID and immutable plan-baseline hash;
- existing `StateWorkItemID` and `ExecutionPackageID` values;
- an accepted package path or identity, package digest, write boundary,
  dependencies, ordering signals, retry policy, acceptance criteria, evidence
  requirements, evidence destination, and rollback or recovery note;
- a declared production profile, maximum concurrency, and snapshot triggers;
- structured profile evidence requirements (requirement ID, claim, evidence
  type, state predicate, requiredness, and identity/reproduction rule), not a
  free-form list of labels;
- the upstream gate owner and candidate-evidence destination;
- every external capability binding by version and `sha256` digest;
- no unresolved overlap between concurrently ready write boundaries.

If those facts do not exist, return upstream to `$plan-game-production`. If an
external method is unreviewed, drifted, suspended, or unlocked, route it to
`$integrate-game-production-tools`. Do not manufacture placeholders to make a
queue runnable.

Read [authority-and-handoff.md](references/authority-and-handoff.md) whenever
creating or ingesting the plan handoff. Read
[runtime-contract.md](references/runtime-contract.md) before changing runtime
files or schemas.

For a legacy project that has canonical state but no production runtime, run
`python scripts/shadow_adoption.py --project-root <root> --summary` first. The adapter
reads the existing state, ignored build artifacts, and bounded evidence
references; it emits a compact `read_only_shadow_observation` to stdout. Omit
`--summary` for the full report. If `--output`
is used, the destination must be outside the project root. Never convert the
shadow report into a second state file or infer `accepted` from its maturity
observation; return its replan signals to `$plan-game-production` for an
explicit handoff.

## Operating loop

1. Validate the project-local runtime and reconcile expired leases before
   selecting work.
2. Reconcile queue dependencies and choose the highest-priority ready package
   using project-declared priority/risk evidence. Numeric values are ordering
   signals, not automatic kill, rollback, or acceptance thresholds.
3. Claim one operational task with a fenced lease. Dispatch its exact package
   to `$develop-game`; do not implement the package inside this Skill.
4. Normalize the returned execution receipt. Require matching project,
   StateWorkItemID, ExecutionPackageID, write boundary, source revision,
   capability locks, checks, outcome class, `PlayableDeltaID` when applicable,
   observed maturity, playable/build path, artifacts, limitations, and
   candidate result.
5. Use an independent reconciliation pass when the package contract requires
   it. This pass validates receipt structure, artifact identity, every
   profile/package evidence requirement, and boundary compliance; it does not
   accept the product outcome.
6. Mark the operational item `CANDIDATE_READY`, `READY` for a justified retry,
   or `BLOCKED`. Return the candidate bundle to the plan/gate owner.
7. Snapshot and emit a compact handoff whenever the session, Agent, device, or
   milestone operating window changes.

For exact commands and state semantics, read
[queue-recovery-and-incidents.md](references/queue-recovery-and-incidents.md)
and use [dispatch-and-reconcile.md](workflows/dispatch-and-reconcile.md).

## Parallel production

Parallelize only independent accepted packages with disjoint write boundaries,
frozen shared interfaces, distinct leases, separate evidence destinations, and
one named integrator/reconciler. Never parallelize competing edits to canonical
state, a shared gameplay state machine, one art-direction authority, or an
unfrozen cross-package interface.

The runtime records a conflict instead of arbitrarily choosing a winner.
Terminal history is immutable; issue a successor task rather than rewriting a
prior candidate result.

Every successor records its parent package, the changed hypothesis, the new
evidence question, and the expected player-visible delta. Repeated successors
with the same hypothesis, repeated maintenance-only work, or a queue that
keeps producing evidence without reducing the named risk emit a structured
`REPLAN_REQUESTED`/change request to the plan owner. They do not silently add
another retry. Counts and cost ratios are review signals unless the project
contract explicitly makes one a hard gate.

## Evidence, cost, and experience

Capture deterministic context when applicable: build/source identity, engine
and tool versions, platform/hardware, seed, scene or save fixture, camera,
state predicate, reached-state proof, configuration, and artifact digest.

Keep an evidence budget with each package: expected and observed bytes/time,
retention class (`hot` or `cold`), a deduplication key, the raw-evidence
policy, and a reproducible recipe. Prefer a minimal proof bundle. Caches,
temporary logs, `.pyc` files, and other incidental outputs are not evidence.
An oversized bundle or no product/risk progress is a signal for compression or
upstream replanning, not permission to discard required proof.

Agent-observable checks remain Agent-owned. Human/player evidence is required
only for claims that are genuinely experiential—such as fun, comfort,
comprehension, fairness, or replay intent—or when the project has selected an
external playtest/release gate. Missing human evidence narrows those claims; it
does not block unrelated structural evidence.

Costs and retry counts are observations and budgets. They never authorize
spend, automatic rollback, task abandonment, or a completed verdict. Read
[evidence-cost-and-context.md](references/evidence-cost-and-context.md).

### Art and style preflight

For art/content packages, keep physical or character feel separate from the
global visual style and asset-category grammar. Before batch production,
reconcile a structured art brief/reference, a representative canary, an
in-engine fixed-state review, and a versioned Style Bible/hash lock. New
feedback supersedes an older brief only when the supersession is explicit.
Run checks that the required lock and canary evidence exist; it does not
decide artistic acceptance.

### Authority and learning

The project handoff carries a persistent owner authorization scope. Run may
perform routine internal queue, evidence, recovery, and free/reversible local
tool actions allowed by that scope without repeatedly asking for the same
permission. Authority and verification remain separate: an authorized action
still needs evidence, and evidence never grants authority for protected
external, spend, credential, release, or destructive actions. Blockers are
reported in plain language with the missing authority, evidence, or decision.

Project observations record a problem, context, root cause, pattern,
counterexample, evidence, regression coverage, confidence, and expiry. They
may propose a Skill/devrules change, but cannot edit or install governing
instructions. A global change requires recurrence across projects, evaluation,
an explicit canary, and a versioned release.

## Production profiles

`FAST_DEMO`, `DIRECTED_SLICE`, and `INDUSTRIAL_PRODUCTION` size operational
durability and evidence; they do not replace project-native stages. Natural-
language intent, art-direction grammar, vertical-slice compilation, tooling-
first foundations, fixed-state evidence, and critic loops are absorbed as
cross-Skill production mechanisms. Read
[production-profiles-and-compilers.md](references/production-profiles-and-compilers.md)
only when compiling or supervising those modes.

## Runtime commands

The CLI is offline and project-local:

```bash
python scripts/agp.py --project-root <game> init --project-name <name>
python scripts/agp.py --project-root <game> plan ingest --handoff <handoff.json>
python scripts/agp.py --project-root <game> queue load --file <work-orders.json>
python scripts/agp.py --project-root <game> validate
python scripts/agp.py --project-root <game> recover
python scripts/agp.py --project-root <game> resume --reason <validated-recovery-reason>
python scripts/agp.py --project-root <game> next
python scripts/agp.py --project-root <game> dashboard
python scripts/agp.py --project-root <game> handoff
```

Mutating commands write only below the declared project runtime/evidence paths.
They do not install the Skill, run arbitrary registered commands, invoke an
engine or external provider, commit, merge, push, spend, release, or mutate the
upstream plan.

## Source absorption and evolution

The user-provided Agentic Game Production Library v1.0 has been absorbed by
capability, not copied as an instruction archive. Its complete file inventory,
fingerprints, transformations, retained mechanisms, exclusions, and deletion
proof live in [source-absorption.md](references/source-absorption.md) and
`assets/provenance/agentic-game-production-library-v1.0.json`.

Project observations may propose a devrules or Skill revision, but cannot
rewrite or install governing instructions. Route reviewed reusable-tool
feedback to `$integrate-game-production-tools`; route planning changes to
`$plan-game-production`; update this Skill only through devrules maintenance.

## Package maintenance boundary

The runtime engine, evidence manager, and sealed-source validator are cohesive
distribution entrypoints with explicit file-level code-health exceptions. The
exceptions preserve the tested transaction and provenance boundaries during
this managed-package release; they do not permit unrelated responsibilities.
Remove an exception when helper extraction can preserve the public CLI, atomic
state semantics, fail-closed checks, and complete regression suite without a
compatibility shim.

## Completion

A run window is complete when runtime validation passes, no active lease is
orphaned, every attempted package has an honest operational state, candidate
receipts and raw evidence are traceable, incidents and limitations are visible,
the next safe action is explicit, and the upstream plan/gate can independently
accept, revise, reject, pause, or supersede the work.
