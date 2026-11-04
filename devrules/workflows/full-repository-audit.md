---
description: Run a risk-weighted full-repository audit to local acceptance without absorbing release, provider, or device execution.
ownership: shared
governs: agent
activation: explicit
enforcement: gate
decision_owner: project
side_effects: local
---

# Full Repository Audit

Use this workflow when the user explicitly requests a full code, architecture,
technical, or repository-wide audit, or when the authorized end-to-end launch
coordinator hands off missing code assurance. That launch request includes this
prerequisite; a second request containing the words "full audit" is unnecessary.
It establishes complete in-scope coverage, fixes accepted findings, and produces
a local acceptance verdict. Later runs preserve that coverage and review deltas
as specified below.

Do not use it for one known defect, a focused security/privacy review, an App
Store rejection-risk audit, or release execution as a substitute for their own
workflows. They may exchange receipts with this one; a focused rejection or
materials-only request does not implicitly expand into a first full audit.

This audit is the final comprehensive counter-check and gap-closing mechanism,
not a substitute for architecture and quality decisions during development.
For the first full audit, execute all five gates, classify 100% of the in-scope
inventory, perform every applicable architecture
and domain review, and record every evidence-supported finding. Repair every
release-blocking or accepted finding under the audit contract; retain an item
without repair only when it is explicitly classified as a non-blocking
improvement with rationale and ownership. Front-loading architecture reduces
late rework; it never exempts architecture from the full audit.

## Contract

- **Trigger:** An explicit full code/architecture audit request, or the code
  assurance prerequisite of an authorized end-to-end launch request.
- **Inputs:** The authorized repository and product scope, baseline commit and
  worktree state, project-native commands, product and architecture sources of
  truth, previous findings, and applicable specialist workflows.
- **Output:** One compact full-audit receipt, or a project-native equivalent,
  containing the baseline, inventory digest, product-input digest, risk map,
  finding ledger, verification receipts, local verdict, residual risks, and
  Git handoff.
- **Coverage:** Establish 100% inventory classification once, then maintain it
  through evidenced incremental updates. Apply deep manual and
  executable review in proportion to consequence, change rate, complexity, and
  trust-boundary risk; equal review depth for every file is neither required
  nor credible.
- **Done:** Local acceptance is supported by current evidence. External
  provider, device, submission, and release gates may remain separately
  blocked without keeping the local code audit open.

For an Apple release candidate, materialize the standard receipt with
`devrules assurance init|audit --track full-repository-audit`. The receipt is
bound to the candidate ID, source commit, marketing version, build number, and
its evidence references. Apple Launch consumes it automatically; do not copy
its verdict into the launch plan by hand. Completion returns a handoff receipt
to the Apple lifecycle; it does not start Apple Launch. If audit remediation
changes source or binary inputs, TestFlight control must produce and verify a
new exact Build before formal-candidate promotion. Only an unchanged,
audit-clean binding can continue to candidate App Review risk and then Launch.

The assurance receipt is not evidence that the audit happened merely because
its files exist. Under `rules/outcome-evidence-governance.md`, inventory,
architecture, code health, verification, counter-audit, and Git handoff retain
different observation methods and exact claim bindings. A generic audit report
or one repeated artifact cannot pass all six items; unresolved findings or
claim-scoped counterevidence block the local acceptance verdict.

The first full audit has five macro gates. Findings, fixes, command attempts, evidence
refreshes, and context compactions are work packages inside a gate, not new
numbered phases.

```mermaid
flowchart LR
  B["1. Baseline and risk map"] --> A["2. Architecture and domain audit"]
  A --> R["3. Root-cause remediation"]
  R --> V["4. Integrated verification and freeze"]
  V --> C["5. Counter-audit and handoff"]
  C --> L["Local full-audit receipt"]
  L -. "specialist receipt" .-> X["Review, TestFlight, device, provider, or release workflow"]
```

