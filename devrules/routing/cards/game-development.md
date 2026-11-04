---
description: Generated leaf card for the game-development routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# game-development leaf card (generated)

Generated from `routing/domains/game-development.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Game production, Godot architecture, balance, playtests, saves, assets, export, and promotion preparation.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- game-development: A task plans, operates, resumes, dispatches, implements, reviews, tests, tunes, profiles, recovers… → workflows/game-source-of-truth.md
- game-promotion: A game or prototype needs a public-facing promotion package, including Steam/store materials… → workflows/game-promotion.md
