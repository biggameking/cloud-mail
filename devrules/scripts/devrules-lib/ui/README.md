---
description: Implementation index for the devrules UI task, surface, evidence, approval, and product-boundary control plane.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# UI Control Plane

This directory implements the existing `devrules ui` command family. Product
and visual authority remain in `routing/domains/product-design.json`,
`workflows/ui-execution-contract.md`, project design materials, and the selected
UI Skill. These modules do not create another Design Hub, route, report tree,
visual house style, or release owner.

## Owner chain

```text
ui-command.mjs -> engine.mjs -> product-surface graph
 -> task contract + activation -> product-first Agent context
 -> runtime evidence -> approval/audit -> current claim ceiling
```

Legacy contracts keep their prior execution path. They do not automatically gain
classified prototype focus, audience, data-truth, maturity, or production claims.
The current task template enters the classified path by default.

## Input rejection and closest checks

Read the smallest owner chain for the failing public command:

| Symptom | Owner and proof |
| --- | --- |
| Malformed surface override or duplicate root | `surface-overrides.mjs` serves config loading and direct graph construction. `surface-graph.mjs` owns scan/assembly; `surface-topology.mjs` owns nodes, edges and parent checks. `scripts/ui-surface-boundary-selftest.mjs` checks reserved IDs, scalar/list types and unchanged invalid config bytes. |
| Malformed base contract or activation usage | `task-contract-shape.mjs` checks consumed field types before normalizers and semantic readers. Raw constraint/criterion strings remain supported; persisted records must already be normalized. |
| Malformed raw or saved classification | `work-product-boundary-gates.mjs` checks shape before classification/digests; `engine.mjs` stops on preflight errors. |
| Malformed external sample JSON | `visual-production-artifacts.mjs` checks sample hashes and viewport types after loading the separate artifact. `ui-visual-production-selftest.mjs` covers legacy/classified activation without changing stored contract bytes. |
| Malformed runtime evidence | `evidence-shape.mjs` checks consumed types before raw normalization or saved-report readers. The defensive final boundary retains semantic diagnostics; approval is blocked and runtime audit keeps an `implementation_progress` ceiling. |
| Product intent, data disclosure or performance readiness | `work-product-readiness-checks.mjs` consumes the checked contract/evidence; final evidence owners retain completion authority. |
| Public rejection and report preservation | Run `node scripts/ui-visual-production-selftest.mjs` from the repository root; the existing fixture covers contract, activate, evidence, approve and runtime audit. |

Use `work-product-boundary-gates-selftest.mjs` for the nearest validator proof.
The `ui plan` consumer enters `work-product-agent-context.mjs`: it validates
projected field types, stored classification/task digests and the existing
semantic owners before building context. A repair-needed result blocks plan
writes; missing-contract and valid legacy modes retain their previous behavior.
`work-product-readiness-selftest.mjs` checks the pure readiness/context boundary;
`ui-visual-production-selftest.mjs` exercises plan rejection and report preservation.
These checks are synthetic source evidence, not acceptance of a real product UI.

The same base shape owner serves public contract/activation/evidence/approval
preflight, direct compilation, saved task-context reads, and same-task history
comparison. A malformed old contract cannot enter downstream semantic readers;
different task identities retain their independent continuity behavior.
Direct classified compilation and activation also reuse the existing raw
classification boundary. `work-product-final-support.mjs` keeps runtime audit
conservative without coercing fields already identified as invalid.
The public fixture checks both contract modes, direct APIs and byte preservation
of existing contract, activation, evidence and approval reports. Runtime audit
may still write its blocked report; this is not a successful approval.

## Evidence and normalization owners

- `evidence.mjs` owns legacy report IO and approval orchestration; the public
  `validateUiEvidence` export still forwards to the pure `evidence-validation.mjs` owner.
- `evidence-classified.mjs` adds classification bindings and claim policy using
  the same `evidence-normalization.mjs` wire format. Do not copy the base normalizers.
- `evidence-shape.mjs` protects both public preflight and direct APIs before field
  coercion, array access or artifact reads. Required proof remains with the semantic validators.
- `evidence-artifacts.mjs` verifies current bytes, scope and structured visual
  verdicts; a correct artifact hash does not make arbitrary JSON fields valid.
- `task-contract-normalization.mjs` serves both compilers. Its explicit geometry
  fallback preserves legacy zero and classified null; classification stays in its own owner.

For nested constraint/criterion refs, review/coverage collections, anchor geometry
or saved classification failures, run `node scripts/ui-visual-production-selftest.mjs`.
Its `evidence-boundary-test-support.mjs` helper reuses the real command fixture,
checks direct APIs and preserves old reports. Use `node scripts/ui-maintenance-selftest.mjs`
for valid recording/approval and scope compatibility. `readUiTaskContext` rejects
malformed saved classification before returning a contract to downstream consumers.
These checks do not establish perceived UI quality or real device acceptance.

