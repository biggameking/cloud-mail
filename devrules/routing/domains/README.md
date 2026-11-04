---
description: Human index and maintenance contract for authored routing-domain manifests.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# Routing Domains

Each `*.json` file is one coarse activation envelope. Current domains are:

- `apple-platform`
- `browser-automation`
- `content-localization`
- `core-engineering`
- `developer-services`
- `devrules-system`
- `game-development`
- `long-horizon-coordination`
- `network-operations`
- `operations-release`
- `product-design`
- `repeatable-automation`

Root signals must be broad enough to open the correct domain; leaf signals must
remain precise inside that envelope. Dependencies form the selected closure.
Edit manifests, then compile and audit the routing catalog. Add observed misses
to the benchmark corpus. Generated `hooks/hooks.json` and
`routing/recovery-index.json` are never edited directly.

`content-localization.json#workrules-office-task` is the one authored
cross-domain WorkRules façade node. It composes bounded office transformations
through existing owners without creating a `workrules`/`office-work` root
domain. Its node order must remain globally unique across all twelve manifests.
