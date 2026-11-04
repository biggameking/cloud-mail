---
description: Executable Knowledge Compiler contracts, candidate tooling, private catalog review, retrieval, lifecycle, and effect observation.
ownership: shared
governs: agent
activation: explicit
enforcement: hard
decision_owner: devrules
side_effects: local
---

# Knowledge Compiler Runtime Library

This directory owns source-neutral Knowledge Compiler contracts and bounded
candidate-only runtime. Provider-specific extraction stays under
`integrations/`; source acquisition, native artifact generation, maintained
Skill authority, projection and publication retain their existing owners.

## P2 contract and planning owners

- `contract.mjs` — stable public facade for the existing contract APIs.
- `contract-primitives.mjs` — shared field checks, constants, canonical identity,
  portable references and destination denial; imports no contract family.
- `contract-intake.mjs` — source intake and canonicalization.
- `contract-source.mjs` — source sets and extraction records.
- `contract-ir.mjs` — Knowledge IR fields, provenance and coverage.
- `contract-candidate.mjs` — Skill plans and candidate packages.
- `contract-evaluation.mjs` — comparative evaluation and lifecycle legality.
- `contract-planner.mjs` — planner output and canonical plan identity.
- `plan.mjs` — deterministic read-only Skill-formation decision; ordered gates
  share one outcome/recovery/identity owner. Review the P2 selftest for single
  and combined admission failures before changing gate composition.
- `selftest.mjs` — P2 positive, negative, replay, provenance, coverage,
  evaluation and lifecycle cases.
- `evaluation-contract-selftest.mjs` — malformed evaluation containers/rows
  return structured errors; the assertion wrapper retains its validation error.
- `ir-contract-selftest.mjs` — schema-invalid IR metadata and supporting-unit
  inputs return structured errors without losing valid-record semantics.

Callers retain `contract.mjs` or `index.mjs` imports. A contract family depends
only on the shared primitives, never back on the facade or another family.
`module-selftest.mjs` loads the contract and planner from only the module's
declared runtime files, so a complete checkout cannot hide missing distribution
dependencies. Use this table to load only the family relevant to a change.

Evaluation validation checks all fields before comparing runs, metric coverage
and verdicts. A malformed record stops at those field errors; dependent semantic
diagnostics apply only after the fields pass. Valid records retain their existing
comparison rules and diagnostic order. These checks do not perform evaluation
or grant candidate promotion authority.

Field-invalid IR references do not enter dependent traversal or identity
interpolation.

## P3 extraction bridge

- `providers/book-to-skill.mjs` — binds the pinned extraction adapter under
  `integrations/book-to-skill/` to the P2 `ExtractionRecord` validator.

After field validation, extraction failure entries must reference the requested
source set and extracted units must reference the processed source set. The
existing processed-to-requested check closes that chain. `p4-selftest.mjs`
checks these rejections at both validation and private candidate rendering;
the P3 and P5 suites retain their real producer coverage.

It does not discover sources, install dependencies, enable network, choose a
model, render a candidate, promote, project or publish.
Extracted text remains untrusted private data.

## P4 private-candidate owners

- `candidate-constants.mjs` — fixed private candidate file and authority
  contracts.
- `candidate-input.mjs` — P2 source/IR/plan, security and rights alignment.
- `candidate-content.mjs` — inert `SKILL.md` and provenance-bound references.
- `candidate-reports.mjs` — provenance, coverage, security, rights, evaluation,
  manifest and P2 `CandidatePackage` summaries.
- `candidate-bundle.mjs` — candidate identity, assessment revision and
  whole-bundle validation.
- `candidate-pipeline.mjs` — authorization bound to exact planner,
  source/extraction, IR, and Skill-plan identities.
- `comparative-evaluation.mjs` — equivalent baseline/candidate comparison.
- `candidate-revision.mjs` — non-destructive revision/tombstone comparison.
- `candidate-materializer.mjs` — dry-run-first atomic no-overwrite private
  directory materialization and exact failure rollback.
- `p4-selftest.mjs` — focused positive and fail-closed fixtures.
- `p4-macos-local-acceptance.mjs` — real network-denied P3-to-P4 composition,
  inspection, prohibited-lane rejection and temporary private materialization.

P4 can create an in-memory bundle without filesystem authority. A separate
exact authorization can create one new private directory. P4 does not install a
Skill or grant catalog, promotion, projection, release or publication authority.

## P5 acquisition compatibility

- `acquisition/contract.mjs` — strict non-secret acquisition metadata and URL
  policy.
- `acquisition/normalize.mjs` — converts existing article-internalizer snapshots
  and verified research receipts without retaining raw bodies.
- `acquisition/compatibility.mjs` — maps records to the existing P2 `SourceSet`
  and `ExtractionRecord` contracts and reports readiness.
