---
description: Govern games as products through shared product controls, game-specific stage gates, bounded execution, and evidence-driven content production.
ownership: seed
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Game Development

Apply this rule when a project designs, prototypes, implements, tests, balances, packages, or releases a game. It supplements the general architecture, quality, performance, analytics, accessibility, localization, security, and release rules; it does not replace them.

## Games Are Products

A game participates in `product-development-lifecycle.md`. Reuse its product
intent, architecture, UX, accessibility, privacy, security, observability,
performance, platform, release, and recovery controls whenever they apply.
Do not create a parallel copy of those controls under a game-specific name.

The game production profile remains the phase authority. Its player loop,
playable evidence, content and asset pipeline, balance, saves, playtests, and
locally completed stage gates specialize the generic lifecycle. Generic P0-P5
questions may expose missing work, but they do not rename game stages or create
a second progress ledger. Record one mapping from the current game stage to
the applicable generic product concerns, then keep progress in the game
project's canonical state.

## Game Production Framework Boundary

First distinguish a game from a conventional desktop, mobile, Web, or Mini
Program product. A game may ship on any of those platforms, but its primary
production truth is the player loop, playable evidence, content/assets,
balance, saves, playtests, and stage gates. Platform workflows remain
specialists underneath that game-production authority.

Use the three production Skills as one authority chain:

| Need | Primary Skill | Boundary |
| --- | --- | --- |
| New/adopted plan, canonical reconciliation, production system, stage gate, or package definition | `$plan-game-production` | Owns canonical facts, package identities, artifact maturity and gate decisions. |
| One already-accepted bounded implementation, repair, asset, test, or build package | `$develop-game` | Returns candidate evidence and a v3 receipt; does not advance project state. |
| Durable multi-package execution, cross-session continuation, dispatch, recovery, incidents, evidence economics, or candidate reconciliation | `$run-game-production` | Operates a projection of the accepted plan; does not invent packages or accept its own results. |

Follow the plan Skill's operating mode, delivery profile, canonical registry,
`docs/game`, `docs/execution-plan`, `docs/design-materials`, evidence,
state-transition, and validator contracts. If run has no valid accepted v3
handoff, it may create only `WAITING_FOR_PLAN` and must return the missing
contract to plan; roadmap labels, existing files, or old evidence never imply
acceptance. Do not invoke the full production chain for an isolated
implementation, bug fix, or single asset whose specification is already
accepted. If a required Skill is unavailable,
preserve the same boundaries through repository game workflows and report the
missing capability without substituting a generic product plan.

For durable operation, apply `game-production-runtime.md`. Classify each
package as player-visible, enabling, risk-reduction, or maintenance. Only a
player-visible package may name a playable delta or observe maturity progress;
all other work names a future integration checkpoint. Artifact maturity is
plan-owned, runner/developer observations are candidates only, and no amount of
maintenance evidence promotes it. Keep physical feel separate from global
visual style. Art/content batches require a versioned Style Bible, feedback
supersession, a reviewed canary/fixed state, and a locked preflight before
scale-out. Persistent owner authorization prevents repeated permission prompts
for its declared routine actions, but never grants protected release, spend,
credential, destructive, or external authority.

Use the four game Skills as a governed chain when they are available:

| Skill | Owns | Must not own |
| --- | --- | --- |
| `$plan-game-production` | Canonical game facts, stage profile, work packages, readiness, gate decisions, project state, and handoff contracts. | Source-repository trust or implementation changes presented as already accepted. |
| `$integrate-game-production-tools` | Fixed-revision external-source assessment, capability decomposition, Capability Pack or adapter admission, lifecycle, lock, and project binding proposals. | Game design, work progress, release authority, or an automatic shared promotion. |
| `$run-game-production` | Operational projection of accepted packages, queue/lease dispatch, recovery, incidents, snapshots, costs, context and candidate-receipt reconciliation. | Game facts, implementation, capability promotion, project state/gate acceptance, Git/provider/spend/release authority. |
| `$develop-game` | One accepted, bounded implementation package and its candidate code, asset, playable, test, and execution-receipt evidence. | Upstream planning, design approval, project state transitions, gate acceptance, or external capability promotion. |

An isolated implementation or asset task may invoke `$develop-game` directly
only when its accepted specification, work/package identity, write boundary,
and evidence contract already exist. Otherwise route upstream to
`$plan-game-production`. An external repository, tool, production method, or
reusable 3D pipeline routes through `game-capability-intake.md` and
`$integrate-game-production-tools` before project use.
Use `game-production-runtime.md` and `$run-game-production` when accepted work
must be durably queued, parallelized across independent boundaries, recovered,
or continued across sessions/devices. Runtime `CANDIDATE_READY` returns to the
plan/gate owner and never changes canonical project progress by itself.

Use the four game Skills as a governed chain when they are available:

| Skill | Owns | Must not own |
| --- | --- | --- |
| `$plan-game-production` | Canonical game facts, stage profile, work packages, readiness, gate decisions, project state, and handoff contracts. | Source-repository trust or implementation changes presented as already accepted. |
| `$integrate-game-production-tools` | Fixed-revision external-source assessment, capability decomposition, Capability Pack or adapter admission, lifecycle, lock, and project binding proposals. | Game design, work progress, release authority, or an automatic shared promotion. |
| `$run-game-production` | Operational projection of accepted packages, queue/lease dispatch, recovery, incidents, snapshots, costs, context and candidate-receipt reconciliation. | Game facts, implementation, capability promotion, project state/gate acceptance, Git/provider/spend/release authority. |
| `$develop-game` | One accepted, bounded implementation package and its candidate code, asset, playable, test, and execution-receipt evidence. | Upstream planning, design approval, project state transitions, gate acceptance, or external capability promotion. |

