---
description: Mandatory UI governance for maintained user-owned product repositories, with explicit exemptions and receipt-bound completion.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# Personal Portfolio UI Governance

This rule applies to a repository when all of the following are true:

1. it contains a user-facing UI or user-facing content surface;
2. it is owned by an account listed in `config.json#uiGovernance.ownerAccounts`; and
3. its portfolio status is one of `config.json#uiGovernance.enforcedPortfolioStatuses`.

The default owner policy covers maintained `biggameking/*` product repositories. A repository is outside this policy only when it is genuinely non-UI, third-party, archived, excluded, paused, or carries a current explicit experimental exemption with an owner, reason, scope, expiry/review trigger, and rollback condition.

## Required outcome

Every qualifying repository has one active project-native UI authority. That authority may be code, platform assets, `docs/design-materials/`, a deliberately adopted `DESIGN.md`, or a linked structured design source. The rule standardizes governance and proof, not visual appearance: products may and should have distinct art direction.

Before a qualifying UI change is complete, the affected scope must resolve:

- the product surface, primary task, P1/P2/P3 content order, authentic content boundary, and protected behavior;
- the canonical reusable component or local-composition owner, plus any intentional exception or deprecation;
- the applicable semantic color, type, spacing, shape, depth, icon, asset, motion, responsive, platform, localization, and accessibility decisions;
- visible loading, empty, error, restricted, success, recovery, long-content, and other reachable states that the change can enter;
- anti-template and anti-AI diagnostics against the rendered product, including false containment, nested panels, generic gradients, interchangeable dashboard or hero fingerprints, fake metrics, decorative pills, and implementation-centered copy; and
- fresh runtime evidence bound to the current source, authority, surface, policy, contract, and Skill receipts.

## Automatic enrollment

The first qualifying UI task after this policy is available must run the project-native UI discovery lane. Missing `ui.enabled`, `DESIGN.md`, package scripts, or managed token tooling is not an exemption. The Agent must establish the smallest affected-ready contract through the repository's existing mechanisms and continue the requested work.

Automatic enrollment may write only project-local UI configuration, reports, and the requested affected-scope authority. It does not authorize a broad redesign, dependency installation, hook replacement, hosted CI, publication, or unrelated source migration.

## Required Skills

- Ordinary design, implementation, audit, or repair uses `ui-visual-quality`.
- Exact screenshot, Figma, generated-concept, design-export, or live-site reproduction additionally requires `ui-fidelity-engineering`. `ui-visual-quality` cannot substitute for the fidelity runtime.
- A host without native Skill dispatch must resolve the exact Skill and attach a sealed `skills-dispatch` receipt with a SHA-256 binding. Missing dispatch capability or a self-authored prose claim blocks completion.

## Completion boundary

A UI route declared `gate` or `hard` is enforced regardless of whether its side effects are local or external. Local UI work is not downgraded to advisory merely because it does not publish or mutate Production.

A completion claim must fail closed when:

- the host lacks a completion gate for an enforced route;
- a required Skill, read, action, artifact, evidence item, or canonical capability is missing or stale;
- the affected UI authority or reusable owner is unresolved;
- the current runtime evidence is not bound to the current source/authority/surface/policy identities;
- a reference-bound claim lacks current reference/current/comparison evidence and trusted cross-validation; or
- material counterevidence remains unresolved.

A degraded host may continue diagnosis and implementation, but it may not claim the enforced UI task complete. A verified sealed receipt may replace only the exact missing dispatch/read capability named by the receipt; it never expands scope or proves product quality by itself.

## Anti-AI interpretation

No color, gradient, card, radius, pill, shadow, or layout family is universally forbidden. A signal becomes a defect when it lacks a product, content, brand, state, depth, platform, or accessibility reason and contributes to an interchangeable template fingerprint.

This does not permit crude geometric stand-ins for a required complex subject
or material. The visual-production contract in `workflows/ui-execution-contract.md`
prohibits that delivery shortcut across CSS, SVG, Canvas and 3D renderers while
preserving intended simple geometry, ordinary controls and explicit technical
prototype exceptions. Core imagery and material are first-class design inputs;
for an asset-led surface, validate the asset and representative composition
before page expansion. They are not postponed as decorative finishing work.

Repair order is structural:

1. user task and content order;
2. grouping and disclosure;
3. reusable ownership and state behavior;
4. composition, type, spacing, and emphasis;
5. material finish and decoration.

Do not repaint a structurally generic interface and call it product-specific.

## Evidence and reporting

Report the governance mode, owner/status evidence, active authority, affected surface and states, required Skill receipts, anti-AI findings and dispositions, runtime checks, completion receipt, and remaining unobserved limitations. Artifact count, report length, elapsed effort, self-authored approval words, and aggregate similarity scores are not acceptance evidence.