## Persistent Baseline And Incremental Re-entry

Maintain the audit history in the existing project audit ledger, not a second
workflow or a boolean without evidence. Preserve `firstFullAuditCommit`, the
complete inventory/verdict/evidence references, and `lastAcceptedAuditCommit`.
Each accepted delta records its comparison base, reviewed source, changed and
affected scope, findings, verification and the applicable source identity.
Record remote Git readback only for the remote-anchored launch lane. A new commit,
elapsed time, resumed task or new release does not erase the completed full
audit or automatically select another full-repository pass.

### Local audit lane

A standalone read-only audit or local remediation request does not authorize
commit, push or release. Record the current HEAD plus a reproducible inventory
of staged, unstaged and untracked in-scope bytes (including hashes/diffs) in the
existing ledger. Preserve unrelated work. No network or push permission is
required to inspect, verify and report this exact local state. A local result
can be complete within that scope; it is not remotely anchored launch acceptance.
Keep uncommitted observations tied to their captured bytes rather than assigning
them to HEAD. Mark only the dependent check unverified if evidence is unavailable.

### Remote-anchored launch lane

For end-to-end launch, checkpoint the complete intended product state before
the first audit: reconcile task ownership, commit all in-scope product inputs,
push to the configured authorized remote, and verify that exact commit is
available there. The launch request includes this scoped checkpoint. Exclude
secrets, generated build output and unrelated parallel work; never use a blanket
stage, force-push, guessed remote or reset to manufacture a clean baseline.
If publication fails, repair that boundary and preserve the local checkpoint;
do not claim the requested remotely anchored audit has begun or completed.

In this launch lane, record pre-audit input and post-remediation accepted commits separately. Commit
and push accepted fixes, verify remote inclusion, and link the audit evidence
to the actual reviewed source. Evidence-only commits need not create another
product identity or trigger a commit/hash regeneration loop.

### Incremental re-entry in the selected lane

On every subsequent request:

1. Locate the completed full audit and accepted delta chain. Resolve the actual
   Git objects and current product state, including staged, unstaged, untracked,
   added, deleted, renamed, mode, dependency and generated-input changes. Do not
   compare only the last commit or filenames. In the launch lane, commit/push
   the intended review input through its authorized checkpoint contract. In the
   local lane, capture the exact reviewed bytes without requiring publication;
   preserve unrelated bytes in both lanes.
2. Compare against `lastAcceptedAuditCommit`, retaining the original full-audit
   anchor. With no relevant change or new contradictory evidence, reuse the
   accepted coverage and proceed. Control-plane-only changes require only
   their own consistency checks.
3. For changed product inputs, audit the delta and its impact closure: callers,
   shared state, trust boundaries, migrations, dependencies and affected user
   journeys. Update the inventory only for changed areas. A small shared
   utility can have broad impact; a large documentation diff can have none.
4. Run the checks capable of observing that impact, reconcile affected findings
   and perform a focused counter-audit. Preserve unaffected architecture,
   security and test evidence. Neither changed SHA, file count nor receipt age
   is by itself a reason to rerun the full suite or all five gates.
5. Advance `lastAcceptedAuditCommit` only after the delta passes and its source
   satisfies the selected lane: exact committed local identity for local audits,
   plus verified remote inclusion for launch acceptance. For uncommitted local
   review, record the captured-byte result without advancing a commit anchor.
   Otherwise retain the previous accepted anchor and the outstanding delta.
   Future runs include every still-unaccepted change. Local acceptance never
   advances a launch anchor or bypasses exact-candidate release validation.

Missing evidence calls for bounded recovery from Git and the existing ledger,
not silently changing "completed" back to "never audited". If prior coverage
cannot be substantiated, or new counterevidence affects a broad boundary,
identify and restore that specific coverage before claiming reuse. An explicit
new full-audit request may reopen full scope; ordinary launch and small changes
do not. These are review decisions under the existing owner, not permission
to weaken exact-candidate release validation.