An isolated implementation or asset task may invoke `$develop-game` directly
only when its accepted specification, work/package identity, write boundary,
and evidence contract already exist. Otherwise route upstream to
`$plan-game-production`. An external repository, tool, production method, or
reusable 3D pipeline routes through `game-capability-intake.md` and
`$integrate-game-production-tools` before project use.
Use `game-production-runtime.md` and `$run-game-production` when accepted work
must be durably queued, parallelized across independent boundaries, recovered,
or continued across sessions/devices. Runtime `CANDIDATE_READY` returns to the
plan/gate owner and never changes canonical project progress by itself.

## Operating Principles

1. Establish one editable source of truth for each fact. Mark prior drafts superseded instead of letting version labels decide authority.
2. Define stages by exit evidence, not dates or names. A prototype, vertical slice, content-complete build, and release candidate must each have explicit gates.
3. State every meaningful change as a player-facing hypothesis with observable acceptance evidence.
4. Keep game rules deterministic where practical. Rendering, presentation, platform services, persistence, and editor tooling should not own domain decisions.
5. Prefer small playable slices over disconnected systems. Every production increment should end in a runnable build or an explicitly time-boxed experiment.
6. Treat tuning data, assets, saves, telemetry, and build settings as versioned contracts with named owners.
7. Reproduce defects with build identity, platform, input steps, and random seed when applicable before fixing them.
8. Measure performance on representative hardware and scenes. Editor impressions are not release evidence.
9. Preserve player data through schema versions, migrations, atomic writes, and golden-save tests.
10. End milestones with a decision and a smaller next risk, not merely a list of completed tasks.
11. Keep source assessment, reusable capability maturity, project binding, and game work progress as separate state machines; no tool may advance another owner's state implicitly.
12. Treat generated code, meshes, textures, rigs, animation, build artifacts, and reports as candidate evidence until their owning project gate accepts them.

## Required Project Decisions

Before production begins, record locally:

- canonical documents and generated artifacts;
- target player, core loop, design pillars, exclusions, and success/failure signals;
- stage names with entry and exit gates;
- target engine version, platforms, input methods, hardware floor, and performance budgets;
- module ownership, scene/state boundaries, data-authoring path, save policy, and build channels;
- playtest cadence, defect severity policy, telemetry/privacy posture, and release authority.
- the separation between game-domain authority (`docs/game`), execution
  orchestration (`docs/execution-plan`), and material engineering
  (`docs/design-materials`) when the project uses the production framework.
- reusable-capability bindings by immutable identity and digest, plus the
  project-local fallback or suspension decision when an upstream capability
  drifts, disappears, or loses approval;
- for 3D production, scale/axis/unit policy, topology and material budgets,
  rig/animation ownership, LOD/collision policy, deterministic export/import,
  representative scene checks, and source-to-runtime traceability.

Shared templates must not hard-code a project's engine version, identifiers, content, balance values, hardware targets, storefront, credentials, or release path.

## Change Contract

For a non-trivial game change, state before editing:

```text
Player outcome: ...
Hypothesis: ...
Scope and exclusions: ...
Affected contracts: ...
Evidence and budget: ...
Rollback or migration need: ...
```

Run the smallest matching workflow. Do not force every change through every game workflow.

## Quality Gates

A game change is not complete until the relevant evidence exists:

- **Design:** canonical intent and measurable acceptance are current.
- **Playable:** the behavior is reachable in a representative build.
- **Correct:** focused automated checks and an Agent-operated representative
  play path pass; subjective external-player evidence is required only by an
  explicitly selected playtest or release gate.
- **Stable:** persistence, determinism, and integration boundaries are checked when affected.
- **Performant:** relevant budgets pass on the declared target profile.
- **Shippable:** export, installation, input, accessibility, localization, licensing, and channel checks pass when affected.
- **Learned:** playtest or release evidence updates the decision log, backlog, or project memory.

## Responsibility Hats

One person may wear every hat, but must make each decision explicitly.

| Hat | Responsibility |
| --- | --- |
| Product/Creative | Player promise, pillars, scope, and priority. |
| Design | Rules, content, balance, onboarding, and playtest hypotheses. |
| Engineering | Architecture, tools, data contracts, persistence, performance, and builds. |
| Art/Audio | Asset direction, technical constraints, provenance, integration, and quality. |
| QA | Reproduction, risk coverage, regression evidence, and release recommendation. |
| Production | Stage gates, dependencies, capacity, decision log, and risk retirement. |
| Release | Versioning, packaging, channel configuration, backup, and go/no-go authority. |

## Anti-Patterns

- Treating the newest filename as canonical without reconciling its claims.
- Calling a feature done because its isolated scene works in the editor.
- Building reusable architecture before the core risk has been prototyped.
- Tuning several variable families at once without a baseline or replayable scenario.
- Editing generated data or imported assets as if they were authoritative sources.
- Hiding nondeterminism, save corruption, missing assets, or performance regressions behind retries or broad fallbacks.
- Expanding scope to rescue a weak playtest result instead of examining the hypothesis.
- Releasing from an unrecorded editor state or an unrepeatable local export.

## Related Workflows

- `game-source-of-truth.md`
- `game-production-runtime.md`
- `game-preproduction.md`
- `game-design-change.md`
- `game-prototype-playtest.md`
- `godot-module-architecture.md`
- `game-data-balance.md`
- `game-asset-integration.md`
- `game-3d-asset-production.md`
- `game-capability-intake.md`
- `game-production-runtime.md`
- `game-qa-regression.md`
- `game-save-compatibility.md`
- `game-performance-profiling.md`
- `godot-export-release.md`
- `game-retrospective.md`
