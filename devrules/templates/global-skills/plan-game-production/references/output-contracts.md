---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Planning package output contracts

## Contents

1. Minimal core
2. Full discipline coverage
3. Status and depth
4. Document contracts
5. Automation-ready production system

## 1. Minimal core

Create these for a new project:

```text
docs/game/00_governance/project-brief.md
docs/game/00_governance/assumptions-and-questions.md
docs/game/00_governance/canonical-docs.md
docs/game/00_governance/discipline-coverage.md
docs/game/00_governance/stage-gates.md
docs/game/00_governance/decision-log.md
docs/game/00_governance/risk-register.md
docs/game/01_design/core-design.md
docs/game/02_production/roadmap.md
project-state/game-production-state.json
```

For an existing project, map these responsibilities to current files. Do not create a second tree merely to match this example.

For a new complete initial package, run the initializer with `--complete-package`. It adds Outline authorities for combat/interaction, balance/data, levels/content, UI/UX, art/VFX/animation, audio, narrative/localization, technical architecture, QA/playtest, and release readiness. It also scaffolds Candidate support artifacts for the balance-table contract and the art master plan, asset register, board plan, batch ledger, and generation/review log. These files do not make their lanes applicable or authorize production. Core design owns the initial system map; create separate system specs only when a changing rule boundary needs one. The coverage matrix remains the index; a lane may be `Not applicable` with rationale.

When full-flow execution, asset production, repository portability, or cross-device continuation is requested, add `--production-system`. Use both flags for the complete automation-ready package. This is a production operating skeleton, not evidence that planning, art, implementation, or a stage gate is complete.

## 2. Full discipline coverage

A “complete initial package” must include or explicitly mark not applicable:

| Fact family | Canonical deliverable | Owner |
| --- | --- | --- |
| Product | Brief/PRD: player, promise, scope, platform, success | Product / Lead design |
| Core design | Loop, decisions, system map, resources, failure/recovery | System design |
| Systems | One spec per changing rule boundary | System owner |
| Combat/interaction | Actors, roles, resolution, feedback, encounters | Combat design |
| Balance/data | Authoring source, schema, formulas, seed values, simulations | Balance design |
| Levels/content | Space, progression, encounters, teaching, content templates | Level/content design |
| UI/UX | IA, flows, states, input, feedback, accessibility | UI/UX |
| Art/VFX/animation | Direction, budgets, taxonomy, manifest, pipeline, QA | Art direction |
| Audio | Feedback roles, music/states, mix, loudness, manifest, QA | Audio design |
| Narrative | Structure, content model, tools, localization impact | Narrative, if applicable |
| Technical | Engine architecture, data, state, save, tools, performance, builds | Engineering |
| QA/playtest | Risk coverage, cases, severity, evidence, regression | QA |
| Production | Stages, capacity, dependencies, roadmap, work items | Production |
| Release | Packaging, store/channel, legal, privacy, backup, rollback | Release owner |

## 3. Status and depth

Each deliverable declares one status:

- `Candidate`: possible direction; not a commitment.
- `Provisional`: selected temporarily with a validation plan.
- `Accepted`: current authority for its fact family.
- `Superseded`: no longer current and points to its replacement.
- `Not applicable`: reviewed and intentionally excluded.

Depth is risk-based:

- `Outline`: owner, purpose, inputs/outputs, dependencies, open questions.
- `Prototype-ready`: testable rules, parameters, instrumentation, acceptance.
- `Production-ready`: edge cases, data contracts, asset/UI/audio needs, performance/save/test coverage.
- `Release-ready`: compatibility, localization, accessibility, licensing, packaging and support.

Do not deepen every document equally. Deepen the areas needed by the current gate.

Every uncertain claim is also classified in `assumptions-and-questions.md` as one of: `Accepted fact`, `Assumption`, `Open question`, `Constraint`, or `Excluded scope`. Domain documents may reference those IDs but must not create competing uncertainty registers.

## 4. Document contracts

### Project brief / PRD

- target player and scenario;
- player promise and differentiation;
- platform/input/session/business constraints;
- core loop summary and pillars;
- accepted scope, candidates, exclusions;
- success and stop conditions;
- links to domain authorities; no duplicated formulas or implementation detail.

### Core design

- player actions and feedback;
- short/medium/long loops;
- system and resource maps;
- decisions, failure, recovery, pacing;
- onboarding and observability;
- hypotheses and prototype sequence.

### Feature/system spec

- player outcome, goals/non-goals;
- rules and state ownership;
- inputs, processing, outputs, feedback;
- data fields/formulas only when needed;
- events/interfaces and dependencies;
- failure/edge cases, debug/telemetry;
- UI/content/art/audio needs;
- acceptance and regression scope.

### Roadmap/work item

- stage and hypothesis;
- smallest deliverable scope and exclusions;
- owner, dependencies, capacity assumption;
- acceptance, evidence, risk and rollback;
- displaced/deferred work;
- decision: proposed/ready/in progress/review/accepted/blocked/rejected.

### Evidence artifact