Reused evidence keeps its original source, observation date and limitations.
Create a current comparison/revalidation observation linking the prior evidence,
unchanged dependencies and newly reviewed delta. Materialize the current
assurance receipt through its owner; never relabel historical runtime evidence
with a new candidate or commit. Receipt rebinding is not a full audit rerun.

## Gate 1 - Baseline And Risk Map

Establish the evidence boundary before changing code.

- Confirm the Git root, branch, baseline commit, upstream state, and pre-existing
  worktree changes. Preserve unrelated work.
- Read project routing, native commands, product/design/architecture sources of
  truth, prior audit findings, and known external-authority boundaries.
- Build a complete inventory of in-scope source, tests, configuration, data,
  resources, scripts, dependencies, and generated or excluded areas.
- Record the architecture map, user-critical journeys, persistence and
  migration paths, trust boundaries, concurrency, rendering/export, payment,
  privacy, recovery, and other risk-bearing domains that actually apply.
- Define severity, acceptance, non-goals, and the exact checks that will prove
  the audit. Refresh the per-run task snapshot when needed, while preserving
  the permanent full-audit and last-accepted anchors above.
- Distinguish finding authority from mutation authority. Recording a defect or
  risk never authorizes a product/UI/behavior change outside the accepted
  remediation contract. Preserve previously accepted user-visible behavior as
  an invariant unless the current finding and its required outcome explicitly
  require that behavior to change.
- For a dirty live worktree, capture exact starting path/content identities and
  isolate the audit's candidate delta through the repository's task-delta,
  branch, worktree, or equivalent reversible mechanism before broad
  remediation. Do not accumulate an unauditable multi-domain candidate on the
  default branch.

Exit when every inventory area is classified, high-risk paths have owners and
review methods, and the first audit work packages are ready.

## Gate 2 - Architecture And Domain Audit

Review structure and behavior with risk-weighted depth.

- Inspect module responsibilities, dependency direction, state ownership,
  interfaces, side effects, data access, adapters, configuration, and external
  integration boundaries.
- Trace the highest-consequence user and data flows before broad literal
  searching. Use repository-native structural tools when available.
- Run static, semantic, configuration, dependency, security, privacy, and
  policy checks that apply to the code boundary.
- Review tests as evidence: identify unprotected critical behavior, misleading
  assertions, duplicated coverage, and gaps in denial, interruption, migration,
  compatibility, and recovery paths.
- Record every finding once with severity, evidence, affected boundary,
  disposition, owner, and verification requirement. Do not create one phase
  document per finding.

Exit when the entire inventory is classified as reviewed, covered by a valid
automated control, intentionally excluded with rationale, or represented by an
open finding.

## Gate 3 - Root-Cause Remediation

Treat findings as bounded work packages:

1. reproduce or otherwise prove the defect;
2. identify the failure boundary and root cause;
3. add a focused regression test when behavior and risk justify it;
4. make the smallest coherent repair that respects existing architecture;
5. rerun the original focused gate and update the finding.

Group commits by coherent remediation or meaningful macro-gate checkpoint.
Do not create empty, evidence-only, or one-command commits merely to preserve a
phase number. Refactor only when it closes an evidenced structural risk; record
non-release-critical polish as backlog instead of extending the audit
indefinitely.

One material unexplained regression or broken previously accepted journey
stops broad remediation and enters a bounded baseline-recovery tranche. Do not
continue discovering or fixing unrelated findings while the current candidate
has unresolved net-negative product evidence.

Exit when all release-blocking local findings are closed or have an explicit,
owned acceptance decision.

## Gate 4 - Integrated Verification And Product-Input Freeze

Run focused checks during remediation, then run the broadest required suite
once after product inputs freeze.

- Execute native build, test, lint, type, static, and package checks applicable
  to the repository.
