---
description: Coordinate cloud continuation, actual local assistance and source-maintenance recovery through existing owners without weakening final acceptance.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Delivery Validation Lanes Workflow

## 1. Classify each validation

For every check, record its stable `VAL-*` id, lane type, observed status,
required environment, exact command/procedure, expected evidence, actual
references, protected claims, owner, and dependent decisions.

Use `cloudImpact = none` for ordinary local deferral. Use `source-contract`
only when the missing fact is indispensable to safe dependent source work.

```text
targetProject       -> product repository, branch, PR, worktrees and product checks
releasedRuntime     -> verified immutable devrules release consumed by the project
sharedSource        -> mutable devrules source and its unpublished work
localAssist         -> actual DevSpace connection, device and allowed project path
```

These are independent observations, not new persisted stores or manifest fields.
Never compress them into one generic “devrules not ready” blocker.

## 2. Validate and evaluate the existing bundle

```bash
node scripts/delivery-validation-lanes.mjs validate --input <validation-lanes.json> --json
node scripts/delivery-validation-lanes.mjs evaluate --input <validation-lanes.json> --json
```

Unknown fields, ambiguous claims, evidence-free pass/fail and accidental local
cloud blockers fail closed. Read `cloud-development`, `local-acceptance`,
`merge`, `release`, `runtime-claim`, `project-authority-promotion`,
`dependent-cloud-development` and `dependent-acceptance` independently.
The evaluator is read-only; it does not run tests or authorize mutations.

## 3. Cloud-primary delivery and actual local-assist execution

Cloud/API/hosted repository writes are **cloud-primary** under
`workflows/cloud-github-development.md`: reuse one real Draft PR and its exact
current head. A continuation inherits this lane from the task and observed
execution surface; it does not need repeated cloud keywords. DevSpace is
**local-assist**, not a conversion to direct-main delivery.

For an operation on the user's device, do not default to “a local Agent later”:

1. Discover current DevSpace tool definitions. With a callable tool, resolve the
   exact registered repository and allowed absolute path through existing
   project/endpoint metadata and read-only operations. Never guess `.`, `~`, a
   username or workspace root. An unresolved path is not permission to widen
   `allowedRoots` or clone over an existing directory.
2. Follow `workflows/devspace-chatgpt-mcp-setup.md` for endpoint/path readiness.
   Invoke the available read-only preflight and verify the actual device,
   repository origin, branch/head, local changes and active tasks/leases.
   Discovery alone, an installed label or a prior-turn error is not execution.
3. Within current task authority, run the necessary local checks, source repair
   or adaptation. Preserve active sessions, tests and worktrees. Keep resulting
   changes on the owning PR/task lane and bind results to the exact tested bytes.
4. If discovery or a real preflight fails, record one current scoped disposition:

   | Observation | Meaning and next action |
   | --- | --- |
   | `discovery-unavailable` | No callable DevSpace surface was returned; request availability in this session, not a repeated authorization to use it. |
   | `connection-failed` | An actual call failed before identity was established; preserve that error category and use the endpoint owner's recovery. |
   | `path-blocked` | The verified endpoint rejected or could not resolve the required exact path; do not guess alternate roots or widen access. |
   | `verified-ready` | Current endpoint, device, repository and path proof permits only the authorized dependent operation. |

   Keep the detailed endpoint statuses and their evidence under the existing
   setup owner. These task observations are not a replacement endpoint schema.
   Do not relabel an old HTTP failure as current discovery evidence or vice versa.
5. Continue independent cloud work. A portable test genuinely runnable in the
   cloud must run there; label it cloud-observable. A partial source fixture is
   not a complete native checkout, and a cloud sandbox is never the user's
   device, simulator, live workspace or project acceptance proof.

## 4. Source maintenance, released apply and original-goal resumption

Read the original goal and inspect source/runtime identities before routing a
prerequisite. `workflows/shared-source-safety.md` owns preservation, reconcile,
source publication readiness and consumer-triggered maintenance. Its
`continuation` field is executable-owner guidance, not an executor or approval.

When source work is dirty/unpublished/tag-incoherent, inspect and protect the
unique bytes, then repair authorized task-owned causes. Reuse an already active
maintenance task rather than creating a duplicate PR or queue. Another owner's
active work keeps its owner and concrete next action; it does not freeze an
independent consumer project.

