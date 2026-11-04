# Design Intelligence Hub Phase 4 — Critic Ensemble and Pairwise Decision

## Capability boundary

Phase 4 adds:

```text
design.critique@1
design.pairwise-preference@1
```

The first compiles deterministic checks and byte-verified evidence-bound
multi-role critique without an aggregate score. The second creates an
immutable-digest-derived blind A/B board and records one candidate-level
decision while forbidding persistent preference writes.

## Implemented integration

The current implementation includes:

- strict Critic, Evidence, Evidence Verification, Observation, Critique,
  Pairwise, Repair, Review Workspace, private Pilot, and acceptance contracts;
- live device-private evidence verification before critique;
- valid PNG signature, chunk, CRC, dimension, IDAT, and IEND checks;
- valid JSON checks for non-screenshot evidence;
- role-scoped finding dimensions and veto classes;
- non-overridable critical vetoes and cross-role contradiction preservation;
- honest visual-unavailable `not-observed` degradation;
- caller-independent A/B order derived from immutable review digests;
- exact Board + Critique + Pairwise Request + Decision Input binding;
- selection-owner preservation from Pairwise Request through Decision Receipt;
- independent veto derivation from Critic Findings before eligibility is trusted;
- observed findings required for pass/partial verdicts, with explicit
  `not-observed` degradation preserved;
- role coverage reconstructed from per-candidate observations before summarized
  eligibility is trusted, including when outer digests are recalculated;
- A, B, tie, and reject-both decision consistency;
- immutable reject-both required-change derivation;
- candidate-observation-only receipts with no persistent preference write;
- one-dominant-residual repair plans requiring newly verified evidence;
- device-private create-only review workspaces;
- distinct-origin zero-write private-project Pilot contracts;
- exact-ref final acceptance orchestration;
- Design Hub facade, Host Capability, CLI registry, and modular routing.

## Safety properties

Implementation ownership and closest checks are indexed in
[the review runtime map](../../scripts/devrules-lib/design-hub/README.md).
The public contract dispatcher delegates to bounded evidence, observation,
bundle and pairwise families; the module declares their full file set and its
isolated-runtime test loads that distribution without the development checkout.

- Critical vetoes cannot be averaged away, selected through a blind label, or
  overridden.
- Deleting, adding, or altering a summarized veto without its evidence-bound
  Critic Finding is rejected.
- A critic cannot assess a dimension or issue a veto outside its registry.
- Contradictions require distinct roles and remain unresolved.
- Visual-unavailable execution degrades to `not-observed`.
- The candidate generator cannot be the sole evaluator.
- Pairwise comparison requires one candidate set and one content lock.
- A/B order cannot be controlled by caller nonce or left/right input order.
- Pairwise decision cannot substitute the authorized `selectionOwner`.
- `tie` requires two eligible candidates; both blocked candidates require
  `reject-both`.
- Review workspaces are device-private, create-only, and removable.
- Project writes, preference persistence, authority promotion, network
  acquisition, background work, release, and Production mutation are forbidden.

## Cloud and local gates

Phase 4 now follows `docs/design-hub/cloud-development-continuation.md`.

```text
Cloud Phase Development Gate: passed for the declared source scope
Phase 4 local Acceptance/Merge Gate: pending
Phase 5 cloud development: allowed
Phase 5 merge: blocked until Phase 4 is locally accepted and merged
```

The deferred local matrix protects Phase 4 final acceptance, merge, and exact
runtime/private-Pilot claims. It does not block further cloud implementation.
Phase 5 must use a stacked Draft PR based on the exact current Phase 4 head and
must treat real private-project runtime behavior as unproven until the local
backlog is completed.

## Local validation backlog

The following remain required later:

1. every Phase 4 focused contract, evidence, critique, veto, degraded-mode,
   pairwise, workspace, CLI, module, routing, Pilot, and acceptance-plan test;
2. all accepted Phase 0–3 regressions;
3. Host Capability, workflow activation, CLI registry, routing, and global
   devrules regressions;
4. module audit and module compile dry-run;
5. strict audit, delivery validation, and immutable-SHA `git diff --check`;
6. two authenticated distinct-origin private-project zero-write Pilots;
7. exact local and remote base/head identity before and after the full matrix;
8. a passing content-free acceptance receipt and an acceptance-only commit.

These items are **blocking for Phase 4 local acceptance and merge**, not for
Phase 5 cloud source development.

## Current state

```text
PR: #32
PR state: open Draft
Packet: local-validation-required
Cloud implementation: complete for Phase 4 source scope
Cloud continuation: allowed
Phase 4 locally accepted: no
Phase 4 merge-ready: no
Phase 5 cloud development: yes, stacked Draft only
Phase 5 merge-ready: no
```

No unexecuted check is represented as passing. No later phase may claim that
Phase 4 real-device, runtime, or private-project behavior is already proven.
