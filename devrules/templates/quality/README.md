---
title: Quality Domain Templates
description: Index for verification gates, testing strategy, evidence reports, completion audits, and release confidence.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - all production projects
  - desktop apps
  - web apps
  - AI systems
  - multi-platform products
use_when:
  - A project needs confidence, evidence, acceptance criteria, or release gates.
do_not_use_when:
  - The task is a tiny mechanical edit with obvious verification.
outputs:
  - test strategy
  - verification gate
  - evidence report
  - completion audit
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/release.md
  - devrules/workflows/debug-root-cause.md
last_reviewed: 2026-08-06
---

# Quality Domain Templates

Quality templates turn "seems done" into repeatable evidence.

## Templates

| Template | Use For |
| --- | --- |
| `test-strategy.md` | Unit, integration, contract, E2E, visual, performance, and migration tests. |
| `verification-gates.md` | Required gates before merge/release and risk-based verification. |
| `multi-platform-acceptance.md` | Target-bound shared/desktop/Android/iOS, adaptive UI, sync, remote-command, identity, entitlement, and candidate acceptance. |
| `evidence-reports.md` | Completion audit, handoff reports, release evidence, benchmark probes. |
| `code-health-policy.md` | Project-local tuning for touched-file ratchets, large-file budgets, exclusions, and documented cohesive-file exceptions. |
| `ios-simulator-device-profile.template.json` | Project-owned one-device/one-formal-App Simulator identity, canonical replacement policy, authentication-state roles, allowlist, and disposable-device exception contract. Copy it to `devrules/memory/ios-simulator-device-profile.json`, replace every example identity, keep credentials out of the profile, and validate it before persistent-device mutation. The profile is a shared portable contract: keep machine-local values (exact Simulator UDIDs, absolute paths) out of it and resolve them per machine at runtime or in a `*.local.*` sibling; a UDID pinned in the profile fails validation (UDIDs differ across machines). |
| `ios-physical-device-profile.template.json` | Project-owned preferred physical iPhone identity. Copy it to `devrules/memory/ios-physical-device-profile.json`, configure one model/product type, keep UDIDs and serials out, and let devicectl resolve the current runtime identifier. The preferred device wins when available; if it is unavailable, the resolver automatically degrades first to a connected physical iPhone and then to the Simulator verification lane when no physical iPhone is connected. A non-preferred device is never chosen while the preferred device is available and remains an explicit override when requested directly. |
