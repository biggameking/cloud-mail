---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Execution contract

## Dispatch identity

An execution package may arrive directly from the owning plan or through
`$run-game-production`. Record that route in the receipt's `dispatch_context`.
Runtime-dispatched work must match the runtime task ID, lease generation and
plan handoff ID. Never copy a lease token into evidence or a receipt. A direct
receipt uses explicit null runtime identities.

## Authority order

1. Repository-local instructions and protected-action rules.
2. Project canonical registry and accepted design/technical authorities.
3. Current stage gate and canonical machine state.
4. Selected state work item and execution package.
5. Validated external capability lock and binding, when present.
6. Existing implementation contracts and tests.

Chat summaries and generated execution receipts are never higher authority than
these project files.

## Ready-package contract

The package must identify one existing state item and contain a goal,
dependencies, canonical inputs, affected contracts, allowed paths, exclusions,
deliverables, acceptance references, check IDs, evidence destination, rollback,
owner, and approval boundary. The state item must be dependency-ready under the
project's own transition rules.

Planning-table status is descriptive. Do not use it as a second state machine.
This Skill may record raw execution evidence but leaves the accepted state
transition to the plan/gate owner.

## v3 receipt contract

The receipt is a candidate observation, never an acceptance or release
decision. It must declare one `outcome_class`: `player_visible`, `enabling`,
`risk_reduction`, or `maintenance`. `playable_delta_id` is required for
player-visible work and is explicitly null/`none` for all other outcomes.

`product_outcome` makes this distinction machine-checkable. Non-player work
must set `player_visible_delta=false`, state `no_player_delta_reason`, and name
the next `integration_checkpoint`. It may be useful engineering work, but it
does not advance the player's artifact by implication.

`artifact_maturity_observation.authority` must be
`candidate_observation_only`, and its candidate maturity cannot exceed the
plan-owned current maturity. The receipt also records a complete
`player_visible_proof` when applicable, art/content `style_preflight` and its
feedback supersession chain, the exact `authority_scope` digest, and
`evidence_economy` metadata. A failed, blocked, or not-run check makes a
`candidate` result invalid; failure/blocked truth is preserved in the result.

## Change discipline

- Inspect the current source and reproduce the baseline before changing it.
- Preserve existing patterns unless the accepted package explicitly changes a
  contract or architecture boundary.
- Keep one player-visible or production-visible outcome per package.
- Reject unknown dependencies, silent fallback, swallowed errors, invented
  identifiers, hidden nondeterminism, and generated-file edits presented as
  source changes.
- Keep temporary dependencies, caches, and generated intermediates outside
  tracked source unless the package explicitly owns them.
- Do not broaden local implementation authority into provider writes,
  credentials, payment, account changes, publishing, release, destructive
  cleanup, or ambiguous repository mutations.

## Stop and return upstream

Stop before editing, or after preserving safe partial evidence, when canonical
sources conflict, package identity is missing, dependencies are not ready, the
write boundary is insufficient, the expected behavior requires a material
design choice, the capability lock drifts, or a protected action lacks its own
authority. Report the smallest concrete gap and unaffected evidence; do not
create a replacement plan.
