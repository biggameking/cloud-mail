---
description: Adopt any existing product repository, infer its evidence-bounded lifecycle state, compile the gap to an explicit target, and continuously dispatch existing specialist workflows without duplicating their authority.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Project Lifecycle Control Plane

Use this workflow when an Agent receives an existing project—whether or not the
project was created with devrules—and must determine its current state, select or
confirm a target, continue the correct work, and survive context or device
changes without restarting the lifecycle from assumptions.

This workflow is a **coordinator**, not a second product-development, audit,
Apple, TestFlight, App Review, ASO, release, Git, or external-authority owner.
Those existing workflows remain authoritative and produce the evidence that this
control plane consumes.

## Contract

- **Inputs:** One project repository, project-native truth, current Git and file
  state, existing specialist receipts, an explicit or conservative default
  target, and any current provider/device evidence available to the existing
  owners.
- **Outputs:** A read-only repository snapshot, seven-dimension lifecycle view,
  target contract, receipt index, deterministic dependency plan, selective
  invalidation events, bounded dispatch packets, protected-decision records, and
  a resumable handoff.
- **Default target:** `project.continuable`. The coordinator may safely adopt and
  determine the next bounded phase, but it must not infer a public-release goal.
- **Writes:** All writes default to dry-run. `--apply` writes only the local
  lifecycle control directory. Specialist workflows own product and provider
  mutations.
- **Status separation:** Command mutation state is reported as `"status":
  "dry-run"` or an applied result, while lifecycle completion remains inside
  the compiled plan. Neither status may overwrite or imply the other.
- **Done:** The selected target's exact required receipts are current, accepted,
  non-contradicted, and bound to the current reconciled source/evidence state.
- **Not done:** A document, test file, populated evidence folder, green command
  exit, score, stale receipt, generic URL, or Agent statement exists.

The lifecycle state cannot certify itself and is not eligible evidence for a
specialist capability receipt.

## State Model

The repository scan projects seven independent dimensions:

1. `product_definition`
2. `experience_content`
3. `engineering`
4. `quality_reliability`
5. `security_privacy_compliance`
6. `packaging_distribution`
7. `operations_commercial`

Each dimension is one of:

```text
not_started | in_progress | evidence_ready | blocked | stale | not_applicable
```

A scan may establish `not_started` or `in_progress`. Only a current specialist
receipt may establish `evidence_ready`. `not_applicable` requires an explicit
rationale and decision reference, and it satisfies a target only when that
specific target declares the status acceptable.

The scan records confidence as `observed`, `inferred`, or `unknown`. Unknown is
not failure, but it cannot become a pass.

## Runtime Sequence

```text
arbitrary repository
 -> read-only adopt and identity scan
 -> explicit/conservative target
 -> current receipt verification
 -> target minus current valid evidence
 -> deterministic owner DAG
 -> bounded dispatch packets
 -> specialist workflow execution
 -> exact artifact import
 -> source/provider/event reconciliation
 -> selective invalidation and re-plan
 -> target complete | bounded repair / independent work | real A4 decision | truthful wait
```

### 1. Adopt

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs adopt \
  --repo <project> \
  --apply \
  --json
```

Adoption must not rewrite PRD, design, source, tests, build configuration,
release material, Git history, or provider state. It creates a device-local
control directory at `.devrules/project-lifecycle/` by default. Project owners
should ignore that directory. Git-shared product truth and specialist evidence
remain the cross-device authority; another device re-adopts after pulling the
same project.

### 2. Select a target

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs plan \
  --repo <project> \
  --target software.release-candidate \
  --apply \
  --json
```

Supported initial targets are declared in
`registry/project-lifecycle/targets.json`. A target is a set of accepted
capability receipts, not a phase label. `ios.app-store.production` is never
selected merely because an Xcode project or App Store folder exists.

### 3. Dispatch the next safe work

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs advance \
  --repo <project> \
  --apply \
  --json
```

`advance` emits project-local dispatch packets. The Agent follows the packet's
named specialist workflow; the coordinator does not execute arbitrary shell,
provider, Git, or release actions. An unchanged task/source/evidence attempt is
subject to a hard attempt fuse. A failure is not retried until relevant source,
evidence, provider state, hypothesis, or explicit event changes.
When the unchanged-attempt fuse is reached, `advance` reports
`no-progress-blocked` and preserves the task for a materially changed attempt;
it never relabels stalled work as complete.

A current `failed` receipt for an A0/A1/A2 capability creates a
`repair_required` task once its prerequisites are satisfied. Its dispatch names
the failed artifact and requires diagnosis, a bounded repair and a fresh rerun
through the same owner. This does not satisfy the failed capability or release
its dependents. The attempt fuse still suppresses an unchanged repair dispatch.
A `blocked` A0/A1/A2 receipt creates one `diagnosis_required` task: inspect its
evidence read-only, classify the cause and preserve the original operation
paused. An A3/A4 failure retains its provider/protected boundary. Independent
work or admitted diagnosis/repair keeps the aggregate plan `actionable`.
Changing only a report path, timestamp or receipt ID does not reset a diagnostic
or repair attempt; relevant source/dependency changes or a reconciled event
with actual changed evidence are required.

The lifecycle-assessment dispatch must reconcile inherited plan gates with
current maturity and available runtime verification through
`product-development-lifecycle.md`. In an adaptation/development task, that
owner corrects the project plan; the adoption scanner remains read-only.

### 4. Record specialist evidence

The specialist owner writes a JSON artifact outside the lifecycle state
directory. Then import it:

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs record \
  --repo <project> \
  --capability product.acceptance \
  --artifact docs/app-store/releases/<candidate>/assurance/product-acceptance-receipt.json \
  --producer-command "devrules assurance audit --track product-acceptance ..." \
  --apply \
  --json
```

