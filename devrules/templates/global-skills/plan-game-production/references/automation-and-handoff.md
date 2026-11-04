---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Automation-ready production system and repository handoff

## Contents

1. Operating model
2. Execution orchestration
3. Automation loop and portable validation
4. Asset engineering
5. Repository hygiene and remote reconciliation
6. Cross-device handoff
7. Acceptance boundary

Read this reference when the user asks for a full development plan, automated continuation, execution packages, an art/material workspace, repository cleanup, Git publication, team/device handoff, or a complete production framework rather than only design documents.

## 1. Operating model

Use one project with six cooperating surfaces:

```text
docs/game/                 domain authorities: product, rules, data, content,
                           UI/UX, audiovisual, technical, QA and release facts
docs/execution-plan/       sequencing, dependencies, write boundaries, acceptance,
                           evidence destinations, rollback and approval boundaries
docs/design-materials/     atomic asset/UI/audio registers, boards, cutting,
                           provenance, import and engine/device acceptance
project-state/             one compact machine continuation state
tools/                     repository-local, standard-library validation where possible
docs/handoff/              clone, restore, prompt and cross-device acceptance
```

Source code, editable art/audio masters, exported assets, tests and builds remain in project-defined production directories. These six surfaces govern them; they are not a substitute for them.

Authority rules:

- `docs/game` owns what the product and each domain mean.
- `docs/execution-plan` owns when and how bounded work executes.
- `docs/design-materials` owns asset-production and import facts.
- `project-state` is the only work-item continuation state.
- execution CSV status means planning definition only; it must not become a second work-item state machine.
- handoff documents describe restoration and authorization; they do not redefine product facts.
- repository-local validators prove structure and relationships, never gameplay, quality or device acceptance.

For an existing project, map these responsibilities to current paths. Do not create parallel directories just to match the example.

## 2. Execution orchestration

Create an execution layer when the user requests full-flow planning, autonomous iteration, multi-stage development, or production readiness.

Every execution package needs:

```text
ExecutionPackageID
StateWorkItemID
Stage and lane
Goal
Dependencies
Canonical inputs
Affected contracts
Write boundary
Deliverables
Acceptance references
Test IDs
Evidence destination
Rollback
Owner
Optionality
Planning status
Approval boundary
Notes
```

Rules:

- map each package to one machine-state work item, or explicitly mark a future Candidate package unbound;
- use a dependency DAG and reject unknown package IDs or cycles;
- keep packages small enough to implement, verify and review as one coherent increment;
- name exclusions and displaced scope, not only deliverables;
- make external writes, credentials, signing, payment, account changes and release actions explicit approval boundaries;
- define rollback before a high-risk change;
- store evidence before changing the state item to `accepted`;
- use phase documents only where a stage has distinct entry, work, exit and stop conditions;
- avoid fictional dates, budgets, capacity and test IDs.

When the owner explicitly establishes a solo-developer delegation profile, persist it once as a canonical authority contract and reference it from state/work packages. Populate owners with the accountable owner plus the real delegated professional hat or agent identity; do not manufacture human staff and do not keep asking for role signatures already delegated.

Maintain traceability:

```text
requirement → canonical design/technical contract → execution package
→ asset/UI/audio or data identity → test → evidence → gate
```

Traceability can be `Planned`; existence does not imply coverage passed.

## 3. Automation loop and portable validation

Use this continuation loop:

```text
read repository instructions
→ validate workspace and machine state
→ read canonical registry and current gate
→ select active/blocked/first dependency-ready work item
→ select its smallest ready execution package
→ declare goal, constraints, done criteria, write boundary and verification
→ invoke `$develop-game` directly for one bounded increment, or emit the exact
  plan handoff to `$run-game-production` for durable/multi-package operation
→ let the runtime lease the accepted package to `$develop-game` when used
→ run automated checks
→ run manual/visual/device review where required
→ save raw evidence and a validated candidate execution receipt
→ independently inspect the candidate against package acceptance
→ update canonical sources, traceability and state through the declared transition owner
→ inspect diff
→ commit/push only when authorized and remote history is reconciled
```

The repository should carry a portable validator when automated continuation or cross-device work matters. Prefer the standard library so a new device can validate before installing the Skill.

Environment self-provisioning is part of the automation loop. For a dependency-ready package, detect missing capabilities, then automatically install or unpack a pinned free/reversible local version, keep payloads and caches outside tracked source, verify version/hash/capability, document the bootstrap and rollback, and continue. Capability absence becomes a true blocker only after reproducible repair attempts fail or installation needs payment, credentials/privacy, external legal acceptance, production/public mutation, administrator policy beyond granted access, or a destructive/ambiguous target.

At minimum validate:

- state JSON shape, unique work items, dependencies, evidence paths and ready-item consistency;
- canonical registry existence;
- Markdown local links;
- CSV rectangular shape and unique primary IDs where declared;
- execution package/state references and dependency DAG;
- traceability package references;
- asset/board/batch references when those registers exist;
- required roots and accidental duplicate authorities;
- optional Git cleanliness and remote presence.

