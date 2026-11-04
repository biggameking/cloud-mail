---
description: Test design and evidence contract that makes checks falsifiable, behavior-bound, challengeable, and compatible with existing project tests.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Meaningful Testing

Activate this rule when a task creates or changes a test, changes behavior that
is protected by tests, diagnoses a regression, changes a test runner or test
asset, invokes verification, or applies a newer devrules template to an existing
project. A resumed or partly implemented project is not exempt.

The purpose of a test is not to make a command exit successfully. A useful test
must make a specific incorrect behavior observable and must be capable of
failing for the intended reason.

## Test Evidence Contract

For every new or materially changed test, define the smallest durable evidence
record that answers all of the following:

1. **Claim** — the observable product, protocol, data, safety, or engineering
   behavior the test supports. Do not use “the test passes” as the claim.
2. **Target failure** — the concrete defect, regression, invariant violation, or
   unsafe transition that would make the test fail.
3. **Oracle** — where the expected result comes from. Prefer an independently
   authored contract, fixture, reference implementation, invariant, published
   protocol, migration expectation, or manually reviewed golden result.
4. **Oracle independence** — why the oracle does not merely call, copy, or
   re-express the implementation under test. A test that derives both actual and
   expected values from the same defect has no independent proving power.
5. **Observation boundary** — the real output or side effect observed: public
   return value, persisted state, emitted event, rendered UI, external request,
   authorization denial, recovery state, or other contract-owned surface.
6. **Challenge** — for high or critical risk, and whenever practical elsewhere,
   deliberately introduce the target failure, perturb an input, replace a
   dependency, mutate an invariant, or run a negative path and confirm that the
   test fails for the expected reason.
7. **Limitations** — material behavior, environment, device, timing, provider,
   data volume, or integration surface that the test does not prove.

A test may remain small. The evidence record explains why that small test is the
right proof; it is not permission to add broad suites or ceremonial paperwork.

## Evidence Strength Classes

The audit classifies discovered test files without rewriting them:

- `legacy-unreviewed`: no evidence record exists. Preserve the test; do not
  claim that its passing result proves more than is known.
- `partially-qualified`: an evidence record exists but one or more core fields
  are missing.
- `behavior-qualified`: claim, target failure, oracle, and observation boundary
  are present.
- `challenged`: the behavior-qualified contract also records a challenge or
  fault injection.

This is a ratchet, not a migration blockade. Existing project tests can remain
`legacy-unreviewed` until they are touched or become relevant to a current
risk. New or materially changed tests must not be left at
`legacy-unreviewed` or `partially-qualified`.

## Risk And Challenge

- **Low:** local deterministic behavior with limited consequence. A
  behavior-qualified test is normally sufficient.
- **Medium:** shared behavior, user-visible state, parsing/routing, or a failure
  likely to create rework. Record oracle independence; a challenge is strongly
  preferred.
- **High:** persistence, compatibility, authorization, privacy, money,
  destructive actions, concurrency, recovery, public contracts, migrations, or
  release-critical behavior. A challenge or fault injection is required.
- **Critical:** irreversible, security-sensitive, multi-tenant, financial, or
  safety-critical behavior. Require challenge evidence plus the applicable
  integration, recovery, security, or release owner.

Risk determines the required proving strength, not the number of commands.

## Test Admission

Add or change a test only when it protects current observable behavior, exposes
a reproduced defect, preserves a stable contract during refactoring, or covers
a consequential boundary changed by the task. Do not add tests solely because
production code changed, because coverage decreased, or because a framework
makes generation easy.

Prefer the lowest-cost check that reaches the real behavior. A unit test is not
inferior when the contract is local; an end-to-end test is not superior when it
observes the wrong boundary or uses a self-fulfilling oracle.

## Proportionate Execution And Reuse

Choose verification by actual consequence and the current coherent work slice,
not by edit count, model habit, file count or a desire for additional confidence.
`workflows/code-change.md` owns implementation and supporting-change admission:
no speculative fallback, retry, guard, compatibility layer or abstraction is
justified merely because a test could be written for it.

