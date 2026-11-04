---
description: Separate cloud development continuation from local, private, device and release acceptance obligations.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Delivery Validation Lanes

## Capability

```text
delivery.validation-lanes@1
```

This capability answers distinct questions instead of compressing every missing environment into one generic blocker:

```text
May source development continue in the cloud?
May the current phase be locally accepted?
May the current phase merge?
May it release?
May runtime or project-authority claims be made?
May a dependent phase begin cloud source development?
May a dependent phase be accepted?
```

## Default rule

A deferred local, private-project, device, browser, GPU, signing or manual-review lane does **not** block cloud source development merely because its environment is unavailable.

It still blocks every claim explicitly protected by that lane, normally:

```text
local-acceptance
merge
release
runtime-claim
project-authority-promotion
dependent-acceptance
```

A failed or deferred cloud-observable source, contract, ownership, security or data-loss check blocks cloud continuation even when its author omitted the following claims:

```text
cloud-development
dependent-cloud-development
```

A non-cloud lane may protect a cloud claim only when `cloudImpact = source-contract`. This is reserved for cases where the missing evidence is itself required to make the next source change safe. The lane must not use this escape hatch merely because local validation is unfinished.

## Cross-repository authority scoping

A target project, the immutable released devrules runtime applied to that project,
and the mutable shared devrules source are three different authorities. Classify
them independently before setting any blocker.

A dirty, ahead, unpublished, divergent, or tag-incoherent source restricts only
the operations whose safety or publication proof is unresolved. It does not ban
safe inspection, checkpointing, or authorized task-owned repair. Route those
operations through `workflows/shared-source-safety.md`; do not freeze the very
maintenance needed to resolve the blocker.

It does **not** by itself block a target project's cloud branch, Draft pull
request, product fix, App Store remediation, or application of the latest
verified immutable devrules release. Reuse a separately owned maintenance lane,
bind it to its source fingerprint, and continue the next safe target action.

To mark the target project `source-contract` blocked, record:

1. the exact target-project action that cannot proceed;
2. the exact unreleased source revision or changed paths it requires;
3. why the newest verified immutable release is insufficient;
4. the maintenance owner and recovery action; and
5. the evidence change that will allow reevaluation.

“Shared source is dirty”, “a tag does not match”, “maintenance has not
converged”, or “DevSpace is unavailable” is not that proof. Repeating an
unchanged blocker is not progress. First make a concrete disposition; then
park only the dependent action behind a real external/user-presence condition.
Fresh preflight is still required before any resumed mutation or acceptance.

## Evidence semantics

```text
passed         -> observed evidence satisfies the lane
failed         -> observed evidence disproves the protected claim
deferred       -> evidence remains owed; it is not a pass
not-applicable -> the lane protects no claim and cites no evidence
```

The evaluator checks declared evidence only; it does not authenticate citations, run tests, or grant action permissions. The existing delivery owner must verify current sources and evidence before acceptance or publication. Missing protected-claim coverage remains blocked, and not-applicable entries cannot grant eligibility.

A passed or failed lane must cite evidence. Deferred evidence must name the exact command or procedure, required environment, expected artifact, protected claims and later owner.

For hook, continuation, scheduler, and other host-automation changes, a simulated handler invocation proves handler logic only. Claim that the automation works only after observing a real host invocation of the installed version; until then report the host lane as deferred.

Before deferring a user's device operation, discover the actual DevSpace tools
and use the available read-only identity/path preflight. Installed-app metadata,
a remembered connection error, or a cloud sandbox is not current local evidence.
A real discovery/auth/path failure permits scoped deferral; it does not excuse
remaining cloud-observable checks. Existing authorization is reused, not requested
again merely because the task crosses from cloud into local assistance.

## Stacked development

When parent local acceptance is deferred but cloud continuation is authorized:

1. branch from the exact parent PR head;
2. target the parent feature branch;
3. record parent PR, URL, branch and exact head;
4. list provisional parent outputs;
5. keep the child PR Draft;
6. block child acceptance and merge until the parent is accepted and merged;
7. restack whenever the parent head changes;
8. invalidate only decisions that depend on a repaired parent output.

A stacked Draft is source-development authorization, not runtime proof.

## Completion boundary

After independently verifying the current source and PR, the lane evaluator may report conditional source-continuation eligibility:

```text
continuation-authorized
canStartStackedDraft = true
```

while simultaneously returning:

```text
canAccept = false
canMerge = false
canRelease = false
```

This is intentional and must not be rewritten as contradictory status.

## Forbidden shortcuts

- Do not mark a deferred lane passed because a test file exists.
- Do not use absence of a local checkout as a cloud-development blocker by default.
- Do not treat shared-source maintenance as a target blocker without the exact dependency above.
- Do not wait for DevSpace before performing independent cloud-observable work.
- Do not remove a deferred lane to make a packet look green.
- Do not claim a parent or child phase is accepted because its stacked PR exists.
- Do not merge a child before its parent.
- Do not let a local lane protect cloud continuation without an explicit source-contract dependency.
- Do not use a general `blocking: true` field without identifying the exact claims blocked.
- Do not delete active, dirty, leased, unmerged, or uniquely committed work in the name of hygiene; the Git owner decides safe closeout.

An unmerged parent must match the exact source base and blocks child acceptance, merge, release and dependent acceptance. Only verified parent merge and a fresh main restack remove that dependency. A current PR is required for a stacked plan; an older parent cannot substitute for it. Full commit identities and valid distinct Git branch names are mandatory.

Deferred checks are obligations, including those with no current merge gate.
Never convert `blocking: false` into `not-applicable`. Preserve the exact
`requiredBefore` and release `target`; validate that legacy blocking agrees.
Use the existing read-only action evaluator before merge, stage transition, or
release, then apply the existing source/evidence/authority checks. Missing target
evidence restricts that target, not unrelated development. Observed contract
failures require repair and cannot be relabeled as unavailable evidence.
