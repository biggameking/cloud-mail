---
description: Declared evidence lanes separate source continuation from acceptance and promotion.
ownership: shared
governs: repository
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
document_role: architecture
status: implemented-pending-parent-acceptance
---

# Delivery Validation Lanes

`delivery.validation-lanes@1` has one module, one route and one strict bundle
contract. Its runtime lives in `scripts/devrules-lib/delivery/validation-lanes.mjs`;
`templates/delivery/validation-lanes.template.json` is the sole starting template.
The alternative unimplemented plan/checks schema and duplicate route from the
cloud draft were removed during intake. No published consumer uses that schema.

## Evidence and authority

A bundle records source base/head, the current Draft PR, an optional unmerged
parent, policy and evidence lanes. Each lane has an exact ID, environment,
execution procedure, expected evidence, evidence references, status, protected
claims, reason and owner. The evaluator validates these declarations; it neither
executes their commands nor authenticates external evidence or GitHub identity.
`verificationScope: declared-evidence-only` is an explicit limitation. Actual
acceptance, merge, release and product authority remain with their existing
owners, which must verify current evidence and exact source identity.

Supported lane types are `cloud-observable`, `repository-local`,
`private-project`, `device-runtime`, `browser-runtime`, `gpu-runtime`,
`signing-release` and `manual-review`. Supported statuses are `passed`, `failed`,
`deferred` and `not-applicable`. A passed or failed declaration requires cited
evidence. A template starts deferred and grants no continuation permission.

## Claim evaluation

The protected claims are cloud development, dependent cloud development, local
acceptance, merge, release, runtime claims, project authority promotion and
dependent acceptance. An uncovered claim is blocked, with a `missing-coverage:`
reason. Not-applicable entries carry no protected claims and cannot establish
eligibility. Failed or deferred cloud-observable checks block cloud continuation,
regardless of an incorrectly omitted cloud claim. Local checks affect cloud work
only when explicitly marked as source-contract dependencies.

Failed local acceptance blocks merge, which blocks release and dependent
acceptance. An unmerged parent blocks local acceptance, merge, release and
dependent acceptance even if local tests pass. Its branch/head must match the
exact source base; the parent and current PR must belong to the same repository.
After verified parent merge, restack onto main and rebuild the bundle without
the unmerged parent. Removing a parent field is not proof of merge.

Runtime and project-authority claims need their own explicit coverage. They do
not automatically impose unrelated product-runtime gates on a source-only
control-plane release. Conversely, source tests never prove a future product's
visual quality, accessibility, behavior or production readiness.

## Stacked Draft planning

A plan requires the current PR identity; an older dependency cannot substitute
for it. The child branch and phase must be distinct, and branch names must be
valid Git refs. Full source commit identities are required. The plan binds the
current PR's exact branch/head, preserves Draft and parent-first merge, and
becomes stale on any parent-head change. It does not create a task, branch or PR.
A parent acceptance/merge check remains necessary even when declared lanes are
eligible. Source continuation never permits child acceptance ahead of its parent.

## Legacy conversion

`compile-manifest` requires valid executed/deferred arrays and typed identities;
it rejects unknown results or non-boolean blocking flags instead of silently
dropping checks or coercing malformed input. Classification uses legacy prose
as a migration hint and must be reviewed by the delivery owner. Nonblocking deferred entries remain deferred obligations, with their command,
owner and expected evidence intact; they never become not-applicable or passed. Missing current-PR metadata prevents stack permission.

## Commands and examples

Run `node scripts/delivery-validation-lanes.mjs --help` for validate, evaluate,
compile-manifest, check-action and stacked-plan. Commands are read-only and run no bundled
procedure. `delivery/validation-lanes/design-hub-phase-4.json` is a saved example
at its recorded revision, not a live GitHub or acceptance authority. It retains
the real-project and exact-head Phase4 blockers plus separate future product
runtime obligations. Refresh and verify it before any operational use.

`delivery-validation-lanes-full-selftest.mjs` verifies contract, evaluator,
stack, CLI, route, module and the saved Phase4 example. Intake regressions cover
missing evidence coverage, parent/base identity, invalid refs and malformed
legacy inputs. Fixtures prove deterministic contracts, not external facts.

## Deferred action boundaries

A deferred manifest entry may specify `requiredBefore`: `none`, `local-merge`,
`stage-boundary`, `target-release`, or `production-release`. Legacy `blocking:
true` means `local-merge`; false means `none`. Explicit gates must agree with
that legacy flag. `target-release` requires one exact `target`; other gates
must omit it. `blockingDevelopment`, when supplied, must be false.

Before a concrete action, use the existing read-only owner:

```bash
node scripts/delivery-validation-lanes.mjs check-action --manifest delivery/changes/example/manifest.json --before target-release --target windows --json
```

This checks recorded obligations, not authority, Git freshness, or whether cited
results really happened. `eligible` is not release permission. Missing Windows
validation blocks the Windows action, not a macOS action or local merge. A
production-wide release includes all remaining target gates; release also retains
unmet stage and merge gates. Actual recorded failures remain blockers requiring
repair. `none` retains follow-up responsibility without an action gate. The broad
claim evaluator stays conservative; use the exact action check for target scope.
Stacked child Draft and parent-first acceptance requirements remain in force.
