---
description: Node control-plane implementation for arbitrary-project lifecycle adoption, target-gap planning, evidence reconciliation, selective invalidation, and bounded dispatch.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Project Lifecycle Control Library

This directory owns only lifecycle coordination mechanics:

- read-only repository scanning and seven-dimension state projection;
- target/capability registry validation;
- evidence-artifact hashing, source binding and tamper detection;
- selective event-based invalidation;
- deterministic plan and dispatch generation;
- bounded read-only diagnosis for blocked local evidence and repair dispatch for failed local evidence, with dependent acceptance retained and independent work kept actionable;
- unchanged-attempt suppression;
- exact A4 user-decision binding;
- atomic local state and handoff writes.

It does not implement product acceptance, code audit, Apple policy, TestFlight,
ASO, App Review, release, Git publication, credentials, payment, legal acceptance,
or external mutations. Those concerns retain their existing owners.

The coordinator's execution fingerprint excludes proven evidence-only source
transitions from retry resets, while full source identity still governs
acceptance. Project adaptation reconciles premature gates through
`workflows/product-development-lifecycle.md`; game and verification templates
separate a runnable loop, actual runtime checks and optional human feedback.