| Work boundary | Default verification timing and scope |
| --- | --- |
| Copy, documentation or visual-only adjustment | Review the affected diff/document/preview; do not start product suites unless actual behavior or an applicable gate changes. |
| Low-risk local feature under development | Use the cheapest feedback that reaches the changed behavior when needed; batch coherent edits and run sufficient completion proof once, not after every edit. |
| Engine, framework or shared contract | Verify the changed invariant and affected consumers at a stable slice; add integration, recovery or concurrency proof only for actual consequences. |
| Module or phase completion | Consolidate outstanding affected acceptance checks for that phase; carry forward valid proof instead of replaying earlier phases. |
| Release candidate | Run the release owner's applicable checks against the candidate and satisfy its actual freshness contract. |

A small authorization/payment function can be high risk. An engine comment is
not automatically high risk. These are scope/timing rules, not numeric quotas
or permission to postpone a necessary safety check until release.

Before a test, build, audit or repeated preview, select **run**, **reuse** or
**defer-to-owning-phase** from the current claim, consequence and evidence.
For a clear local change this decision stays in the existing working context;
do not create a plan file, classification record or approval request for it.
A phase deferral never counts as a pass and cannot bypass its protected gate.

Reuse a settled successful observation only for the claim and complete relevant
inputs it actually proved. Reopen that check only when at least one of these
conditions applies:

- its source or dependency closure changed, including relevant uncommitted,
  added, deleted or renamed inputs;
- its test, oracle, fixtures, selection, command arguments, configuration,
  dependencies, toolchain, platform or relevant environment changed;
- a required result/artifact is missing, changed or no longer trustworthy;
- an independently observed regression or newly affected contract contradicts
  or exceeds the previous proof; or
- an applicable phase/release freshness policy or explicitly required new
  experiment demands another observation.

A new session/model, context compaction, task rename, unrelated commit,
timestamp, log, report or PR-body change is not a retest trigger. Do not use
whole-repository HEAD as the sole invalidation key, or include a check's own
output/cache/report in its input fingerprint. An unknown input closure forbids
a reuse claim; it calls for targeted evidence, not automatic full-suite testing.
An explicit repeated experiment is reported as a new observation with its real
reason, never disguised as source invalidation. Do not invent seeds or rename
checks to evade reuse.

A failed, interrupted, still-running or unobserved command is not reusable
success. After a failure, rerun the affected proof following a relevant repair;
transient retries need the existing bounded retry admission. Do not repeatedly
poll an unchanged environment blocker. Preserve necessary security, data and
repository gates; a failed gate blocks its protected action, not unrelated work.
Once sufficient proof passes, review the final diff and stop verification.

## Bounded Evidence And Mid-project Adoption

Keep semantic test evidence separate from execution history. Reuse the existing
manifest record for a common claim/oracle/risk/boundary; use its supported glob
only when those semantics really match. Do not generate a record per assertion,
parameter value, seed or successful invocation. Ordinary behavior probes that
add no permanent test do not require a new semantic evidence database.

Use one current task/phase record and the existing execution-cache owner, keyed
by stable check selection rather than timestamp or fingerprint. Update current
state instead of appending duplicate success reports. Keep raw transient logs,
screenshots and attempts in the existing ignored runtime/temporary locations,
outside normal Agent context; load the current summary and actionable failures.
Preserve referenced acceptance, unique failure, rollback and release evidence.
Retention/cleanup uses existing ownership and dry-run safeguards; do not delete
project tests, user files or live evidence merely to meet a file-count target.
A retired test or fallback needs its old claim, current product contract and
retained/replacement proof reconciled within the authorized change.

Apply this contract at the next governed action in a partly implemented project.
Use normal versioned template sync and preserve project overrides, unfinished
work and every project-owned test asset. Recover the current bounded task/phase
and relevant accepted proof; do not reinitialize the project, backfill every
legacy record, scan every historical report or restart all completed phases.
Unknown old evidence remains explicit and is refreshed only when touched or
needed. Recheck the installed runtime/adapter identity at the existing adoption
or resume boundary; a shared-source commit alone does not update a running host.

