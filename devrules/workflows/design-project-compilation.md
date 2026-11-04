---
description: Phase 5 workflow for compiling one accepted design direction into a project-native, adapter-aware, zero-write implementation plan.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Design Project Compilation Workflow

## Entry conditions

Enter only when:

1. a Phase 3 candidate set exists;
2. Phase 4 recorded one concrete eligible candidate selection;
3. the exact Phase 4 Critique Bundle, Pairwise Request, Blind Board and Decision Receipt are available;
4. the project/product/design authority and target surfaces are current;
5. the task is to plan implementation, not to generate a new direction, compare candidates, or reproduce a reference;
6. cloud permissions remain read-only and zero-write.

Do not enter for an unselected set, tie, reject-both, blocked candidate, incomplete decision proof, ordinary UI maintenance, exact reference reproduction, dependency installation, or a direct production-code change.

## 1. Inspect the adapter registry

```bash
devrules design-hub adapter list --json
devrules design-hub adapter inspect --id project-native --json
```

Use `project-native` by default. Inspect external adapters only when the selected direction or project constraints create a specific need. A registry entry never authorizes installation, execution, network access, project writes, or adoption.

## 2. Capture the project-native snapshot

```bash
devrules design-hub adapter snapshot \
  --repo <project> \
  --json
```

The snapshot reads bounded structured project sources:

- product and design authority;
- components and patterns;
- tokens and themes;
- assets;
- project manifests;
- preview surfaces;
- explicit platform configuration.

It excludes dependency, build, cache, release, devrules-report, and symbolic-link traversal. It emits relative paths and digests only and writes nothing.

The scan is fail-closed. An unreadable directory, escaped path, unstable file, file/directory/depth limit, or read race must produce `truncated`; it must not be represented as an empty or complete source tree. A `conflict` or `truncated` snapshot stops compilation. A `coarse` snapshot may continue only with an explicit unresolved authority item.

Target families require observed markers. In particular, Apple + Android + Web files do not imply React Native. React Native requires `metro.config.*`, `react-native.config.*`, or another explicit React Native path. Do not use incidental file combinations to authorize an adapter.

## 3. Build the compilation request and Phase 4 proof

The compilation request binds:

- project reference and authority digests;
- Design Intent digest;
- candidate-set digest;
- Phase 4 decision-receipt digest;
- exact selected candidate ID;
- target surface IDs;
- requested adapter IDs;
- project-stack preservation;
- no-install/no-execution/no-network/no-write permissions.

The separate decision proof contains the exact:

```text
Critique Bundle
Pairwise Request
Blind Pairwise Board
Decision Receipt
```

`project-native` is mandatory. External adapters require explicit adoption and remain candidate-only.

A Decision Receipt is not accepted merely because its own fields are internally valid. The compiler reconstructs the Blind Board from the Candidate Set, Critique Bundle and Pairwise Request, replays the decision, and must reproduce the exact receipt before implementation planning begins.

## 4. Compile the implementation plan

```bash
devrules design-hub adapter plan \
  --repo <project> \
  --input <project-compilation-request.json> \
  --candidate-set <direction-candidate-set.json> \
  --critique <evidence-bound-critique-bundle.json> \
  --pairwise-request <pairwise-comparison-request.json> \
  --board <blind-pairwise-board.json> \
  --decision <pairwise-decision-receipt.json> \
  --json
```

The compiler verifies the complete parent decision chain and all project identities, then emits:

- Phase 4 proof digests;
- selected direction projection;
- source priority;
- project owner mappings;
- adapter decisions;
- asset and rights requirements;
- implementation, accessibility, performance, and fallback risks;
- generated-file policy;
- unresolved ledger;
- zero-write receipt.

No file is generated in the project. `ready-with-unresolved` is a valid planning state, not implementation acceptance.

## 5. Interpret adapter decisions

### `selected-plan-only`

Only the project-native adapter may receive this disposition in the cloud slice. It means the planner used project-owned structure; it does not mean production code was changed.

### `candidate-only`

