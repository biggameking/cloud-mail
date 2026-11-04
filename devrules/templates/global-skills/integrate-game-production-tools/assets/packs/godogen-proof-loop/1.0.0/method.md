---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Acceptance-first playable proof loop

## Use

Apply to one accepted prototype, vertical-slice, or gameplay package whose main
question can be answered by a runnable scenario. The project plan remains the
authority for scope, state, and acceptance.

## Method

1. Express one player-visible claim and the smallest representative path that
   can falsify it.
2. Bind the claim to exact package IDs, source identity, engine/runtime profile,
   write boundary, expected observation, raw-evidence destination, and stop
   condition.
3. Validate the baseline and assemble only the runtime/content needed to reach
   that path. Treat generated or staged output as candidate material.
4. Execute the path, preserving command/build identity, inputs, platform,
   observed result, logs, captures, seed, and budgets when applicable.
5. On failure, locate the earliest violated boundary: generation/assembly,
   build/import, launch, reachability, interaction, state transition,
   persistence, presentation, or budget. Change only the smallest owned cause.
6. Rerun the same path before adding scope. Record both failed and successful
   evidence; do not rewrite history.
7. Return the proof plus limitations to the owning work-item or stage gate.
   Only that authority may accept, revise, reject, or expand the package.

## Stop conditions

Stop for a conflicting canonical source, missing package contract, unready
dependency, capability drift, protected action, material design choice, or a
failure whose repair lies outside the write boundary. Preserve reproducible
evidence and return the smallest upstream gap.
