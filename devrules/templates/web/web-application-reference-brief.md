---
title: Web Application Reference Brief
description: Project-owned decisions and acceptance evidence for a reusable Web application reference implementation.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Web Application Reference Brief

## Outcome And Baseline

- Product/reference family:
- Stage:
- Baseline commit:
- Stable journeys to preserve:
- Stack/deployment shape:
- Native fast/full gates:
- External-write boundaries:
- Reference owner:

## Capability Selection

| Capability | required-now/reference-pack/project-only/deferred | Owner | Contract/evidence |
| --- | --- | --- | --- |
| App shell and module manifest |  |  |  |
| Identity/access/entitlements |  |  |  |
| Operations control plane |  |  | `operations-control-plane-brief.md` |
| Admin registry/elevated actions |  |  |  |
| External/AI gateway |  |  |  |
| Prompt/config lifecycle |  |  |  |
| Data/schema/types |  |  |  |
| Edge/API and object storage |  |  |  |
| Durable workflows/observability |  |  |  |
| Quality/release evidence |  |  |  |
| Starter rehearsal |  |  |  |

## Architecture Contract

- Application-shell responsibilities:
- Module-manifest authority:
- Domain-kernel owner per module:
- Product projection and allowed actions:
- Operator projection and allowed actions:
- Resource/action/scope registry authority:
- Dependency direction:
- UI/business/data/provider boundaries:
- Generated artifacts and source authority:
- Compatibility facade/migration boundary:
- Large-file or other temporary exceptions and exit conditions:

## Access And Admin

- Authentication/session states:
- Role/permission authority:
- Entitlement/resource-limit authority:
- Server/database enforcement:
- Admin resource/action registry:
- Elevated mutation confirmation/audit:
- Multi-user/tenant denial tests:
- Universal capability decisions:
- Optional capability packs:
- Query/list/detail/bulk-result contract:
- Queue assignment/SLA/escalation contract:
- Configuration preview/rollout/rollback contract:

## External And AI Gateway

- Caller/auth boundary:
- Provider/config selection owner:
- Secret reference owner:
- Input/output envelope and limits:
- Rate/quota/timeout/cancellation:
- Cost and safety policy:
- Request/operation correlation:
- Prompt version/activation/rollback, if applicable:

## Data And Durable Operations

- Schema/migration authority:
- Generated type command/source:
- Isolation/ownership rules:
- Idempotency/constraint strategy:
- Storage ownership/checksum/cleanup:
- Job/workflow claim, lease, retry, pause/resume:
- Recovery and reconciliation:
- Redacted observability contract:

## Quality And Release

| Layer | Command/evidence | Result/owner |
| --- | --- | --- |
| Fast local gate |  |  |
| Full local gate |  |  |
| Target identity |  |  |
| Schema replay |  |  |
| Multi-user/tenant access |  |  |
| Runtime/Edge behavior |  |  |
| Secret references |  |  |
| Critical-path smoke |  |  |
| Rollback/restore rehearsal |  |  |
| Deployment readback |  |  |

## Starter Rehearsal

- Clean/empty target:
- Dry-run plan:
- Explicit apply:
- Generated contracts:
- Generated target preflight:
- Cleanup:
- Product facts/secrets excluded:

## Learning Ledger

| Lesson | project/reference-implementation/skill/devrules | Evidence | Counterexample/safety boundary | Next action |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |

## Phase Acceptance

| Phase | Acceptance evidence | Result | Remaining condition/owner |
| --- | --- | --- | --- |
| Baseline/selection |  | pass/fail |  |
| Shell/modules |  | pass/fail |  |
| Operations control plane |  | pass/fail/N/A |  |
| Access/admin |  | pass/fail/N/A |  |
| Gateway/AI |  | pass/fail/N/A |  |
| Prompt lifecycle |  | pass/fail/N/A |  |
| Data/operations |  | pass/fail/N/A |  |
| Quality/release |  | pass/fail |  |
| Rehearsal/learning |  | pass/fail |  |