The adapter is target-compatible but requires explicit project adoption, license or rights review, local runtime prerequisites, performance and reduced-motion evidence where applicable, an adapter-specific project workflow, and generated-file ownership and regeneration instructions.

### `excluded`

The adapter is incompatible, research-only, blocked, or otherwise unavailable. Do not work around the exclusion by installing or invoking it manually.

## 6. Hand off to project-native implementation

The plan becomes input to the normal project development workflow. That later workflow decides, within project authority, which owners to reuse or extend, which new owners are justified, exact code changes, generated artifacts, test and runtime evidence, and whether an external adapter should be explicitly adopted.

The Design Hub plan cannot itself modify those surfaces.

## 7. Cloud continuation and local backlog

Cloud source work may continue when contracts, registry, compiler, scanner, routes, module ownership, source readback, and the stacked PR are coherent. Record local-only checks exactly; do not mark them passed.

Local backlog normally includes:

```bash
node scripts/design-hub-adapter-selftest.mjs
# Repeat for one mature and one coarse existing project, using that project's
# source-bound Phase 4 inputs. Explicit fixtures prove the implementation only;
# actual project direction claims require real decisions. Keep outputs private.
node scripts/devrules.mjs design-hub adapter snapshot --repo <private-project> --json
node scripts/devrules.mjs design-hub adapter plan --repo <private-project> \
  --input <request.json> --candidate-set <candidate-set.json> \
  --critique <critique-bundle.json> --pairwise-request <pairwise-request.json> \
  --board <blind-board.json> --decision <decision-receipt.json> --json
# all Phase 0-5 focused suites
# module audit/compile, routing, CLI, self-model, strict audit,
# delivery validation, and git diff --check
```

Before and after each read-only project integration check, record HEAD, branch/ref identity, Git status and the digests of the actual sources read. Preserve existing dirty bytes; never read credentials or scan ignored caches merely to manufacture evidence. Full compiler replay with explicitly labeled synthetic decisions can verify integration with real sources. Scanner-only output cannot prove compiler replay. Missing actual user decisions defers real project direction and later effect claims, not implementation merge. There is no separate `design-hub-adapter-private-pilot.mjs` command.

The scanner selftest must cover explicit-platform detection, no false React Native inference, symlink exclusion, depth truncation, deterministic output, relative-path privacy and zero project/network effects. Any actual adapter installation, runtime execution, browser/device/simulator/GPU work, or production implementation has its own explicit project-local procedure and proof.

## 8. Stacked PR discipline

Phase 5 remains a dependent Draft PR while Phase 4 is locally unaccepted:

1. bind to the exact parent PR #32 head;
2. target the Phase 4 branch;
3. restack whenever the parent moves;
4. preserve valid child work;
5. do not claim the child proves parent runtime behavior;
6. locally accept and merge Phase 4 first;
7. restack Phase 5 on merged main;
8. rerun affected cloud and local checks;
9. merge only the exact accepted Phase 5 head.

## Exit criteria for cloud implementation

The Phase 5 cloud source slice is complete when:

- one real stacked Draft PR exists and is remotely read back;
- adapter contracts and registry are source-complete;
- the Source Atlas binding is current;
- `project-native` is the only default plan adapter;
- external adapters cannot install, execute, access the network, write projects, or promote authority;
- project-native discovery is bounded, fail-closed, symlink-safe and structured-before-pixels;
- target compatibility requires observed platform markers;
- compilation reconstructs and verifies the full Phase 4 decision chain;
- compilation requires a concrete selected candidate;
- every effect counter is zero;
- missing owners, rights, adoption, and runtime evidence remain explicit;
- no prohibited dependency or GitHub Actions path changed;
- local validation is recorded and does not block unrelated cloud development.

Cloud source inspection alone does not satisfy local source acceptance. After source tests, real-source read-only compiler integration and exact delivery checks pass, the implementation may merge. Runtime, visual, accessibility, performance, device, adapter-adoption, production and actual-use effectiveness claims require their own later evidence.
