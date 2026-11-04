---
description: Capability owner for read-only feature deliberation and routing eligibility.
ownership: shared
---

# DevRules Intelligence Kernel Module

## Purpose

This module owns executable system-level feature deliberation, the read-only
activation gate, project-local candidate growth coordination, and evidence-bound
outcome learning. It never takes implementation ownership and never promotes
candidate experience into canonical Memory, Retrospective, rules, workflows, or
registries.

## Current capabilities

- `intelligence.contract@1`
- `intelligence.feature-assessment@1`
- `intelligence.system-snapshot@1`
- `intelligence.activation-gate@1`
- `intelligence.self-growth@1`
- `intelligence.outcome-learning@1`

Revision 8 keeps all writes project-local and candidate-only. It also declares
bounded human-language discovery terms separately from machine compatibility
aliases, so long natural-language requests can resolve this existing module.
The single writer remains `growth-store.mjs`.

## Outcome-learning boundary

A merge, commit, generated document, model inference, synthetic record, or test
fixture is not success evidence. A real terminal observation may close one
Growth Cycle and create one `outcome-verified` Experience Episode. A Learning
Candidate requires at least two independent real contexts, stable direction and
lesson, and no unresolved correction, regression, rework, conflict, or
counterexample.

The Kernel may load at most eight bounded public-safe historical summaries into
a new live System Snapshot. Replay never reads current history.

## Entry and owners

The read-only Kernel enters through `scripts/devrules-lib/intelligence-kernel-command.mjs`
and `scripts/devrules-lib/intelligence-kernel/command.mjs`. Its proposal,
repository, snapshot and decision owners live in that directory; the root
`intelligence-kernel/` supplies policy/schema contracts. `growth.mjs` rechecks
activation before opening cycles, and the legacy adapter only reads source
candidates. The read-only activation owner verifies proposal/action binding,
deterministic replay, current authority and task-bound specialist/user receipts;
it never grants execution authority. `rules/devrules-intelligence-kernel.md` and
`workflows/devrules-intelligence-kernel.md` preserve the existing execution,
Goal, routing, memory and release owners; `docs/intelligence-kernel/` records
phase limits.

Phase 5 adds strict outcome records and read-only owner receipt verification in
`outcome-contract.mjs` and `outcome-verification.mjs`. `outcome.mjs` and
`learning.mjs` use the existing Growth writer; `experience-feedback.mjs` rereads
bound artifacts and excludes unresolved adverse history. Source tests, safe
actual-project integration and migration establish implementation acceptance;
authentic later use remains required for learning eligibility and effect claims.

The `devrules-system-change` route injects the Kernel workflow for system
proposals/reviews, its command and owner paths. Route selection does not run a
background observer or authorize mutation. Release routing honors explicit
no-version/no-release scope. Policy3 classifies specialist needs during
assessment and verifies exact review bindings at activation, preserving legacy
packet replay.

## Preserved owners

Memory and Retrospective remain the only canonical promotion owners. Outcome
Evidence remains the result-evidence authority. Goal, routing, workflow
execution, architecture, security, cost, quality, release, Delivery and domain
owners remain independent.

## Verification

Run the Phase 1–5 aggregate selftest, module and host-capability checks, CLI,
routing, workflow, global, repository-self-model and Delivery Packet validation
on the exact submitted head.