Validation output must state its limitations. A structural PASS cannot promote gameplay, balance, visual quality, licensing, performance, accessibility, builds or devices.

The executor may write implementation artifacts, raw evidence, and its typed
receipt within the package boundary. It must not write `accepted`, pass a stage
gate, alter an external capability's maturity, or expand protected-action
authority. The planning/gate owner validates the receipt, evidence paths,
source identity, changed paths, checks, playable/build proof, and limitations
before any accepted transition.

Keep original Accepted evidence immutable. If it records an old machine path, commit or tool version, preserve it as historical evidence and create a successor instead of rewriting the original to look current.

## 4. Asset engineering

Derive asset needs from accepted or explicitly Candidate system/content IDs. Maintain separate registers for:

- individual art/3D/animation/VFX/release assets;
- UI screens, states and components;
- audio events, music, ambience and mix deliverables;
- ReviewBoards or other grouped batches;
- cutting/cell maps;
- provenance, consent and licenses;
- engine import presets;
- mechanical, human, engine and device acceptance.

A dated, scoped owner attestation can be the provenance/right-to-use evidence for owner-created or AI-generated assets already in the project. Record unavailable historical tool/model metadata honestly. Continue to require full metadata for new generations and keep provenance acceptance separate from visual, cut/export, import, platform and release acceptance.

Keep these identities separate:

- `AssetID`: one deliverable;
- `BoardID`: one review or bulk-production artifact;
- `BatchID`: one production batch;
- `CutSpecID`: deterministic cutting contract;
- `ImportPresetID`: versioned engine import contract;
- `ProvenanceID`: source and rights record.

A transparent 4×5 or 5×5 image can be a ReviewBoard, but it is not automatically a RuntimeAtlas. Require a cell map, explicit empty cells, padding, alpha, naming, output hashes and manual review before cut assets advance. Require representative in-engine evidence before `Imported`.

## 5. Repository hygiene and remote reconciliation

Repository publication or cleanup is a distinct, evidence-gated operation. Do not infer authority to push, create a remote, delete branches, rewrite history or publish externally from a planning request.

Before the first commit or handoff:

1. Read repository instructions and determine the real Git root.
2. Inventory tracked, untracked, ignored, hidden, large and binary files.
3. Distinguish necessary source/evidence from caches, imports, build output and temporary files.
4. Scan text and container metadata for credentials, private keys, tokens, personal metadata and machine-specific paths without printing secret values.
5. Inspect `.gitignore` for over-broad rules that could hide accepted exports or QA evidence.
6. Add `.gitattributes` for line endings and binary types.
7. For a byte-hashed Reference Archive, add a later `path/** -text` override and verify its manifest after staging.
8. Validate the project before committing.

Before merging or pushing:

1. Confirm authenticated owner, target repository, visibility and default branch.
2. Fetch/prune and inspect local and remote branches, commits and open work.
3. If the remote is non-empty, merge or rebase according to its accepted policy; never overwrite unrelated history.
4. Resolve conflicts from canonical authority and evidence, not filename recency.
5. Merge and delete only branches proven complete, tested and already represented in the mainline.
6. Do not delete an unknown, unmerged or unreviewed branch merely to make the list short.
7. Verify local `HEAD`, upstream and remote SHA after push.
8. For a high-value handoff, make a fresh shallow clone, run the portable validator there, compare SHA, then safely remove only that verified temporary clone.

A clean repository means no intended source is untracked, no current artifact is accidentally ignored, no generated clutter remains, the mainline matches its upstream, and integrity/validation checks pass. It does not require rewriting historical evidence to remove harmless formatting.

## 6. Cross-device handoff

Create a self-contained handoff prompt that includes:

- authenticated repository locator and clone/update commands;
- required repository read order;
- project ID, current stage, gate and next work item;
- validator command and success condition;
- current execution package boundary;
- product/engine/platform constraints already accepted;
- forbidden scope and claims;
- authorization granted for local edits, commits, pushes or external actions;
- stop conditions for dirty state, unexpected remote history, conflicts, credentials, signing, paid services and release;
- required completion report: files, evidence, tests, commit SHA, push result, remaining risk and next action.

Never embed credentials, fixed local drive paths or an assumed Skill installation in the prompt. Name the Skill as an optional accelerator and keep repository-local instructions sufficient when it is unavailable.

## 7. Acceptance boundary

The production-system setup is complete only when:

- every fact family has one authority or an explicit unmapped/Not applicable status;
- execution packages have dependencies, write boundaries, acceptance, evidence and approvals;
- the asset/UI/audio scope is traceable and no generated board is misrepresented as a runtime asset;
- one machine state selects the next work;
- a repository-local validator passes from the project root;
- ignore and line-ending rules do not hide necessary evidence or mutate hashed archives;
- handoff instructions work without chat memory;
- if a remote handoff was authorized, mainline and remote SHA match and a clean clone validates;
- all remaining gameplay, toolchain, device, licensing and release gaps remain explicitly unverified.
