# Adaptation acceptance — 2026-09-07

Scope: the shared mechanism, routed workflow and representative local fixtures.
No real business repository was migrated. At the implementation checkpoint recorded below, source changes had not yet
been committed, released or activated. Publication is a subsequent phase;
release identity is recorded by the annotated version tag and finalization receipt.

| Criterion | Outcome and evidence |
| --- | --- |
| A1 Existing owner and bounded extension | Project Directory Contracts retained as sole owner; initialization still supplies selected missing surfaces. Kernel returned `EXTEND_EXISTING` and activation passed. |
| A2 Inventory and adaptation planning | Tracked/non-ignored files, placement groups, Agent entry/memory/progress/context mapping, actual adoption settings, capability candidates and explicit omissions. Plans bind root, HEAD, baseline, moves, mechanical references and selected checks. |
| A3 Safe application and recovery | Reviewed plan digest, directory guard, baseline validation, pre/post checks, private preimages, cooperative lock, per-file state checks, staged replacement, integrity-checked rollback and refusal to erase later user edits. |
| A4 Representative behavior proof | Focused suite: 21 checks pass. JavaScript module relocation preserves executable addition behavior. Apple document migration preserves Swift source; separate native `swiftc` compilation and executable precondition pass before/after, followed by successful rollback. Generic inventory and recovery negatives also pass. |
| A5 Integration and audit | Source CLI exposes all four commands. Routing corpus: 317 cases pass, with size advisories. Directory and capability-module selftests pass. Catalog audit passes. Template local-content audit has no issues. Diff whitespace check passes; all task paths reconciled to criteria. |

Evidence summary and exact activation identity: `acceptance.json`. The focused
reproducer is `node scripts/project-adaptation-selftest.mjs`; existing regression
commands are `node scripts/project-directory-contract-selftest.mjs`,
`node scripts/capability-module-engine-selftest.mjs`,
`node scripts/routing-architecture-selftest.mjs` and
`node scripts/routing-catalog.mjs audit`. Template validation used
`devrules audit --repo . --json`; it is a local-content audit, not release proof.

The first fixture exposed existing inherited-signal misclassification: a plain
package.json selected WeChat. Detection now requires each child technology's
own signals; its inherited layout remains available. The nearest directory
regression passes. Code health has no errors and one reviewed pre-existing
large-file warning on that owner. Routing reports existing entry/context size
review signals; no threshold or invariant was weakened.

This establishes the delivered mechanism, not universal lossless migration of
all projects. Roles and reference candidates still need semantic review.
Ignored/private/large/link/nested-repository boundaries remain explicit. Native
Swift proof does not establish Xcode project, simulator, device, signing or
distribution behavior. Repeated apply verifies migration postimages and labels
prior test evidence historical. Later project edits require fresh project
acceptance. Abnormal process locks and external-editor races retain the scoped
recovery limitations documented in README; they are not silently retried.

No observation cycle or automatic global template promotion is enabled.
Real-project effectiveness can be assessed when an exact project is selected
for an authorized adaptation, without changing this feature's closed scope.

Release preparation added a runtime privacy regression: execution rejects
tracked or non-ignored journal storage before creating any recovery files. The
focused suite now passes 22 checks. Version 5.58.0/revision 292 is the planned
release identity; the remote annotated tag and finalization transaction provide
the later publication and convergence evidence.
