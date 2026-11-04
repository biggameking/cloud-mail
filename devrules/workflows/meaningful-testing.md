---
description: Workflow for designing, challenging, running, and preserving tests as meaningful behavioral evidence.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Meaningful Testing Workflow

Use this workflow when a task adds or materially changes tests, fixes a defect
that needs regression proof, changes a test runner or test asset, or applies a
new devrules version to an existing project.

Read `rules/meaningful-testing.md` first. Compose the existing code-change,
debugging, data, security, compatibility, release, or platform owner only when
the affected behavior crosses that boundary.

## Outcome

Produce the smallest truthful test set that can expose the target failure,
explain why its oracle is independent, observe the real contract boundary, and
preserve all project-owned tests across devrules updates.

## Lane A — New Or Changed Product Test

1. **Name the claim.** State one observable behavior. Split unrelated claims
   instead of using one broad “works correctly” test.
2. **Name the target failure.** Describe the implementation defect or unsafe
   transition that the test must catch. When fixing a bug, reproduce this state
   before changing production code when practical.
3. **Select the nearest owner.** Reuse the repository-native harness and the
   lowest-cost layer that reaches the real behavior. Do not introduce another
   framework when the current harness is sufficient.
4. **Choose the oracle.** Prefer an independently authored contract, fixture,
   invariant, reference, or reviewed golden result. Record why it is independent
   of the implementation path.
5. **Choose the observation boundary.** Assert the public output or durable side
   effect, not an internal call merely because it is easy to spy on.
6. **Challenge the proof.** For high or critical risk, deliberately inject or
   recreate the target failure and confirm the test fails for that reason. For
   lower risk, challenge when the oracle, mock, snapshot, or routing behavior
   could otherwise be self-fulfilling.
7. **Implement the minimum test.** Preserve deterministic inputs, replayable
   seeds, controlled time, explicit cleanup, and project-native conventions.
8. **Record evidence.** Add or update the narrowest matching record in
   `.devrules/test-evidence.json`. Do not rewrite unrelated legacy records.
9. **Run the focused behavior check.** Confirm the assertion reached the intended
   path and interpret the failure or pass; do not report only the exit code.
10. **Run the evidence audit.** Supply the changed test paths or a real Git base:

    ```bash
    node devrules/scripts/test-evidence-audit.mjs --repo . \
      --changed tests/affected.test.ts --strict --json
    ```

11. **Close only the affected boundary.** Add integration, migration, recovery,
    device, security, or release evidence only when the changed contract requires
    it or a failure reveals that boundary.
12. **Review for test theater.** Remove focused-only markers, accidental skips,
    implementation-derived expected values, unrelated snapshots, and assertions
    that cannot fail under the target defect.

## Lane B — Existing Legacy Tests

1. Inventory and run the nearest relevant existing tests before rewriting them.
2. Treat unknown semantics as `legacy-unreviewed`; preserve their files and
   history.
3. Upgrade an evidence record only when the test is touched, currently relied
   on, or connected to the affected risk.
4. Do not mass-regenerate snapshots, rename suites, change frameworks, or
   normalize fixtures merely to satisfy the new evidence model.
5. When a legacy test contradicts the current product contract, diagnose whether
   the implementation, test, fixture, or contract is stale before editing any of
   them.
6. When a legacy test cannot be executed in the current environment, record the
   unavailable boundary and residual risk; do not replace it with fabricated
   success.

## Lane C — devrules Template Apply Or Update

The template synchronization transaction owns this lane automatically:

1. Before any template write, audit the optional evidence manifest and fingerprint
   all project-owned test sources, runner configuration, fixtures, snapshots,
   golden/baseline files, and the manifest itself.
2. Preserve old tests even when they have no evidence records. Their
   `legacy-unreviewed` classification is advisory during upgrade.
3. Reject an operation that attempts to own a project test path.
4. Apply template-managed paths only.
5. Before writing the new sync state, fingerprint the project test assets again.
6. On drift, roll back only template-written entries. Do not restore, overwrite,
   or delete a concurrent project edit.
7. Keep the transaction journal as the exact compatibility receipt. A successful
   result must report `testCompatibility.status=compatible` with matching before
   and after digests.
8. Unknown future evidence schemas block before transaction preparation. They
   require a newer interpreter or explicit migration, never silent downgrade.

## Lane D — Behavior-Preserving Migration

Use this conditional recipe only when an actual language/runtime, SDK, shared
contract, persistence-format or similar replacement must preserve existing
behavior. Ordinary local edits retain Lane A and the direct `code-change.md`
path. This is not a new lifecycle, routing node, permission or task-state owner.

1. **Bind the accepted baseline.** Resolve the original accepted source and
   contract from project truth or independent PR/handoff readback, before the
   first replacement. Keep its exact revision in the existing task/delivery
   record. Never advance it to the candidate HEAD to hide a failed comparison.
