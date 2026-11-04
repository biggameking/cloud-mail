---
description: Phase 5 project-native-first, zero-write compilation of an accepted design direction into an implementation plan.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Design Project Compilation — Phase 5

## Capability

```text
design.project-compilation@1
```

This capability compiles an accepted Design Hub direction into a project-specific implementation plan. It does not directly implement the plan.

The following authorities remain unchanged:

- product and information-architecture documents own product truth;
- project `design-materials` and approved design authority own final design decisions;
- Phase 3 owns candidate direction structure;
- Phase 4 owns evidence-bound critique, blind comparison, selection ownership and candidate-level decision evidence;
- project components, tokens, themes, assets, previews, and platform code own implementation;
- project-native development, UI evidence, fidelity, accessibility, performance, and release workflows own execution and final proof.

## Entry contract

Compilation requires all of the following:

1. one current Phase 3 `direction-candidate-set`;
2. one exact Phase 4 `evidence-bound-critique-bundle`;
3. one exact Phase 4 `pairwise-comparison-request`;
4. one exact Phase 4 `blind-pairwise-board`;
5. one Phase 4 `pairwise-decision-receipt` whose outcome is a concrete eligible candidate;
6. successful reconstruction of the Board and replay of the Decision Receipt from those exact inputs;
7. the exact selected candidate ID;
8. matching project, product, design-authority, intent, candidate-set, and decision-receipt digests;
9. target surfaces contained by the candidate content lock;
10. one current, bounded, non-conflicting and non-truncated project-native adapter snapshot;
11. `project-native` in the requested adapter set;
12. every install, external-execution, network, project-write, and authority-promotion permission set to `false` in the cloud lane.

A standalone internally valid receipt is not sufficient authority. A tie, reject-both, blocked decision, stale or mismatched Critique/Request/Board, stale authority, unknown candidate, mismatched surface, or truncated/conflicting project snapshot cannot compile.

## Project-native first

Source priority is fixed:

```text
project design authority
→ project tokens and themes
→ project components
→ project assets
→ reviewed external structured metadata
→ pixel reference last
```

The planner preserves a healthy project stack. It cannot replace SwiftUI with React Native, replace Compose with Flutter, introduce Storybook, Penpot, Rive, Lottie, Three.js, or another tool, or create a parallel component/token system merely because an adapter exists in the registry.

Every candidate owner mapping becomes one of:

- reuse an observed project owner;
- extend an observed project owner through the normal project workflow;
- create a new owner through the normal project workflow;
- resolve the missing owner before implementation.

The planner never silently maps an unresolved source to a generic card, button, theme, or framework.

## Project snapshot integrity

Project-native discovery must be bounded and fail closed:

- file count, directory count, depth and file size have hard limits;
- dependency, build, cache, release and devrules directories are excluded intentionally;
- symbolic links are never traversed;
- every source must resolve inside the repository;
- the opened file identity must match the current path identity;
- a file changed during discovery cannot be accepted;
- unreadable, missing, escaped, unstable or over-limit traversal marks the snapshot `truncated` rather than silently omitting data;
- `conflict` and `truncated` snapshots cannot compile.

Platform compatibility requires observed markers. React Native requires `metro.config.*`, `react-native.config.*`, or an explicit React Native path. A monorepo containing Apple, Android and Web projects is not automatically React Native. Do not infer a stack from coincidental file coexistence.

## External adapters

External adapter entries are reviewed metadata, not permissions. Their registry presence means only that the Design Hub understands their possible role, prerequisites, limits, fallback, rights state, generated-file ownership, performance evidence, and reduced-motion requirements.

An external adapter may enter a plan only as:

```text
candidate-only
adoptionRequired = true
installAllowed = false
executionAllowed = false
networkAllowed = false
projectWriteAllowed = false
```

Research-only and blocked sources are excluded. Runtime, motion, graphics, font, asset, or behavior adapters require explicit project adoption and capable local evidence before any production claim.

## Generated files

The cloud planning slice generates no project files. A later adapter-specific local workflow may propose generated files only when it declares:

- exact generated-file kind;
- owning adapter workflow;
- source inputs;
- regeneration command;
- drift check;
- commit policy;
- rollback;
- project-native integration point.

Unowned or non-regenerable generated artifacts are forbidden.

## Cloud/local split

Cloud-observable Phase 5 work may validate:

- contracts and registry metadata;
- Source Atlas bindings;
- project-native source-discovery logic and fail-closed boundaries;
- conservative platform-marker detection;
- deterministic request/plan/receipt structure;
- complete Phase 4 decision-proof reconstruction and replay logic;
- owner mapping and unresolved-ledger rules;
- no-install/no-execution/no-network/no-write boundaries;
- route, module, CLI, and delivery source integration;
- exact stacked PR identity.

Source acceptance before merge requires repository-native tests, complete-checkout
module/routing/strict/delivery validation, and read-only integration against real
project sources. Explicitly labeled synthetic decision inputs may verify the
compiler contract against those sources; they are never actual user decisions
or proof of design effectiveness. The real production entry contract above is
unchanged.

Actual adapter adoption, installation, execution, device/browser/visual,
accessibility, performance and production implementation evidence protect only
those later actions and claims. Post-delivery usage comparison does not block
merging the new plan-only implementation. Missing actual user decisions still
prevent claiming that a real project direction has been chosen.

## Output boundary

The compilation plan and receipt always report:

```text
projectWrites = 0
productionUiWrites = 0
authorityPromotions = 0
dependencyInstalls = 0
externalExecutions = 0
networkRequests = 0
cloudEvidence = source-plan-only
localValidation = deferred
```

The result also exposes content digests for the exact Critique Bundle, Pairwise Request, Blind Board and Decision Receipt that were replayed. A plan is not project authority, source code, a design-system migration, runtime evidence, adapter adoption, or final acceptance.

## Stacked delivery

Accept and merge the Phase 4 implementation before Phase 5; restack on current main and verify the affected integration. The parent is now merged. This dependency does not manufacture project runtime or later usage-effect evidence.

## Still unavailable

```text
automatic production UI implementation
persistent preference learning
design.portfolio-evolution@1
automatic adapter installation or execution
automatic project-authority promotion
```
