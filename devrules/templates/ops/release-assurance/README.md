---
title: Release Assurance Receipts
description: Candidate-bound product acceptance, full-repository audit, and ASO plans and receipts.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: local
related_workflows:
  - devrules/workflows/product-acceptance.md
  - devrules/workflows/full-repository-audit.md
  - devrules/workflows/apple-app-store-aso.md
  - devrules/workflows/apple-app-store-launch.md
---

# Release Assurance Receipts

Use the shared plan and receipt schema for three independent release checks:

- `product-acceptance`: PRD scope, user journeys, UX, data/recovery, and known
  product limitations;
- `full-repository-audit`: complete inventory, architecture/code audit,
  verification, counter-audit, and Git handoff;
- `aso`: positioning, claims, metadata, localization, assets, and policy/IP.

Create a candidate-bound plan:

```sh
devrules assurance init \
  --repo . \
  --track product-acceptance \
  --candidate ios-1.0-42 \
  --source-commit <commit> \
  --apply
```

Edit the project-owned schema-v2 plan and attach claim-scoped `candidate`
evidence. Each passed item needs a falsifiable criterion, observed outcome,
appropriate observation method, exact claim IDs and scope, candidate/source
binding, repository-local SHA-256, limitations, and an explicit contradictions
array. Then let the audit gate write the compact receipt:

```sh
devrules assurance audit \
  --repo . \
  --track product-acceptance \
  --candidate ios-1.0-42 \
  --apply
```

The command never performs an Apple or other provider write. Apple Launch reads
the three receipts automatically from the candidate's `assurance/` directory.
Changing the candidate, source commit, version/build, evidence binding, or
receipt content invalidates the aggregate pre-submission gate.

Only the audit gate marks evidence `verified`. A producer-authored `verified`
or `approved`, a mutable URL, a generic report, or the same artifact copied
under several evidence IDs is rejected. Evidence count is summary data only;
the verdict comes from exact claim coverage, admissible modality, current
artifact bytes, and contradiction reconciliation.

## Single-owner matrix

| Workflow | Owns | Does not re-audit |
| --- | --- | --- |
| Product acceptance | PRD scope and shipped user journeys | code structure, store policy, provider state |
| Full-repository audit | architecture, code health, local verification, Git handoff | listing conversion, Apple submission state |
| ASO | positioning, listing fields, localization, creative conversion | implementation quality, policy adjudication |
| App Review risk | Apple policy and likely rejection risks | repository-wide quality, product acceptance |
| TestFlight control | exact distributed Build and QA registry | code/listing audit or Apple Launch approval |
| Physical-device QA | exact-Build on-device execution | provider or commercial decisions |
| Apple Launch | G0-G10 aggregation, legal/commercial decisions, final submission/release approval, provider readback | rerunning specialist checks |

Run each specialist command once for a changed dependency. Multiple downstream
gates may reference the same evidence, but they consume its receipt instead of
rerunning or copying the specialist workflow. Receipt evidence is content-hashed;
changing evidence, a receipt, TestFlight candidate state, or App Review risk
automatically makes prior submission/release approval stale.

## Minimal Apple finalization route

1. Complete the TestFlight Build loop and select one exact tested Build as the
   audit basis; this is not yet the formal release candidate.
2. Run product acceptance, full-repository audit, and candidate App Review risk
   under their own workflows. If a fix changes source or binary, return through
   a new TestFlight Build and exact-Build device QA before refreshing the
   affected receipts.
3. When those receipts and TestFlight evidence are current for one unchanged
   binding, promote it as the formal release candidate and enter Apple Launch.
4. Apple Launch performs launch-owned ASO/materials/commercial work and consumes
   upstream receipts. A missing or stale upstream item blocks the transition
   and emits a `specialist-handoff`; it is never executed as part of Launch or
   faked by `devrules assurance audit --apply`.
5. Repeat only the aggregate preflight after the owning workflow returns its
   current receipt. After the owner explicitly authorizes the exact external
   action, perform submission/provider writes with readback. Run G10 only after
   storefront availability.

Safe handoffs may continue automatically at the Agent layer, but ownership does
not move: `canAutoRun` is reserved for a real machine command,
`canAutoContinue` may dispatch a local specialist workflow, and protected
device/provider/human boundaries always stop.

Revalidate the smallest affected boundary:

| Changed dependency | Revalidate | Preserve |
| --- | --- | --- |
| Source, entitlement, SDK, or data behavior | affected code/product/risk checks, new exact Build | unchanged positioning and account evidence |
| Build only, with identical source and scope | TestFlight/device and candidate-bound assets; rebind still-current receipts | code findings and tests whose inputs did not change |
| Listing field, locale, or creative | ASO, affected App Review risk, G3/G4 | code audit and device execution |
| Privacy, capability, commerce, or region decision | affected G2/G5/G6 and review risk; binary only when implementation changed | unrelated specialist receipts |
| Evidence file or specialist verdict | that owning receipt and Apple Launch approval | other receipts |
| Provider submission/storefront state | G9 or G10 readback only | local audits and candidate evidence |

When Apple Launch is the parent coordinator, its G9 submission approval and
release-action approval are the only final owner prompts. Do not additionally
require TestFlight `review-submission` or `store-release` approval. Those gates
remain available only when TestFlight control is used as a standalone release
coordinator.
