# Design Intelligence Hub Phase 5 — Production Adapter Contracts

## Capability boundary

Phase 5 adds:

```text
design.project-compilation@1
```

The capability compiles one concrete eligible Phase 4 candidate decision into a project-native implementation plan. It does not implement the plan, install an adapter, migrate a technology stack, write project authority, or modify production UI.

## Cloud source implementation

The declared plan-only source scope contains:

- strict adapter and contract registries;
- 16 reviewed adapter descriptors;
- `project-native` as the only default plan adapter;
- exact Source Atlas metadata binding;
- bounded, fail-closed project-native source discovery;
- separate traversal and relevant-record budgets so normal large repositories are not rejected merely for containing unrelated source files;
- structured sources before pixels;
- full Phase 4 Critique/Request/Board/Receipt replay before candidate selection is accepted;
- selected-candidate, authority, intent and surface binding;
- project owner mappings and explicit unresolved decisions;
- rights, prerequisite, fallback, performance, accessibility, reduced-motion, and generated-file boundaries;
- deterministic zero-write project compilation plan and receipt;
- CLI, route, module, rule, workflow, templates, fixtures, and ten executable focused/hardening selftest entry points;
- cloud-continuation and deferred-local-validation records.

All external adapter entries remain descriptor-only, research-only, or blocked. Registry presence does not authorize installation, execution, network access, credential use, project writes, generated files, or adoption.

## Phase 4 decision-proof boundary

Phase 5 does not accept a standalone internally valid `pairwise-decision-receipt` as sufficient selection evidence. The plan command requires:

```text
direction-candidate-set
evidence-bound-critique-bundle
pairwise-comparison-request
blind-pairwise-board
pairwise-decision-receipt
```

The compiler reconstructs the Board from the Candidate Set, Critique and Pairwise Request, then replays the decision using the receipt's decision fields. The reconstructed Board and replayed Receipt must be canonically identical to the supplied artifacts. Stale, mismatched or fabricated cross-phase bindings fail before project discovery is interpreted as an implementation plan.

The plan result exposes proof digests only. It does not copy raw runtime evidence or promote the decision to project authority.

## Project discovery integrity

The project-native scanner is bounded by visited file count, relevant record count, directory count, file size and depth. It excludes dependency, build, cache, release and devrules directories and does not traverse symbolic links.

Traversal and output budgets are intentionally separate:

```text
visited files guard resource consumption
relevant records guard authority/component/token/asset/preview output
```

An unrelated source file consumes traversal budget but no longer consumes the much smaller relevant-record budget. This prevents the previous false failure where 800–1000 ordinary unrelated files made an otherwise complete project appear truncated. Real traversal overflow, relevant-record overflow, directory overflow, depth overflow, unreadable paths or unstable reads still fail closed.

The scanner applies the following rules:

- an unreadable, missing, escaped or unstable directory marks the snapshot `truncated`;
- a source path must resolve inside the repository;
- supported platforms use `O_NOFOLLOW` and all platforms compare the opened file identity with the current path identity;
- a source changed during discovery marks the snapshot `truncated`;
- a `conflict` or `truncated` snapshot cannot enter project compilation;
- relative paths and content digests are emitted; absolute repository paths are not.

Target detection is conservative. React Native requires an observed React Native marker such as `metro.config.*`, `react-native.config.*`, or a dedicated React Native path. Coexisting Web, Apple and Android sources in a monorepo do not imply React Native. The same principle applies to other target families: only observed platform markers authorize compatibility planning.

## Default adapter policy

```text
selection = project-native-first
structuredSourcePriority = structured-before-pixels
externalAdoption = explicit
install = forbidden-cloud
execution = forbidden-cloud
network = forbidden-cloud
projectWrites = forbidden-cloud
healthyStackMigration = forbidden
designIntentOwner = preserve
projectAuthorityOwner = preserve
```

The reviewed metadata covers Style Dictionary, Penpot, Storybook, Color.js, Motion, Fontsource, React Aria, Radix Primitives, Rive, Lottie, dotLottie Web, PixiJS, Three.js, p5.js, and Theatre.js. Only project-native read-only planning is active by default.

## Plan output

Every cloud plan reports:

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

`ready-with-unresolved` is valid when a project owner is missing, a new owner is justified, asset rights remain open, or an optional adapter requires adoption and runtime evidence. The compiler retains those issues rather than inventing generic owners or silently changing the project stack.

## Shared-control-plane reconciliation

Phase 5 follows an additive rule:

```text
current Phase 4 parent control plane
+ design.project-compilation capability
+ hooks.adapter.module.json route fragment
+ Phase 5 conformance fixtures
```

All existing parent capabilities, routing contracts, Safeguard dependency, projections, limitations, rules, and Phase 0–4 ownership remain present.

## Selftest source

The Phase 5 module owns executable source for:

```text
design-hub-adapter-contract-selftest.mjs
design-hub-adapter-registry-selftest.mjs
design-hub-project-native-adapter-selftest.mjs
design-hub-project-native-adapter-hardening-selftest.mjs
design-hub-project-compilation-selftest.mjs
design-hub-project-compilation-chain-selftest.mjs
design-hub-adapter-cli-selftest.mjs
design-hub-adapter-routing-selftest.mjs
design-hub-adapter-module-selftest.mjs
design-hub-adapter-selftest.mjs
```

The aggregate runner executes both the full Phase 4 decision-chain tamper suite and the project-scanner hardening suite; neither is merely present as an orphan test file.

The project-native scanner tests cover deterministic discovery, dependency-directory exclusion, repository-relative output, more than 1000 unrelated files without false truncation, explicit relevant-record overflow, explicit Apple and Android markers without false React Native inference, symbolic-link exclusion, explicit React Native detection, real depth truncation, and zero project/network effects.

The inherited Design Intent test also covers more than 800 unrelated files without false authority truncation and proves that a real depth-boundary breach remains a blocking `bounded-scan` result. Test source presence is cloud evidence; repository-native execution remains a separate local gate.

## Cloud/local gate state

```text
Parent PR: #32
Child PR: #38
Parent: #32 accepted and merged; current main integrated
Implementation: plan-only, no product writes or external execution
Source acceptance: local tests, real-source compiler integration and exact delivery
Actual user choice / runtime / adoption / usage effectiveness: separately required
Release: not performed by this task
```

Real project sources are used for read-only compiler integration.
Decision fixtures are labeled synthetic: they test replay and source binding,
not actual user choices or product effectiveness. Later runtime/adoption checks
protect their specific actions; they do not block source merge.

## Still unavailable

```text
automatic adapter installation or execution
automatic production UI implementation
automatic project design-authority promotion
persistent preference learning
design.portfolio-evolution@1
```

## Acceptance state

The source-controlled delivery packet owns the exact current acceptance and
remote identity. Parent #32 is merged. Source acceptance and post-delivery use
are separate; no future positive comparison is required to merge a correct,
safe plan-only implementation. No release or product deployment is claimed.

## Unified intake corrections

Discovery now resolves the actual Git common repository through read-only Git
commands, so linked worktrees retain the same origin-derived project identity.
Oversized relevant sources and owner-list truncation are explicitly incomplete;
planning cannot consume them as full snapshots. Shared bounded file reads
recheck descriptor/path identity. Decision-chain replay validates structure and
bindings; it does not authenticate an actor or authorize product writes. Current
source-test evidence is recorded in the delivery packet, separately from the
real-source integration and later use-effect checks. No product checkout is modified.
