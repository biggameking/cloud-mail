---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Deterministic production evidence

Candidate evidence must be reproducible enough for an independent reviewer to identify the same build and state. Record environment, build/source identity, engine and exact version, plus every material tool and configuration identity.

When the claim depends on gameplay, state, timing, visuals, assets, saves, simulation or a representative runtime path, set `reproduction_context.applicability` to `deterministic` and record:

- a fixed seed or deterministic input identity;
- scene, save, fixture or content-set identity;
- camera/view identity, including `not_applicable:<reason>` only when the claim genuinely has no view;
- an observable state predicate and whether it was reached;
- build, engine, tool and configuration versions that produced the evidence.

Use `not_applicable` only for a package whose claim is genuinely independent of those state controls, and explain why. It is not a shortcut for missing instrumentation. If a deterministic claim cannot be reproduced, return a limitation, blocked result or upstream tooling package rather than inventing a passing context.

The context supports identity and replay. It does not prove fun, comfort, comprehension, fairness, aesthetic preference or release readiness. Those claims retain the project-selected experiential or specialist evidence gate.

For a `player_visible` v3 receipt, pair this context with the structured
`player_visible_proof`: the exact launch command and direct input, start state,
peak interaction, terminal state, representative capture, and matching
artifact/build identities. A log or screenshot without that replay context is
not a playable proof. For enabling, risk-reduction, or maintenance receipts,
record the explicit no-player-delta reason and integration checkpoint instead
of inventing a playable claim.