## Work-product and surface types

`work-product.mjs` distinguishes:

- prototype versus product increment;
- prototype focus: role, look-and-feel, implementation, or a combination;
- exploratory, evaluable, release-candidate, and production maturity;
- local-only, internal, restricted-external, and public exposure;
- synthetic, fixture, sandbox, and live data;
- product, operations, support, marketing, and developer-tooling surfaces;
- consumer, business-user, operator, developer, and support-agent audiences;
- hidden, progressively disclosed, and primary technical detail; and
- the strongest affected-surface claim supported by current classification and proof.

`work-product-boundary-gates.mjs` protects raw input, continuity, scope, and
product/developer-tool distinctions. The `work-product-final-*` modules are the
last defensive layer used by the existing public facade. They also enforce:

- explicit prototype/PoC/spike/mockup/wireframe or validation-demo intent cannot
  be a product increment unless the task explicitly describes promotion from an
  approved prototype;
- a surface cannot be more public than its work product;
- public exposure, primary technical detail, and high maturity require explicit
  or inherited classification;
- high-maturity claims require a concrete, non-template rationale; and
- malformed or weak final proof lowers the claim to `implementation_progress`.

Missing local/device evidence blocks only the affected approval or completion
claim. It does not block unrelated cloud source implementation.

`engine.mjs` remains the sole public UI execution facade. The classified adapters
extend the existing surface graph, task contract, runtime evidence, approval, and
audit chain; they add no second route, CLI, report directory, graph, Design Hub,
preference store, or release owner.

```text
classified UI task
 -> prototype | product-increment work product
 -> maturity + exposure + synthetic/fixture/sandbox/live data mode
 -> product/operations/developer-tooling/support/marketing surface policy
 -> existing UI implementation and runtime capture
 -> visual + interaction + semantic evidence
 -> affected-surface completion-claim ceiling
```

A high-fidelity or technically successful prototype remains a prototype. An
internal developer surface must remain isolated from ordinary product
reachability, and fixture or synthetic evidence cannot support a live-production
claim. A surface-level ceiling is not product-wide completion, merge, release,
deployment, or external authority.

Project-first component sourcing runs before any external candidate: the
standalone `ui-component-sourcing.mjs` delegates planning to
`ui-component-sourcing-command.mjs` and scoped inspection to
`ui-registry-inspection.mjs`. Project reuse and exact/native tasks exit before
catalog reads. A missing real item snapshot or rights review stays a review
request; adoption and product UI acceptance retain their separate owners.

Runtime acceptance extends the task contract through `task-evidence.mjs`: exact
target coverage, per-criterion artifact bindings and counterevidence checks.
`interactionContracts` in `task-contract.mjs` owns anchored-overlay geometry:
trigger/presentation-host coordinate conversion, content-width bounds,
attachment, no-reflow, motion, and required top/middle/bottom positions.
`evidence.mjs` normalizes the measured trigger/menu frames, while
`task-evidence.mjs` rejects missing or detached anchor assertions. The existing
evidence owner checks semantic digest freshness; none of these owners grants
human or external authority.

## Product-first Agent context

`work-product-agent-context.mjs`, exported through the stable
`work-product-readiness.mjs` entry, projects this read order before UI implementation:

1. active user request and accepted feedback;
2. project product truth and PRD;
3. target user, task, product objects, hierarchy, actions, and states;
4. active project design authority and rendered evidence; and
5. APIs, schemas, services, queues, logs, and deployment details only as
   implementation inputs.

For product-facing work, `replace-with-*`, `TODO`, `TBD`, `placeholder`, and
`<...>` remain unresolved. Backend tables, routes, providers, queues, raw IDs,
logs, and stack traces cannot become ordinary navigation or copy merely because
they dominate the engineering context.

The governing rule is:

```text
The product model governs the UI; the implementation model serves it.
```

The existing autonomous correction loop remains in
`workflows/ui-execution-contract.md`:

```text
render -> identify the dominant material defect
       -> repair the smallest responsible owner -> rerender
```

The classification/context layer makes that loop operate on the right product
model; it does not add a second repair engine.

## Runtime semantic proof

A passing classified semantic observation requires:

- `dimension: semantic`, `method: semantic_runtime_review`, and the basis token
  `rendered_product_semantics`;
- a repeatable command or bounded procedure;
- a safe repository-relative, hash-bound, current structured artifact;
- resolved platform, state, viewport/device, appearance, locale, and surface;
- current target, source revision, artifact, process, instance, capture source,
  stale-instance result, and restart result; and
- a per-surface semantic check covering audience, task meaning, product language,
  technical-detail policy, data truth, recovery applicability, and developer-tool
  isolation.

