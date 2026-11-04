---
description: Evidence-driven review workflow for security, privacy, credentials, permissions, trust boundaries, and release-sensitive platform declarations.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Security And Privacy Review

Use this workflow when the requested outcome is an audit or review rather than
an implementation shortcut. It covers application code, configuration,
platform declarations, local artifacts, provider boundaries, and release
evidence without assuming that one passing scan proves the whole system safe.

This review is advisory. Missing receipt registration does not block an analysis
reply or require a second user approval. The full explicit workflow verification
still reports missing evidence; do not claim an unverified review passed.
Production, release, credential and destructive actions retain their own gates,
even when this review is complete. A route selected by security words does not
turn ordinary development into a protected action.

## Goal

Produce a bounded, evidence-backed risk assessment that:

- names the data, secrets, permissions, and trust boundaries in scope;
- distinguishes source behavior, built-product behavior, provider state, and
  legal or owner-controlled decisions;
- repairs locally controllable root causes when authorized;
- keeps credentials and private data out of logs and tracked evidence; and
- leaves every unresolved risk with an owner and a concrete closure condition.

## Review Steps

1. **Establish the boundary**
   - Identify the product surface, data flow, privileged operation, provider,
     platform entitlement, release artifact, and environments in scope.
   - Read the nearest architecture, security, privacy, release, and provider
     authorities. Do not infer Production or legal state from local config.

2. **Inventory without disclosure**
   - Record secret and credential classes, storage authorities, consumers,
     rotation or revocation paths, and logging/retention rules without reading
     or printing values.
   - Search tracked source and built artifacts for forbidden secret material,
     debug entitlements, undeclared network/provider dependencies, and private
     files. Treat a clean literal scan as only one evidence class.

3. **Trace enforcement**
   - Locate where permissions, authorization, entitlement, data-size,
     redaction, import/export, replay, and deletion rules are enforced.
   - Verify consequential rules at the native/server/provider boundary rather
     than accepting UI-only checks.

4. **Reconcile declarations and runtime**
   - Compare privacy manifests, entitlements, signing identities, dependency
     manifests, data collection declarations, and provider configuration with
     actual code and the built product.
   - Keep Simulator, unsigned build, signed candidate, TestFlight, Production,
     and live-provider evidence separate.

5. **Test proportionately**
   - Add or run focused regression coverage for a reproduced defect, stable
     trust-boundary contract, redaction rule, unsafe input, replay behavior, or
     release declaration affected by the change.
   - Run the repository security/privacy checks, relevant build or artifact
     inspection, and the applicable code-health or release gate.

6. **Close or assign findings**
   - Fix authorized local root causes through the owning module.
   - Do not invent legal facts, attest for an owner, rotate credentials, change
     provider state, or weaken a gate without the authority required for that
     exact action.
   - Record severity, evidence, affected boundary, owner, and the condition that
     proves closure. Residual risk requires explicit acceptance when the
     protected action cannot safely proceed.

## Verification Contract

A review is accepted only when each in-scope claim names its evidence class and
freshness. Static scans, focused tests, full runtime matrices, signed-artifact
inspection, provider readback, and legal or owner decisions are independent
proofs; none silently substitutes for another.

Report:

- reviewed boundaries and current authority;
- confirmed findings and fixes;
- commands, tests, artifacts, and provider readbacks actually verified;
- unverified surfaces and why; and
- remaining owner, provider, device, or Production actions.
