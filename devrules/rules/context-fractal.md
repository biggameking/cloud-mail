---
description: Layered README context anchors, document-role uniqueness, and project-instance convergence for low-cost Agent navigation.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Context Fractal

The context fractal keeps project structure understandable without loading the
whole repository or the whole devrules catalog into every Agent turn. It uses
small README directory maps for ordinary navigation and project-owned deeper
context only when implementation evidence makes that context relevant.

## Apply Invariant

A devrules version is not considered applied to a project merely because
shared template files were copied into `devrules/`.

After core-orchestration sync is unblocked, every apply path must converge the
project instance:

- explicit initialization or repair;
- `repo sync-template --apply`;
- batch or registered-workspace template sync;
- automatic template update;
- direct Project Truth bootstrap with `--apply`.

Project-instance convergence must:

1. create a source-root README baseline when the managed project has no context
   fractal yet;
2. upgrade every existing devrules README anchor to the current schema;
3. preserve human README prose and project-owned deep context;
4. establish high-signal semantic-module anchors for every managed profile,
   while the full profile may expand to broader public-entry boundaries;
5. write the copied template version and context-fractal projection into the
   project manifest; during first initialization a provisional projection may
   be created and must be preserved by the final initializer manifest;
6. remain a truthful dry-run when `--apply` is absent;
7. be idempotent when the project structure and template version are already
   current.

Ordinary template sync must not adopt unrelated repositories. The convergence
step requires an existing project-local `devrules/always-readme.md`, or one
that has just been created by an explicit initialization/adoption operation.

## Layered Read Model

README anchors have two layers.

### Layer 1: Directory Map

The generated block at the top is small and safe to refresh automatically. It
contains only:

- relative path and anchor type;
- schema version;
- immediate source files;
- immediate child areas;
- the shallow-to-deep escalation rule.

For normal file lookup or orientation, an Agent should stop after this block.
It should not walk every parent and child README merely because they exist.

### Layer 2: Project Context

The lower `Project Context` block is project-owned and preserved across
upgrades. It may record:

- stable responsibility that is not obvious from names;
- public interfaces and dependency direction;
- persistent state, external calls, credentials, user data, or other side
  effects;
- exact route, workflow, or Skill identifiers that may apply in this module;
- the closest existing verification command or manual proof.

Read this layer only when a change, failure, public-boundary question, risky
side effect, cross-module dependency, or explicit capability-routing need
requires it. Continue to a parent or child anchor only when the current anchor
cannot resolve the boundary.

README capability hints are discovery evidence. They never override the
central routing catalog, grant protected-action authority, promote advisory
rules to hard gates, or execute a listed command automatically.

## Anchor Levels

| Level | Location | Baseline |
| --- | --- | --- |
| Repository | Root Agent entries and `devrules/memory/project-profile.md` | Project map and orchestration entry. |
| Source root | `src/`, `app/`, `server/`, `ios/`, `android/`, `packages/*`, or equivalent | Created for every managed project when active source roots exist. |
| Semantic module | Feature, domain, service, integration, data, native, or public-contract boundary | Strong names and package boundaries are established for every managed profile; full may additionally expand public-entry and classifier-selected boundaries. Existing anchors are always preserved and upgraded. |
| Leaf detail | Deep reused or risky subdirectory | Explicit or evidence-driven only. |

The levels are semantic, not a requirement to create a README in every physical
directory. Search may inspect several levels, but creation remains bounded by
stable boundary signals.

## Selection Heuristics

Good semantic anchors include:

- package, crate, app, platform, or native boundaries;
- public routes, commands, screens, services, or exported registration;
- auth/session, billing/payment, migration, sync, storage, AI provider,
  background job, signing, release, or other risky side-effect boundaries;
- shared domain layers and reused modules;
- existing human README locations that already serve as local maps.

Prefer candidate recording over README creation when a directory is generated,
static, a fixture/snapshot, an obvious implementation detail, or fully covered
by its parent anchor.