Always include build/commit identity, environment, test steps, seed/input, expected/actual result, raw evidence path, limitations, and decision.

## 5. Automation-ready production system

The production-system extension adds these responsibility areas:

```text
docs/execution-plan/
  README.md
  master-execution-plan.md
  work-package-contract.md
  work-packages.csv
  dependency-matrix.csv
  traceability.csv
  acceptance-and-evidence.md
  automation-development-sop.md
  environment-prerequisites.md
docs/design-materials/
  README.md
  art-asset-masterplan.md
  asset-register.csv
  ui-component-register.csv
  audio-asset-register.csv
  art-board-plan.csv
  art-batch-status.csv
  art-generation-log.md
  atlas-and-cutting-contract.md
  art-cut-specs.csv
  board-cell-map.csv
  provenance-license-register.csv
  engine-asset-integration.md
  engine-import-presets.csv
  asset-import-acceptance.csv
docs/handoff/
  README.md
  other-device-start-prompt.md
tools/
  validate_game_production_workspace.py
README.md
AGENTS.md
.gitignore
.gitattributes
```

For an adopted project, map these responsibilities to existing paths instead of duplicating its structure.

### Optional 3D production overlay

Use `--3d-production` only when 3D runtime content is in scope. It adds one
technical-art profile plus project-local contracts for source-derived lineage,
mesh, material/texture, rig/animation, LOD/collision, deterministic DCC-to-
engine conversion, and representative-build acceptance. Every row references
the atomic `AssetID` authority; it does not create a second asset catalog.

The overlay is conditional and engine/DCC neutral. It cannot infer units,
budgets, shaders, skeletons, clips, colliders, platform targets, quality bars,
or evidence. External repositories, add-ons, generators, exporters, shaders,
or rigging tools require the independent integration assessment, Pack/adapter
lock, and project binding before use.

### Optional large-scale discipline layer

Use `--large-scale-disciplines` only when project scale or coupling requires second/third-level ownership. Its decomposition register covers product/system, combat, numerical, level/content, UI/UX, narrative/localization, operations/commercial, and technical/configuration capabilities. A capability row may remain under one broad family authority until an independent owner, rule boundary, change cadence, or gate justifies a dedicated spec. Materialize selected rows through the project-local tool so the canonical mapping changes atomically.

Numerical governance remains horizontal: parameter families and impact edges must reach affected discipline/system IDs, experience curves, simulation/telemetry, tests, evidence, version drift, and rollback. Package dependency tables do not substitute for numerical parameter dependencies.

### Work package contract

Each package row or document must include:

- stable package ID and referenced work-state ID;
- stage, lane, owner, goal, scope, exclusions, and canonical input IDs;
- exact allowed write boundary and forbidden areas;
- dependencies, prerequisites, acceptance, verification commands, evidence paths, and rollback;
- executor identity, exact source revision/snapshot, execution-receipt destination, and immutable capability binding IDs/version/digests when applicable;
- target branch or integration boundary when Git work is part of the package.

`work-packages.csv`, dependency matrices, and dashboards are planning views. `project-state/game-production-state.json` or the adopted equivalent remains the only progress authority.

When `$develop-game` is available, it consumes this package and returns a
validated candidate execution receipt plus raw evidence. The receipt is an
evidence index, not a state transition or gate decision. Planning/acceptance
must independently verify it before the canonical state changes.

### Runtime handoff contract

When a durable or multi-package window uses `$run-game-production`, emit its
versioned `plan-handoff.json` contract rather than asking the runtime to infer
dispatch facts. The handoff must carry:

- project, real plan-baseline path/digest, projected stage/milestone, named gate
  owner and candidate-evidence destination;
- justified `FAST_DEMO`, `DIRECTED_SLICE` or `INDUSTRIAL_PRODUCTION` profile,
  maximum concurrency, snapshot triggers and profile evidence requirements;
- for every accepted package: StateWorkItemID, ExecutionPackageID, package
  path/digest, readiness, outcome, operational priority and risk-ordering
  signals, dependency package IDs, write/evidence boundaries, acceptance and
  evidence requirements, retry stopping policy, recovery and immutable
  capability bindings;
- protected actions and known gaps.

These are plan-owned dispatch facts. The runtime may project and sort them but
must reject omissions or drift; it never supplies default dependencies, retry
counts, evidence requirements or concurrency.

### Traceability contract

Maintain this complete chain for every committed feature or material:

```text
Player outcome
→ canonical requirement/source ID
→ work package
→ implementation, data, or asset ID
→ test or inspection
→ evidence
→ gate decision
```

Missing links are either explicit blocked work or visible exclusions; they are not silently omitted.

### Handoff contract

The handoff packet records:

- repository URL/identity, intended branch, verified commit, and publication visibility when applicable;
- prerequisites and version constraints;
- startup and validation commands;
- canonical reading order and state location;
- known limitations, blocked dependencies, and the next bounded package;
- fresh-checkout verification results.

A prompt alone is not a handoff. It must point to committed, portable state and repeatable validation.
