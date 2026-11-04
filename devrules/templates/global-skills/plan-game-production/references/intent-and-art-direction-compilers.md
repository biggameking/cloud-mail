---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Intent, art-direction and slice compilers

Use these compilers when a concept is still natural language, references are adjective-heavy, or a vertical slice needs executable constraints. They strengthen the existing canonical planning system; they do not create a second project brief, state machine or acceptance gate.

## Plain-language intent

1. Preserve each source utterance or existing canonical reference by stable ID.
2. Separate accepted facts, assumptions, open questions, constraints and excluded scope.
3. Compile player promise, target player/context, action-feedback-consequence loop, distinctive mechanical or spatial hook, current slice, platform, risks and the lightest justified runtime profile.
4. Attach validation and source references to assertions. A plausible inference remains an assumption.
5. Ask no more than three questions, and only when the answers materially alter scope, architecture, rights, cost or the next risk experiment.

Use `assets/templates/game-intent.json` with `assets/schemas/game-intent.schema.json`. `Candidate` is the safe default. Promotion to `Accepted` belongs to the canonical plan decision, never to a compiler or runtime.

## Art-direction grammar

Translate taste into observable rules across mood, palette/value, shape/silhouette, proportion/scale, material/surface, lighting/atmosphere, camera/composition, motion/VFX, UI/typography, environment density and audio/feedback. For every applicable axis record:

- its player/gameplay function;
- observable rules and forbidden failure looks;
- representative state, fixed camera and evidence view;
- reference attributes translated into project-native rules;
- provenance and copying exclusions.

Use `assets/templates/art-direction.json` with `assets/schemas/art-direction.schema.json`. A reference contributes attributes, not permission to reproduce protected expression.

## Vertical-slice compilation

Use `assets/templates/vertical-slice-contract.md` to bind one complete representative player path to frozen intent, art and architecture identities; explicit scope/cuts; tooling-first packages; deterministic evidence; independent critics; rollback and a named gate owner.

The output then compiles into accepted StateWorkItemID/ExecutionPackageID pairs. A single bounded package may go directly to `$develop-game`. A durable or multi-package run goes through `$run-game-production`, which projects the accepted packages into an operational queue and returns candidate bundles. Neither executor nor runtime may accept its own output.

## Dispatch envelope

Every package crossing into production carries nine layers:

1. project, plan baseline and package identity;
2. player outcome and risk hypothesis;
3. canonical inputs by path and digest;
4. scope, exclusions and write boundary;
5. frozen interfaces and capability locks;
6. deterministic reproduction context;
7. checks, representative path and evidence destination;
8. rollback, recovery and stopping condition;
9. protected actions, reconciler and gate owner.

Later layers may narrow execution. They cannot silently alter upstream game intent, art direction, stage, package readiness or acceptance.