Resolve the newest verified immutable runtime, never copy dirty mutable-source
bytes into a target. On an authorized template apply, use the existing
transactional template owner: review the plan, retain `local` and project data,
three-way/semantically merge changed `seed`, update released `shared`, then run
project checks and the required framework/structure adaptations. Use
`workflows/project-directory-contracts.md` when actual structure adaptation is
needed. Keep framework changes reviewable and preserve product work. No
unchecked full-copy replacement or gate bypass is allowed on a PR branch.

If a target step requires named unreleased source bytes and the verified release
is insufficient, record the exact `source-contract` dependency from the rule.
Otherwise keep source maintenance independent. Unknown release identity stops
framework apply, not unrelated product work. A successful runtime update is not
rolled back or reported failed merely because its later `sourceSync` is blocked.
After the relevant checks pass, resume the original goal, not a replacement
maintenance/audit goal.

### Anti-deadlock continuation

A blocked lane needs its scope, observed source fingerprint, owner, recovery
action and next independent executable action. The first observation requires a
concrete disposition, not a wait. A date change alone does not justify repeated
source repair, apply or product audit. An actual audit expiry remains evidence.

After disposition, wait only on a real owner, user-presence or external condition
in the existing workflow session. On resume, compare PR/base/head, worktree,
source fingerprint, carry-over/owner state, release identity and endpoint proof.
Unknown fingerprints require observation, never assumed equality. Fresh
preflight remains mandatory before mutation even when earlier state was clean.
Do not create an independent polling queue. Finish the next independent action
while the dependent action remains blocked.

## 5. Workspace closeout through the Git owner

Use `rules/git-topology-minimization.md` — **Task-owned Closeout** — and
`workflows/git-multi-device-sync.md`. They own integration, current branch/head
and worktree inventory, exact merged/content inclusion, later unique changes,
active owners/leases, account/remote proof and non-force cleanup. This delivery
workflow does not implement a second cleanup engine or weaken those checks.

Finish verified task-owned work automatically within its authority. Preserve
unrelated active work; do not mistake a closed PR, branch age, squash merge or
empty main status for safe deletion. After integration and eligible cleanup,
read back the result in the existing task receipt:

```text
workspaceHygiene = clean
workspaceHygiene = retained-wip
workspaceHygiene = blocked
```

Retained or blocked work names the owner, unique content or missing proof and
next action. An unavailable device prevents a local cleanliness claim, not
cloud implementation or closure of a verified duplicate cloud-only PR.

## 6. Continue through a stacked Draft when authorized

```bash
node scripts/delivery-validation-lanes.mjs stacked-plan --input <validation-lanes.json> --child-phase <phase-id> --child-branch <branch> --json
```

First verify source, evidence and current PR identity through their owners.
Only within current authority, create the child when the plan reports
`status = authorized` and `cloudContinuation = continuation-authorized`.
The child uses the returned exact parent branch/head, stays Draft and cannot
merge before accepted parent integration. Do not create a child for work that
belongs on the current PR merely to avoid a failing test or source review.

## 7. Preserve local backlog, repair and restack

Deferred lanes remain attached to exact phase/head, environment, command,
expected proof and protected claim. Later batched validation still records
which bytes each check tested. Local failure repairs the owning PR and
invalidates only dependent claims; update parent evidence, restack children,
rerun affected checks and preserve unrelated work.

## Exit criteria

Cloud source development may continue when the applicable cloud dispositions
are authorized. Acceptance, merge, release and runtime claims still require
complete coverage, no blockers, applicable parent integration, and fresh
owner-verified proof. Clearing a field or receiving guidance is not acceptance.

Report runtime activation, target project acceptance, source/work settlement,
DevSpace disposition and workspace hygiene separately. Do not claim local
success from discovery, declarations, authored test files or isolated fixtures.

Before the protected action, use the existing `check-action --manifest <manifest>
--before <local-merge|stage-boundary|target-release|production-release>` evaluator
(add `--target <platform>` only for target-release), then the existing
source/evidence/authority gates. See `docs/delivery/validation-lanes.md` for
legacy migration and exact target semantics.