## Ownership And Migration

The generated Directory Map is owned by devrules. The Project Context block and
all prose outside managed markers are owned by the project.

When upgrading an older anchor, devrules must migrate non-placeholder
Responsibility, Key Files, Child Areas, Workflows, and Checks into the
project-owned block before replacing the generated inventory. Placeholder text
may be discarded. No apply operation may erase project-authored content.

## Update Triggers

Refresh or upgrade anchors when:

- a devrules template apply changes the README schema;
- source roots or semantic module boundaries change;
- files/directories are added, removed, renamed, or moved;
- public exports, routes, commands, schemas, APIs, dependency direction, or
  side effects change;
- repeated navigation or routing misses show that deeper local context is
  missing.

## Document Role Resolution

A filename requested by a user expresses intent; it does not determine repository
topology. Before adding documentation, resolve:

1. concern and scope;
2. document role;
3. current authority;
4. time horizon;
5. existing owner and readers;
6. whether the proposed document is a child, peer, projection, replacement, or
   archive.

Required outcomes:

- same role plus same scope -> merge, supersede, or archive;
- plan plus implementation ledger -> explicit hierarchy, with ledger/source
  owning current status;
- repository structure -> README;
- whole-system causality -> the single canonical system map;
- project-specific plan/status/handoff -> one named initiative package;
- non-authoritative research -> `references/`;
- durable rationale/lesson -> `memory/`;
- released behavior -> `CHANGELOG.md`;
- machine/human pair -> machine source remains authoritative and the projection
  names it.

Do not create “quick” and “deep” peer maps for the same system. Use sections and
shallow-to-deep reading inside one canonical owner.

## DevRules Source Repository Dogfood

The devrules source repository applies the same fractal principle without using
the project-instance generator as a second source owner.

- Root `README.md` is the exhaustive structural anchor.
- Every authored top-level area has a local `README.md`; stable nested semantic
  boundaries continue the chain.
- `system-map.md` is the single canonical system map for cross-domain triggers,
  dependencies, state, authority, outputs, side effects, propagation, failure,
  and recovery.
- `docs/README.md` owns document-role classification and named initiative
  packages; it does not become runtime policy.
- A functional source change updates `system-map.md`. A structural,
  responsibility, interface, or dependency-direction change updates the nearest
  README and affected ancestors.
- Same-role/same-scope documentation is merged, explicitly superseded, or moved
  behind a current status index into `docs/archive/`.
- Generated output, caches, fixtures, snapshots, static/data-only leaves, and
  delivery command output are covered by their parent unless they become a
  stable public subsystem.
- Ordinary work reads root plus nearest anchors; the canonical system map is
  conditional and does not enter the always-read context by default.
- `node scripts/repository-self-model/audit.mjs` verifies static coverage,
  document-role uniqueness, and named package placement. With `--base <ref>` it
  also verifies system-map and README synchronization. The command is read-only
  and never rewrites human prose.

This source dogfood complements project-instance convergence. It does not copy
source-repository READMEs into application projects or import project-local
context back into the template.

## Acceptance

A passing implementation proves all of the following:

- a managed project without README anchors receives source-root anchors during
  apply;
- an existing legacy anchor upgrades without losing human content;
- dry-run reports the same intended writes without mutating the project;
- a second identical apply performs no writes;
- full-profile semantic anchors remain available;
- unadopted repositories remain untouched;
- the manifest reflects the applied template version and README projection;
- repository, workspace, and automatic sync reach the same convergence boundary
  through Project Truth;
- the devrules source tree has root and local fractal anchors;
- `system-map.md` is the only root whole-system map;
- generic project-scoped documents do not occupy `docs/` root;
- plans, ledgers, research, memory, and release history have distinct authority;
- functional and structural source diffs pass the repository self-model audit;
- no hosted workflow is introduced for validation.

Last updated: 2026-08-28