Instruction strength and runtime enforcement are distinct. A supported native
before-tool adapter must actually suppress an inadmissible execution and bind
reuse to observed settled evidence before that surface can be called enforced.
A planner, gate-labelled document, successful fixture, registered hook or
Agent-authored success field does not prove this. Missing/stale adapters or
uncovered command paths remain visibly instrumented/degraded. Repair them
through the existing workflow/session/cache/installer owners, not a second
scheduler, state store or blanket repository blocker.

## Anti-Theater Rules

Do not treat any of the following as sufficient evidence by itself:

- process exit code, test count, coverage percentage, snapshot count, or green
  CI badge;
- a mock asserting its own configured response;
- expected output produced by the same implementation path as actual output;
- a snapshot or golden file that was regenerated without independent review;
- broad suites that never exercise the changed behavior;
- disabled, focused-only, skipped, quarantined, or TODO tests hidden inside a
  passing run;
- tests whose assertion cannot fail after the target defect is injected.

Generated cases may expand inputs, but they must reference registered
invariants. AI-generated cases must not define their own oracle. Preserve a
replayable seed and the smallest failing case when generation finds a defect.

## Project Evidence Manifest

Projects may record evidence in `.devrules/test-evidence.json`. This file is
project-owned and is never template-owned.

```json
{
  "schemaVersion": 1,
  "recordType": "devrules-test-evidence",
  "tests": [
    {
      "match": "tests/authorization/**/*.test.ts",
      "risk": "high",
      "claim": "An unprivileged actor cannot persist the protected mutation.",
      "targetFailure": "The protected state changes without authority.",
      "oracle": {
        "source": "the independently authored authorization contract",
        "independence": "the expected denial does not call the mutation implementation"
      },
      "observationBoundary": "Observe both the denial receipt and persisted state.",
      "challenge": "Replace the policy decision with allow and require this test to fail.",
      "limitations": ["Does not prove provider-side identity configuration."]
    }
  ]
}
```

`match` accepts a repository-relative exact path or `*`, `**`, and `?` glob.
The most specific matching record wins; equally specific matches are an error.
Unknown future schema versions fail closed instead of being silently rewritten.

## Forward Compatibility During Template Apply

When a newer devrules version is applied to an existing project:

1. Inventory project-owned test sources, runner configuration, fixtures,
   snapshots, golden/baseline files, and the evidence manifest before writes.
2. Exclude the template-managed `devrules/` subtree from project-test ownership,
   including on first installation.
3. Preserve every existing project test asset. The template must not create,
   overwrite, delete, chmod, or take ownership of those paths.
4. Apply only the planned template-owned transaction.
5. Inventory the project test assets again before writing the new template-sync
   state.
6. If any test asset was added, removed, modified, relinked, or had its mode
   changed, abort the apply and roll back only paths written by the template.
   Concurrent project edits remain outside rollback ownership.
7. Record inventory digests, evidence classifications, issue counts, and any
   drift paths in the transaction journal and returned result.

Existing weak tests do not block a template update merely because they are old.
Invalid or future evidence-manifest schemas do block before the transaction,
because their semantics cannot be interpreted safely.

## Commands

From a project containing an applied devrules directory:

```bash
node devrules/scripts/test-evidence-audit.mjs --repo . --json
node devrules/scripts/test-evidence-audit.mjs --repo . --base origin/main --strict --json
node devrules/scripts/test-evidence-audit.mjs --repo . --changed tests/example.test.ts --strict
```

Use `--all-as-changed` only for an intentional evidence-baseline migration. Do
not use it as a routine gate for untouched legacy tests.

## Completion

A testing claim is complete only when the selected test reaches the intended
behavior, the oracle is credible, the target failure can make it fail, the
observed result supports the stated claim, and residual limitations are not
hidden. Passing unrelated suites do not repair a missing proof.
