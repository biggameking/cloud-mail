---
description: Offline compatibility layer from existing article and research acquisition receipts into P2 source and extraction contracts.
ownership: shared
governs: agent
activation: explicit
enforcement: hard
decision_owner: devrules
side_effects: none
---

# Knowledge Compiler Acquisition Compatibility

This directory consumes evidence already produced by existing acquisition
owners. It does not fetch a URL, launch a browser, read cookies, inspect an app
database, install dependencies, execute source content, or persist raw bodies.

- `normalizeArticleInternalizerSnapshot` verifies the existing article body and
  its SHA-256 in memory, then emits metadata plus a private artifact reference.
- `normalizeResearchAcquisition` accepts an already verified research-source
  receipt.
- `toKnowledgeCompilerAcquisitionBundle` maps records to the existing P2
  `SourceSet` and `ExtractionRecord` contracts.
- blocked, login-required, deleted, inaccessible and incomplete sources remain
  explicit; they are never converted to ready records.
- readiness is advisory only. The P2 planner remains the sole Skill-formation
  authority.

Raw source content belongs to the existing acquisition/private-artifact owner.
This compatibility layer never becomes a second fetcher or content vault.
