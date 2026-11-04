---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Production profiles and absorbed compilers

This reference materializes the portable mechanisms absorbed from the
user-provided Agentic Game Production Library v1.0. It does not import the
library's stage numbering, universal scores, prompts, case-specific brands, or
third-party code/assets.

## Operational profiles

Profiles size durability and proof around the project's own stages:

| Profile | Use | Minimum operational behavior |
| --- | --- | --- |
| `FAST_DEMO` | One bounded risk or player outcome with low reuse expectations. | One accepted package, reproducible run command, complete start-to-outcome path, fixed evidence identity, explicit cuts and claim limits. |
| `DIRECTED_SLICE` | Representative quality/cost/risk slice. | Several bounded packages, frozen interfaces/art direction, deterministic evidence states, independent critics, cost and recovery tracking. |
| `INDUSTRIAL_PRODUCTION` | Long-running multi-discipline production. | Durable DAG, fenced parallel waves, versioned data/assets, capability locks, incidents/snapshots, platform evidence, cross-session handoffs and source-to-runtime traceability. |

## Outcome and maturity compilation

Profiles do not decide whether a product is complete. Every package is
classified as `player_visible`, `enabling`, `risk_reduction`, or `maintenance`.
Only `player_visible` work may carry a `PlayableDeltaID`; the other classes
declare `no_player_delta=true` and point to the integration checkpoint or risk
they serve. They never advance maturity by themselves.

The plan owns the current and target maturity. Run reports only an observed
candidate on the shared ladder:

`NO_RUNNABLE_ARTIFACT` → `MACHINE_RUNNABLE` → `DEVELOPER_PLAYABLE` →
`OWNER_ONE_CLICK_PLAYABLE` → `EXTERNAL_PLAYTEST_READY` →
`VERTICAL_SLICE_CANDIDATE` → `RELEASE_CANDIDATE`.

Each profile compiles structured evidence requirements rather than a generic
pass label. A requirement has a stable ID, claim, evidence type, state
predicate, requiredness, and identity/reproduction rule. The compiled
requirement set must be present in the handoff and every required ID must be
proved during reconciliation.

The minimum profile contract is:

| Profile | Required player-visible proof when applicable | Required non-player declaration |
| --- | --- | --- |
| `FAST_DEMO` | Reproducible launch, direct input, start state, representative play peak, terminal state, and matching capture/build identity. | Explicit `no_player_delta`, risk or integration checkpoint, and claim limit. |
| `DIRECTED_SLICE` | The bounded slice's player delta plus deterministic fixed-state evidence and independent critic evidence. | Same declaration, plus how the result unblocks the slice. |
| `INDUSTRIAL_PRODUCTION` | Target-platform reproducibility, artifact traceability, and every package-specific state/evidence requirement. | Same declaration, with durable lineage, retention and replan signals. |

An operational count, a passing unit test, or a larger artifact bundle is not a
player-visible outcome by itself.

## Intent compiler

Natural language is compiled upstream by `$plan-game-production` into:

- player promise and core loop;
- design pillars and explicit non-goals;
- scope, target stage, platform and technical capacity;
- observable risks and evidence questions;
- art attributes and reference constraints;
- provisional assumptions requiring validation.

The run layer consumes the resulting package identities; it never turns an
ambiguous sentence directly into implementation scope.

## Art-direction compiler

Translate adjectives and references into an operational grammar: shape and
silhouette, proportion, palette/value, material, lighting, camera/composition,
motion, VFX, UI/typography, environment density, audio/feedback, forbidden
patterns, and representative evidence views. Freeze one authority per slice.
Route creation to `$develop-game`; use fixed cameras/states and an independent
critic for candidate evidence.

For character work, physical or soft-body feel is a gameplay or character
attribute, not automatically the global art style. Before batch asset work,
compile a Style Preflight containing the structured brief/reference,
representative canary, in-engine fixed-state review, and versioned Style
Bible/hash lock. A later feedback item supersedes an older brief only when the
handoff records that supersession. Run verifies that the lock and canary
evidence are present; it does not accept the art.

## Prompt and task layering

Compile context through distinct layers instead of one giant prompt:

1. user vision;
2. structured GameIntent;
3. canonical game brief and art/architecture contracts;
4. repository authority and accepted execution package;
5. one atomic dispatch envelope;
6. independent critic/reconciler context;
7. compact handoff and evidence-backed learning proposal.

Each layer references the prior authority by identity and digest. Later layers
may narrow execution but cannot silently change upstream intent.

## Tooling-first foundation

Before expensive content scale, identify the smallest tools needed to make the
current risk observable and repeatable: deterministic seed/reset, tuning
surface, debug overlay, screenshot/recording harness, profiler, asset/import
validator, or state probe. Tool implementation is a planned `$develop-game`
package. External reusable tooling must be qualified by
`$integrate-game-production-tools` before binding.

## Critic loop

Critics report observed fact, violated contract, player impact, smallest repair
direction, and exact revalidation state. Fix release-blocking or current-gate
findings first; do not turn a source's fixed score or change-count suggestion
into a universal threshold. Exit when project evidence passes, marginal value
no longer justifies work, budget/authority requires a decision, or the plan
must change.

When a successor repeats the same hypothesis, produces maintenance-only work,
or spends evidence without reducing the named risk or producing the named
player delta, emit `REPLAN_REQUESTED` with the parent identity, changed or
unchanged hypothesis, missing decision, and smallest next evidence question.
Do not hide the loop behind a numeric retry threshold.
