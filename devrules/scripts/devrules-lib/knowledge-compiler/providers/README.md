---
description: Provider adapters for the shared Knowledge Compiler.
ownership: shared
governs: agent
activation: explicit
enforcement: hard
decision_owner: devrules
side_effects: local
---

# Knowledge Compiler Providers

Provider adapters translate a reviewed, separately authorized external tool into
source-neutral Knowledge Compiler records. They are not acquisition, routing,
Skill-formation, promotion, projection, or publication authorities.

- `book-to-skill.mjs` binds the official pinned `virgiliojr94/book-to-skill`
  extraction contract to the accepted P2 `ExtractionRecord` validator.

Every call requires an exact provider plan plus an injected governed executor.
No provider adapter installs dependencies, selects credentials, enables network,
or writes to a live Skill destination.