- `acquisition/p5-selftest.mjs` — ready/blocked/partial, URL, digest, privacy and
  no-fetch/no-execution cases.

P5 is not a fetcher. It imports no HTTP, browser or child-process owner and has
no formation authority. Raw content remains with the existing private-artifact
owner.

Local semantic content inspection rejects symbolic links at the selected file
and every path component before reading bytes. The only compatibility exception
is the fixed Darwin root aliases (`/etc`, `/tmp`, and `/var`); user-controlled
or nested links cannot redirect inspection outside the path the caller selected.

## P7 private catalog and eligibility

- `private-catalog.mjs` — pure metadata entry/catalog construction,
  deterministic identity, bounded state transitions and candidate-to-entry
  mapping. It stores no raw content, secrets or absolute paths and performs no
  filesystem/network action.
- `promotion-eligibility.mjs` — pure review-receipt and eligibility decision.
  It validates the exact private entry, P4 bundle, P2 evaluation, destination
  and reviewer evidence. It never performs the resulting promotion.
- `private-catalog-boundary-selftest.mjs` — malformed review evidence, child
  entries and non-string identities produce field diagnostics without coercion
  or sorting crashes. The valid metadata protocol remains unchanged.
- `p7-selftest.mjs` — catalog, tamper, lifecycle, public/private rights and
  all-false authority coverage.

`ELIGIBLE_FOR_REVIEW` means only that the existing maintained-Skill owner may
begin its own review. It does not grant catalog mutation, Skill installation,
`jax-skills` mutation, projection, release or publication.

P7 selects no persistent catalog owner; persistence remains disabled until a
separate accepted lifecycle assigns one.

## P8 lifecycle and effect evidence

- `retrieval-plan.mjs` — deterministic metadata-only selection with entry and
  context budgets. It cannot open a private locator or scan the full corpus.
- `lifecycle-observation.mjs` — append-only digest-chained lifecycle events and
  the stable observation API. `lifecycle-source-observation.mjs` owns source
  snapshots and aggregate drift; `lifecycle-observation-primitives.mjs` owns
  shared exact-object, identity and digest checks.
- `lifecycle-observation-boundary-selftest.mjs` — malformed log rows, inherited
  event names and non-string identities return field diagnostics.
- `usage-observation.mjs` — de-identified task fingerprints, outcome dimensions,
  correction fingerprints, bounded cost counters, and failure classifications.
  It rejects prompts, outputs, source text, email/document bodies, credentials,
  and absolute paths.
- `effect-review.mjs` — non-mutating recommendations to keep, collect evidence,
  or review revision/deprecation/revocation.
- `p8-selftest.mjs` — retrieval, drift, append-chain, usage, repeated-failure,
  severe-rights/security/privacy, revocation, and no-I/O coverage.

Every P8 recommendation is an advisory transition to an existing owner. It
does not grant catalog mutation, Skill installation, `jax-skills` mutation,
projection, release, or publication.

P8 inherits P7 decision C and creates no persistent evidence writer or
cross-device state owner. Invalid or future-dated evidence fails closed.

## Phase chain

```text
P5 existing acquisition receipt | P3 pinned network-denied extraction
 -> P2 SourceSet + ExtractionRecord -> P2 formation planner
 -> P4 explicit render -> inert private candidate -> explicit private materialization
 -> P7 metadata-only catalog entry -> eligibility decision (promote=false)
 -> P8 metadata-first retrieval -> usage observation -> non-mutating effect review
 -> existing maintained-Skill / lifecycle governance
```

## Public import surface

`index.mjs` exports accepted P2–P8 APIs. Importers should not reach through
another subsystem's private implementation files.

## Verification

```bash
node scripts/devrules-lib/knowledge-compiler/selftest.mjs
node scripts/devrules-lib/knowledge-compiler/evaluation-contract-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/ir-contract-selftest.mjs
node integrations/book-to-skill/selftest.mjs
node scripts/devrules-lib/knowledge-compiler/p4-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/acquisition/p5-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/p7-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/p8-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/module-selftest.mjs
```

No focused test grants acquisition, model, catalog, promotion, projection,
release or publication authority.

The planner and P2/P4 conformance entries retain their current ownership after
source review. Per-file hashes, rationale and reopening conditions live in
[the audit review](../../../docs/repository-audit/knowledge-planner-review-verification.json).
A retained size warning does not close functional findings. AUD-140 is repaired:
multiple denied destinations share one blocker code while preserving every reason
and canonical ordering; the P2 selftest covers combined and reordered inputs.
AUD-149–151 are repaired: destination identities retain the portable-reference
contract, diagnostic prose stays bounded, unresolved rights/overlap defer, and
malformed planner fields return structured errors. P2 tests cover long references,
large source collections, rejection precedence and all-false authority.
