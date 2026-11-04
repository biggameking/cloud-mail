---
name: integrate-game-production-tools
description: Evaluate GitHub and local game-development repositories as capability-level integrations, enforce license, safety, cost, evidence, and upstream-drift gates, curate an approved catalog, route only eligible capabilities, and plan or run the two allow-listed Godogen and OpenGame adapters with normalized evidence. Use when a user submits a game repository, asks whether an external game tool is safe or useful, or needs an external capability bound to a production work package.
metadata: {"ownership":"shared","governs":"agent","activation":"conditional","enforcement":"advisory","decision_owner":"project","side_effects":"local"}
---

# Integrate game production tools

Treat `plan-game-production` as the project control plane. Treat every external repository or user-provided local method package as untrusted input and split it into capabilities before making a decision. A validated and authorized binding may be projected by `$run-game-production` and consumed by `$develop-game`, but integration output remains Candidate evidence and cannot change project work state or accept a game gate. Never promote a repository merely because it has a high score.

## Assess and curate

1. Pin the repository URL, audited commit, license evidence, interface/version, and implementation evidence.
   For a local research/method package with no executable repository identity,
   record an opaque source locator, exact file inventory/tree digest, rights
   notes and per-file disposition instead; never fabricate a Git commit.
2. Apply every hard gate before numeric scores: license and commercial/platform/redistribution terms; notice, attribution, pass-through, and trademark obligations; arbitrary code or credential/data exfiltration; unconstrained or symlinked paths; untrusted serialization; unapproved paid calls; implementation evidence; and upstream drift.
3. Record each capability with one action: `absorb_method`, `direct`, `adapt`, `conditional_target`, `reference_only`, or `reject`. Keep rejected and reviewed assessments in `assets/assessments/`; only curated entries belong in `assets/catalog/`.
4. For `absorb_method`, materialize a Capability Pack before promotion. The pack must contain a portable method contract, fixed source identity, transformation ledger, lifecycle ledger, downstream-use map, declared artifacts, and a canonical digest. A catalog summary without those artifacts is invalid.
5. Validate and preview promotion before writing. Use `--apply` for every mutation script. Run `python scripts/validate_capability_packs.py`, then `python scripts/validate_registry.py` after pack or catalog changes.

A research library, prompt archive, proposed Skill patch, schema collection or
case-study bundle is not automatically a Capability Pack. Map reusable
mechanisms to their existing owner, preserve source/claim/inference and
license evidence, record explicit exclusions, and keep full prompts or patches
reference-only when copying would create duplicate authority. Create a pack
and project lock only when a bounded reusable implementation has a real
runtime interface, independent validation, lifecycle owner and downstream
need.

The initial catalog intentionally contains only Godogen proof/runtime/asset capabilities, OpenGame dual-knowledge GDD and bounded game tools, and InfiPlot state/fallback/parallel-story methods. U3-SDK, AlayaWorld, OpenGame Bench, Debug Repair, and IP samples remain assessment records with reasons and promotion prerequisites.

Read [repository-assessment.md](references/repository-assessment.md), [capability-pack-system.md](references/capability-pack-system.md), [governance-policy.md](references/governance-policy.md), and [adapter-contract.md](references/adapter-contract.md) for the contracts. Schemas and curated data are under `assets/`; deterministic tools are under `scripts/`.

## Route and run

Use `python scripts/select_capability.py --capability-id <id>` for the default approved-only route. Add `--include-pilot` and explicit project conditions to explain a pilot route; `needs_review`, `rejected`, and unapproved entries never route.

Use `python scripts/bind_capability.py --project-root <project> --capability-id <id> --purpose <text>` to preview project-local `data/external-tools-register.csv`, `data/integrations.lock.json`, and `docs/execution-plan/external-capability-bindings.csv`; pass `--apply` only after review. Bindings carry capability mode/version/digest, pack or adapter identity, commit/tree/license/policy/schema fingerprints, existing project/work/package IDs, purpose, write/evidence boundaries, fallback, and authorization status. They never bind rejected records.

The binding must reference existing project, state-work-item, and execution-
package identities plus permitted purpose, fallback, evidence destination, and
immutable capability identity. Binding does not create those records or make a
package ready. `$develop-game` must validate the lock before use and copy the
capability ID/version/digest into its execution receipt.
`$run-game-production` may carry those immutable identities through its queue
and compare the returned receipt, but cannot assess, promote, suspend or mutate
the pack or lock.

Run `python scripts/validate_lock.py --project-root <project>` to detect commit/tree/license/adapter drift; drift is `needs_review` and excluded until a fresh assessment.

Use `python scripts/transition_capability_pack.py` to preview every explicit
pack lifecycle transition. Only the allowed
`draft -> validated -> pilot -> trusted` progression and the governed
`needs_review`/`retired` paths are accepted. A changed pack digest deliberately
invalidates prior project locks. Record observed project effects with
`python scripts/record_capability_feedback.py`; feedback is project-local and
cannot mutate pack maturity or game state by itself.

Use `python scripts/run_adapter.py --adapter <id> --action plan` to inspect a safe, dry-run plan. The allow-list contains only the versioned IDs `godogen-runtime-publisher.v1` and `opengame-bounded-tools.v1`. Adapters require an exact reviewed commit, Git tree, audited license-file SHA-256, and version, plus canonical staging boundaries, explicit network/credential/spend approvals, and structured argv. They must reject root, outside, traversal, symlink, `--force`, `--yolo`, unversioned aliases, and unredacted secrets. Execute only a reviewed plan with `--apply`; external tools remain environment-dependent and are never allowed to change the control-plane status.

Run `python scripts/selftest.py` for local regression coverage. Tests use fixtures only and never install dependencies, invoke third-party repositories, call models, or spend money.
