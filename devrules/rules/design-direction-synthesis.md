---
description: Phase 3 owner, diversity, anti-template, workspace, and authority boundaries for unselected design direction candidates.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Design Direction Synthesis — Phase 3

## Purpose

Phase 3 implements:

```text
design.direction-synthesis@1
```

It compiles two or three authority-bound, same-content, structurally distinct and **unselected** direction candidates for open, high-impact or flagship work. It is not a general UI generator, screenshot renderer, aesthetic critic, selection owner, preference store, project design-system compiler, or portfolio evolution engine.

## Preconditions

Direction synthesis is permitted only when:

- the current Design Intent is `open`;
- risk is `high` or `flagship`;
- Design Intent compilation is not blocked;
- `directionPolicy.candidateGeneration` is `deferred`;
- the Phase 2 knowledge receipt is current, project-bound, non-empty, and digest-matched;
- content, states, viewports, locale, appearance and protected behavior are locked.

Established maintenance, low-risk local UI work and exact reference reproduction do not enter this capability.

## Same-content boundary

Every candidate shares one immutable `contentLock` containing:

- Surface IDs;
- authentic fixture IDs;
- reachable states;
- viewports;
- locale and appearance;
- content and protected-behavior digests;
- explicitly approved literal metrics.

A candidate may reorganize presentation and interaction but cannot change product facts, invent metrics, hide states, or substitute generic copy.

## Structural diversity

Every pair must differ on at least three semantic axes and must differ on `macrostructure`:

```text
macrostructure
hierarchy
typography
palette
componentVoice
materialImagery
motion
navigationInteraction
```

Renaming the same pattern, changing only color/radius/shadow, or presenting the same container tree with different labels is not diversity. Canonical aliases and implementation signals are compared to reduce strategy-name gaming.

## Anti-AI boundary

Candidates fail when they contain:

- generic AI product copy such as “all-in-one”, “seamless”, “重新定义” or “一站式”;
- unapproved percentages, growth counts, or ornamental metrics;
- blue–purple gradients without a declared semantic role and substantive rationale;
- containment deeper than two levels;
- excessive bounded-panel budgets;
- explicit Card-inside-Card or Panel-inside-Panel proposals;
- missing product-specific signature moves;
- incomplete anti-reference responses;
- external source metadata used as an adoptable design mechanism.

## Owner and rights boundary

Every candidate declares:

- reused, extended and new component/pattern/token/asset owners;
- source paths for reused or extended project owners;
- asset gaps and their rights mode;
- implementation, performance, accessibility and fallback risks;
- exact mechanism references from the Phase 2 receipt.

When project-authority mechanisms exist in the knowledge receipt, every candidate must retain at least one such anchor.

## Workspace boundary

Candidate artifacts may be written only to:

```text
<device-private>/design-hub/candidates/<candidate-set-id>/
```

The workspace is dry-run first, create-only, lock-protected, symlink-safe, private-permission, digest-bound and cleanable only after content verification. It contains candidate coordination artifacts, not production UI or project design authority.

The target project repository receives zero writes.

## Selection boundary

Phase 3 leaves every candidate set as:

```text
selection.status = unselected
selectedCandidateId = ""
rejectBothAllowed = true
```

A Review Board is non-selecting. Phase 4 or the user may later compare candidates. A `reject-both` outcome creates a retry plan that preserves the same Intent, knowledge and content locks.

## Completion gate

Completion requires:

1. strict request, candidate-set, workspace and retry contracts;
2. deterministic compilation and digest replay;
3. same-content binding;
4. pairwise macrostructure plus three-axis diversity;
5. generic-copy, fake-metric, gradient and containment negatives;
6. project-authority mechanism anchoring;
7. device-private workspace plan/apply/current/cleanup/tamper tests;
8. CLI, module, routing and host-capability integration;
9. differentiated mobile-consumer and dense-tool pilots with zero project writes;
10. Phase 0–2 and global repository regressions;
11. no dependency, network, background, provider, release, tag or GitHub Actions mutation.

A generated image, prose description, file count, or Agent assertion is not completion evidence.