- Exercise representative runtime, accessibility, performance, migration,
  security, privacy, localization, backup/recovery, or compatibility evidence
  only where consequence and product scope require it.
- Read structured verdicts and warnings; process exit zero is not by itself a
  passing audit.
- Bind every receipt to its dependency digest and reuse it while those inputs
  remain unchanged. A repeated identical command is not new evidence.

Track two identities separately:

- **product-input digest:** buildable source, resources, configuration,
  entitlements, migrations, dependencies, and packaging inputs;
- **control-plane identity:** audit documents, ledgers, devrules, generated
  reports, and other evidence that cannot enter the product artifact.

A control-plane-only change may refresh the audit receipt but must not create a
new product candidate or invalidate an otherwise current build/test receipt.
Any changed input covered by a receipt invalidates that receipt and only the
downstream gates that depend on it.

Exit with one frozen local product-input identity and current integrated
evidence.

## Gate 5 - Counter-Audit And Handoff

Independently challenge the claimed closure, then make the result easy to
continue.

- Reconcile the inventory, finding ledger, verification receipts, warnings,
  skipped checks, worktree, and candidate/product-input identity.
- Search for contradictions such as stale evidence, changed dependencies,
  silent N/A decisions, swallowed failures, or a passing exit code with a
  failing structured verdict.
- Classify the local result as `passed`, `blocked`, or `passed_with_accepted_risk`.
- Record remaining P2/P3 items, owners, consequence, and the protected
  transition they affect.
- Produce a compact Git handoff with exact commit/worktree state and the
  specialist receipts that later workflows may consume.

Normal local acceptance requires zero open P0/P1 findings. A release-critical
P2 must be repaired or explicitly accepted by its decision owner. P3 polish and
maintainability items do not keep the audit open unless the product's stated
acceptance contract makes them release-critical.

## Phase And Context Economy

- Keep one plan, one finding ledger, one evidence ledger, and one final receipt.
  Update them rather than appending `phase-N` documents for every attempt.
- Create a new macro gate only when the protected outcome or evidence class
  changes. A rerun, documentation refresh, provider poll, devrules fix,
  simulator recovery, or context compaction is not a new audit phase.
- Continue in the same task while scope, authority, and context remain precise.
  When local audit acceptance hands off to provider mutation, TestFlight,
  physical-device candidate testing, submission, or public release, close the
  audit and use a compact receipt in the specialist task or goal.
- Shared workflow defects may be fixed when they block the audit and the change
  is authorized. Otherwise record them separately; do not turn a product audit
  into an open-ended devrules development program.

## Failure And Retry Discipline

For a failed or interrupted gate, record an attempt key consisting of the
command or action, dependency digest, environment identity, and failure
signature. Before retrying, identify what changed. If nothing relevant changed,
do not poll or repeat merely to produce another log.

Prove infrastructure claims at the actual failure boundary. Distinguish product
logic, test-runner contention, simulator/device state, host resources, network,
credentials, and provider state. Use the smallest reversible recovery that
addresses the proven cause; reboot is a last resort, not a default explanation
for an unclassified process failure.

## Specialist Handoffs

| Concern | Owning workflow | Relationship to the full audit |
| --- | --- | --- |
| Local code, architecture, tests, security/privacy implementation | This workflow plus applicable domain workflows | Required local scope |
| App Store policy and rejection risk | `apple-app-review-risk-audit.md` | Separate candidate/submission receipt; consume without duplicating its catalog |
| Signing, packaging, upload, TestFlight, exact-candidate control | Apple release/TestFlight workflows | Separate identity and external authority |
| Physical-device exact-candidate evidence | `ios-physical-device-testing.md` | Consume a current device receipt when the protected release gate requires it |
| Metadata, legal, pricing, regions, and provider state | Apple launch/provider workflows | External readback and decision ownership remain separate |
| Submission, staged rollout, public release, and post-release readback | `release.md` and platform release workflows | Begins only with its own authority |

Last updated: 2026-07-30
