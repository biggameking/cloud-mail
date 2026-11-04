---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Canonical intent and consumer-contract mapping

## Method

1. Reconcile player promise, rules, state transitions, content meaning, balance
   intent, exclusions, and stage status into project-owned canonical sources.
2. Inventory every consumer: runtime system, authored data, UI, level/content,
   asset, save, telemetry, test, build, or external tool. Give each consumer an
   owner and stable source IDs.
3. For each accepted rule, define the smallest consumer contract: required
   fields, types, units, defaults, invariants, version, failure behavior,
   migration, test, and evidence. Link to canonical intent instead of copying
   explanatory prose.
4. Generate derived views only from the canonical/structured layer. Mark their
   generator and digest; reject manual edits presented as source changes.
5. Validate both directions: every implementation-bearing rule has required
   consumers and proof, and every consumer field traces back to accepted intent
   or an explicit technical constraint.
6. When intent changes, update the canonical source first, map displaced
   consumers/data/saves/tests/assets, run migration and regression evidence, and
   then refresh derived views.

This method is not a universal GDD format. It preserves the project's own
documents and adds a traceable semantic-to-consumer boundary.