2. **Name one observable slice.** Include the real entry, consumers, inputs,
   durable state, outputs and current failure/cancellation/recovery promises.
   Replace one coherent slice and exercise a real caller before expanding.
   A compiler/typecheck cannot alone prove the public behavior or side effects.
3. **Separate preservation from redesign.** Record required behavior and any
   explicitly authorized intentional change separately. A known defect is not
   automatically a contract to preserve; reconcile it with the existing owner.
   Do not turn a port into an unrelated refactor or choose Rust by default.
4. **Preserve proving power.** Use an independent caller, invariant or reviewed
   reference for expected results. Challenge consequential failure paths. Keep
   old tests and evidence visible while changing implementation; do not skip a
   check, weaken an assertion, lower recorded risk or regenerate a golden result
   merely to make the candidate pass.
5. **Compare the verification delta.** In addition to the actual focused test,
   use the explicit baseline lane of the existing audit:

   ```bash
   node devrules/scripts/test-evidence-audit.mjs --repo . \
     --base <accepted-source-sha> --strict --json
   ```

   For this source repository, omit the leading `devrules/` in the script path.
   The CLI records the supplied revision, unique merge base, candidate HEAD,
   current inventory and manifest identities. It detects missing baseline tests
   and removed/weakened evidence, including removal of both test and record.
   Acquisition failure or identity drift is not an empty passing comparison.
   The caller must verify that the supplied base and manifest selection are the
   accepted ones; the CLI cannot certify their authority by receiving arguments.
6. **Interpret, do not waive.** A unique byte-identical or clean staged
   Git-blob-identical test relocation is identified, but still needs native
   runner discovery and behavior proof. Git-canonical moves require an unchanged
   index and no custom clean filter; they support normal CRLF checkout handling,
   not arbitrary normalization or a claim of device acceptance.
   Changed runner/config/fixture/golden surfaces remain visible for semantic
   review; their warnings and untouched legacy warnings are not universal new
   blockers. Arbitrary assertion weakening and semantic equivalence cannot be
   proved by this static audit. Without `--base`, do not claim continuity.
7. **Handle intentional retirement truthfully.** A rewritten/retired test is not
   automatically equivalent or permanently forbidden. Reconcile its exact old
   claim, authorized new requirement, replacement proof and affected consumer
   through `rules/outcome-evidence-governance.md`. Preserve the audit finding;
   do not relabel a blocked continuity check as passed. An independently
   justified changed-contract/not-applicable disposition belongs to the existing
   project acceptance owner, not an Agent-authored waiver flag or new baseline.
8. **Keep collaboration and resources bounded.** Existing Git/path owners decide
   who may integrate a delivered slice; reading a peer branch is not delivery or
   publication permission. Continue independent work when a peer is not ready.
   Reuse existing device resource admission and exact process ownership rather
   than adding one worktree per Agent, an LLM-managed lock, or GitHub Actions.
9. **Close the slice and its transition.** Temporary compatibility needs a real
   consumer and an exit condition. Preserve cancellation and cleanup semantics;
   observe settled side effects, not only status messages. Recheck the affected
   claims when relevant source changes. On context recovery, retain scope,
   forbidden actions, exact source/evidence identities and not-observed checks.
   Local-only proof can defer acceptance without stopping unrelated cloud work.

Reuse the current task/delivery record; do not create another migration ledger:

```text
Accepted source / contract / real consumers:
Slice entry -> state -> result / failure / cancellation:
Preserved claims / separately authorized changes:
Independent oracle / target failure / native check:
Verification assets changed / retained findings / exact disposition:
Temporary compatibility consumer / exit / rollback:
Current source and evidence / not-observed boundaries / next action:
```

The optional `scripts/fixtures/behavior-evaluation/migration-sentinels.json`
corpus exercises related evaluation contracts. Static fixture grading proves
neither live Agent compliance nor a product cancellation/context runtime.
Use the existing behavior-evaluation live-run admission owner for those claims.

## Failure Handling

- A failing meaningful test enters `debug-root-cause.md`; do not weaken the
  assertion until the claim, oracle, and actual contract have been reconciled.
- A blocked evidence audit means the changed test lacks required semantics,
  oracle independence, challenge strength, or contains disabled/focused markers.
- Template test-asset drift is a compatibility failure even if the template
  files themselves are valid. Inspect the reported paths and separate a template
  ownership bug from a concurrent project edit.
- A warning on untouched legacy tests is not authorization for broad cleanup and
  is not, by itself, a release blocker.

## Acceptance

The workflow is accepted when:

- every new or materially changed test is at least `behavior-qualified`;
- high and critical risk tests are `challenged`;
- the test fails under its target defect and passes under the intended behavior;
- focused/disabled markers are absent from changed tests unless the owning
  repository explicitly treats them as an expected failing artifact;
- the selected proof covers the claim without unsupported extrapolation; and
- any devrules update reports compatible project test inventories and preserves
  all project-owned test bytes.