The control plane hashes the bytes, checks the accepted record type and
capability-specific result, binds the import to the current repository and
candidate identity, rejects state self-reference, detects later tampering, and
makes identical imports no-ops. It does not relabel one artifact as several
proof classes.

### Phase acceptance and terminal reconciliation

At an accepted phase boundary, the following command provides a read-only
projection before native Goal completion:

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs phase-exit \
  --repo <project> --input <card.json> --json
```
 Its
schema-v1 card contains `initiativeId`, `terminalTargetId`, `planFingerprint`,
`phaseId`, `capabilityIds`, `continuationIntent` (`cross_phase` or
`current_phase_only`), and `goalScope` (`phase` or `initiative`). The terminal
target must be explicitly selected and represent the approved Initiative. An
unconfirmed default adoption target cannot establish completion.
Keep the card in existing ignored task storage so bookkeeping does not change
product inputs. The current phase must map completely to canonical capability
receipts; unmapped project-native phases are reconciled by their existing owner.

The command rereads current source/evidence and rejects stale plan bindings.
It separates phase acceptance, Initiative completion eligibility, and native
Goal completion eligibility. Remaining work uses the exact dispatch selector,
including dependency, protected-action and unchanged-attempt limits. It emits
no host action and writes no state; repeated reads do not schedule duplicate
Goals or reset attempts. After any direct user message, plan change or context
recovery, recompute this advisory result before using `advance`. `continue`
requires a newly aligned bounded card; `waiting` is not completion. Native Goal
replacement and automatic resumption remain host-owned and unverified where
the host has no observable bridge. See `long-horizon-goal-continuity.md`.

### 5. Reconcile after any material change

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs reconcile \
  --repo <project> \
  --apply \
  --json
```

Forward Git diffs and the dirty-byte boundary derive typed events. Only receipts
whose capability declares that event become stale. When a source fingerprint
changes without a complete path explanation, the broad
`source_identity_changed` event fails closed. Evidence-only control-plane commits
may advance the Git commit without invalidating unchanged product inputs.

Explicit external events are supported:

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs event \
  --repo <project> \
  --event apple_policy_changed \
  --reason "current official policy snapshot changed" \
  --apply \
  --json
```

### 6. Persist a handoff

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs handoff \
  --repo <project> \
  --apply
```

The generated handoff contains the exact source, target, plan fingerprint,
runnable owners, current failures, and protected decisions. It is a projection
of machine state, not a second authority.

## Apple Reference Target

For `ios.app-store.production`, the capability graph reuses the existing owners:

```text
project adoption
 -> product lifecycle assessment
 -> product acceptance -----------┐
 -> full repository audit --------┼-> App Review risk audit
 -> TestFlight beta/device QA -----┘
 -> exact formal-candidate selection [A4 user decision]
 -> ASO and exact materials approval [A4 user decision]
 -> submission-readiness audit/provider readback
 -> App Review submission [A4 user decision]
 -> review acceptance/provider readback
 -> public store release [A4 user decision]
```

Independent work may proceed in parallel where dependencies permit. A correction
that changes product inputs invalidates only downstream receipts that depend on
those inputs. A formal candidate cannot skip the exact TestFlight, product,
audit, review-risk, and candidate-selection gates.

## Independent-Developer Authority Boundary

Do not block an independent developer on ceremonial organizational artifacts,
fictitious departments, role-play signatures, internal legal tickets, or paper
approvals that do not correspond to a real risk or external authority. The Agent
or bounded specialist children may perform review, counter-audit, synthesis,
checklist completion, and project-internal decisions under the existing
operator-proxy and orchestration rules.

The following remain real human/external boundaries and cannot be simulated:

- legal agreement acceptance or representation;
- payment, pricing commitment, financial transfer, or purchasing;
- identity verification and credential/secret disclosure;
- destructive or irreversible operations;
- exact formal-candidate selection where the owning workflow requires it;
- App Store materials approval, App Review submission, and public release;
- any third-party action whose current specialist owner requires explicit user
  authority.

The coordinator records one compact, exact decision packet at the point of need.
It does not ask for repeated blanket permission during ordinary local work.

## State Files

```text
.devrules/project-lifecycle/
├── state.json                         # atomic authority
├── snapshot.json
├── target.json
├── receipt-index.json
├── plan.json
├── decisions.json
├── attempts.json
├── events.ndjson
├── HANDOFF.md
└── dispatch/
```

The default state contains device paths and is device-local. Do not commit it
without a separate privacy and portability review. Specialist receipts and
project truth remain repository-owned and portable.

## Completion Audit

```bash
node <devrules-root>/scripts/project-lifecycle-control.mjs audit-state --repo <project> --json
node <devrules-root>/scripts/project-lifecycle-control-selftest.mjs
node <devrules-root>/scripts/routing-catalog.mjs audit
node <devrules-root>/scripts/routing-architecture-selftest.mjs
node <devrules-root>/scripts/repository-self-model/selftest.mjs
node <devrules-root>/scripts/repository-self-model/audit.mjs --base <authoritative-base>
node <devrules-root>/scripts/devrules.mjs audit --repo <devrules-root> --json
git diff --check <authoritative-base>...HEAD
```

A complete lifecycle target still does not authorize merge, release, provider
mutation, or publication. Existing delivery, Git, release, and provider owners
retain those transitions.
