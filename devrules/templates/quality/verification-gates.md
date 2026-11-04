---
title: Verification Gates
description: Pattern for risk-based gates, CI/local commands, platform checks, release gates, and acceptance criteria.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - CI pipelines
  - release workflows
  - multi-platform projects
  - desktop apps
  - safety-sensitive changes
use_when:
  - A project needs standard gates before merge, deploy, or release.
do_not_use_when:
  - No repeatable verification command exists and the task is exploratory.
outputs:
  - gate matrix
  - command list
  - acceptance criteria
  - residual risk notes
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/release.md
  - devrules/workflows/web-application-development.md
last_reviewed: 2026-07-27
---

# Verification Gates

Verification gates should be explicit and risk-based.

## Current-Phase Verification

For every gate, record the source, protected current outcome, actual dependent
action, applicable stage, executable method, and failure disposition. During
project adaptation, reconcile inherited requirements through
`workflows/product-development-lifecycle.md` before freezing them.

| Current claim | Preferred evidence | Remaining claim, when applicable |
| --- | --- | --- |
| iOS/iPadOS app journey | Exact simulator build, automated or Agent-operated actions and state readback | Physical hardware, signing and store evidence at their actual gate |
| Android app journey | Exact emulator build, UI/runtime checks and recovery | Hardware-specific behavior and distribution |
| Desktop or web journey | Native app/browser interaction with current build and real state | Other unobserved environments |
| Game core loop | Engine runtime or playable build with input, feedback, outcome and repeat | Actual-player preference, comprehension and enjoyment |
| API/backend behavior | Contract/integration checks against the declared test environment | Unobserved live integrations and production state |

These are direct checks for behavior they actually exercise. They do not prove
another device, human preference or release readiness. Missing downstream
evidence remains unverified while current development continues. A local failed
check requires diagnosis and bounded repair; it does not suspend independent
work. The user need not repeat an Agent-operable test or approve its evidence.

## Gate Types

- format/lint
- typecheck
- unit tests
- contract tests
- integration tests
- build
- migration validation
- security checks
- smoke tests
- visual checks
- platform-specific checks

## Four Evidence Layers

Keep four claims separate:

| Layer | Proves | Does not prove |
| --- | --- | --- |
| Fast local | dependencies, static analysis, and contract registries | full behavior or target environment |
| Full local | focused/full tests and a production build | deployed schema, credentials, runtime, or URL |
| Environment | exact target identity, migration replay, access isolation, runtime, secret references, smoke, and rollback | which bytes are currently deployed |
| Post-release readback | deployed commit/version, health, critical paths, observability, and rollback availability | future reliability |

A repository may encode these gates in a machine-readable manifest. The
manifest names commands and evidence fields; it does not turn a declared result
into proof.

## Evidence Generator Safety

When a project generates release evidence:

- default to read-only and stdout-only;
- require an explicit output path before writing;
- record environment-variable names or secret references, never values;
- reject unknown evidence keys and invalid statuses;
- keep local, environment, and deployment readback states explicit;
- fail closed in strict mode until the clean commit, required gates, rollback,
  and readback are passed;
- never deploy, migrate, mutate accounts, or run Production smoke as an
  implicit side effect.

## Acceptance Criteria

For each task define:

- what must work
- what must not regress
- commands run
- evidence produced
- known gaps
- owner of follow-up

## Platform Gates

Multi-platform projects should define:

- shared core checks
- shared contract compatibility for every consumer
- Web lane checks
- desktop/native host checks
- independent Android and iOS host checks
- compact/medium/expanded UI adaptation and input/accessibility checks
- data sync and remote-command checks as separate planes
- commerce entitlement projection and server-enforcement checks
- bridge/API contract checks
- manifest/route governance checks

Use `templates/quality/multi-platform-acceptance.md` when the release or milestone
claims behavior across more than one carrier.

## Review Checklist

- Required commands are documented.
- Gates match risk class.
- Local and CI commands are aligned.
- Failed gates block release or produce explicit residual risk.
- Evidence is saved for high-risk releases.
- Local, environment, and deployed-state claims are not conflated.
- Secret-like values and unknown evidence fields are rejected before output.
