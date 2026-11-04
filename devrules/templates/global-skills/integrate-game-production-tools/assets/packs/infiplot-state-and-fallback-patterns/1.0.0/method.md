---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Explicit narrative state, parallel candidates, and fallback

## Method

1. Bind one narrative/content package to an immutable pre-scene state: player
   knowledge, character/world facts, active goals, inventory/resources,
   relationship variables, chronology, location, and unresolved constraints.
2. Define the intended beat and scene outcome separately from prose or media.
   Record which state facts may change and which must remain invariant.
3. Create parallel candidates from the same pre-state with unique branch IDs.
   Each candidate records assumptions, beats/scenes, proposed state delta,
   continuity checks, risks, provider/material provenance, and evidence.
4. Compare candidates against the accepted outcome, character/world rules,
   player knowledge, pacing, content budget, safety, and downstream gameplay.
   Do not merge by averaging incompatible facts.
5. If generation or a provider fails, return a typed fallback candidate with the
   failure reason, unchanged canonical state, and the next safe action. A
   fallback is visible degraded output, never silent success.
6. Only the owning narrative/content gate selects a candidate and applies its
   validated state delta. Preserve rejected branches as experiment evidence
   when useful; never let them become world facts through reuse.

The pack contains no upstream code and grants no provider, network, credential,
or data-sharing authority.
