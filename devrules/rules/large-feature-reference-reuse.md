---
description: For large requirements, prioritize researching high-star (>=3k) GitHub repositories to study their implementation logic before building, and reuse implementations or code when safe to avoid rebuilding mature wheels.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
maturity: experimental
review_after: 2027-02-19
escape_condition: The feature is tiny, mechanical, or already answered by a repository-native pattern; or reuse is barred by project policy, license, security, or trust boundaries and building from scratch is the only safe route.
escape_scope: rule-applicability
---

# Large-Feature Reference Reuse

Use this rule when a user requests a large requirement: a substantial,
multi-stage, production-adjacent feature, module, subsystem, or integration
whose end-to-end implementation would take many steps and whose logic is
likely already solved by mature public projects.

## Priority: Research High-Star Implementations First

Before building a large feature from scratch, prioritize researching public
GitHub implementations:

1. Search GitHub for candidate repositories solving the same or a directly
   related problem. Prioritize high-star repositories — **at least 3000 stars**
   (`stars:>=3000`) — as the first candidates, then narrow by relevant
   language, license, update recency, archived state, and platform.
2. Study the winning candidate's implementation logic thoroughly: architecture,
   data flow, state transitions, key algorithms, failure and edge-case
   handling, and test strategy.
3. Judge whether reuse is appropriate before authoring any new code. If a
   mature wheel already solves the exact acceptance target, reuse is preferred
   over a blind rebuild — **avoid re-building what is already solved**.

High star count is a discovery signal, not proof of quality or license
compatibility. Always pair popularity with the safety and license screen below.

## Reuse When Safe

Reuse is allowed when a candidate passes every gate:

- **License**: permissive licenses (MIT, Apache-2.0, BSD) with attribution are
  reusable. Copyleft (GPL, AGPL, LGPL), no-license, or source-available
  licenses require explicit review or protocol-level reimplementation instead
  of code transplant.
- **Security**: scan dependencies, review install/build scripts, reject
  bundled binaries, generated/vendored obfuscated code, unexpected network or
  credential behavior, and broad permissions.
- **Provenance and maintenance**: confirmed canonical source and examined
  commit/tag, active maintenance and release posture, tests and CI.
- **Attribution**: record the canonical URL, license, and examined
  commit/tag; keep required notices when vendoring or copying.
- **Fit**: the mechanism and assumptions match the current product's
  requirements, interfaces, architecture, and platform.

Reuse both logic (design, algorithms, flow) and safe code, using the project's
own interfaces and integration. Where exact copying or dependency installation
is involved, additionally route through the repository's architecture,
security, license, and dependency-adoption gates.

## Protected Boundaries

Do not use this rule to transplant trust-critical or differentiating logic:
identity, authentication, authorization, user data, security, privacy,
payments, entitlements, destructive migrations, or core product moat. For
those, external work may still teach standards, failure modes, and tests, but
must not supply the product decision or a blind transplant. Never import code
that could carry malware, backdoors, or undisclosed data exfiltration; inspect
the material before executing or integrating it, ideally in a task-owned
isolated sandbox without credentials or Production access.

## Relationship With Other Rules

- `rules/open-source-implementation-reference.md` governs bounded reference
  research and evidence-only study. This rule is its proactive complement for
  **large requirements**: it makes high-star discovery and safe reuse the
  default priority instead of independent rebuilding.
- `rules/external-evidence-governance.md` governs external evidence before it
  is promoted into devrules.
- License, security, and dependency decisions always outrank a reuse
  preference; when a screening gate fails, build independently from a concise
  mechanism note.

## Completion

Reuse or rebuild, the original acceptance path must still pass:
repository-native checks, focused tests for the changed behavior, and a final
diff review for regressions and unintended scope. Popularity cannot prove that
the integrated implementation meets this product's behavior, quality,
security, or release requirements.