Screenshots/video may supplement semantic proof but cannot replace it.
`referenceEvidence`, `diffEvidence`, and `verdictEvidence` support comparison;
only current `evidence` or `currentEvidence` with a matching SHA-256 can satisfy
the semantic/performance boundary.

A wildcard cannot be mixed with concrete surfaces. The same artifact path or
content digest cannot be reused under conflicting surface, state, device,
appearance, or locale claims. Shared proof must be one observation that declares
the complete shared scope.

`recoveryPathApplicable=false` is valid only when recovery was not claimed as
observed, the linked semantic basis contains `recovery_not_applicable`, and the
check explains why. Non-live data must be disclosed or absent; live-data claims
require current source readback or an explicit no-live-data-rendered result.

Release-candidate and production surface claims also require per-surface
`performance_run` proof containing `target_budget_pass`.

## Current completion claim

Runtime audit recomputes the ceiling from the current contract, evidence, and
all current blockers; it never trusts a stored older approval ceiling. Weak,
stale, placeholder-only, screenshot-only, unsafe, mis-scoped, reused, or
untrusted proof therefore cannot retain a higher claim.

The result is affected-surface UI evidence only. It never grants product-wide
completion, merge, release, deployment, store submission, or external access.

## Local acceptance handoff

The authoritative PR #55 handoff is:

```text
delivery/changes/2026-08-31-ui-work-product-surface-boundary/
```

A local Agent reads `report.md`, then runs:

```bash
node delivery/changes/2026-08-31-ui-work-product-surface-boundary/local-acceptance.mjs
```

The runner verifies exact local/remote head identity, current `origin/main`
ancestry, a clean unrelated worktree, syntax, focused/UI/repository tests,
code-health, fast/full selftests, and delivery validity. It writes
`validation.json` and promotes `manifest.json` only after every gate passes. It
does not commit, push, mark Ready, merge, release, or deploy.

Zero-byte or missing logs are not evidence.

## Files

- `engine.mjs` — existing public execution facade and current-ceiling projection.
- `refinement.mjs` — current UI dissatisfaction diagnosis, separate consistency
  and aesthetics evidence, shared-owner and consumer scope, finding continuity,
  and hash-bound standard/baseline validation. Detection requires diagnosis;
  it grants no additional product scope or visual acceptance.
- `visual-production.mjs` — region-level production routes, bounded geometry exceptions, decision digest and continuity.
- `visual-production-media.mjs` — bounded raster dimensions and model/scene format metadata; no media execution or perceptual scoring.
- `visual-production-artifacts.mjs` — current asset/sample/capture bindings at integration and acceptance; it does not judge pixels.
- `surface-graph*.mjs` — canonical graph plus classified surface projection.
- `task-contract*.mjs` — legacy owner plus classified compatibility adapter.
- `evidence*.mjs` — canonical runtime/approval owner plus classified adapter.
- `work-product.mjs` — classification, continuity, semantic checks, and base claim rules.
- `work-product-boundary-gates.mjs` — raw-input and continuity preflight.
- `work-product-readiness.mjs` — stable four-export public entry.
- `work-product-agent-context.mjs` — checked contract projection and Agent-context digest.
- `work-product-readiness-checks.mjs` — product intent, data disclosure and evidence readiness.
- `work-product-readiness-support.mjs` — shared parsing and diagnostic helpers.
- `work-product-final-gates.mjs` — public final-boundary/current-ceiling facade.
- `work-product-final-contract.mjs` — prototype/product, exposure, maturity, and rationale checks.
- `work-product-final-evidence.mjs` — final evidence orchestration.
- `work-product-final-evidence-context.mjs` — scope, observation, runtime, and review checks.
- `work-product-final-evidence-artifacts.mjs` — qualifying artifact and reuse checks.
- `work-product-final-evidence-checks.mjs` — per-surface semantic bindings.
- `work-product-final-support.mjs` — conservative parsing and artifact identity.
- `work-product-final-*-cases.mjs` and `work-product-final-test-fixtures.mjs` — focused adversarial cases.
- `work-product-final-gates-selftest.mjs` — focused test entry point.
- `work-product-premerge-audit-selftest.mjs` — owner/template/handoff invariants.

## Verification

Focused checks are listed in the delivery report. The authoritative PR gate is:

```bash
node delivery/changes/2026-08-31-ui-work-product-surface-boundary/local-acceptance.mjs
```

Fixtures prove contract behavior only. A consuming product still supplies fresh
rendered, interaction, accessibility, semantic, and applicable performance proof.

## Skill authority across revalidation

UI activation, evidence, approval, and runtime audit carry the same explicit
Skill-authority options through every current-dispatch revalidation. Production
therefore remains fail-closed against its configured maintained bundle, while
hermetic fixtures can bind an intentionally absent bundle instead of inheriting
unrelated device-local repository drift.
