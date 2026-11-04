---
description: Reference for devrules control-plane scripts, commands, safety contracts, and self-tests.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# devrules Scripts

## Read only the relevant command boundary

This file is a command reference, not an always-read prompt. Start with this
table, then read the selected owner and its focused verification. Use
`rg -n '^##|<command-or-symbol>' scripts/README.md` to locate a section before
reading a bounded range. Repository-wide interactions remain in
[`../system-map.md`](../system-map.md); implementation lookup starts at
[`devrules-lib/README.md`](devrules-lib/README.md).

| Question | First owner | Escalate when needed |
| --- | --- | --- |
| Which CLI handles this command? | `devrules.mjs`, `devrules-lib/cli-command-registry.mjs` | `devrules-legacy.mjs` for commands explicitly marked `legacy`. |
| Which implementation files and checks matter? | [Runtime library index](devrules-lib/README.md) | The selected command, domain README, then direct imports/callers. |
| How do I run a local audit? | [Code health](#code-health-and-global-codex-scripts), `run-selftests.mjs --help` | [Audit findings and coverage limits](../docs/repository-audit/README.md). |
| What can a command change? | [Safety contract](#safety-contract) and the command's own parser/handler | Routed rules, workflow, and exact action authority. |
| How do I use a known command? | [Common commands](#common-commands) | The matching reference section below. |

Website reconstruction uses `design-lib/website-observation.mjs` only inside an
existing authorized browser evaluate operation. It observes a selected region,
preserves ordered content/reset values and reports incomplete regions; it does
not launch a browser, click, download, read form values or write a project.
`website-reconstruction-selftest.mjs` checks routing/composition and the observer
contract; the actual Agent build/comparison sequence is owned by
`../workflows/website-reconstruction.md` and the existing visual/product owners.

For Skill catalog integrity, run `skills-manifest-boundary-selftest.mjs` and
`skills-profile-selftest.mjs`; malformed projection state is covered by
`skills-projection-state-selftest.mjs`. For execution lease input and persisted
readback, start with `execution-lane-input-boundary-selftest.mjs`, then the
existing registry, retry and process-recovery tests. These use isolated fixture
state; owner and authority boundaries are in the [runtime library index](devrules-lib/README.md).

For command/output safeguard precision, run `safeguard-precision-selftest.mjs`
and the existing safeguard selftests. Independent benign/dangerous pairs cover
short named credentials, exact placeholders and preserved Read-result shape.
`evolution-review-selftest.mjs` covers the suggestion review loop: one
candidate per project heading, decision guards (reason, cited owner, existing
file, queued id), ledger writes only on `--apply`, and no writes into an
installed release. `evolution-collect-selftest.mjs` keeps its queue in a
temporary directory.
`project-activity-concurrency-selftest.mjs` covers per-session activity in one
checkout: sessions see each other's recent edits, chat-only or unidentified
sessions never warn, and other checkouts stay isolated. Lane listing and
`repo tidy-lanes` guards are covered by `git-coordination-inventory-selftest.mjs`.
Quiet liveness is covered by the Claude Code, Cursor, Pi and Codex hook tests;
source callbacks do not establish native UI rendering or model compliance.

For Skill audit target identity, run `skills-registry-boundary-selftest.mjs`.
`simulator-lease-boundary-selftest.mjs` checks malformed lineage, ambiguous reboot
inventory and temporary-file collisions using isolated registries. Goal proof
booleans and the generated DSH copy are covered by `goal-proof-boundary-selftest.mjs`;
`batch-git-readiness-selftest.mjs` distinguishes dry-run plans from applied counts.

`windows-resource-pressure-selftest.mjs` checks captured-volume scope, MiB conversion,
malformed numeric metrics and sustained pressure. `design-hub-review-workspace-selftest.mjs`
requires matching workspace identity before cleanup; both use isolated fixtures.

For concurrent Skill writes, run `skills-manifest-concurrency-selftest.mjs`
and `skills-bundle-concurrency-selftest.mjs`; they interleave real commands at
filesystem boundaries in temporary fixtures. `execution-lane-process-recovery-selftest.mjs`
covers stale exit receipts, rebind-before-lock races and exact matched reclamation.

For execution-phase identity and resumed capacity, run
`execution-lane-phase-binding-selftest.mjs`; for the shared queue/watchdog expiry
rule and real read-only CLI path, run `execution-lane-watchdog-expiry-selftest.mjs`.
`execution-lane-dispatcher-selftest.mjs` covers default and explicit attempt identity
through queue promotion, wake dispatch, acknowledgement and failed-target parking.

For persisted queue identity/counter rejection, run
`execution-lane-persistence-selftest.mjs`. For contained style-pack files and
structured invalid results, run `design-style-boundary-selftest.mjs`, then the
existing style catalog/DNA tests. `ui-visual-production-selftest.mjs` also checks
external sample JSON types through both public activation formats.

`run-selftests.mjs` defaults to resource-aware concurrency of 4; use
`--concurrency 1` when a controlled serial comparison is needed. Discovery
includes `scripts/**/*-selftest.mjs`, `scripts/**/selftest.mjs` and integration
entries declared in `devrules-lib/selftest-catalog.mjs`. Hermes runs through
the host-capability aggregate. Unknown executable changes, including Python
and TypeScript, fall back to the discovered suite; `--match` and `--suite`
still constrain execution. Empty selections fail as `not-verified`, except
unchanged or unrelated documentation inputs explicitly marked `not-required`.
Inspect `selection`, `affected` and executed counts before accepting evidence.
For existing Markdown files, direct test path references remain conservative;
transitive helper references count when the helper names a file-reader API.
Route/asset constants and fixture writes alone do not depend on document bodies.
Split/computed document readers use the catalog's existing explicit dependencies;
missing/deleted documents retain the broader path edges.
A selection containing a lane that reserves more than one slot admits itself
against device capacity by default and prints the decision on stderr, so the
gate is never silent; an ordinary hermetic run starts no capacity-diagnostic
subprocess. The implicit admission blocks on measured pressure and inspection
failures; only a host permission denial of process inventory (`EPERM` or
`EACCES`) degrades loudly, while
`--check-process-capacity` keeps the fail-closed reading.
`safe-files-selftest.mjs` and `template-sync-test-compatibility-selftest.mjs`
verify replacement failure preservation and transaction rollback. Keep evolving
local logs outside the Git source inventory
(for example the already ignored `.selftest-out/`) before fingerprint-based
checks. An unchanged source fingerprint is part of those checks' contract.

`project-execution-cache-selftest.mjs` verifies every receipt output is checked
and incomplete input scans cannot issue reusable fingerprints.
`skills-bundle-adopt-authority-selftest.mjs` uses isolated Git fixtures to verify
that wrong remotes, missing upstreams and failed fetches never write canonical
Skill files. `devrules-lib/knowledge-compiler/private-catalog-boundary-selftest.mjs`
checks malformed nested JSON without granting any catalog or promotion authority.

`devrules-lib/knowledge-compiler/lifecycle-observation-boundary-selftest.mjs` checks malformed events, unsupported types and strict identity fields; module selftests cover isolated distribution.
Retrospective owners: `devrules-lib/retrospective-agent-platforms.mjs` owns pure policy and platform specification generation; `retrospective-agent.mjs` preserves the public lifecycle/status facade. `retrospective-absorption-selftest-support.mjs` owns only synthetic fixtures; the absorption entrypoint retains all scenario assertions.
Retrospective registration: `devrules-lib/retrospective-agent-registration.mjs` compares Windows managed calendar/action/settings fields and grouped macOS calendar descriptors with exact arguments. `retrospective-agent-registration-selftest.mjs` covers stale/crossed/extra registration boundaries through injected queries. The performance selftest retains same-sample component/load diagnostics on threshold failure; its gates are unchanged.
Antigravity adapter authority: `devrules-lib/antigravity-instance-command.mjs` accepts only explicit boolean apply/refresh values at its API boundary and preserves CLI false. `antigravity-command-authority-selftest.mjs` tests parser ordering and executor admission using owned temporary paths and a fake executor.
Portfolio command ownership: `devrules-lib/project-portfolio-command.mjs` retains the public CLI and rendering; `project-portfolio-migration-command.mjs` owns migration request/transitions/intent, and `project-portfolio-service-command.mjs` owns service-account mappings/list/audit. Existing command support retains strict apply and transaction semantics.
Phase 4 acceptance keeps plan and orchestration in `design-hub-phase4-acceptance.mjs`; `design-hub-phase4-acceptance-contract.mjs` owns error/digest primitives, and `design-hub-phase4-acceptance-runtime.mjs` owns Git, filesystem and receipt operations. The critique module declares both helpers and the existing `design-hub-review-fixtures.mjs`; its module selftest verifies acceptance imports and read-only plans from catalog-declared files only.
Design preset generation reads authored data from `design-lib/style-preset-definitions.json`; `design-generate-style-presets.mjs` owns transformations and checks the exact generated catalog by default (`--write` rebuilds it). Apple launch audit fixtures keep stage/preparation checks in `devrules-lib/apple-app-store-launch-selftest-audit.mjs` and re-export fail-closed contracts from `apple-app-store-launch-selftest-contracts.mjs`.
Cloud-local handoff ownership: `devrules-lib/cloud-local-handoff-contract.mjs` normalizes and validates input; `cloud-local-handoff-discovery.mjs` resolves registered workspaces and local Git identities; `cloud-local-project-handoff.mjs` keeps public resolve/plan/apply/CLI orchestration. Public exports and behavior are preserved.
Cloud-local private state: `devrules-lib/cloud-local-handoff-state.mjs` resolves physical destinations, rejects current/prospective Git and unsafe roots before clone effects, and rechecks receipt writes. `cloud-local-handoff-boundary-selftest.mjs` covers strict SSH/boolean identity and private-state admission on temporary repositories. Unforeseen post-preflight I/O failures are not an atomic rollback guarantee.
Product-experience fixture: `fixtures/product-experience/page.mjs` renders the unchanged blind-test candidates. `server.mjs` owns loopback HTTP and oracle startup/shutdown; invalid URL targets return 400 and failed initialization closes its listener. `product-experience-server-selftest.mjs` exercises temporary server copies and preserves the intentionally seeded task defects.
Finalization/portfolio test ownership: `finalization-publication-tests.mjs` and `finalization-remote-guard-tests.mjs` reuse the existing local Git fixtures. `project-portfolio-test-support.mjs`, `project-portfolio-decision-tests.mjs` and `project-portfolio-service-tests.mjs` own fixture setup, queued decisions and synthetic account/privacy scenarios. Entry order and outer environment cleanup remain in the original selftests.
UI/i18n test ownership: `ui-maintenance-test-support.mjs` owns temporary task/evidence setup; `ui-maintenance-platform-tests.mjs` checks cross-platform discovery and scoped evidence. `i18n-maintenance-test-support.mjs` owns CLI/resource fixtures and `i18n-maintenance-parser-tests.mjs` checks parser/format/framework contracts. Original entrypoints keep all fixture calls in their original order; evidence is synthetic.
Design/dashboard test ownership: `design-test-support.mjs` holds shared paths and assertions, `design-template-propagation-tests.mjs` isolates local Git propagation, and `design-governance-tests.mjs` checks conditional design contracts. `dashboard-snapshot-test-support.mjs` owns synthetic registry/privacy/read-only helpers; `dashboard-snapshot-alert-tests.mjs` owns the alert matrix. Original selftest entrypoints retain execution order and remaining scenarios.
Instance ownership: `antigravity-instance-config.mjs` owns private config/selection validation and current source execution identity. `antigravity-model-instance.mjs` retains CLI handlers, Terminal launch, environment isolation, preflight and owned child-process lifecycle; its main and route paths remain based on the original entrypoint.
Route ownership: `antigravity-gemini-route.mjs` keeps CLI and provisioning/command gates; `antigravity-route-config.mjs` owns metadata, generated wrappers and static checks; `antigravity-route-preflight.mjs` owns process capture, response interpretation and preflight receipts. The pool installer packages both helpers; imports flow from main to preflight to config. The main entrypoint retains its provisioning-helper path and all authorization behavior.
Pool ownership: `antigravity-gemini-pool.mjs` handles dispatch and failover; `antigravity-pool-config.mjs` owns validated metadata and private JSON, `antigravity-pool-state.mjs` owns persisted cooldown/success state and lock lifecycle, and `antigravity-pool-install.mjs` owns initialization, launchers and complete runtime packaging. Installation receives the main source path explicitly so self-reinstallation preserves the entrypoint.
Pool-state persistence: `antigravity-pool-state-selftest.mjs` covers own-key labels, malformed-state rejection before calls, valid partial legacy records, sensitive-field rejection and safe counter saturation. Its executor only writes an owned temporary marker. Route file checks include physical system aliases and preserve valid home ancestors.
Pool/instance boundaries: `antigravity-pool-instance-boundary-selftest.mjs` covers write preflight, explicit boolean authority, physical source/output separation, enrolled source identity and installed self-reinstallation. Pool and instance reuse the private file owner; all new fixtures use isolated init/status/set-selection with inert execution paths.
Gemini route file boundaries: `antigravity-route-private-files.mjs` owns regular-file reads, no-follow/exclusive writes, physical parent checks and route destination separation. `antigravity-gemini-route.mjs` keeps command/model behavior; the pool installer includes the helper. `antigravity-route-files-selftest.mjs` uses temporary init/status fixtures and an installed-runtime smoke check; it performs no real login/model/provider action.
Authority/Goal test ownership: `template-authority-test-support.mjs` owns local Git fixtures and `template-authority-remote-tests.mjs` owns five remote identity/tag/migration cases; the entry retains all 17 calls. `pi-goal-mutation-evidence-tests.mjs` owns structured/workspace mutation scenarios, injected with the same staged module at the original call positions. No real Goal, credential or provider action is part of these tests.
Publishing/Skill test ownership: `git-publish-freshness-tests.mjs` owns the independent temporary template/product version lifecycle. `skills-profile-redirect-tests.mjs` owns redirected/foreign Skill root recovery; `skills-inventory-tests.mjs` owns inventory, conflict, trust and migration. Existing selftest entries retain invocation order and inject their original helpers; no maintained Skill content is edited.
Retrospective test ownership: `retrospective-selftest.mjs` keeps the continuous source-to-review/report lifecycle and one temporary home. `retrospective-test-support.mjs` owns synthetic conversation/receipt fixtures, `retrospective-contract-tests.mjs` owns static/pure checks, and `retrospective-scheduler-tests.mjs` owns injected scheduler checks; original call positions and assertions remain intact.
Developer-service test ownership: `developer-services-catalog-test-support.mjs` supplies explicit fixtures for `developer-services-registry-selftest.mjs`; `developer-services-apple-routing-tests.mjs` holds synthetic dynamic hook prompts for `developer-services-apple-selftest.mjs`. Original contract/graph checks and scenario order remain in their entries.
Lane registry test ownership: `execution-lane-registry-selftest.mjs` keeps admission/identity, temporary persistence, CLI checks and original call order. `execution-lane-registry-test-support.mjs` supplies deterministic fixtures; `execution-lane-reservation-tests.mjs` and `execution-lane-priority-tests.mjs` declare reservation/liveness and priority/occupancy scenarios without executable entrypoints.
Template auto-update test ownership: `template-auto-update-selftest.mjs` keeps activation/history/rollback and original call order. `template-auto-update-test-support.mjs` provides shared release/project fixtures; `template-auto-update-receipt-tests.mjs` owns the continuous receipt and human-edit preservation scenario. Neither support module runs tests on import.
Projection consumption readback: `template-consumption-report-selftest.mjs` covers classification, fail-closed behaviour on untrusted or malformed projection state, deterministic ordering, a summary that must add up, and a proof that reading changes no bytes. It also pins the baseline precedence: the persisted attempt carries three release identities at once (`releases.current` is the baseline that attempt *started* from, not the installed release), so `template-auto-update-history-selftest.mjs` renders both and asserts the run-outcome line never absorbs consumed drift. `template status` enables the readback; the library stays opt-in.
Project `.gitignore` baseline: `gitignore-baseline-selftest.mjs` covers the merge rule (project-owned bytes survive verbatim outside the block), top-insertion so a project's own rules and `!` negations keep last-match-wins, idempotence including an unchanged-mtime assertion, in-place refresh of an existing block, removal restoring the project value, dry-run writing nothing, and refusal of a symlinked target or an unterminated block. It also asserts by name that template-internal rules (`releases/`, `registry/`, `core-skills/`, …) are never projected into projects, and that the block's own negations follow the patterns they re-include. `repo gitignore-baseline` is the CLI caller and is dry-run by default.
Sync test ownership: `devrules-sync-selftest.mjs` preserves one temporary root and the scenario order. `devrules-sync-test-support.mjs` holds shared fixture operations; `devrules-sync-repository-tests.mjs` covers repository boundaries and `devrules-sync-lifecycle-tests.mjs` covers dependent version synchronization and Git handoff. These support owners have no executable test entrypoint.
Global installer test ownership: `global-devrules-selftest.mjs` keeps one temporary multi-host installation and the cross-host preservation/drift lifecycle. `global-devrules-codex-test-support.mjs` declares Codex entry/metadata and runtime/session/Stop checks; it receives the same fixture and never runs tests on import.
Maintenance test ownership: `idle-resource-maintenance-selftest.mjs` retains CLI/build/default-policy and read-only macOS coverage; `idle-resource-windows-agent-selftest.mjs` owns scheduler lifecycle and the conditional Windows mutex scenario; `idle-resource-pressure-selftest.mjs` owns swap/pressure/escalation/journal scenarios. Each entrypoint has an independent temporary fixture and the catalog runs all three.
`idle-resource-plan-boundary-selftest.mjs` verifies enabled/disabled/missing child-audit evidence, pressure versus full-plan scope, independent safe actions, failure precedence and visible deferred checks in text, JSON, scheduler logs and CLI exits. Complete plans preserve their shape.
`managed-process-boundary-selftest.mjs` verifies complete planned/current identity, clock and lifecycle validity, complete captures, duplicate registry preservation, awaited signal outcomes, heartbeat-during-capture protection and blocked command results. Existing lifecycle tests use realistic native timestamps. No host-process cleanup is required.
`host-companion-boundary-selftest.mjs` verifies planned/current native identity, live declared parents, complete captures, validated policy, report privacy and per-action refresh. Its signals are injected; readonly native capture does not authorize cleanup or prove atomic PID-to-signal behavior.
`idle-artifact-boundary-selftest.mjs` owns age/path/Git protection and candidate deduplication, including the original artifact revalidation assertions moved intact from the maintenance aggregate. Temporary repositories cover staged files, ignored output and linked worktrees.
`windows-pressure-reclaim-selftest.mjs` verifies priority order, exact process/tree evidence, persisted grace and failure reporting using fake Windows processes and temporary state. Native Windows termination remains separately unverified.
`idle-resource-policy-boundary-selftest.mjs` verifies safe sampling intervals and device boolean overrides; `idle-resource-options.mjs` owns CLI defaults and parsing independently of actual maintenance.
`global-config-boundary-selftest.mjs` verifies pure global-hook normalization and reject-before-write behavior in isolated temporary homes; production installation uses `global-managed-entry.mjs` and `global-hook-config.mjs`.
`verification-plan-boundary-selftest.mjs` checks Git failures, initial staging, exact path bytes and both rename boundaries; the CLI retains its platform policy through focused library owners.
Design knowledge retrieval keeps query ranking in `devrules-lib/design-hub/retrieval.mjs` and catalog adapters in `retrieval-catalog.mjs`; the knowledge retrieval, real-catalog and module selftests cover its consumers.
`project-truth-boundary-selftest.mjs` checks truth freshness, resolver receipts, graph consistency, lossless ledger parsing and rejected-write byte preservation.
`context-evidence-boundary-selftest.mjs` checks zero-count failure masking, process exit metadata, pending terminal output and reduction failure telemetry.
`design-hub-preference-store-boundary-selftest.mjs` checks mixed event timestamp precision, shared ID tie ordering and concurrent lock/directory changes during reads.
`design-hub-preference-boundary-selftest.mjs` checks duplicate decision scopes, neutral-signal authority, complete conflict bindings and record timestamp order.
`repo-initialization-boundary-selftest.mjs` checks concurrent template destinations, symlink boundaries, unchanged existing files, dry-run writes and manifest-based maturity.
`heavy-process-boundary-selftest.mjs` checks owned-child exit before release, already-aborted waits, heartbeat serialization/failure and single-attempt release truth.
`android-heavy-boundary-selftest.mjs` checks binding failure/close/release order, late failure, admitted recheck intervals and heartbeat overflow rejection.
`ui-surface-boundary-selftest.mjs` checks reserved-root protection and typed surface overrides through configuration and direct graph construction.
`dashboard-boundary-selftest.mjs` checks complete log recovery, file replacement, clock/terminal ordering, window deduplication, malformed thresholds and unavailable project sources.
`safeguard-safe-search-boundary-selftest.mjs` checks file/ancestor replacement, directory-local file budgets, growth bounds and I/O failure closure using synthetic source fixtures.
`safeguard-sensitive-paths-selftest.mjs` runs one secret-bearing path probe matrix through every Safeguard adapter and rejects private copies of the path list.
`safeguard-command-segments-selftest.mjs` replays observed shell false blocks and their dangerous neighbours through the full Claude Code hook chain.
`skill-workflow-authority-selftest.mjs` checks that exact UI reproduction has one owning workflow, `prd-to-development` is reachable from the PRD and lifecycle workflows, and no workflow or maintained Skill mirror offers GitHub Actions.
`adaptive-assurance-facts-selftest.mjs` checks that a hard route label reaches only `guarded`, a declared protected action or fact reaches `protected`, and a documents-only request owes no code-change proof.
`governance-authority-metadata-selftest.mjs` checks that `decision_owner` is attribution only, rules and workflows carry no delivery status, lesson references are exact and produced by the packet's change, and the memory index matches the decision-log precedence.
`template-release-controls-selftest.mjs` checks that withdrawn releases are skipped, a device pin caps automatic updates, an active withdrawn release is reported, and rollback activates an installed release and pins it.

`template-rollback-selftest.mjs` exercises history-based rollback across skipped
versions, real runtime configuration switching, preserved project additions and
seed files, replacement recovery journals, version readback, partial retry,
diagnostic redaction and the exact GitHub report PR contract. Device refresh and
GitHub calls are explicit fakes; the test does not change the user's installation.
`retrospective-candidate-flow-selftest.mjs` checks the covered-but-recurring escalate-or-reject disposition and group decisions that keep per-candidate authority.
`skills-bundle-delegated-takeover-selftest.mjs` checks that an untouched template copy of a bundle-delegated Skill is adopted while edited, unmarked or undelegated copies stay local drift.
`skills-bundle-text-eol-selftest.mjs` checks that CRLF-only differences in text files, SVG included, are not projection drift while binary bytes stay exact.
`routing-receipt-reply-privacy-selftest.mjs` checks that every Codex and Pi context showing a routing receipt also tells the Agent to keep receipts, route IDs and read-sets out of user replies.
`retrospective-machine-session-selftest.mjs` checks that model-bridge completions and parent-agent task sessions are classified at ingest and skipped by the human conversation-review plan, while human and legacy sessions stay queued.
`retrospective-lessons-rules-selftest.mjs` checks that lessons absorbed from the conversation retrospective stay in their canonical rule and workflow owners.
`skills-route-workflow-required-selftest.mjs` checks that `skills route` lists the Skills a routed workflow declares as required ahead of keyword matches, annotates duplicates, and reports required Skills that are unavailable.
`codex-trust-semantics-skip-selftest.mjs` checks that the real-Codex trust probe reports an explicit skip, not a spawn failure, on a device without the Codex CLI; set `DEVRULES_CODEX_BIN` to point the probe at a specific client.
`design-hub-private-snapshot-boundary-selftest.mjs` checks private snapshot file/ancestor identity, zero content reads after replacement and handle closure with synthetic fixtures.
`git-publish-readiness-boundary-selftest.mjs` checks branch-query failures, incomplete host replies and malformed inventories with isolated Git remotes.
`template-auto-update-boundary-selftest.mjs` checks current-release status and rollback side effects in isolated runtime repositories.
`template-auto-update-settlement-selftest.mjs` proves a project whose Git HEAD records an older tracked template than its working copy stays `pending-project-workflow` on unchanged runs.
`release-assurance-boundary-selftest.mjs` checks malformed claim/track/evidence inputs and calendar freshness without external release actions.
`android-emulator-lease-boundary-selftest.mjs` checks metadata rejection, identity conflicts, online released leases and history-order-independent reuse grace.
`goal-orchestrator-boundary-selftest.mjs` checks selected-claim and unique-verdict admission in source and generated DSH.
`retrospective-source-boundary-selftest.mjs` checks source callback error propagation, timestamp ordering and selective legacy cache replay.
`retrospective-command-boundary-selftest.mjs` checks argument rejection before writes and preservation of prior analysis.
`device-agent-boundary-selftest.mjs` checks managed-file rollback and schedule rendering with isolated scheduler responses.
`retrospective-ledger-boundary-selftest.mjs` verifies that restored sources
recover the appropriate queue state without rewriting epoch history.
`design-style-dna-boundary-selftest.mjs` validates numeric confidence and actual
independent evidence support; `design-lib/style-dna.mjs` owns synthesis and
`design-lib/style-dna-contract.mjs` owns import validation. Migration containment,
private-memory preservation and adapter deployment checks are listed in the
[runtime library index](devrules-lib/README.md).

`library-dependency-boundaries-selftest.mjs` guards the initialization/batch and
Skill command/reader dependency directions and preserves their public exports.
Its source imports also make the guard selectable by `--changed`; run the
affected behavior tests alongside it. The [runtime index](devrules-lib/README.md)
locates the shared sync, bundle source and observation implementations.

`git-process-selftest.mjs` checks Git result/binary contracts and owned POSIX
process lifecycles in temporary fixtures, including timeout escalation,
inherited-pipe cleanup, stdin errors, per-stream text limits and split UTF-8.
It checks that an independent fixture process remains alive. Git environment
policy and public decoding stay in `git-repository.mjs`; `git-process.mjs`
owns transport and cleanup. The [audit](../docs/repository-audit/README.md)
separates historical failures from the input-bound current acceptance.

`blender-mcp-runtime-selftest.mjs` runs the Blender leaf's offline Python
regressions for wheel inspection, preparation ownership, deployment drift,
backup/restore, disabled telemetry and bounded asset plans. Actual installation,
MCP calls and project consumption are separate opt-in checks documented in
`integrations/blender-mcp/README.md`.

`olares-service-access-selftest.mjs` verifies explicit Olares routing, unrelated
subdomain/ingress exclusions, owned manifest paths, and the service exposure
contract without contacting or changing a real host.

`apple-launch-governance-selftest.mjs` checks maintenance-independent candidate
approval, current validator trust, source-equivalence boundaries and exact
legacy approval compatibility. The complete Apple launch selftest retains the
fixture/CLI/render and protected-consent checks; neither test performs Apple writes.

This directory contains automation for maintaining the authoritative shared
devrules template and its project instances. `AGENTS.md`, `CLAUDE.md`, Cursor
rules, and other Agent entry files are adapters: their managed blocks point to
`devrules/always-readme.md` and must not duplicate shared rule bodies.

## Private record verification

`project-portfolio-async-selftest.mjs` proves sync/async parity for current
records, missing directories, malformed records, ignored entries and exact
registration. `session-snapshot-performance-selftest.mjs` retains the existing
cold, warm and internal latency budgets for the actual CLI entry.

`session-snapshot-selftest.mjs` also checks the idle scheduler's template and
device-local policy inputs. Snapshot reads the same validated override as
`idle ensure-agent`; an absent override is optional, while malformed policy
is reported as unknown instead of silently substituting defaults. It does
not install schedulers or rewrite device policy.

`personal-data-manifest-selftest.mjs` checks the private-source classification
contract. `personal-data-records-selftest.mjs` adds text-secret detection,
non-text/path/symlink rejection, required shared records and exclusion from
application template payloads. These checks supplement review; they cannot
prove that arbitrary text contains no secret or that another device was updated.

## Cloud delivery contract verification

`self-iteration-delivery.mjs` owns CLI orchestration and preserves public exports.
Its `--json` and `--require-exact-identity` flags accept bare, `true`, or `false` values; malformed booleans fail before I/O. Inline string values retain all equals suffixes. `verify-pr` always enforces exact identity.
`devrules-lib/delivery/manifest-contract.mjs` validates manifest/report contracts;
`source-identity.mjs` reads bounded, NUL-delimited Git paths without changing filename identity;
`bundle-files.mjs` enforces regular-file reads and create-only bundle paths.
`self-iteration-delivery-test-support.mjs` supplies synthetic fixtures, while
`self-iteration-delivery-boundary-selftest.mjs` covers malformed inputs and physical boundaries.

Schema v3 adds a required `experience` outcome, validated by
`devrules-lib/delivery/experience-contract.mjs`; `field-validation.mjs` holds the
validators the two contracts share. `none` is accepted on one substantive
reason sentence, while a claimed lesson must appear in the packet repository's
own `memory/lessons.md` — an unreadable file fails closed rather than passing by
default. Schema v1 and v2 packets stay valid and are warned instead of failed.
`self-iteration-delivery-experience-selftest.mjs` owns that coverage together
with a guard that a version bump cannot silently switch the lineage gate off.

With `--base-ref`, `validate` in a repository that has `rules/` and `workflows/`
also reports advisory governance counters: net rule/workflow growth from
`governance-subtraction-check.mjs` and, from `devrules-lib/enforcement-truth.mjs`,
the total declared-vs-compiled gap count plus every added or changed document
that declares `hard`/`gate` without compiled enforcement. The counters never
change the packet verdict. `governance-truth-selftest.mjs` holds the gap count
under a ratchet ceiling that may only be lowered.


`routing-activation-precision-selftest.mjs` checks outcome, exclusion, Skill and
composition boundaries. `routing-intent-precision-selftest.mjs` independently
uses `routing-intent-precision-corpus.json` to exercise diagnostic quotes,
negative scope, protected path evidence and deterministic text variants.

`cloud-github-development-selftest.mjs` checks the shared PR-first workflow,
source-controlled acceptance boundary, and dependent Draft PR continuation.
It verifies the authored contract; it does not prove future Agent compliance.
`cloud-report-closeout-selftest.mjs` checks the cloud phase report's four user-facing
facts, GitHub readback and local-handoff wording, plus deletion controls. It is a
static instruction test and does not prove a live Agent followed the contract.
`cloud-development-routing-selftest.mjs` covers short repository absorption,
bounded cloud phases and negative routing examples. The existing delivery CLI's
`verify-pr` command uses `devrules-lib/delivery/github-readback.mjs` to compare
the actual PR identity, complete changed-file set and Git tree with local source;
`delivery-github-readback-selftest.mjs` tests missing content, wrong identities
and concurrent remote changes. Local fixtures do not prove web scheduling safety.
`cloud-local-project-handoff-selftest.mjs` checks exact local Git matching,
safe clone planning/materialization, ambiguity blocking, credential-bearing
origin rejection, and private continuation receipts.

`agent-thread-advice-selftest.mjs` and
`agent-thread-advice-abstention-selftest.mjs` cover read-only registered-thread
advice, stale answers and genuine abstention; `DEVRULES_ADVICE_FULL_CLI=1`
additionally exercises the top-level dispatch. `context-evidence-recovery-selftest.mjs`
and `pi-context-evidence-recovery-selftest.mjs` cover paged redacted output and
the Pi tool/command bridge. Existing context evidence and orchestration suites
remain the adjacent regressions; these fixtures do not prove a live model or GUI.

## Test baseline continuity and migration verification

`devrules-lib/test-evidence-continuity.mjs` extends the existing testing audit
only when an explicit `--base` is supplied. It reads the unique merge base,
current HEAD/index and test assets, detects deleted tests and weakened prior
evidence, and preserves unique byte-identical or clean staged Git-identical
moves. Closing identity checks reject concurrent drift; unchanged legacy
warnings stay advisory. Config, fixture, golden and snapshot changes remain
visible for independent review. No waiver, scheduler or alternate test owner
is introduced; without `--base`, no baseline-continuity claim is made.
Only the exact devrules source identity excludes its `releases/` and
`.devrules-source-journal/` copies from current inventory. Generic project
release tests remain visible; baseline ownership prevents a newly added source
identity from hiding previously accepted tests.

`test-evidence-continuity-selftest.mjs` exercises real temporary Git repositories
and the public CLI, including exact moves, CRLF checkout identity, deletion,
evidence loss and stale snapshots. `migration-behavior-selftest.mjs` validates
and challenges `fixtures/behavior-evaluation/migration-sentinels.json` using the
unchanged behavior evaluator. Those synthetic grades do not prove a live Agent
respects ownership, cancellation or recovered context. The conditional recipe
remains Lane D of `workflows/meaningful-testing.md` under the existing code-change
and outcome-evidence owners. All native/device and live-run claims require
their own current observations.

## Operator proxy decision verification

`operator-proxy-decision-hub-selftest.mjs` checks inherited decision authority,
whitespace-independent prose contracts, globally unique route ordering,
explicit proxy activation and ordinary/external-request non-activation. These
checks do not establish a live proxy conversation or external authorization.

## WorkRules office-routing verification

`workrules-office-routing-selftest.mjs` checks all eight bounded office
families, engineering/release precedence, project exclusions, source-text
isolation, global authored-node ordering, route-budget preservation, and the
official routing-command composition. The office-routing classifier and façade
perform no file, artifact, connector, Skill, project, release, or Production
mutation.

`workrules-standalone-selftest.mjs` checks explicit exact-directory adoption,
dry-run and no-op update, human `AGENTS.md` preservation, source revision
updates, conflict blocking, and refusal to mix with a local `devrules/` project.
`scripts/devrules-lib/workrules/standalone.mjs` owns only this local
WorkRules package and its marked AGENTS entry; it does not enroll directories
or schedule updates.

`workrules-office-procedures-selftest.mjs` checks the six P6 process workflows,
their six information templates, exact agreement with the canonical office
family set, the absence of parallel routing manifests, and external-action and
Skill boundaries. It does not substitute for the required native
DOCX/PDF/XLSX/chart/PPTX fixtures or rendered inspection.

## UI product abstraction verification

`ui-product-abstraction-selftest.mjs` verifies the existing UI route/owner,
product-facing vocabulary, evidence-based recovery advice, and scoped technical
exceptions. It tests governance; product UI acceptance still needs rendered proof.

## Design critique and pairwise review verification

`design-hub-review-selftest.mjs` runs the Phase 4 contracts, byte verification,
critique, blind decisions, private workspace, CLI, routing and acceptance tests.
`design-hub-review-intake-selftest.mjs` adds fail-closed acceptance, complete
state/viewport coverage, independent-critic and board-integrity regressions.
`design-hub-review-filesystem-selftest.mjs` injects lock/write failures and
replacement paths to verify ownership-preserving cleanup. Synthetic fixtures
prove these contracts only; two actual product pilots remain mandatory for
Phase 4 acceptance through `design-hub-phase4-acceptance.mjs`.

## Project compilation verification

`design-hub-adapter-selftest.mjs` runs the Phase5 contract, registry, snapshot,
planning, decision-chain, CLI, routing and module checks. The intake suite adds
actual temporary Git/worktree identity checks and verifies that oversized
relevant files and truncated owner lists cannot claim complete snapshots.
`bounded-project-source.mjs` preserves bounded reads and path identity for the
shared discovery owner. Fixtures do not prove real private-project acceptance
or actor authorization; replayed plans retain zero project writes.

## Delivery validation lane verification

`delivery-validation-lanes-full-selftest.mjs` runs the strict contract, legacy
conversion, evaluator, current-PR stack, CLI, route, module and Phase4 example
checks. `delivery-validation-lanes-intake-selftest.mjs` tests missing coverage,
parent identity, malformed inputs and valid source continuation independently
of final acceptance. It does not validate actual external evidence.

## Main CLI

```bash
devrules --help
```

The CLI supports:

- one device-local runtime locator plus a stable `devrules` launcher, so the
  shared template can move without rewriting callers;
- workspace and batch repository scanning;
- readiness classification;
- safe `apply-ready` initialization;
- registry inspect/refresh for devices, concrete workspaces, projects, and skills;
- device-local diagnostic baselines plus confirmed speech-recognition
  corrections, with redacted Git summaries and read-only routing integration;
- non-secret developer-service account/project registry initialization,
  validation, inspection, and catalog generation, including Apple account-level
  API profiles and API-first project-binding checks;
- structured developer-service credential status, one-attempt macOS Keychain
  ingestion, process/protected-file activation, and optional ignored `0600`
  `.env.local` managed materialization/cleanup without secret output;
- dedicated Apple developer-service self-test coverage for API profile
  ordering, key metadata, Team ID binding, bounded browser exceptions, acyclic
  workflow dispatch, and representative autonomous prompt routes;
- release-scoped Apple App Store intake, project-fact scanning, local material
  generation, evidence fingerprinting, screenshot lint, and staged readiness
  audit without Apple writes;
- skills listing and task-based recommendation;
- an explicit mirror-only core skill allowlist, cross-device source-root
  discovery, deterministic repository snapshots, and an opt-in weekly macOS /
  Windows updater that never installs, commits, pushes, or releases skills;
- template-only sync for repositories that are already compliant;
- ownership/module-aware template sync plus an explicitly installed device
  updater that verifies immutable releases and retries safe project convergence;
- Git preflight, trunk-first/minimal-topology policy verification, exact-account GitHub publication, exact-commit handoff, workspace status, and sync-transaction recovery;
- multi-device registry handoff for separately cloned workspaces;
- provider-neutral project service-account ledger and safe usage audit, with
  per-device non-secret login identities and logical browser profile refs;
- loss-resistant mutable-source classification, dual checkpointing,
  fast-forward/merge reconciliation, and automatic release-version planning for
  a devrules source intentionally shared by Nutstore or another file-sync
  service;
- repository audit with a mandatory read-only shared-template content preflight;
- Godot project detection, source-root discovery, and game-workflow readiness recommendations;
- host/user-selected Agent and model boundary validation, including detection
  of legacy per-document model metadata without selecting product request
  parameters;
- private, provider-neutral managed Agent task orchestration with one main
  direction/core/acceptance owner, one to three resident themed executor lanes,
  non-interrupting FIFO queues, stale-revision gates, and receipt-backed review;
- private, provider-neutral lifecycle phase handoff with dry-run/apply receipts,
  one semantic successor-creation host action, exact host-result confirmation,
  capability fallback, successor entry revalidation, and unchanged-attempt
  suppression across the fresh-task boundary;
- terminal popup / visible console process audit;
- memory compaction;
- evolution suggestion collection;
- project-local Debug experience libraries with schema-validated cases, historical-first search, recurrence tracking, cross-project redacted lookup, distillation, and reviewed evolution proposals; hypothesis entries reject non-string input before persistence, preventing lossy object coercion;
- private local Coding Agent conversation retrospective source discovery,
  incremental coverage, redaction, weekly reports, candidate review/promotion,
  a no-model daily metadata check, and an explicitly installed dual-cadence
  device scheduler with one ownership boundary;
- a privacy-safe requirement/change timeline with explicit original-need,
  implementation, acceptance, and post-release effectiveness states;
- a device-private ChatGPT cloud-development index that binds non-secret
  account aliases to repository scope, plans only unprocessed conversation
  locators, and redacts account identities, titles, and URLs from output;
- a device-local cloud-to-project handoff that matches exact Git repositories
  inside registered workspace roots, plans safe materialization when a project
  is absent, and records only a non-secret mode-0600 continuation receipt;
- device-private Super Watcher mission supervision with hash-chained events,
  dependency-aware selection, lease fencing, and explicit wait/wake recovery;
  `watcher-*-selftest.mjs` exercises storage bounds, snapshot races, migration,
  lease cancellation, native Goal/Pi registration and guarded recovery;
  `watcher-native-event-test-support.mjs` and `watcher-test-support.mjs` own
  disposable fixtures. These checks do not prove installed unattended operation.
- provider-neutral i18n source-unit scanning, diffing, job planning, validation, and baseline approval.
- pure-local application lifetime-first pricing-policy audit, including the
  fixed USD/CNY starting catalog, three-calendar-month offer limit, absolute
  deadline disclosure, KPI coverage, and provider readback requirements.
- App Store commerce-localization draft/submission audit for exact release-
  locale coverage across subscription groups, subscriptions, and IAPs,
  Apple field limits, same-entitlement level alignment, native/owner approval,
  provider authorization, and terminal readback.
- read-only, risk-derived production change readiness validation for design, preflight, and post-release stages.
- touched-file code-health ratchets and language-profile detection;
- managed global Codex, Cursor, and Claude Code guidance/hook installation for autonomous routing;
- exact-scope device-local authorization receipts, durable workflow sessions,
  honest host enforcement levels, deployment-integrity inspection, and
  one-time browser handoff preflight with unchanged-retry suppression.
- explicit Codex delegation envelopes with exact-project resolution,
  create-once/readiness/navigate ordering, raw-input redaction, and
  fail-closed task-transition boundaries.
- seed idle-resource maintenance with one device-level scheduler, a three-device soft Simulator target,
  sustained macOS pressure sampling, exact-owner fail-closed checks, one-device
  reclaim passes, device-local exact-UDID task leases/manual reservations, and
  managed-process registration/orphan proof and apply-time revalidation, plus DerivedData,
  CoreSimulator caches, SwiftPM `.build`, Rust `target/`, and Gradle `build/`
  and safe untracked web/frontend output cleanup, with read-only SessionStart status checks and an optional,
  explicitly installed device scheduler. Heavy admission uses exact process-group,
  serial, and AVD identity, lifecycle-aware active/steady/residual/unknown
  classification, CPU/RSS/elapsed evidence, and decimal weights quantized to
  tenths; residual helpers remain visible but do not consume active capacity.
  The fast pressure path also audits
  host companion processes: proven-orphan supervision children (bounded
  command-text evidence plus absent parent plus grace, apply-time revalidated)
  receive one graceful SIGTERM, while duplicate command families are
  report-only pending user authorization and per-instance session-liveness
  proof. A standalone read-only `host-companion-audit` command exposes the
  same contract.

## Safety Contract

- Writes default to dry-run.
- Mutation requires `--apply`.
- Entry files and README files are changed through managed blocks where possible.
- devrules owns shared rule and workflow bodies. Official Agent entry files own
  only their native tool/repository guidance plus a one-way pointer into
  devrules; devrules never routes back through or copies itself into them.
- Project-specific learning stays in the target repository instance.
- Shared template changes happen only during explicit template-maintenance work.
- A file-synchronized mutable devrules source follows
  `workflows/shared-source-safety.md`. `source status` compares fetched Git
  ancestry plus exact worktree content; `source checkpoint` preserves unique
  bytes outside and inside the synchronized directory; `source reconcile`
  permits safe fast-forward or calculated conflict-free merge without reset,
  force checkout, stash, rebase, or overwrite-copy. Stateless
  `devrules-lib/source-maintenance-continuation.mjs` maps source-sync and
  publication observations to the existing next-step owners. It grants no
  execution authority: unknown work stays unverified, publication repair
  blockers outrank an existing tag, and project resumption needs fresh proof.
  Source status also reports
  common synchronized conflict replicas, provider sidecars/placeholders, and
  whether a mappable replica matches the canonical or fetched-upstream file.
  Exact fingerprints remain the authoritative guard because an out-of-band
  synchronizer may rewrite ordinary tracked bytes without leaving an artifact.
- An ambiguous request for the latest devrules release operates on the
  immutable runtime only. It never mutates `sourceRoot`.
- Governance metadata separates ownership from applicability. Use
  `ownership: shared | seed | local`; use `activation`, `governs`,
  `enforcement`, `decision_owner`, and `side_effects` for routing and safety.
  Shared ownership never means always-on applicability.
- New devrules content is ownership-routed before writing: portable identical
  contracts are `shared`, inherited customizable baselines are `seed`, and
  one-project-only content is `local`. Governance migration reports the
  inferred ownership and evidence; template audit rejects missing/invalid
  metadata and rejects local documents in the shared source.
- The active Agent, model, and reasoning controls are inherited from the user
  and host surface. devrules does not define a default/preferred model or
  product API fields such as reasoning mode or effort. Provider request
  parameters belong to project architecture only after that project selects a
  provider.
- GitHub Actions is universally denied, not an ambient or project execution
  lane. Runtime configuration always normalizes to
  `automation.githubActionsPolicy=deny`; existing workflow files are audit
  errors, and DevRules never creates, changes, or runs them. Legacy
  `project-owned`, `inherit`, `allow`, and `allowGitHubActions=true` values also
  normalize to `deny`; local verification remains authoritative.
- Shared-template `audit --strict` is a local content/schema gate. It reads the
  working tree and does not require a clean tree, commit, upstream, tag, or
  network. `template release-audit` is the separate explicit release gate; it
  fetches origin and verifies committed bytes, aligned release versions,
  upstream publication, and the exact annotated remote tag.
- The template root is an independent Git repository. `template.json` provides
  a monotonic identity/version/revision and declares the expected repository
  identity; apply additionally requires a clean commit, a real configured Git
  remote and a match with that declaration. Canonical publication requires
  current commit equality with the configured upstream; an installed immutable
  runtime may instead be detached at the exact annotated commit only when the
  remote tag object verifies exactly. A declaration or unpushed commit is not
  remote authority.
- Shared-template control-plane paths come from the one device-local locator
  documented in `runtime-location.md`. Product repositories keep using
  repository-relative `devrules/...` paths; tracked template configuration must
  not contain one device's absolute template or workspace path.
- Stable releases use the tuple `SemVer + monotonic revision + exact commit SHA`.
  `template.json`, the CLI `VERSION`, and the latest `CHANGELOG.md` release must
  agree; mismatches block template authority. An annotated `v<version>` tag binds
  the human release name to the verified commit.
- Authority compares the manifest declaration, repository-local origin, and
  effective fetch/push URLs as one identity. Ports and repository-path case are
  significant; split remotes and `insteadOf` redirects to another repository
  are rejected. Replace refs and legacy grafts are forbidden, and managed Git
  objects are read with replacement objects disabled.
- Use a private GitHub repository by default because the versioned registry contains device names, project names, and device-local absolute workspace paths. A public remote is acceptable only after excluding or sanitizing the registry and reviewing the complete staged tree.
- Tracked template payload bytes and release identity come from the exact Git
  commit tree. Untracked, non-ignored paths remain visible for review, but
  uncommitted managed payloads and unsafe index flags block authority apply.
  Ignored machine metadata cannot change the manifest hash or propagate into a
  project; the non-Git fallback also excludes AppleDouble, `.DS_Store`, and
  `Thumbs.db`. Configured managed directories must remain Git trees and managed
  root files must remain regular blobs. Initial repository setup reuses this
  same collector.
- `repo sync-template`, `batch sync-template`, and `workspace sync-template`
  use the same versioned, baseline-protected transaction. Schema 4 of
  `devrules/.template-sync.json` binds file and module source hashes to released
  commit/revision provenance and records shared/seed/local source ownership
  separately from template/project instance ownership. Downgrades, mutable
  revisions, forged state, and silent remote-authority changes are blocked.
  A changed seed uses the previous released blob as the merge base, the current
  project file as the customized side, and the new released blob as the
  inherited side. Clean merges apply transactionally; overlapping changes
  block only the affected module until semantic resolution is explicitly
  adopted. Local files never enter the sync plan.
- Every successful project initialization or template-convergence apply also
  checks `devrules/memory/project-truth.md`. A missing or legacy truth file is
  initialized or enriched through one shared idempotent bootstrap; private
  conversation history contributes only bounded, redacted, exact-project
  candidates, and the result is exposed in repository, batch, workspace, and
  automatic-convergence receipts.
- A project can set `templateSync.moduleSelection` to `explicit` in its
  project-owned `devrules/config.json` and list `templateSync.modules` to
  narrow automatic synchronization. `manifest` remains the backward-compatible
  default. Dependencies and configuration/scripts atomic peers are included
  automatically; out-of-scope modules are preserved, never deleted.
- A local conflict defers its module, dependents, and atomic peers while
  independent modules may apply and report a partial result. Global authority,
  unsafe-state, topology, or revalidation failures block every write. Before
  apply, source and target hashes are revalidated. Writes are atomic, failures roll back
  automatically, and recovery journals live under the target Git directory.
  Recovery rejects mismatched repositories, unsafe or duplicate paths,
  symlinked storage, non-regular backups, and backup-hash mismatches before
  restoring any entry. Journal schema 2 records before/after fingerprints for
  every target; content outside those transaction states—including later human
  edits—blocks the complete recovery. Managed target leaves that are symbolic
  links or other non-regular objects also conflict before sync writes.
- Apply/recovery locks are owner-token and inode bound. They are never stolen
  solely because of age, and an old holder cannot unlink a replacement lock.
  Stale locks require deliberate operator inspection/removal. Target and state
  fingerprints are rechecked during backup and immediately before mutation.
- `workspace sync-template --registered` runs the same baseline-protected sync
  across the current device's active registered workspaces bound to this shared
  template. The binding is explicit, so an external-volume workspace does not
  need its own `devrules` clone or filesystem symlink.
- Registry output records both `deviceId` and concrete workspace path (`workspaceId`, `workspacePath`, and `workspaces[]`) so one device can safely use more than one synced workspace.
- Git versions only device-owned records under `registry/device-records/` and workspace-owned records under `registry/workspace-records/`. Refresh writes exactly the current device/workspace shards; `registry inspect` merges active shards in memory. Shared generated aggregate JSON files are ignored because they would recreate a cross-device Git conflict surface.
- Stored paths in generated project config, manifest, and reports should be repository-relative and use forward slashes. Registry paths may be absolute because they identify device-local workspace locations.
- Locator-selected workspace parents should not receive generated Agent entry
  files; entry-file creation belongs to project repositories selected for
  initialization.

## Common Commands

These commands assume the stable launcher is installed. For first-time
bootstrap only, invoke the following command; after that, use `devrules` so
callers remain independent of the current template path and can repair a stale
locator:

```bash
node <absolute-candidate-template>/scripts/devrules.mjs location install-launcher --apply
```

```bash
devrules location show --json
devrules location source --json
devrules location audit --json
devrules location configure --source-root <source> --template-root <runtime> --workspace-root <workspace>
devrules location configure --source-root <source> --template-root <runtime> --workspace-root <workspace> --apply
devrules location install-launcher --apply
devrules source status --fetch --json
devrules source checkpoint --apply --json
devrules source reconcile --apply --json
devrules source publish-readiness --json
devrules workspace readiness
devrules template status --fetch
devrules template release-audit
devrules template auto-update status --json
devrules template auto-update history --limit 20 --json
devrules template auto-update agent-status --json
devrules template auto-update run --dry-run --json
devrules template auto-update run --apply --reconcile-ownership
devrules template auto-update ensure-agent --apply --reconcile-ownership
```

The status command labels its persisted result as
`statusSource: last-persisted-attempt` and adds a best-effort read-only
`runtimeReadback`. This prevents a historical deferred attempt from being
mistaken for the currently active runtime. Readback failure is reported
without an automatic retry or rollback.

devrules repo preflight --repo <repo> --fetch
devrules repo publish-readiness --repo <repo> --fetch --verify-host
# For an exact registered replica only: validate a short-lived PR-like task branch.
devrules repo publish-readiness --repo <repo> --fetch --verify-host --replica-branch replica/<task-slug>
devrules repo checkpoint-template-sync --repo <repo>
devrules repo checkpoint-template-sync --repo <repo> --apply
devrules repo handoff --repo <repo> --fetch
devrules repo sync-template --repo <repo>
devrules repo sync-template --repo <repo> --apply
devrules repo refresh-entries --repo <repo>
devrules repo refresh-entries --repo <repo> --apply
devrules repo recover-sync --repo <repo> --transaction <id>
devrules repo recover-sync --repo <repo> --transaction <id> --apply
devrules workspace git-status --root <workspace>
devrules workspace apply-ready
devrules workspace apply-ready --apply
devrules registry inspect --root <workspace> --json
devrules registry refresh --root <workspace>
devrules registry refresh --root <workspace> --apply
devrules session snapshot --repo . --json
devrules device baseline inspect --json
devrules device baseline refresh --json
devrules device baseline refresh --apply --json
devrules device baseline status --json
devrules device baseline audit --json
devrules preferences speech resolve --text <text> [--context routing] --json
devrules preferences speech confirm --heard <phrase> --canonical <phrase> [--context routing] --apply --json
devrules preferences speech retire --id <entry-id> --apply --json
devrules preferences speech audit --json
devrules codex subagents context status --json
devrules codex subagents context enable --apply --json
devrules codex subagents context disable --apply --json
devrules registry retire --type device|workspace --id <id>
devrules registry retire --type device|workspace --id <id> --apply
devrules projects service-account list --project <project> --json
devrules projects service-account set --project <project> --provider <provider> --account-ref <provider:alias> --login-email <address> --apply
devrules projects service-audit --strict --json
devrules services init --project <project>
devrules services init --project <project> --apply
devrules services validate --root <workspace> --strict
devrules services inspect --root <workspace> --project <project-id>
devrules services catalog --root <workspace>
devrules services catalog --root <workspace> --apply
devrules services credential status --profile <profile-id> --accounts <dir>
devrules services credential store --profile <profile-id> --accounts <dir>
devrules services credential store --profile <profile-id> --accounts <dir> --apply
devrules services credential exec --profile <profile-id> --accounts <dir> --apply -- <command>
devrules services credential materialize-env --profile <profile-id> --accounts <dir> --repo <repo> --output .env.local --apply
devrules services credential clear-env --profile <profile-id> --accounts <dir> --repo <repo> --output .env.local --apply
node devrules/scripts/google-cloud-vertex-pi-configure.mjs --project <project-id> --location <region> --dry-run --json
node devrules/scripts/google-cloud-vertex-pi-configure.mjs --project <project-id> --location <region> --apply --json
devrules apple launch init --repo <repo> --candidate <candidate-id> --apply
devrules apple launch scan --repo <repo> --candidate <candidate-id> --apply
devrules apple launch render --repo <repo> --candidate <candidate-id> --apply
devrules apple launch audit --repo <repo> --candidate <candidate-id> --stage preparation
devrules apple launch audit --repo <repo> --candidate <candidate-id> --stage materials
devrules apple app install --repo <repo> --destination simulator --udid <UDID> --app <built-app>.app --dry-run
devrules apple app install --repo <repo> --destination physical --udid <UDID> --app <built-app>.app --apply
devrules apple creative init --repo <repo> --campaign <campaign-id> --apply
devrules apple creative audit --repo <repo> --campaign <campaign-id> --stage capture
devrules apple creative audit --repo <repo> --campaign <campaign-id> --stage preflight
devrules apple creative audit --repo <repo> --campaign <campaign-id> --stage final
devrules apple creative render --repo <repo> --campaign <campaign-id> --stage capture --apply
devrules apple creative render --repo <repo> --campaign <campaign-id> --stage final --apply
devrules skills list --json
devrules skills recommend --query "<task>" --json
devrules skills location show --json
devrules skills audit --json
devrules skills audit --strict --json
devrules skills consistency --json
devrules skills observe --apply --json
devrules skills manifest status --json
devrules skills manifest seal --apply --json
devrules skills manifest seal --skill <id> --apply --json
devrules skills trust set --skill <id> --status trusted --reason "<review evidence>" --apply --json
devrules skills provenance set --skill <id> --kind git --locator <url> --ref <tag-or-commit> --apply --json
devrules skills migrate plan --skill <id> --surface codex --json
devrules skills migrate apply --skill <id> --surface codex --apply --json
devrules skills migrate recover --transaction <id> --apply --json
devrules skills authority materialize --apply --json
devrules skills authority import --all --apply --json
devrules skills authority import-recover --transaction <id> --apply --json
devrules skills authority relocate-backups --apply --json
devrules skills authority relocate-backups-recover --transaction <id> --apply --json
devrules skills conflicts quarantine --apply --json
devrules skills conflicts recover --transaction <id> --apply --json
devrules skills core status --json
devrules skills core sync --dry-run --json
devrules skills core sync --skill <id> --dry-run --json
devrules skills core sync --skill <id> --apply --json
devrules skills core sync --apply --json
devrules skills core resolve --skill <id> --include-body --json
devrules skills core agent-status --json
devrules skills core ensure-agent --weekday 7 --schedule 04:30 --apply --json
devrules skills core uninstall-agent --apply --json
devrules skills bundle status --fetch --json
devrules skills bundle sync --fetch --dry-run --json
devrules skills bundle sync --fetch --apply --json
devrules skills bundle sync --fetch --replace-local-drift --dry-run --json
devrules skills bundle sync --fetch --replace-local-drift --apply --json
devrules skills bundle adopt --skill <id> --surface <surface> --dry-run --json
devrules skills bundle adopt --skill <id> --surface <surface> --apply --json
devrules skills bundle register --skill <id> --domain <domain> --fetch --apply --json
devrules skills profile init --apply --json
devrules skills profile define --name <name> --skills <id,id> --apply --json
devrules skills profile activate --profiles core,frontend --apply --json
devrules skills profile status --json
devrules skills profile deactivate --apply --json
devrules skills profile relocate-backups --apply --json
devrules skills profile relocate-backups-recover --transaction <id> --apply --json
devrules skills route --repo <repo> --query "<task>" --json
devrules skills resolve --skill <id> --json

The device-level `template-auto-update` workflow also runs the maintained
bundle sync after a release activation and on current-version retry runs. It
fetches `biggameking/jax-skills`, applies only clean fast-forward authority
updates, refreshes global projections and eligible project-local Skill roots,
and records the current device observation. A dirty, ahead, diverged, or
unverified authority clone, or a locally edited projection, is reported as a
deferred/blocked Skill convergence and is never overwritten automatically.

Skill inventory also scans project-local `.agents/skills`, `.claude/skills`,
`.codex/skills`, and `.cursor/skills` when `--project-root <dir>` or
`DEVRULES_PROJECT_ROOT` is provided. These definitions remain `non-global` and
are labeled as project surfaces; they never become local authority by being
discovered.
devrules batch sync-template --root <workspace>
devrules batch sync-template --root <workspace> --apply
devrules batch sync-template --root <workspace> --adopt-current-baseline --apply
devrules batch sync-template --root <workspace> --reconcile-ownership --apply
devrules workspace sync-template --registered
devrules workspace sync-template --registered --apply
devrules audit --repo <repo>
devrules audit --repo <repo> --strict
devrules truth show --repo <repo> --json
devrules truth audit --repo <repo> --json
devrules truth bootstrap --repo <repo> --dry-run --json
devrules truth bootstrap --repo <repo> --apply --json
devrules truth bootstrap --repo <repo> --refresh --apply --json
devrules debug init --repo <repo> --apply --json
devrules debug search --repo <repo> --text "<symptom-or-signature>" --platform <platform> --stack <stack> --tags <tags> --json
devrules debug workspace-search --root <workspace> --recursive --text "<symptom-or-signature>" --json
devrules debug capture --repo <repo> --input <case-json> --apply --json
devrules debug show --repo <repo> --case <case-id> --json
devrules debug update --repo <repo> --case <case-id> --input <patch-json> --apply --json
devrules debug resolve --repo <repo> --case <case-id> --input <resolution-json> --apply --json
devrules debug audit --repo <repo> --json
devrules debug reindex --repo <repo> --apply --json
devrules debug distill --repo <repo> --json
devrules debug migrate-lessons --repo <repo> --apply --json
devrules debug propose-evolution --repo <repo> --apply --json
devrules automation audit --repo <repo> --json
devrules automation audit --root <workspace> --recursive --json
devrules lifecycle handoff dispatch --input <snapshot-json> --apply --json
devrules lifecycle handoff confirm --input <host-result-json> --apply --json
devrules lifecycle handoff defer --input <host-result-json> --apply --json
devrules lifecycle handoff enter --input <observed-entry-json> --apply --json
devrules lifecycle handoff status --json
node devrules/scripts/delegated-task-intent-selftest.mjs
node devrules/scripts/product-development-lifecycle-selftest.mjs
devrules dashboard snapshot --json
devrules dashboard snapshot --config-dir <dir> --repo <devrules-root> --json
node devrules/scripts/code-health.mjs audit --repo <repo>
node devrules/scripts/code-health.mjs audit --repo <repo> --all --strict
node devrules/scripts/global-devrules.mjs install
node devrules/scripts/global-devrules.mjs install --apply
node devrules/scripts/global-devrules.mjs audit
node devrules/scripts/global-devrules.mjs audit --surface pi --json
node devrules/scripts/codex-browser-network.mjs status --json
node devrules/scripts/codex-browser-network.mjs ensure --apply --json
node devrules/scripts/codex-browser-network-selftest.mjs
node devrules/scripts/code-health-selftest.mjs
node devrules/scripts/model-game-selftest.mjs
node devrules/scripts/skills-terminal-selftest.mjs
node devrules/scripts/skills-profile-selftest.mjs
node devrules/scripts/routing-catalog-selftest.mjs
node devrules/scripts/routing-architecture-selftest.mjs
node devrules/scripts/routing-generated-variants-selftest.mjs
node devrules/scripts/routing-surface-parity-selftest.mjs
node devrules/scripts/cli-command-registry-selftest.mjs
node devrules/scripts/pi-plugin-command-selftest.mjs
node devrules/scripts/pi-plugin-contract-parity-selftest.mjs
node devrules/scripts/host-capability-contract-selftest.mjs
node devrules/scripts/external-capability-adoption-selftest.mjs
node devrules/scripts/external-capability-provider-selftest.mjs
node devrules/scripts/capability-module-engine-selftest.mjs
node devrules/scripts/capability-module-archetypes-selftest.mjs
node devrules/scripts/capability-module-pi-parity-selftest.mjs
node devrules/scripts/capability-module-adoption-lifecycle-selftest.mjs
node devrules/scripts/module-command-selftest.mjs
node devrules/scripts/global-pi-installer-selftest.mjs
node devrules/scripts/pi-global-routing-extension-selftest.mjs
node devrules/scripts/pi-gate-registry-floor-selftest.mjs
node devrules/scripts/workflow-liveness-selftest.mjs
node devrules/scripts/workflow-liveness-module-selftest.mjs
node devrules/scripts/cursor-workflow-liveness-hook-selftest.mjs
node devrules/scripts/pi-workflow-liveness-selftest.mjs
node devrules/scripts/pi-routing-fast-match-selftest.mjs
node devrules/scripts/pi-gate-guard-selftest.mjs
node devrules/scripts/gate-compile.mjs --check
node devrules/scripts/goal-kernel-selftest.mjs
node devrules/scripts/goal-kernel-generative-selftest.mjs
node devrules/scripts/goal-progress-circuit-breaker-selftest.mjs
node devrules/scripts/codex-goal-product-stall-selftest.mjs
node devrules/scripts/codex-conductor-selftest.mjs
node devrules/scripts/pi-global-goal-extension-selftest.mjs
node devrules/scripts/pi-goal-workspace-evidence-selftest.mjs
node devrules/scripts/pi-goal-session-restore-selftest.mjs
node devrules/scripts/pi-goal-runner-selftest.mjs
node devrules/scripts/pi-goal-runtime-smoke.mjs
node devrules/scripts/resident-operator-selftest.mjs
node devrules/scripts/resident-operator-settled-selftest.mjs # automatic final event, one existing review, no self-loop
node devrules/scripts/resident-operator-progress-selftest.mjs # no default quotas; real completion/progress, pending suppression, native continuation
node devrules/scripts/resident-operator-agent-selftest.mjs
node devrules/scripts/resident-operator-runtime-smoke.mjs
node devrules/scripts/resident-operator-surprises-selftest.mjs
node devrules/scripts/resident-operator-research-selftest.mjs
node devrules/scripts/side-inquiry-kernel-selftest.mjs
node devrules/scripts/pi-side-inquiry-extension-selftest.mjs
node devrules/scripts/pi-side-inquiry-runtime-smoke.mjs
node devrules/scripts/review-exchange-kernel-selftest.mjs
node devrules/scripts/review-exchange-cli-selftest.mjs
node devrules/scripts/pi-review-exchange-extension-selftest.mjs
node devrules/scripts/pi-review-exchange-runtime-smoke.mjs
node devrules/scripts/web-acquisition-selftest.mjs
node devrules/scripts/pi-web-capability-extension-selftest.mjs
node devrules/scripts/pi-web-capability-runtime-smoke.mjs
node devrules/scripts/computer-use-selftest.mjs
node devrules/scripts/computer-use-browser-runtime-smoke.mjs
node devrules/scripts/prompt-governance-selftest.mjs
node devrules/scripts/governance-v3-migrate.mjs --root devrules --json
node devrules/scripts/governance-v3-selftest.mjs
node devrules/scripts/agent-access-mode-authorization-selftest.mjs
node devrules/scripts/blocker-resolution-governance-selftest.mjs
node devrules/scripts/github-actions-policy-selftest.mjs
node devrules/scripts/git-topology-policy-selftest.mjs
node devrules/scripts/developer-services-registry-selftest.mjs
node devrules/scripts/developer-services-apple-selftest.mjs
node devrules/scripts/macos-keychain-search-list-selftest.mjs
node devrules/scripts/developer-service-credentials-selftest.mjs
node devrules/scripts/project-publication-governance-selftest.mjs
node devrules/scripts/progress-convergence-selftest.mjs
node devrules/scripts/lifecycle-phase-handoff-selftest.mjs
node devrules/scripts/lifecycle-overview-selftest.mjs
node devrules/scripts/lifecycle-observation-selftest.mjs
node devrules/scripts/execution-lane-registry-selftest.mjs
node devrules/scripts/execution-lane-dispatcher-selftest.mjs
node devrules/scripts/execution-lane-trust-selftest.mjs
node devrules/scripts/execution-lane-upgrade-selftest.mjs
node devrules/scripts/execution-lane-watchdog-agent-selftest.mjs
node devrules/scripts/project-priority-registry-selftest.mjs
node devrules/scripts/execution-resource-capacity-selftest.mjs
node devrules/scripts/execution-resource-profile-selftest.mjs
node devrules/scripts/idle-resource-maintenance-selftest.mjs
node devrules/scripts/host-companion-process-audit-selftest.mjs
node devrules/scripts/process-slot-capacity-selftest.mjs
node devrules/scripts/managed-process-registry-selftest.mjs
node devrules/scripts/task-artifact-retention-selftest.mjs
node devrules/scripts/task-artifact-registry-selftest.mjs
node devrules/scripts/task-artifact-runner-selftest.mjs
node devrules/scripts/task-artifact-coverage-selftest.mjs
node devrules/scripts/project-build-cache-selftest.mjs
node devrules/scripts/swiftpm-verification-plan-selftest.mjs
node devrules/scripts/device-maintenance-bootstrap-selftest.mjs
node devrules/scripts/task-delta-selftest.mjs
node devrules/scripts/work-receipt-selftest.mjs
node devrules/scripts/verification-plan-selftest.mjs
node devrules/scripts/retrospective-absorption-selftest.mjs
node devrules/scripts/retrospective-selftest.mjs
node devrules/scripts/retrospective-review-queue-selftest.mjs
node devrules/scripts/retrospective-execution-chain-selftest.mjs
node devrules/scripts/retrospective-incremental-lifecycle-selftest.mjs
node devrules/scripts/retrospective-project-context-selftest.mjs
node devrules/scripts/retrospective-experience-selftest.mjs
node devrules/scripts/evolution-collect-selftest.mjs
node devrules/scripts/xcode-verification-plan-selftest.mjs
node devrules/scripts/ios-app-install-selftest.mjs
node devrules/scripts/testflight-packaging-selftest.mjs
node devrules/scripts/ios-simulator-profile.mjs --profile devrules/memory/ios-simulator-device-profile.json
node devrules/scripts/ios-simulator-profile-selftest.mjs
node devrules/scripts/android-emulator-profile.mjs --profile devrules/memory/android-emulator-device-profile.json
node devrules/scripts/android-emulator-profile.mjs ensure --repo . --dry-run --json
node devrules/scripts/android-emulator-profile.mjs lease-reconcile --json
node devrules/scripts/android-emulator-profile-selftest.mjs
node devrules/scripts/android-heavy-run.mjs --help
node devrules/scripts/android-heavy-run-selftest.mjs
node devrules/scripts/windows-resource-pressure-selftest.mjs
node devrules/scripts/logo-app-icon-provenance.mjs --file <provenance.json> --json
node devrules/scripts/logo-app-icon-generation-selftest.mjs
node devrules/scripts/design-selftest.mjs
node devrules/scripts/design-hooks-selftest.mjs
node devrules/scripts/landing-page-selftest.mjs
node devrules/scripts/short-story-docx-template-selftest.mjs
node devrules/scripts/production-readiness-selftest.mjs
node devrules/scripts/repeatable-task-automation-selftest.mjs
node devrules/scripts/experience-intake-selftest.mjs
node devrules/scripts/experience-intake-runtime-evidence-selftest.mjs
node devrules/scripts/experience-intake-data-contract-selftest.mjs
node devrules/scripts/browser-execution-observation-selftest.mjs
node devrules/scripts/product-development-lifecycle-selftest.mjs
node devrules/scripts/web-product-readiness-selftest.mjs
node devrules/scripts/web-operations-control-plane-selftest.mjs
node devrules/scripts/browser-extension-development-selftest.mjs
node devrules/scripts/android-cross-platform-app-development-selftest.mjs
node devrules/scripts/wechat-mini-program-development-selftest.mjs
node devrules/scripts/mobile-platform-verification-selftest.mjs
node devrules/scripts/project-truth-bootstrap-selftest.mjs
node devrules/scripts/project-truth-apply-paths-selftest.mjs
node devrules/scripts/automation-audit-selftest.mjs
node devrules/scripts/run-selftests.mjs --list
node devrules/scripts/run-selftests.mjs --match automation-audit
node devrules/scripts/run-selftests.mjs --json
devrules workspace terminal-audit
devrules terminal-audit --repo <repo>
devrules memory compact --repo <repo> --apply
devrules evolution collect --root <workspace> --apply
devrules retrospective sources --source codex --json
devrules retrospective status --source codex --json
devrules retrospective project-context --repo <repo> --limit 40 --json
devrules retrospective run --dry-run --json
devrules retrospective backfill --dry-run --json
devrules retrospective report --latest
devrules retrospective review-packet --latest --json
devrules retrospective conversation-review --plan --json
devrules retrospective conversation-review --input <review.json> --dry-run --json
devrules retrospective import-review --file <review.json> --dry-run --json
devrules retrospective decide (--candidate <id>|--group <category>:<owner>) --decision reviewed|rejected|proven|revised --reason <reason> [--actor user|agent] --dry-run --json
devrules retrospective promote --candidate <id> --repo <repo> --dry-run --json
devrules retrospective agent-status --json
devrules retrospective scheduled-tick --daily-schedule 03:30 --weekly-schedule 09:00 --weekday 1 --dry-run --json
devrules retrospective ensure-agent --daily-schedule 03:30 --weekly-weekday 1 --weekly-schedule 09:00 --dry-run --json
devrules retrospective uninstall-agent --dry-run --json
devrules change-timeline status --repo <devrules-root> --json
devrules change-timeline audit --repo <devrules-root> --json
devrules change-timeline evaluate --retrospective-state <private-state.json> --dry-run --json
devrules chatgpt-cloud status --json
devrules chatgpt-cloud plan --account-ref <alias> --repository <repo> --locators <private-locators.json> --json
devrules chatgpt-cloud import --account-ref <alias> --repository <repo> --locators <private-locators.json> --ledger <shared-ledger.json> --apply --json
devrules cloud-local-project resolve --input <cloud-local-project-handoff.json> --json
devrules cloud-local-project plan --input <cloud-local-project-handoff.json> --json
devrules cloud-local-project apply --input <cloud-local-project-handoff.json> --apply --json
devrules watcher doctor --json
devrules watcher status --mission <id> --json
devrules watcher tick --mission <id> --owner <adapter-id> --apply --json
devrules antigravity status --json
devrules antigravity ensure --purpose frontend --purpose novel --dry-run --json
devrules antigravity ensure --purpose frontend --purpose novel --apply --json
node devrules/scripts/antigravity-instance-command-selftest.mjs
node devrules/scripts/production-readiness.mjs --plan <plan.json> --stage design
node devrules/scripts/production-readiness.mjs --plan <plan.json> --stage preflight
node devrules/scripts/production-readiness.mjs --plan <plan.json> --stage post-release
```

UI component and motion sourcing is project-first and read-only until a
separate adoption step:

```bash
node devrules/scripts/ui-component-sourcing.mjs plan --repo . --brief <brief.json> --json
node devrules/scripts/ui-component-sourcing.mjs inspect --repo . --bundle <bounded-snapshots.json> --json
node devrules/scripts/ui-component-sourcing-selftest.mjs
```

`ui-component-sourcing-hardening-selftest.mjs` also checks first-use review,
registry containment, rights/dependency boundaries and a standalone CLI in a
path containing spaces. Its fixture results are not live source adoption proof.

`plan` exits early for project reuse, exact reproduction, native platforms, and
incompatible stacks. `inspect` accepts only caller-acquired, hash-bound registry
snapshots and never fetches, installs, executes, authenticates, or writes project
files. Both outputs remain candidate/review evidence; the existing adoption and
project UI workflows own all later writes and acceptance.

`antigravity status` is the unified, read-only view of device-local frontend
and novel-creation instances. `ensure` requires an explicit purpose, remains a
dry-run without `--apply`, and derives only non-secret metadata from an existing
authorized route pool. It does not discover or enroll accounts, log in, invoke a
model, enable a persistent frontend executor, or copy device state. Frontend
uses its independent Opus compatibility slot and an explicit route per launch;
novel creation uses the independent Gemini selection and serialized creative
pool. Missing macOS-specific provisioning or GUI launch support is reported as
a per-device capability blocker while metadata status remains portable.

`repo checkpoint-template-sync` closes the gap between automatic
released-template convergence and product publication. It first runs the same
baseline-protected template-sync plan and requires it to be fully current. With
`--apply`, it stages and commits only template-owned DevRules paths and current
managed entry blocks, leaving product code, project-owned DevRules files, and
unrelated untracked paths untouched and unstaged. A conflict, pending sync
action, detached/non-default branch, missing upstream, rename/copy, or any
pre-existing staged change fails closed. The updater itself still never commits
or pushes a product repository.

Skills default to one device-local authority root at `~/.claude/skills`. Set
`DEVRULES_SKILLS_ROOT` only when a device intentionally uses another authority
location. `skills location show` reports the effective authority without
changing it. `skills audit` follows skill-directory symlinks, records discovery
and real paths, computes deterministic tree digests, and distinguishes aliases,
identical copies, divergent definitions, and broken links across Claude, Agents,
Codex, Cursor, Gemini CLI, Antigravity, and Grok discovery roots. Nutstore-style
`NSConflict` and localized `-冲突-<device>_<platform>` copies are explicit
failing audit issues rather than unexplained digest drift. `skills conflicts
quarantine --apply` moves those artifacts into
an authority-local `.devrules/backups/<transaction>` tree with an external
journal; `skills conflicts recover` restores the exact paths. Ordinary audit is
observational; `--strict` returns a failing exit status for divergent
definitions, broken links, or sync-conflict artifacts. `skills observe --apply` writes only the current
device's `.devrules/observations/<device-id>.json` shard under the authority
root. After the sync provider distributes those independent shards, `skills
consistency` compares every device observation with the current deterministic
catalog digest; it reports missing current-device confirmation and stale
observations separately from actual divergence.

`skills manifest seal --apply` records the authority catalog with a monotonic
revision and refreshes the current device's catalog observation in the same
reviewed operation. New or changed content always starts in `review`; an
explicit trust decision cannot silently carry across a content-digest change.
`skills manifest seal --skill <id> --apply` seals only that Skill closure while
preserving every unselected digest, trust decision, and provenance record. It
refuses unselected catalog/source topology drift and does not refresh a whole-
catalog observation while any unselected content remains divergent.
Provenance and trust updates are separate revisioned operations. Managed-link
migration is deliberately scoped to one skill and one non-authority surface.
It backs up an existing target before installing the link, journals every state
transition outside the synced authority, and supports dry-run recovery. Recovery
refuses to remove a target that is no longer the exact managed link recorded by
the transaction.

Before enabling profiles, `skills authority materialize` converts outward
symlinks under the authority into local directories without deleting their
former targets. `skills authority import --all` then copies unambiguous skills
that exist only on another Agent surface into the authority; divergent imports
stay blocked until a source surface is named. Both operations use journals, and
imports have digest-gated recovery. Authority operation backups live outside
the discovery tree under `~/.config/devrules/skills-authority-backups`.
`authority relocate-backups` moves historical `.devrules/backups` and
`.claude/backups` trees there and atomically rewrites existing skill transaction
journals; its recovery command completes an interrupted move.

Profiles live in the synced authority metadata, while the active profile and
original-surface backups are device-local. Activation requires a current sealed
manifest and a fully materialized authority. Claude Code uses its native
`skillOverrides` values (`user-invocable-only` for inactive skills, preserving
manual slash invocation without model auto-selection). Grok receives a managed
`[skills].disabled` block. Agents, Codex, Cursor, Gemini CLI, Antigravity, and
Grok roots receive profile-selected links, while pre-existing matching entries
are backed up outside Agent discovery trees under
`~/.config/devrules/skills-profile-backups` and restored by `profile
deactivate`. This prevents tools that recursively scan skill roots from loading
inactive backup copies. Existing root-local `.devrules-backups` trees must be
moved with the journaled `profile relocate-backups` command before the next
activation; its recovery command completes an interrupted relocation. Unknown
surface entries and vendor-owned `.system` skills are preserved rather than
adopted implicitly.

`skills profile audit --json` verifies the selected profile, authority seal,
managed state, source targets, links, and external-root mirrors rather than
trusting the saved activation receipt. `profile status` embeds the same
projection summary. `profile reconcile` is dry-run by default and reuses the
transactional activation path when repair is needed. Project skill routing
continues to use the selected profile while projection drift is reported, so a
missing link cannot silently widen discovery to the full authority catalog.

Projects opt into governed skill routing with `skills.profiles`,
`skills.required`, and `skills.optional` in `devrules/config.json`. Repository
audit resolves only declared profiles and required skills; blocked or missing
requirements are errors, while review-state requirements are recommendations.
`skills route` intersects the query with explicit profiles, project
declarations, or the current device profile (in that order), and excludes
blocked skills. `skills resolve` returns the one authority `instructionPath`;
the body is omitted unless `--include-body` is explicit, preserving progressive
disclosure.

`skills dispatch index` is the Pi hot/cold routing contract. It verifies the
active hot set and every available profiled cold Skill against individual
sealed closure digests, returns compact metadata plus optional `route-hints.json`
sidecar data, and isolates drifted cold leaves while active drift still fails
closed. Route sidecars use schema version 1 with optional `positive`, `fallback`,
and `negative` pattern arrays; legacy SKILL.md route frontmatter remains a
rolling-upgrade reader only. `skills route migrate` is dry-run by default and
moves built-in or legacy hints into standard-compatible sidecars before a
manifest reseal. `skills dispatch resolve --skill <id>` verifies one full Skill
closure for the lazy all-catalog fallback without requiring an unrelated
catalog entry to load. `skills dispatch route` applies the same deterministic
in-memory selector for diagnostics and tests.
High-confidence intent selects one leaf directly. Low-confidence intent emits
at most two compact candidates for the main model to judge semantically; those
candidates are not instructions and must not both be loaded. Unrelated requests
remain silent.

`ios-simulator-profile.mjs` validates the
project-owned one-persistent-device-per-family/one-formal-App contract: one
iPhone and an optional iPad, one canonical product Bundle ID on the selected
family device, known legacy aliases for replacement, a complete runner/extension
allowlist, app-container-only single-worker automation, and explicit disposable
device reasons for clean/destructive state, identity-sensitive cases, and
parallel UI workers. Seed the project file from
`templates/quality/ios-simulator-device-profile.template.json`; replace every
example identity before using the profile as mutation authority. Its `ensure
--repo <repo> --apply --json` mode performs bounded lazy provisioning: it
infers one unambiguous scheme and bundle identity from project files, selects
the newest installed iOS runtime and standard iPhone type, reuses or creates one
exact shutdown project device, writes the valid profile, and verifies the UDID
through `simctl` readback. A duplicate destination or ambiguous identity fails
without mutation; a failed newly-created-device transaction deletes only that
same task-created empty device.

`devrules apple app install` is the managed development-install lane for both
Simulator and physical devices. It reads the exact `.app` Bundle ID, and for a
physical candidate also reads `CFBundleVersion`; it inventories the exact UDID
before mutation, installs the canonical Bundle ID in place, then removes only
profile-registered legacy aliases. A physical install does not pass unless the
post-install inventory exposes exactly one canonical formal App whose reported
`bundleVersion` matches the candidate's `CFBundleVersion`. `--dry-run` is the
preflight and `--apply` is the mutating step; it never uninstalls the canonical
App first and never blocks or deletes an unrelated physical-device App. An
isolated project Simulator still fails closed on foreign user-installed bundles.
A locked physical device, an unreadable `devicectl` inventory, or a build-identity
mismatch is a visible blocked result. Physical apply now launches the canonical
App immediately by default and checks the device lock state before install,
after install, and after launch; `--launch-after-install` remains available to
make that intent explicit. Use `--launch-arguments <JSON-array>` when the
handoff needs explicit test-only arguments. This closes the install-to-test idle
gap without changing the device Auto-Lock policy. Use
`node devrules/scripts/ios-physical-device-profile.mjs --repo <repo> --json`
to inspect the resolved preferred device without installing anything. Use
`node devrules/scripts/ios-app-install-selftest.mjs` for the hermetic Simulator
and physical-device command-sequence regression tests.

`android-emulator-profile.mjs` validates and lazily provisions the project-owned
one-persistent-AVD contract. Its profile binds one canonical project identity to
one AVD name, installed system image, device definition, app/test package
allowlist, manual/automation identities, and bounded disposable reasons. Every
runtime mutation uses a freshly proven exact serial-to-AVD mapping and a
device-local lease; unscoped adb, first-device selection, broad package cleanup,
AVD wiping, SDK installation, and a second persistent project AVD fail closed.
Seed the profile from
`templates/quality/android-emulator-device-profile.template.json` and use
`workflows/android-emulator-handoff.md` for the full claim and handoff sequence.
It honors `ANDROID_AVD_HOME` / `ANDROID_USER_HOME`, supports bounded adoption of
one reviewed existing AVD through `ensure --avd-name`, and reconciles stale
leases from fresh host-boot, ADB, and process evidence without age-based
takeover.

`android-heavy-run.mjs` is the executable Android boot/build/install/UI-test
gate. It claims the shared `ios-heavy` compatibility lane, starts the child only
after an applied `startAllowed: true`, heartbeats long work, and releases from
one finalizer. Queue admission exits 75 without spawning. Install and UI-test
also require a valid profile plus exact current serial and use the Android AVD
lease lifecycle; child arguments are never copied into runner output.

`logo-app-icon-provenance.mjs` validates the final creative-source boundary for
original logos and app icons. One accepted family must trace to one
image-model-generated master, while deterministic derivatives may use only the
recorded crop/resize/color/profile/padding/background-removal/faithful-trace/
platform-layer/mask-preview/export operations. It also enforces the distinct
product/software and game QA branches from
`workflows/logo-app-icon-generation.md`; the tool does not generate, redraw, or
compose artwork.

`audit --strict` preserves normal audit output but exits non-zero when an
error-severity finding exists. For the shared template it validates the current
working-tree content and schema only, so normal development may be dirty,
untagged, offline, or not yet published. It intentionally reports release state
as unchecked. Run `template release-audit` explicitly after the release commit
and annotated tag have been pushed; that command is the clean/version/upstream/
remote-tag publication gate. Ordinary legacy project audits remain advisory
unless strict mode is requested.

Repository audit compares template-managed project content and sync-state
provenance with the current released runtime before checking adoption. It reports
`current`, `update-available`, `conflict`, or `blocked`; the comparison is
read-only, preserves project-owned files, and uses the same planner as
`repo sync-template` so audit and apply cannot drift into different meanings.

Godot repositories are identified by a root `project.godot`. Source discovery recognizes `.gd` and `.gdshader` files and conditionally considers conventional `scenes/`, `scripts/`, `autoload/`, `addons/`, and `resources/` roots. Scene and resource files (`.tscn`, `.tres`, and `.res`) count as anchor-relevant context. The generated `.godot/` cache remains excluded. Audits validate unique hook IDs and safely parseable local hook references; Godot repositories that have not yet adopted the game-development seed receive a recommendation without affecting non-game repositories.

For separately cloned devices, optionally set a stable ID before refresh. Each physical device must use a different ID because the ID determines ownership of its Git-authoritative shard:

```bash
$env:DEVRULES_DEVICE_ID = "jax"
devrules registry refresh --root <workspace> --apply
```

Run registry commands once per concrete workspace path that should be tracked on a device. For example, `/Volumes/.../GithubDev` and `/Users/.../GithubDev` are distinct workspaces even when they use clones of the same shared `devrules` repository.

For template changes, prefer:

```bash
devrules location source
devrules audit --repo <source-root> --strict
devrules template release-audit
devrules template auto-update run --apply --reconcile-ownership
```

Resolve the source first; the strict audit is safe during local editing. Run the
release audit only after the version/revision/changelog, release commit,
annotated tag, upstream, and remote tag are aligned. Each shared-template task
commits and pushes only its owned delta; explicit exclusions resolve to a
completed checkpoint while parallel work continues. The last task that leaves
no excluded/unowned delta publishes one release containing every accumulated
commit. The final command immediately installs/converges the publishing device;
other opted-in devices poll the cloud release periodically.

Run `registry refresh --root <workspace> --apply` once for each workspace parent
that should participate. After that, `workspace sync-template --registered`
finds this device's active workspaces through their explicit template binding;
it does not require `<workspace>/devrules` to exist. The dry-run reports source
authority, revision, transaction plan, copies, deletions, writes, and conflicts
before mutation. Do not apply from session hooks.

For one explicitly selected, already adopted repository, use `repo sync-template --repo <repo>`. It invokes the transactional template-sync planner/apply path, then refreshes configured root entry bindings and the Cursor routing card when the orchestration module is safe. It does not scan sibling repositories, detect source roots, or generate README anchors. Use `repo refresh-entries --repo <repo>` to repair entry bindings and the routing card without syncing template files.

Use `--adopt-current-baseline` only when every current file must be preserved as
project-owned. Use `--reconcile-ownership` for an explicit migration from an
untrusted legacy `.template-sync.json` when classified `shared` content should
follow the current verified release while `seed`, `local`, AppleDouble, and
retired extra bytes remain project-owned. Both rebuild schema 4 provenance;
ordinary sync fails closed instead of guessing.

For autonomous released-template convergence, first review
`workflows/template-auto-update.md` and run the dry-run. The independent device
scheduler is never installed by SessionStart. Once explicitly installed, it
verifies newer exact annotated releases, switches the device runtime, and
initializes or syncs only repositories that pass two fetch-backed clean/equal
Git gates with concrete matching local/upstream SHAs. Discovery is limited to
direct-child independent worktrees and reports every backup, migration,
control, nested, duplicate, template, or escaping-symlink exclusion. Dry-run
reports discovered projects as `unchecked`; apply accounts each as applied,
current, or deferred. An exact updater-owned dirty receipt may resume an
interrupted/partial run, while any unreceipted change fails closed. Every
deferred repository is retried on later runs, including when the runtime release
is already current. It never commits or pushes product changes, and it never
opts into the separate idle-resource scheduler. A verified abandoned updater
lock may be recovered only after dead-PID plus token/inode validation; all
ambiguous lock ownership remains locked. Existing updater and maintenance
scheduler files refresh from the activated release without granting new opt-in.

## Dashboard Snapshot

`devrules dashboard snapshot` is the read-only contract layer for the macOS
menu bar dashboard (see `references/macos-menubar-dashboard-plan.md`). It
aggregates every device-local runtime registry under the config directory into
one versioned JSON snapshot plus derived alerts:

```bash
devrules dashboard snapshot --json
devrules dashboard snapshot --config-dir <dir> --repo <devrules-root> --pretty
```

- `--config-dir` overrides the config directory (default `~/.config/devrules`);
  selftests and the menu bar app use it to point at fixtures or alternate roots.
- `--repo` overrides the devrules root used for `config.json` thresholds and
  `template.json` metadata (default: the root that owns this CLI).
- `--json` / `--pretty` emit the pretty-printed JSON contract; without either,
  a compact human summary is printed.

The snapshot is strictly read-only: it never writes, locks, triggers resource
admission sampling, or performs host actions. Every source section fails
closed independently (`available:false` + `error`), so one broken registry
degrades only its own section. Alert thresholds come from the template
`config.json` `idleResourceMaintenance` section at snapshot time; the
`thresholds.source` field reports `config` or `defaults` when that file is
unreadable. Sanitization is enforced by selftest: full `attemptKey` values,
Agent Bridge `payload`/`continuations`/`handleHash`, and other secrets never
appear in the output (see plan §4.4).

Derived alert kinds (plan §4.3): `awaiting-review`, `needs-decision`,
`ready-reservation-expiring`, `wake-failed`, `heartbeat-stale`, `yield-requested`,
`watchdog-silent`, `bridge-delivery-idle`, `disk-reserve-pressure`, `queue-aging`.
The watchdog freshness check uses the `execution-lane-watchdog.jsonl` file
mtime (entries carry no timestamps); a missing watchdog log is reported as
absent rather than stale and never raises `watchdog-silent`. Active lane
heartbeat staleness is derived as `3 × executionLaneWatchdogIntervalMinutes`
because the watchdog heartbeats lane entries on every cycle.
`disk-reserve-pressure` fires only while task-artifact reservations are
present and free space falls below the warn threshold.

```bash
node devrules/scripts/dashboard-snapshot-selftest.mjs
```

## Synchronization Self-Test

```bash
node devrules/scripts/devrules-sync-selftest.mjs
node devrules/scripts/project-profile-preservation-selftest.mjs
node devrules/scripts/registry-runtime-selftest.mjs
node devrules/scripts/template-authority-selftest.mjs
node devrules/scripts/template-sync-ownership-selftest.mjs
node devrules/scripts/template-sync-selective-selftest.mjs
node devrules/scripts/template-auto-update-selftest.mjs
node devrules/scripts/template-auto-update-threshold-selftest.mjs
node devrules/scripts/template-auto-update-settlement-selftest.mjs
node devrules/scripts/template-auto-update-agent-selftest.mjs
node devrules/scripts/template-auto-update-lock-selftest.mjs
node devrules/scripts/system-proxy-selftest.mjs
node devrules/scripts/runtime-location-selftest.mjs
node devrules/scripts/global-devrules-selftest.mjs
node devrules/scripts/global-managed-skills-selftest.mjs
node devrules/scripts/cursor-routing-selftest.mjs
node devrules/scripts/cursor-entry-selftest.mjs
node devrules/scripts/git-coordination-inventory-selftest.mjs
node devrules/scripts/device-commit-intake-selftest.mjs
node devrules/scripts/authority-convergence-selftest.mjs
node devrules/scripts/evidence-harvest-selftest.mjs
```

The synchronization self-test covers ignored filesystem metadata, initial-init
filtering, repository-scoped dry-run/apply/no-op behavior, project identity and
local-hook preservation, conflict zero-write guarantees, monotonic source
identity, deletion safety, rollback, and Git handoff states. The registry
runtime self-test covers multi-device sharding, explicit template bindings,
same-device multi-workspace retention, offline-root reporting, aggregate views,
malformed-record zero-write blocking, idempotence, and retirement. Both use
temporary Git repositories and local bare remotes only.

`device-commit-intake-selftest.mjs` additionally covers deferred-episode age
classification (tier boundaries, unusable or clock-skewed episode starts,
threshold precedence, episode continuity across a sub-reason change, and episode
reset after convergence). `authority-convergence-selftest.mjs` covers the
read-only convergence verdict: topology classification from a synthetic
inventory, committed line-ending debt before and after a renormalization, the
contradictory `-text` declaration, and deferred escalation read from a ledger.

## Authority Convergence Observation

```bash
node devrules/scripts/authority-convergence.mjs --repo <repo>
node devrules/scripts/authority-convergence.mjs --repo <repo> --json --fail-on violation
```

Read-only. Reports one verdict for the mutable authority source: Git topology
against `rules/git-topology-minimization.md`, committed line-ending debt against
the repository's own `.gitattributes` declaration, and the deferred episode
recorded in the device commit ledger. Declared lanes are passed with
`--declared-worktree` and `--declared-branch` so an approved exception is not
re-reported. The default exit status is 0; `--fail-on` raises it only when a
finding reaches the named severity, so the command can be observed before it is
trusted as a gate. An inventory that could not be completed is reported as
`blocked`, never as "no violations". It performs no Git mutation.

## Evidence Harvest (Debug-case candidates)

```bash
node devrules/scripts/evidence-harvest.mjs --repo <repo>
node devrules/scripts/evidence-harvest.mjs --repo <repo> --json
node devrules/scripts/evidence-harvest.mjs --repo <repo> --apply --out devrules/debug/migration/evidence-candidates.json
```

Read-only by default. Turns milestone evidence a project has already written into
review-only Debug-case **candidates**.

It exists because the Debug experience library (`devrules/debug/cases/`, schema
v2) and its distillation path (`debug distill`, `debug propose-evolution`,
`debug migrate-lessons`) are already implemented, yet the library stays empty in
every project. The missing half is **capture**: a schema v2 case requires a real
`problemOracle`, a reproduced baseline, and a causal status with supporting
attempts, none of which can be invented from prose. So this command does not
create cases and does not write lessons — it emits candidates that a human or an
Agent holding the real reproduction evidence can promote.

Signal selection is calibrated, not assumed. Over 1174 real phase documents,
verification headings appear in 74.1%, unresolved-gate headings in 24.4%, and
root-cause headings in only 9.8%. **Unresolved gates are therefore the primary
signal** — keying on root cause would sample a biased 9.8% minority and present
its traits as the general rule. Root cause is attached only when a document
declares it; otherwise the candidate records `rootCause: not-declared` rather
than guessing.

Heading vocabulary is bilingual and non-canonical, so resolution is an alias set
first and a narrow documented containment fallback second. Anything matching
neither is reported with its verbatim title instead of being guessed or silently
dropped — a silent drop is worse than an error because the output still looks
complete. Every candidate carries a frozen `caseEligibility` block that makes it
structurally ineligible to be promoted without new evidence;
`assertCandidatesAreNonPromotable` fails closed if that is ever violated.
Excerpts pass through the shared retrospective privacy redactor, and
`assertNoKnownSecrets` guards the whole payload before any write.

The template-authority self-test covers committed-blob binding,
`assume-unchanged` identity spoofing, uncommitted managed payload rejection,
blocked initial-sync zero-write behavior, non-bypassable remote authority,
fetch-backed freshness, canonical and forged-state rejection, remote-authority
migration and identity-boundary blocking, managed-root and target-leaf shape
checks, recovery-journal path containment, and later-human-edit preservation.

Agent/model-selection boundaries, legacy metadata detection, hook-registry
validation, and Godot/game-development routing have a focused companion
regression suite:

```bash
node devrules/scripts/model-game-selftest.mjs
node devrules/scripts/prompt-governance-selftest.mjs
node devrules/scripts/skills-terminal-selftest.mjs
node devrules/scripts/skills-ranking-selftest.mjs
```

The skills/terminal self-test locks skills list/recommend JSON shapes, ranking
invariants, and terminal-audit finding schemas in temporary fixtures. Its
focused ranking companion protects multilingual word segmentation and
game-category intent scoring.

The prompt-governance self-test keeps Agent entry adapters pointed one way into
the authoritative devrules body, protects the model-neutral Lean Prompt and
capability-routing contracts, and rejects shared defaults for a model name,
reasoning strength, or provider request field. Product-specific model routing
remains a project-owned architecture decision.

These self-tests work only in temporary Git repositories. Together they verify exact-SHA
preflight and handoff, ahead/behind/diverged states, template authority and
published-upstream enforcement, legacy-state adoption, persistent project-file
ownership, idempotence, mutable-revision and downgrade blocking,
repository-wide zero-write conflicts, safe and conflicting deletions,
injected-failure rollback, manual transaction recovery, shared/local hook
separation, registry lock exclusion, multi-device registry sharding with disjoint write paths,
same-device multi-workspace retention, runtime aggregation, malformed-record
zero-write blocking, and tombstone-based
device/workspace retirement. It creates local bare remotes and does not contact
GitHub.

Run syntax checks and all focused self-test suites locally before commit and
push. Before final publication, `repo publish-readiness --fetch --verify-host`
must also review `.gitignore`, untracked paths, likely build/secret artifacts,
local and remote branch disposition, default-branch divergence, and the
centrally configured GitHub account/repository binding. Then run
`template release-audit --pre-publication` on the committed candidate before
push/tag to catch payload, source-integrity and personal-data failures;
`finalization-release-preflight-selftest.mjs` exercises native audit rejection,
unchanged remote refs, normal forward repair and idempotent completion in local
Git fixtures. This preliminary pass does not verify publication. Run
`template release-audit` after the release commit and annotated tag are present
on the verified remote. GitHub Actions workflows are always audit errors; the
complete acceptance criteria are recorded in
`workflows/git-multi-device-sync.md`. Ordinary development remains in the
primary worktree on the configured default branch; branch/worktree exceptions
follow `rules/git-topology-minimization.md`.

## Code Health And Global Codex Scripts

`code-health.mjs` is read-only. By default it inspects changed and untracked
handwritten source files, reports final-newline/trailing-whitespace issues,
warns on review-budget pressure, and fails when a changed file above the
no-growth budget grows further. `--all` inventories all source files and
`--strict` promotes warnings to failure. Project tuning lives under
`devrules/config.json:codeHealth`; generated/vendor paths and justified cohesive
large files may be excluded explicitly.
For cohesive legacy files that have been reviewed but still need staged
refactoring, `reviewedLargeFileBaselines` records an exact per-file line-count
baseline. It suppresses the repeated review prompt only while the file stays at
or below that size; the configured no-growth gate remains active.

`global-devrules.mjs` installs and exactly audits the runtime trigger layer for
four Agent surfaces.
Default `--surface all` covers Codex (`$CODEX_HOME` managed `AGENTS.md` block plus
`SessionStart`/`UserPromptSubmit`/`SubagentStart`/`PreToolUse`/`PostToolUse`/`Stop` hooks) and Cursor (`~/.cursor/hooks.json` plus
`devrules-cursor-hook.mjs` for `sessionStart`/`postToolUse`/`beforeSubmitPrompt`/
`afterAgentResponse`/`stop`), plus Claude Code (`~/.claude/settings.json` and
`devrules-claude-code-hook.mjs` for `SessionStart`/`UserPromptSubmit`/
`PostToolUse`), and Pi (`~/.pi/agent/AGENTS.md`, the
`extensions/devrules/` managed adapter directory, and an exact settings
exclusion for the broad global `.agents/skills` mirror). Cursor Agent CLI
(`cursor-agent` / `agent`) shares the `cursor` surface via `~/.cursor`; see
`docs/guides/cursor-agent-devrules-integration.md`. Use `--surface codex`,
`--surface cursor`, `--surface claude-code`, or `--surface pi` to scope one
side. Install
is a dry-run by default and requires `--apply`; unrelated guidance and hook
entries remain untouched. Invalid existing JSON fails closed instead of being
overwritten. The managed Agent entry block is only a pointer into devrules; it
does not contain a second copy of shared rules. `audit` verifies managed assets
plus exact event command, matcher, timeout, cardinality, and version metadata
without writing.
`codex-thread-message-guard.mjs` reads only the host-supplied initial session
metadata record for sender identity. Native children return through completion;
their app-task writes are denied. Verified root task writes are also
default-deny. A message needs a necessity/exact-target/non-blocking envelope and
a fresh one-shot `read_thread` receipt; project-backed creation needs explicit
user authorization from the current prompt, an exact target/title creation
envelope, and a fresh one-shot `list_projects` receipt. The device-private state
stores only digests and timestamps, never messages, task output, titles, or
transcripts; the Stop hook retires unused per-session authority. Incoming
advisories cannot replace routing or the active workflow, and malformed or
misaddressed envelopes are quarantined. Run
`node scripts/codex-thread-message-guard-selftest.mjs` for synthetic
negative/positive/replay/receiver cases and
`node scripts/global-devrules-selftest.mjs` for installed assets, exact
matchers, and pre-delivery proof. Both tests use temporary fixtures and send no
real task messages.

For Codex, a matched prompt automatically initializes the session-keyed current
durable workflow plan. A later prompt replaces that current plan instead of
accumulating ambiguous sessions. The synchronous `Stop` handler records private
acceptance without visible control output. Native Goal first-tool observation
acknowledges pending continuation and sends developer context once; the native
scheduler owns waking the task. Protected action proof remains at its actual boundary.
It requires exact current session identity and never scans other active
repository sessions when that identity is absent. Project/device/service
maintenance findings use the device-private, deduplicated
`projects pending-decision list|resolve` queue; only a dedicated
project-maintenance/operator task receives those entries, so ordinary business
tasks never ask, stop, or wait on them.
`devrules-lib/global-claude-code.mjs` owns Claude Code's nested settings
normalization, managed-handler preservation, asset planning, and exact audit;
the top-level installer only coordinates surfaces and applies the returned
write plan.

The Pi adapter deliberately does not handle `project_trust`. It excludes the
broad shared mirror but returns the seven active-profile hot Skill paths from
`resources_discover`, preserving Pi-native semantic discovery for the small,
frequently used set. At session start it loads one governed hot/cold dispatch
index. Profiled cold intent selects one leaf or at most two compact candidates;
an unmatched request may use a lazy full-catalog recommendation, but each leaf
must pass an individual sealed-closure resolve before it can be shown. Hot
matches add no duplicate dispatch receipt, product workflows remain owned by
devrules rule routing, explicit-only Skills never enter implicit fallback, and
unrelated requests stay silent.
`/devrules-skill <task>` is the explicit jax-governed lookup entry, while
`/devrules-status` reports dispatch health plus the latest rule and Skill
receipts. Goal continuation prompts carry the current compatible Skill receipt
because Pi follow-up continuations skip `before_agent_start`. An older released
runtime may use the located immutable `routing-query.mjs` and `profile status`
compatibility entries only when the stable commands are explicitly unavailable;
`legacy-script` and `legacy-status` remain visible until runtime convergence.

The same managed Pi directory includes the DevRules Goal harness. `/devrules-goal`
creates or inspects one durable session-local objective; pause, resume, edit,
budget, and clear remain user commands. `create_goal`, `get_goal`,
`record_goal_checkpoint`, and `update_goal` give the model a Codex-shaped
contract while the host-independent Goal Kernel owns transitions, replay,
accounting, continuation tickets, blocker convergence, and the completion
evidence gate. Successful Pi tool results become proof receipts, so a
criterion cannot pass by model assertion alone. Session replay follows only
the active branch, tree/reload changes invalidate stale continuation tickets,
and a fork pauses before lineage duplication so exactly one branch is resumed.
The progress guard additionally pauses deliberate user-presence blockers on
their first observation and selects diagnosis and a different next action on
the third causally unchanged no-evidence turn without pausing the whole Goal. Wording, generic
tool activity and checkpoints cannot reset that fuse; new current acceptance
evidence, authoritative state or a materially different causal attempt can.
Goal state stays in the Pi session and is not copied through DevRules sync.

`devrules goal runner status|run --session <session.jsonl>` is the optional
headless RPC owner. It uses a private device-local lease, recovers only a dead
owner, refuses an unchanged crash restart, exits on terminal or waiting states,
and never passes Pi `--approve`. `pi-goal-runtime-smoke.mjs` installs the exact
managed directory into a temporary Pi home, asks a real Pi RPC process for its
registered commands, and uses a deterministic local provider to exercise three
actual hidden continuation turns through the installed extension.

`code-health-selftest.mjs` verifies code-health behavior in temporary Git
repositories. `global-devrules-selftest.mjs` separately covers dry-run safety,
content preservation, exact Codex/Cursor/Claude Code/Pi installation and audit,
drift repair, invalid-JSON fail-closed behavior, hook event smoke tests, and
idempotence. `global-pi-installer-selftest.mjs` covers Pi dry-run safety,
preservation, atomic directory replacement, source-digest audit, drift repair,
incomplete-block rejection, and idempotence. The Goal Kernel deterministic and
seeded generative suites protect state, budget, evidence, blocker, replay, and
ticket invariants. `pi-global-goal-extension-selftest.mjs` covers commands,
tools, proof receipts, premature-completion rejection, reload/tree/fork
recovery, stale work, recoverable continuation-window resets, and provider
usage limits. `pi-goal-workspace-evidence-selftest.mjs` uses temporary real Git
repositories to protect tracked and untracked content fingerprints,
clean-HEAD changes, offline restore detection, Git-top-level coverage from a
subdirectory cwd, fail-closed probe handling, non-Git classification, and both
escape-hatch names. `pi-goal-session-restore-selftest.mjs` protects adapter replay across
unchanged and externally changed workspaces and proves that persisted
observations contain neither paths nor file contents. The runner suite covers
leases, dead-owner recovery, RPC completion, and unchanged-crash convergence.
`pi-global-routing-extension-selftest.mjs` protects lifecycle
registration, Project Trust non-interference, active-profile discovery, compact
route injection, session reset, repository-relative path normalization,
successful-mutation event correlation, no-match silence, diagnostics, and
rolling-upgrade behavior. `pi-gate-registry-floor-selftest.mjs` proves the
installed compiled gate registry stays the floor when a repository has no, an
empty, or a replacing registry, and that repository rules can only add gates.
`pi-routing-fast-match-selftest.mjs` additionally
protects transient-query recovery and scoped state reset; it does not substitute
for the live `/compact` acceptance planned in M2.
`global-managed-skills-selftest.mjs` proves version-threshold and
surface activation, manifest/directory parity, conflict preservation, path
safety, and idempotence without any hard-coded skill identifier.
`cursor-routing-selftest.mjs`
and `cursor-entry-selftest.mjs` cover local same-ID override, Windows/runtime
profile lookup, multi-repo routing, generated Cursor and AGENTS.md card
preservation, refresh, and entry audit behavior. Every suite removes its
temporary fixtures.

`routing-card.mjs` generates a compact routing card from `routing/root.json`
plus a separate `local:` section from `hooks.local.json` when present. It
writes the repository's `.cursor/rules/devrules.mdc` managed
`DEVRULES:ROUTING-START/END` block, so Cursor's always-applied entry rule carries
only stable domain routes; shared leaf matchers stay out of default context.
Projects without a routing catalog retain the flat-registry compatibility
fallback. It is
dry-run by default, requires `--apply` to write, accepts `--repo <dir>` or
`--root <dir>` for batch generation, and writes only that managed block.
Regenerate the card after hook changes; successful template sync does this
automatically.

`idle-resource-maintenance.mjs` is the seed reclaim tool for Simulator
boot/process and memory pressure plus aged cross-stack build caches, registered
task-owned orphan processes, and exact task-owned filesystem artifacts. It is
one device authority: project
instances contribute roots and leases but never install duplicate schedulers.
Codex/Cursor SessionStart runs the bounded aggregate
`devrules session snapshot --repo . --json`; its idle-scheduler component is
equivalent to the read-only `devrules idle agent-status --json` and never
installs, repairs, or registers a scheduler by default. Do not substitute the
disk-walking `devrules idle status` command. Install or repair
explicitly with `devrules idle ensure-agent --apply` outside SessionStart;
ambient environment values do not authorize hook-time repair. An installed
scheduler uses a macOS LaunchAgent or hidden Windows Task Scheduler job for the
no-disk-walk `pressure` path, exact released task-artifact cleanup, release-only
retention of the active plus newest five runtime versions, bounded scheduler
log rotation, and a
read-only disk-pressure audit of the platform's actual temporary roots. The
audit returns before walking when capacity is healthy. Scheduler health also
requires a complete success marker newer than 36 hours; registration alone is
not sufficient. It never runs a broad project walk solely from a calendar
interval. Without one, project Agents run
`devrules idle status|pressure|plan|apply` themselves. Parameters come from
`config.json` → `idleResourceMaintenance` and remain configurable device/project
policy rather than global product defaults. Exact-UDID ownership uses
`lease-status`, `lease-claim`, `lease-heartbeat`, `lease-reserve-manual`,
`lease-release`, task-stop-only `lease-release-task`, automatic evidence-bound
`lease-reconcile`, and explicit evidence-bound `lease-recover`; mutation requires
`--apply` and writes only the lock-protected,
atomic device-local registry under `~/.config/devrules/`. Safe by default: no named-device
erase, no arbitrary process kill, no cargo registry or `node_modules` wipe,
and no privileged memory purge. Use `uninstall-agent --apply` to remove the
device schedule and generated wrapper.
The lease registry is a resource boundary rather than a project-wide mutex:
same-project tasks may continue in parallel when they do not mutate or
foreground the exact UDID. Legacy records migrate to the stateful schema
without guessing the current host session. A stale heartbeat remains
`UNKNOWN` unless `lease-reconcile --apply` also has complete evidence that the
exact device is `Shutdown`, Simulator/controller/process inventories contain no
targeted or unresolved owner, and no fresh execution-lane attempt protects the
slot after the configured heartbeat TTL plus orphan grace. That automatic path
releases only the resource slot into `REUSE_GRACE`, preserves lease history,
and leaves task state unchanged; Booted, incomplete, contradictory, or
unresolved evidence stays protected. `lease-recover` remains the explicit
terminal-owner path for exceptional cases. Lease claim failures distinguish
`exact-udid-conflict` from
`project-family-capacity` in JSON (`errorCode` and `conflict.scope`), so callers
can report the exact blocked resource rather than treating the whole project
as occupied. Pass `--project-id`, `--task-id`, and (when applicable) `--udid` to
`lease-status` or `lease-reconcile` for a requester-scoped `ownership` view. It
distinguishes the current task's exact lease, same-project work on another UDID,
a foreign exact-resource conflict, released history, and an unscoped report.
An unscoped report is not evidence of another task or a project-wide block;
same-project work on another UDID is not a project-wide mutex, but a new claim
may still hit the declared `project-family-capacity` limit. Silence and elapsed
time alone never authorize release or takeover; complete exact-device absence
evidence plus the configured orphan grace authorizes only the bounded
resource-slot path above. Reconciliation output includes
exact-owner attribution counts;
Simulator.app idle protection includes the exact `protectedLeases` list that
keeps the shared foreground app open.
The Windows task uses `IgnoreNew` and the wrapper also holds one device-global
mutex before any log or Node work. Windows pressure/admission resolves workspace,
Gradle, Android SDK/AVD, and TEMP paths to actual physical volumes and observes
memory/commit plus disk active time, queue, latency, throughput, and IOPS;
missing scoped evidence fails closed and busy-volume cleanup is deferred.
An ordinary claim owns the profile's persistent family slot. A disposable
claim additionally supplies `--source-udid` and one profile-authorized
`--disposable-reason`; devrules verifies a distinct target with the same device
family, device type, and runtime before recording its non-secret lineage. One
persistent and one disposable slot may coexist for the same project/family,
while each kind remains exclusive. The task that creates the disposable device
must delete that exact target and release its lease from one finalizer; the
persistent source is never cloned, erased, shut down, or otherwise mutated by
the lease command.
On macOS, `process-capacity` compares count-only UID/PID inventory with the
effective user/global `maxproc` limits. New heavy work is admitted only while
both retain the configured fixed/percentage recovery reserve. An unavailable
inventory, including `EAGAIN`, exits 75 and starts nothing; it never captures
argv or grants permission to terminate unknown processes.
Device execution admission uses process-bound `heavy-run` for new work, with
`lane-status`, `lane-configure`, `lane-claim`,
  `lane-heartbeat`, and `lane-release`. `ios-heavy` has no implicit global
capacity of one: a new claim samples memory and effective user/global
`maxproc` headroom and counts actual `xcodebuild`/`xctest` process groups, then
reports its current capacity, resource target, observed/foreign heavy work, and
elastic soft upper bound. The memory-derived target is a cold-start baseline;
a private device profile learns upward one unit at a time from rate-limited
saturated-demand samples with healthy headroom and backs off faster after
repeated pressure. Weighted demand that cannot fit the remaining units counts
as saturation, avoiding a permanent 6-of-7 fragmentation stall. The learned
range is bounded at twice the cold-start baseline by default; it is not a
promise to launch that much work because every start still passes fresh live
gates. The profile is local to the host/platform and is not synchronized. The configured
per-unit estimate/reserve only size the calculation; they are not universal RAM cutoffs. Fixed configuration is
available for other lanes, not `ios-heavy`. `lane-status` reports
`startAllowed: null` because inventory cannot grant or deny a start; its live
resource snapshot is reported separately. A claim starts work only when JSON reports
`startAllowed: true`. Queue entries expose the owning project separately from an
optional workload project, so delegated work cannot be presented as ownership
by the workload repository. Other claims enter one atomic priority/FIFO queue and exit without
starting a process. A non-started `heavy-run` text result includes the claim
reason and any separate device-admission reason or limiting signals; JSON keeps
the full receipt. A later claim from a genuinely resumed queued or
expired-ready task performs one fresh snapshot and consumes newly available
capacity directly. Expired ready reservations are projected as non-occupying by
status and are atomically requeued before every applied owner mutation. Release
promotes the highest-ranked reachable waiter only when a fresh
resource gate still admits it and returns one exact `resource-ready` candidate;
it does not poll or send cross-task messages itself. Simulator leases separately
  allow one active iPhone and one active iPad UDID per project.
  Multi-stage callers may pass `--retry-scope` to keep independent build,
  capture, and test retry budgets separate. Once a scope reaches its ordinary
  failure limit, one explicit `--retry-reason` can authorize one recorded
  diagnosed attempt; this never bypasses live resource or device admission.
Wake dispatch uses a mode-0600 device-local realpath trust registry instead of
the scheduler's ambient `PATH`. A failed, invalid, or untrusted wake releases
the ready reservation, clears the unreachable target, records bounded failure
evidence, and requeues the attempt. On a compatible release update, an already
opted-in maintenance agent is refreshed from the activated release, initializes
that trust registry from the current executable or one valid legacy target (or
the next wake-configured claim when neither exists), and the next applied reconcile migrates legacy lane schema
and stale ready state automatically. Devices that never opted in remain
unmodified.

`devrules-lib/mobile-build-process-filter.mjs` limits detailed process parsing
to recognized mobile/build executables plus an exact bound controller's
ancestry and descendants, while `process-slot-capacity.mjs` keeps its
machine-wide count. `execution-resource-live-ab.mjs` is the macOS/Windows
device-qualification runner for the opt-in `physical-phase-pilot`: it creates
real controller/CPU-child transitions, waits for Windows counter sampling to
move from `starting` to `active`, measures five quiet releases, runs three
concurrent matched PBKDF2 throughput pairs, and reports observer CPU/RSS and
ghost occupancy as machine-readable JSON. Deterministic self-tests cover the
cross-platform adapters; only a passing live A/B qualifies that exact device.
During a Windows phase transition, the physical admission owner reuses the
slow CIM resource snapshot for at most ten seconds while keeping process/CPU
samples and the native critical-memory breaker current; the sustained pressure
sampler remains a separate idle-maintenance responsibility.
An explicit release starts a one-hour reuse grace rather than immediate
reclaim; the default manual handoff and Simulator.app idle grace are one hour.
Automatic shutdown requires five pressure samples over two minutes and
chooses at most one longest-idle exact UDID. Simulator.app quit also requires
all managed leases and device activity to remain beyond its idle grace.
Full plans inspect Cargo/Rust, Xcode/Swift, Simulator/CoreSimulator, Gradle,
Web, and test process activity before walking their artifact trees. The default
retention is 60 days, measured from the newest readable activity in the full
tree. Web/frontend output must be proven untracked by Git. An active lane or
unavailable process inventory defers matching deletes; apply rechecks the lane
and exact tree identity immediately before every removal. Managed processes
require an exact registry identity and explicit release or the opt-in
parent-exit proof; stale heartbeat alone is UNKNOWN. Malformed policy fails
closed, and unavailable Simulator records remain report-only.

Task closeout first reconciles useful information into current memory owners,
then releases obsolete owned material. Releasing the unchanged tree again is
idempotent and preserves its original grace clock and retention. Supported
host closeout hooks advance only explicit releases of their exact native task
ID; all process, root/tree identity, retention and confirmation gates still
apply. `release-retention.mjs --releases-only` resolves the selected runtime
root by default and preserves recovery quarantine.

Memory projection excludes superseded truth and decision history by default;
explicit `includeHistory` retrieval is labelled historical evidence. Memory
compaction never promotes heuristic candidates: it removes only decision or
lesson note lines already present in their reviewed owner, retaining unmatched
notes and one content-addressed source archive.

Material isolated source copies, build roots, generated output, test sandboxes,
and staging trees use the platform-neutral task-artifact lifecycle. New command
integrations prefer `artifact-run`, which preflights the actual resolved volume,
creates or reuses one exact descendant, claims it, heartbeats while the child
runs, and releases it from a success/failure/interruption finalizer without
logging child arguments. Existing orchestrators may use `artifact-preflight`,
`artifact-claim`, `artifact-heartbeat`, and `artifact-release` directly only
when they own an equivalent finalizer. `artifact-plan`, `artifact-cleanup`, and
triggered read-only `artifact-audit` retain their existing roles.
`artifact-coverage --root <project>` provides a bounded Git-tracked command-file
compliance report for custom build/temp path signals; it does not authorize
cleanup or claim complete runtime coverage. The creating task declares non-zero
actual storage and recovery budgets; claim rechecks and stores that budget,
registers one exact descendant, reuses it, and releases it in a finalizer.
Normal preflight/claim/heartbeat do not recursively walk the tree.
Deep audit requires an explicit, disk-pressure, failed-preflight, growth, or
unregistered-accumulation trigger and explicit roots. It reports allocated and
apparent size but never authorizes deletion. Release keeps the original path
usable for at least four hours; reusable/evidence/release/migration classes get
at least 24 hours. The first eligible cleanup records confirmation only, and a
later pass must observe another four unchanged hours before removal. Large
deletes stage the exact directory under its registered root, release the global
registry lock, then remove it; interrupted staging is resumable. Node
path/process adapters support macOS, Windows, and Linux; tracked template
configuration never stores machine-specific roots.

`routing-performance-selftest.mjs` protects the compact-context budget and
verifies that the Codex hook returns matched workflows without injecting the
full code-rule stack on every coding prompt.

`routing-architecture-selftest.mjs` runs the representative prompt-routing
corpus from `routing-benchmark-corpus.json`, audits unique/primary hook and
root-card contracts, and enforces the final entry/card/context/catalog targets.
It is the permanent regression gate for the completed fractal-routing
migration.

`routing-catalog.mjs` owns the authored `routing/root.json` and
`routing/domains/*.json` declaration graph. `compile` defaults to dry-run and
requires `--apply` to refresh the generated compatibility registry at
`hooks/hooks.json`, cold metadata at `routing/recovery-index.json` and one leaf
card per domain at `routing/cards/<domain>.md` (removing cards of retired
domains); `audit` fails on stale or orphan output, duplicate or missing nodes, cross-domain dependencies
from local nodes, unexplained broad impact, or DAG cycles. Recovery reuses each
node's authored signals and `when` description instead of creating a parallel
alias table. `routing-catalog-selftest.mjs` verifies those failure modes and
proves that adding a domain-local leaf does not change the root domain index.

Existing-project adaptation extends the `directory` command through
`project-adaptation-inventory.mjs`, `project-adaptation-plan.mjs` and
`project-adaptation-transaction.mjs`. `directory inventory` is read-only;
`adapt-plan` binds reviewed moves/reference edits to a baseline; `adapt-apply`
and `adapt-rollback` require the exact reviewed digest and `--apply`. Existing
directory convergence remains non-destructive. See
`docs/project-adaptation/README.md`; `project-adaptation-selftest.mjs` verifies
behavior-preserving relocation, stale plans, path boundaries, rollback,
recovery conflicts and journal integrity.

`web-product-readiness-selftest.mjs` protects the Web application engineering
coordinator and clean-target/release-evidence contracts, the overseas Web
coordinator, standalone SEO/AEO/GEO route, provider-neutral Web payment route,
RevenueCat false-positive boundary, and external-link experience-intake
governance.

`seo-optimization-selftest.mjs` protects the provider-neutral SEO/AEO/GEO
execution contract, first-party evidence priority, partial audit semantics,
project-owned thresholds, bounded research scope and evidence reuse, intent/SERP
clustering, competitor/local-surface distinctions, provider-native async wait,
suggested execution brief, and representative SEO, GEO, site-audit, Search
Console/analytics, and App Store false-positive routes.
It is read-only and deterministic:

```bash
node devrules/scripts/seo-optimization-selftest.mjs
```

`seo-execution-audit.mjs` validates a project-owned JSON record created from
`templates/seo/seo-execution-record.template.json`. It reads only the exact
file passed with `--record`, writes nothing, and never crawls, calls providers,
submits URLs, or spends credits. It validates partial-result preservation,
access/finding separation, evidence references, first-party joins, GEO sample
bindings, project-owned threshold authority, and external-action approvals.
Directory submissions also require a deterministic placement-quality gate,
scoped authorization-receipt binding, unique attempt identity and time,
compatible outcomes, no replay after an ambiguous result, complete
backend/mailbox/public-page reconciliation, and observed public-link
relationships. Paid or incentivized placements require `nofollow` or
`sponsored` evidence. Executed or failed paid reads require a fresh-estimate
timestamp, approved cost ceiling, action time, provider/charge evidence, actual
cost reconciliation, and an explicit failure when spend exceeded authority.
The schema is `templates/seo/seo-execution-record.schema.json`.
Capability records also enforce MCP-style `readOnly`, `destructive`,
`openWorld`, and `paid` annotations, structured plus human output, stable run
reconciliation keys, ordered timestamps, and no automatic replay for paid or
externally mutating work.

```bash
node devrules/scripts/seo-execution-audit.mjs --record <record.json>
node devrules/scripts/seo-execution-audit.mjs --record <record.json> --json
node devrules/scripts/seo-execution-audit-selftest.mjs
node devrules/scripts/seo-paid-read-audit-selftest.mjs
```

`product-development-lifecycle-selftest.mjs` protects project-native and
specialist phase precedence, the generic 5+1 fallback, the one-macro-phase task
boundary, goal-span classification, and compact cross-task continuation
contract.

`progress-convergence-selftest.mjs` replays bounded, non-sensitive state
transitions from real project tasks and protects the attempt-key rule: unchanged
external, user-presence, and resource states cannot execute again, while a real
input or root-cause change may reactivate the exact gate.

`lifecycle-phase-handoff-selftest.mjs` supplies a synthetic host adapter for the
existing product lifecycle. It proves that apply persists a private receipt
before returning one semantic `create-successor-task` action, unchanged
dispatch does not repeat that side effect, host confirmation ends the accepted
task, successor entry revalidates exact or changed contract identity, and
carried unchanged attempts stay suspended across the task boundary. The
private registry is an execution receipt, not a new goal or project-truth
layer; provider-specific task creation remains owned by the Agent surface.

`web-operations-control-plane-selftest.mjs` protects the control-plane-defined
architecture, eight universal capability decisions, optional-pack boundary,
resource/action/scope contract, machine-readable brief/schema pair, positive
English/Chinese routing, and small-admin-fix false-positive boundary.

`browser-extension-development-selftest.mjs` protects the extension-specific
workflow and brief, truthful HMR/selective/full-reload boundaries, isolated
Chromium profile health, Firefox/Safari and store gates, positive
English/Chinese routing, and browser-automation/Web-app false-positive
boundaries.

`android-cross-platform-app-development-selftest.mjs` protects stack and
sharing decisions, truthful Preview/Live Edit/Hot Reload/Fast Refresh
boundaries, independent Android/Apple evidence, positive prompt/path routing,
and Kotlin-backend, Web, Apple-only, browser, and desktop-only false-positive
boundaries.

`wechat-mini-program-development-selftest.mjs` and
`mobile-platform-verification-selftest.mjs` protect native/Taro/uni-app source
ownership, DevTools hot/full/partial compile boundaries, account-write gates,
tracked-project profile output, positive prompt/path routing, and ordinary
config, H5-only compiler, Alipay Mini Program, and WeChat Mini Game negatives.

`experience-intake-selftest.mjs` protects the external-evidence case-to-
capability compiler, the unified question-driven content/repository flow,
repository code-reading default, conditional checkout/runtime evidence,
per-claim declaration/implementation/existing-test/fresh-command/counterevidence
layers, separate mechanism-absorption and dependency-adoption verdicts,
complete execution-chain coverage, item-level approval,
add/change/remove/downgrade/reroute/no-change decisions, and the first real
WeChat-source validation fingerprint without storing the article body.
`experience-intake-runtime-evidence-selftest.mjs` protects long-running,
concurrent, multi-runtime, and recovery-shaped repository evidence.
`experience-intake-data-contract-selftest.mjs` protects actual CI-command
mapping plus stable identity, semantic roundtrip, explicit degradation, and
real-backend adapter evidence for data-bearing repository claims.
`browser-execution-observation-selftest.mjs` protects the optional private
record, in-app-first lane sequence, fallback consistency, privacy-safe schema,
idempotency, owner-only storage, and descriptive version summary.

`devrules routing query` is the stable read-only hierarchical selection command
for integrations. Its JSON mode returns a compact schema-versioned contract,
required reads, unresolved IDs, recovery suggestions, and a deterministic
privacy-bounded receipt ID without exposing the full internal receipt.
`routing-query.mjs` remains the compatibility entry and preserves its full
legacy JSON shape. Both perform the same selection used by
the installed Codex, Claude Code, Cursor, and Pi adapters. It accepts prompt, path,
and command evidence and returns routes plus a receipt containing matched and
loaded domains, node counts, catalog bytes read, direct selections, dependency
closure, budget exclusions, unresolved items, an advisory assessment, and
selected/excluded candidate evidence. Candidate evidence names signal kinds but
never copies prompt text. `--recover` scans only generated cold metadata and
suggests alternatives without selecting them; repeatable `--reject <route-id>`
filters a query-local route and activates lateral recovery; `--explain` renders
candidate evidence in text mode.

`devrules workflow evaluate` is the positive-fulfillment entry above routing.
It accepts the same prompt/path/command/fact/event evidence, plus a host
capability profile and lifecycle stage, then returns a deterministic activation
plan without copying the raw prompt or command. The plan includes selected
routes, required reads and governed Skills, due actions/evidence/decisions, and
an explicit full/degraded host guarantee. `devrules workflow status` reports
open obligations without changing state. `devrules workflow verify` checks a
plan-bound evidence file and exits 2 until every required due obligation and
route transition is satisfied. Evidence accepts only stable ids, controlled
outcomes, privacy-safe `receipt:`, `artifact:`, `test:`, `repo:`, or `host:`
references, or a SHA-256 digest.

```bash
devrules workflow evaluate --repo . --prompt "<task>" --host codex --json
devrules workflow status --plan <plan.json> --evidence <evidence.json> --json
devrules workflow verify --plan <plan.json> --evidence <evidence.json> --stage before_completion --json
devrules workflow hosts --json
node devrules/scripts/workflow-activation-selftest.mjs
```

`workflow-activation-selftest.mjs` protects URL-bound UI reproduction,
ordinary SaaS frontend design activation, public-site SEO applicability,
internal-admin negative scope, exact required-Skill ids, host degradation,
fact-driven cross-domain transitions, plan-digest integrity, disallowed skips,
proof completeness, and evidence-reference privacy.

`routing-coverage.mjs` is the read-only corpus-coverage report behind the
periodic pruning pass in `workflows/devrules-evolution-review.md`. It replays
the benchmark corpus through the fractal runtime, cross-references the
recovery corpus, and lists catalog nodes with no positive corpus evidence as
advisory pruning-review candidates; zero coverage is a review signal, never an
automatic removal verdict. `routing-coverage-selftest.mjs` reconciles the
coverage partition against the compiled registry and rejects corpus
expectations that reference unknown nodes.

`routing-selection-benchmark.mjs` compares lexical prompt routing with
"regex hints + Agent selection" on `routing-benchmark-corpus.json`. `tasks
[--out <file>]` writes a label-free task (prompt, regex hints, hard selections,
candidate domains, every leaf card); `score --selections <file>
[--disagreements <jsonl>] [--json]` replays the recorded Agent choices through
the shared runtime in hint mode and scores both routers on labels, negative
cases, route counts and unconditional read bytes, exiting 2 when a case has no
recorded selection; `shadow --log <jsonl>` summarizes a device shadow log
written by `routing query --select` under `DEVRULES_ROUTING_SHADOW_LOG`. It
reads only the catalog, corpus and named files and writes only `--out` or
`--disagreements`. `routing-agent-selection-selftest.mjs` covers the cards,
`--select` receipts, card injection, the opt-in shadow log, and that echoing
the regex hints reproduces the lexical router on the whole corpus.

`enforcement-coverage.mjs` scans every Markdown document with
`enforcement: hard` in its frontmatter and checks whether at least one
selftest file references the document's filename stem. Uncovered hard rules
are advisory review candidates; the audit never auto-downgrades a rule.
`enforcement-coverage-selftest.mjs` gates future hard-enforcement additions by
failing when any hard document lacks a traceable selftest reference.

`routing-generative-probe.mjs` is the combinatorial generative probe that
expands a concept synonym matrix through sentence templates to produce many
prompt variants per node, runs each through the fractal routing runtime, and
reports variants that do NOT match the expected node. Unlike the static
benchmark corpus (which tests the same fixed prompts every run), the probe
exercises a combinatorial input space derived from synonym groups that are
intentionally broader than the node's declared promptPatterns. A miss means
the pattern vocabulary or structure is narrower than real-world phrasing.
`routing-generative-probe-selftest.mjs` gates per-node match rates above floor
thresholds to catch major signal regressions.

`devrules apple review-risk init|scan|render|audit` runs the release-scoped
App Store review-rejection risk leaf gate. Its 98-control catalog, plan and
receipt schemas live in `templates/ops/apple-app-review-risk/`. Static scans
remain bounded and conservative: generated app/archive/result bundles are
excluded, shipping source is the default heuristic scope, and metadata rules
opt into non-shipping evidence explicitly. Runtime, provider, legal, business,
metadata, and N/A decisions require explicit evidence. The generated
`review-risk-receipt.json` is the stable consumer contract for Apple Launch Kit
and project-local full-audit adapters.
`fractal-routing-runtime-selftest.mjs` protects flat-registry fallback, strict
sub-registry evaluation, path/command domain envelopes, budget behavior, and
cross-domain dependency loading. `routing-surface-parity-selftest.mjs` proves
that the three host adapters preserve the same shared selection semantics,
receipt contract, anomaly recovery, advisory wording, and project-prefixed path
correction.

`routing-recovery-contract-selftest.mjs` owns the soft-correction acceptance
corpus in `routing-recovery-corpus.json`. The corpus records matched-domain
misses, cross-domain budget exclusions, prompt/path evidence combinations,
false friends, explicit broad-impact routes, and Agent rejection/reselection.
Its policy treats route selection as advisory, `maxRoutes` as a context
injection budget rather than an exploration limit, and recovery as an anomaly
or explicit-request cold path. The selftest also covers generated-index
freshness, weak recovery evidence, route rejection, free-form reason redaction,
CLI recovery/explanation, and unsafe route-ID rejection.

`repeatable-task-automation-selftest.mjs` verifies the silent recurrence route,
single-primary coordinator boundary, semantic action/run-state template,
Agent-owned pilot review, retained-authority and reconciliation contracts, and
no reverse call from supporting browser or continuation owners.

`codex-browser-network.mjs` audits or repairs the Codex Desktop `node_repl`
launch boundary. It installs a user LaunchAgent plus a scoped wrapper, disables
optional browser-client ambient networking, and reads an unauthenticated
loopback HTTP(S) endpoint from macOS `scutil --proxy` at each helper launch.
Generic proxy variables are not added to the user's global launch environment.
Writes require `ensure --apply`; a stale Desktop reports `restart-required`.
`status` exits with code 2 for configuration drift or a stale runtime.
`codex-browser-network-selftest.mjs` covers proxy parsing, wrapper/LaunchAgent
generation, legacy generated-config cleanup, and preservation of unrelated
configuration.

`verification-plan.mjs` classifies the current Git delta as `low`, `focused`,
or `broad` and prints the minimum evidence categories for that tier. It plans
checks but never treats a path heuristic as proof that a command passed.
`--browser-extension-profile` adds tracked-repository detection for WXT,
Plasmo, CRXJS, web-ext, extension manifests, entrypoints, truthful feedback
lanes, installed-extension health, and manifest/permission evidence without
claiming that one browser proves another.
`--mobile-app-profile` adds tracked-repository detection for native Android,
paired native apps, Kotlin/Compose Multiplatform, Flutter, React Native/Expo,
shared/domain and native-host boundaries, truthful Preview/Live Edit/Hot
Reload/Fast Refresh lanes, and independent Android/Apple evidence without
claiming that a desktop sandbox or one platform proves another.
`--multi-platform-profile` reads tracked repository and product-contract signals
to propose separate `not-run` gates for shared domain/contracts, desktop,
Android, iOS, sync/remote commands, commerce entitlements, and adaptive UI. It
never runs a build, device session, remote command, purchase, or provider write,
and never promotes path detection to passed evidence.
`--wechat-mini-program-profile` adds tracked-repository detection for native
WeChat, Taro, uni-app, `project.config.json`, generated Mini Program roots,
pages/components/cloud boundaries, DevTools hot/full/partial compile lanes,
and explicit account-bound preview/device/upload gates. It does not perform a
login, preview, upload, review, or release.

```bash
node devrules/scripts/verification-plan.mjs --repo . --mobile-app-profile --json
node devrules/scripts/verification-plan.mjs --repo . --multi-platform-profile --json
node devrules/scripts/verification-plan.mjs --repo . --wechat-mini-program-profile --json
```

`task-delta.mjs` stores a task's starting SHA under the repository Git directory
(not the worktree), together with content identities for paths that were already
dirty when the task started. It keeps verification and code-health scoped to
`baseline..HEAD` plus current edits even after intermediate phase commits, and
separately reports task-changed paths, untouched pre-existing paths, and
pre-existing paths changed again by the task. A legacy v1 baseline remains
readable but reports `legacy-unscoped` because it cannot reconstruct starting
dirty ownership. HEAD, index, and worktree identities are collected in bounded
batches; the ledger must not fan out one Git process per path or turn bookkeeping
into an objective-blocking workload.
`start` and `clear` follow the dry-run default and write only with `--apply`.
Concurrent tasks use the same stable `--task <task-id>` on start/status/audit/clear
to select independent baselines; omitting it preserves the legacy shared path.

`devrules apple signing-artifact install` turns a downloaded provisioning
profile into one verified transaction: local UUID decoding, UUID-named Xcode
installation, owner-only project archive placement, duplicate-lane retention,
and removal of the exact transfer copy only after both destinations match.
`archive-certificate` retains a public `.cer`/`.crt`/`.der` under its Team and
certificate ID only when one valid Team registry record has an active
certificate entry matching the parsed ID, serial number, and public fingerprint;
otherwise it uses the unresolved lane without claiming provider readback or
private-key possession.
`quarantine-private-key` contains an unresolved `.p12`/`.pfx`
under the Team-level unverified recovery lane without claiming Keychain
identity. `quarantine-api-key` gives an unresolved `.p8` a protected
account-level recovery lane without replacing a canonical credential or
advancing recovery state. `devrules apple signing-artifact audit` fails while
Downloads still contains profiles, public certificates, `.p12`/`.pfx`, or
`.p8`, so a build cannot hide unfinished artifact custody. Run
`node scripts/apple-signing-artifact-selftest.mjs` for
conflict, permission, duplicate, traversal, dry-run, and residue coverage.
Historical profile reconciliation may add `--archive-only` to retain lineage
without reinstalling an obsolete profile into Xcode.

`devrules repo carry-over --repo . --fetch [--apply]` observes local dirty work,
branches, stashes and open PRs. Its Git-private ledger preserves missing and
changed observations with separate remote-copy and release-disposition fields.
`--input <decisions.json>` records reviewed retain/candidate/released decisions;
it never merges or publishes. See `workflows/git-multi-device-sync.md` for the
input contract and the distinction between local preservation and remote backup.
Run `node scripts/git-carry-over-selftest.mjs` for persistence, stale revisions,
Draft protection and exact annotated-release inclusion checks.

`work-receipt.mjs` records one device-private, concise receipt after a completed
executable change. `record` reads a temporary JSON input and defaults to dry-run;
`--apply` writes an owner-only file under
`~/.local/share/devrules/work-receipts/`. Receipts keep a hashed project
identity, repository-relative changed paths, verification outcomes, and bounded
redacted text—never raw transcripts or full logs. `list`, `search`, and `show`
provide local retrieval, and the retrospective pipeline uses nearby passing
receipts as corroborating verification evidence. See
`templates/devrules/work-receipt.template.json`.

A non-trivial bounded code review may add the optional normalized `review`
object documented by `workflows/code-review.md`. It stores only a target-kind
enum, selected attention-lens IDs, aggregate finding-outcome counts, and a
`sufficient|limited` coverage label. Unknown fields are discarded; code,
prompts, comment bodies, project-specific rule text, and private paths never
enter this telemetry.

`devrules lifecycle overview` projects current Project Truth, Git, managed
Agent work, and phase handoff state without writing. For a real long-horizon
recovery, `devrules lifecycle observation start|finish` can explicitly record
one device-private, content-free measurement under
`~/.local/share/devrules/lifecycle-observations/`; `summary` reports aggregate
recovery duration, consulted-material count, clarification/repeated-question
counts, recovery and continuation outcomes, next-action disposition, and
friction enums grouped by devrules version. The observation contract stores a
hashed repository identity and never stores prompts, transcripts, paths, or
project content. Finish input follows
`templates/devrules/lifecycle-observation-finish.template.json`.

`devrules browser observation record` optionally stores one content-free,
device-private observation for a meaningful browser-backed flow under
`~/.local/share/devrules/browser-execution-observations/`; routine page visits
do not require it. Input follows
`templates/devrules/browser-execution-observation.template.json` and is rejected
if it contains URLs, page text, prompts, identities, screenshots, or arbitrary
extra fields. The record keeps only route/lane classes, duration and bounded
counts, stall/fallback signals, verification, cleanup, a hashed project
identity, and the devrules version. `summary` reports descriptive version
cohorts and never authorizes retry, fallback, termination, or workflow change.
Before a navigation or recovery retry, `devrules browser observation guard`
can classify one enum-only baseline/current landmark read as `continue`,
`pause-and-inspect`, `awaiting-user-presence`, or `stop-preserve`. It is an
advisory circuit breaker: it performs no browser/process/storage mutation and
does not impose a universal retry quota. Version mismatch, app crash,
persistent modal, and unchanged-transition signals produce a stop result that
requires one fresh changed-state read before the same transition can resume.
Input follows
`templates/devrules/browser-transition-guard.template.json` and contains no
URL, page text, account identity, cookie, credential, or raw log.

For a persistent page with a recent incident, the optional
`devrules browser observation preflight` command applies the same enum-only
contract before a risky transition. It permits the first attempt and one retry
only when a fresh landmark proves changed state; an unchanged repeat returns
`stop-preserve` with `unchanged-retry`. Every guard also returns a
machine-readable `retryDisposition` (`single-transition`,
`single-transition-after-change`, `one-bounded-readback`,
`blocked-until-user-presence`, or `blocked-until-changed-state`) so an adapter
can stop or resume without parsing prose. The preflight is advisory and
performs no browser, process, storage, or profile mutation. Its input follows
`templates/devrules/browser-transition-preflight.template.json`.

Before entering a deep route, the optional
`devrules browser observation health` command performs the same decision with
one bounded storage-probe state. `healthy` continues with a passed probe;
`failed`/`timeout`, a session downgrade, or an unchanged repeat returns
`stop-preserve`; `not-run` and `unsupported` continue normally so a missing
probe is not a hard gate. Its enum-only input follows
`templates/devrules/browser-transition-health.template.json`; it never reads or
stores URLs, page text, credentials, cookies, database records, or raw logs.

`devrules capability adoption plan|inventory|audit|compare|cutover|observe|review|migrate`
owns the Agent-neutral lifecycle for project-level packages, plugins, Skills,
MCP servers, and connectors. The project authority is
`devrules/memory/external-capability-adoptions.json`; Pi installation remains a
host adapter and reads back the same planned registry digest. Behavioral events
collapse immediately into owner-private daily aggregates under
`~/.local/share/devrules/external-capability-observations/`; only explicitly
accepted, bounded cases or aggregate snapshots enter the project registry.
Review output is candidate-only and cannot promote shared devrules behavior.
For the five fixed Pi studies, `compare` emits one privacy-safe, digest-bound
per-project receipt that joins the canonical Pi E3 capability slice with exact
legacy/namespaced surface ownership, disabled compatibility aliases, reviewed
source/rollback identity, adoption state, global overlap, and cutover blockers.
It is read-only and cannot turn readiness into removal authority.
`cutover` remains dry-run unless `--apply` is paired with the exact current
comparison digest. It removes one project package per transaction, keeps a
minimal owner-private rollback record, proves settings/package/global readback,
fresh Pi reload and the package's representative clean-profile E3 smoke, then
marks the adoption `superseded`. A failed check restores the pinned source and
original package entry/order; user/global settings are never a mutation target.

`devrules capability sidecar plan|realize|inventory|audit` separates a shared
Git-synchronized sidecar intent from its device-private realization. The
`external-capability-sidecar-contract-base.mjs` and
`external-capability-sidecar-command-base.mjs` modules contain the verified
record and command core; their public wrappers revalidate canonical source
identity, device IDs, checkout paths, and symlink-safe write targets.
`external-capability-sidecar-selftest-base.mjs` exercises the core behavior and
`external-capability-sidecar-selftest.mjs` adds fail-closed boundary cases. On
macOS the fixtures resolve the system temporary-directory alias first so the
tests reach the task-owned path components. These commands install and execute
nothing, and local enablement never grants runtime authority.

`external-capability-repository.mjs plan|record|discover` handles explicit
repository-research provenance and bounded task discovery. Its intake, store,
and Sidecar bridge modules validate source-bound capability cards, preserve
private scope and exclusions, and register only candidate intent through the
existing Sidecar owner. Per-record locks protect writes; compatible catalog
refresh occurs in memory and retains exact realization validation. Three focused
selftest files cover intake, cross-scope discovery, registration and byte preservation; they
do not prove native Agent activation or actual downstream tool use.

`devrules module catalog|resolve|projection|audit|compile` exposes the static
DevRules Capability Module Engine. Authored manifests live under
`modules/<module-id>/module.json`; they declare repository resources,
dependencies, bounded policy requirements, host projections, conformance,
origin, and optional Skill/MCP/workflow/connector interfaces. The compiler
rejects unknown executable fields, unsafe paths/symbolic links, unknown
capabilities, duplicate owners, cycles, target collisions, missing projected
imports, and stale digests. `resolve` returns only the requested dependency and
capability slice and suppresses a devrules adapter when current host-native
evidence meets the declared floor. `projection` is plan-only. `compile` is the
only mutating action and can update only engine-owned repository compatibility
artifacts; it never installs external code, starts an MCP server, writes an
Agent home, reads credential values, or mutates a provider. Existing host
installers retain marker/readback/recovery ownership. See
`workflows/capability-module-engine.md` and `modules/README.md`.

`devrules capability lifecycle inventory|audit|observe|review` owns the
field-effect maturity of promoted capability implementations without replacing
the host E0–E3 registry or external-dependency adoption records. The source
catalog binds an implementation revision/runtime identity, Agent-neutral owner,
release/rollback identity, and per-capability `monitored|proven|revise|native-map|retired`
state. `observe` is dry-run by default and accepts only the content-free event
template; apply collapses it into a symlink-safe 0700/0600 daily aggregate under
`~/.local/share/devrules/capability-lifecycle-observations/`. Events from an old
package or stale implementation revision are ignored. `review` is read-only and
candidate-only; there is deliberately no lifecycle transition/promote command.
See `references/capability-evolution.md`.

`devrules review create|list|get|recover|request|annotate|request-revision|revise|resolve|accept|handoff|claim|execute|close|cancel`
exposes the Agent-neutral structured-review protocol. State mutations are
dry-run unless `--apply` is present. Records live in owner-private device state,
bind exact repository/artifact/revision digests, reject credential-like
content, and recover by stable ID. Ordinary quality review remains
Agent-reviewable; only protected decision classes require a user/project owner.
The Pi adapter uses `/devrules-review` and mechanically blocks non-read-only
planning effects before execution.

`scripts/devrules-lib/project-memory/` owns the host-neutral `memory.project@1`
contract: it discovers canonical project memory, builds a bounded authority-
labelled loadout, and stores sanitized candidate bundles in a private 0600 file
keyed by a hashed project identity. Writes are locked, atomic, bounded, and
idempotent; another project cannot retrieve them, and Project Truth is never
mutated automatically. Pi exposes namespaced status/search tools and injects
the loadout before every turn. `devrules memory bridge --repo <game> --input
<project-observation.json>` adds the `game.production@1` domain profile without
adding another memory engine: it revalidates exact plan, runtime, evidence,
build, project, privacy, size, expiry, and source-digest boundaries, then writes
only a candidate-only device-private bundle. Replays are idempotent, expired or
explicitly superseded domain candidates leave active retrieval without being
deleted, and generic reflection cannot erase their domain identity.
`devrules memory packet --repo <game> --task <runtime-task-id>` is the read-only
retrieval surface for that profile. It verifies that the operational task still
projects the accepted plan, derives or validates one of the six task lanes, and
injects only active candidates whose lane and focused task/package/artifact
subjects match. The deterministic packet keeps plan-owned facts in a stable
prefix and places live runtime, independently verified evidence, and
candidate-only memory in a bounded tail. `--lane runtime-performance` is an
explicit compatible specialization for tasks whose content domain admits
performance work; a lane/subject form supports bounded non-task inspection.
Insufficient budgets fail before plan facts are truncated, while evidence and
memory tail truncation remains visible in structured retrieval counters.

`scripts/devrules-lib/context-management/` owns the host-neutral reversible
handoff packet (`handoff.mjs`) and predictive working-set assessment
(`capacity.mjs`) as well as the existing historical-block contracts.
`context-handoff-selftest.mjs` verifies exact source/workspace recovery,
counter retention and integration into the existing phase-handoff transaction.
`context-efficiency-selftest.mjs` protects matched-work economics under
`devrules-lib/context-evaluation/efficiency.mjs`. The public read-only
`context handoff-build`, `handoff-check`, `capacity` and `efficiency` commands
are specified in [the handoff contract](../docs/context-handoff-efficiency.md).
`lifecycle handoff refresh` updates a changed canonical snapshot for one already
confirmed successor without recreating or messaging it.
The same transaction supports safe-boundary `same_phase` recovery with a
structured packet, unchanged objective/phase and `acceptance=null`. Missing
creation retains the original executor; ambiguous creation is not repeated.
`devrules-lib/pi-context-rotation-port.mjs` binds an embedding host's actual Pi
SDK session to the same transaction; `pi-context-rotation-supervisor.mjs` attaches
native settled-event execution using observed context capacity. The opt-in
`pi-context-rotation-runtime-smoke.mjs --run` executes installed Pi sessions,
real tools, the native Goal extension and interruption recovery against temporary
files with a deterministic local provider. `goal-execution-transfer-selftest.mjs`
checks bounded Goal state preservation and retired-owner exclusion in source and
generated DSH. Default native CLI/Desktop binding and empirical efficiency remain
separate acceptance criteria.
`pi-context-rotation-cli.mjs` executes a Goal-absent native CLI successor with
exact model and owner readback; its short-lived executor cannot retain an active
Goal. `pi-context-rotation-runtime-fixture.mjs`
shares the local test provider across SDK/CLI runs; it executes no tools itself.
`pi-context-rotation-runtime.mjs` adopts the retained live SDK successor after
each accepted continuation and reattaches supervision. Exact completed receipts
support native-file recovery without replaying the first action.
Pre-invocation binding failure retains a paused successor via `getHeldOwner()`
without completing the continuation; new user instructions forbid stale adoption.
`pi-context-rotation-chain-smoke.mjs --run --recover` proves two successive
native replacements, Goal/counter continuity, and SDK runtime reconstruction
with no duplicate repair or extra session. This binding requires the retained
SDK lane; a short-lived CLI continuation is a separate capability.
The real-source pilot repeats each task at optional growing `contextLevels`
and verifies source files before execution/entry and after recovery.

`context-rollout-observe.mjs` produces metadata-only observations from explicit
native rollout files. `context-recovery-live-pilot.mjs` is a separate, explicit
`--execute` foreground experiment over private real-task recipes; its
`devrules-lib/context-evaluation/{codex-rollout,native-codex-client,recovery-pilot}.mjs`
owners pin the native model, use ephemeral read-only threads, grade independent
fact oracles and preserve missing compaction costs. The
`context-recovery-pilot-selftest.mjs` challenges these evidence boundaries;
none of the experiment surfaces enables automatic rotation.

The same directory owns the host-neutral reversible
historical-block and automation contracts. It combines live context usage,
message/character thresholds, and continuity pressure, then automatically
selects the oldest complete turns at Pi `agent_settled`/prompt boundaries. One
structured, memory-aware summary becomes both a reversible Pi block and a
candidate-only project-memory bundle. Source messages remain recoverable in
the host session; manual compression still protects the latest user turn and
all paths preserve tool-call/result pairs. Pi native threshold/overflow
compaction remains active but uses the same memory-aware summary contract. The
four namespaced context tools plus `/devrules-context` remain available for
inspection and bounded recovery; `--devrules-context-auto off` disables only
automatic block creation. Codex retains native compaction and never delegates
transcript rewriting to DevRules; its managed hooks may rehydrate one exact,
verified `game.production@1` task packet on explicit task prompts or unique
resume/compact state. Ordinary startup, generic prompts, ambiguous tasks, and
ambiguous lanes fail closed without game injection. There is no daemon,
provider-specific delegate, background update, or automatic truth promotion.
`devrules context telemetry --input <pi-session.json|jsonl>` is a separate,
read-only cold path that aggregates the existing compression/cache receipts.
It never emits source messages, summaries, model identifiers, paths, or source
digests, and it keeps usage scopes separate so prepared-observation cost is not
misreported as a main-request cache-hit ratio. `devrules context benchmark
--input <context-memory-benchmark.json>` deterministically scores content-free
experiment observations for continuity, critical-fact recall, memory precision,
staleness/contradiction, recovery, context efficiency, authority violations,
latency/cost, and optional game outcomes. The benchmark evaluator does not run
an Agent or turn a synthetic fixture into product-quality evidence. `devrules
context experiment --input <suite.json> --execute --agent pi --model
<provider/model>` runs an explicitly authorized, tool-free, extension-free,
ephemeral A/B/C/D suite and retains only counts, output digests, parse state,
usage, latency, and deterministic scores. The repository's bounded six-lane
acceptance runner is `scripts/context-game-real-agent-experiment.mjs`; it
compares a generic task and a composite production/gameplay/asset-art/runtime-
performance/playtest-QA/engine-graph task without persisting raw prompts or
model answers.
The focused kernel, adapter, and real-Pi persistence/projection/reload checks are:

```bash
node devrules/scripts/project-memory-selftest.mjs
node devrules/scripts/game-production-memory-selftest.mjs
node devrules/scripts/game-context-packet-selftest.mjs
node devrules/scripts/pi-project-memory-extension-selftest.mjs
node devrules/scripts/context-management-selftest.mjs
node devrules/scripts/context-evaluation-selftest.mjs
node devrules/scripts/context-game-real-agent-experiment.mjs --execute --model <provider/model> --thinking low --json
node devrules/scripts/pi-context-management-extension-selftest.mjs
node devrules/scripts/pi-context-management-runtime-smoke.mjs
```

`behavior-evaluation-contract-selftest.mjs` covers the inert, domain-neutral
behavior-evaluation contract under `devrules-lib/context-evaluation/`: closed
suite/trial schemas, deterministic final-state and forbidden-effect grading,
sanitized adapter degradation, and small-sample statistics. The companion
`behavior-eval-doctor.mjs` is a read-only admission check for a separately
authorized live run; it rejects CI, reused run roots, and roots inside the
operator home or current worktree, and it never launches an Agent.

`scripts/devrules-lib/web-acquisition/` owns WEB-001 search, fetch, check, and
retrieve semantics. Every result carries backend/fallback/provenance/egress/
cache/truncation metadata; search summaries are explicitly non-proof and claim
judgments bind passage IDs, offsets, and hashes. Public direct fetch pins a
validated DNS address and revalidates every redirect; private/reserved targets,
unbounded bodies, implicit hosted processing, browser cookies, and implicit
authenticated caching fail closed. The default response cache is bounded and
session-ephemeral; the optional authenticated cache is a symlink-safe private
0700/0600 store. The first search adapter uses Brave's verified official v1
interface and truthfully degrades when no credential is configured.

`source-acquisition-receipt.mjs` and
`devrules-lib/source-acquisition-receipt.mjs` compile and revalidate a
content-addressed identity/completeness receipt when an exact external URL is
gated, failed, or substituted. The receipt never performs acquisition itself;
`source-acquisition-receipt-selftest.mjs` covers X object identity, generic-web
host/path identity, historical substitution, shell responses, and tampering.

Pi composes `pi-web-capability-extension.ts` and exposes only
`devrules_web_search`, `devrules_fetch_content`, `devrules_source_check`, and
`devrules_get_search_content` during shadow migration. The four legacy aliases
require a post-removal unclaimed ownership readback and remain disabled in the
global adapter. The real runtime smoke installs no legacy package and exercises
all four operations plus an SSRF negative in an isolated Pi profile.

`scripts/devrules-lib/computer-use/` owns Agent-neutral browser and desktop
control behind `devrules computer`. The browser lane launches a dedicated
Chrome profile over DevTools Protocol with no extra dependency; the macOS lane
compiles a local Swift Accessibility/CGEvent helper on first use and refuses
credential and security-settings apps; the goal loop asks TypeSafe Jev for one
offered-key decision per step and stops before irreversible targets. Pi composes
`pi-computer-use-extension.ts` (`devrules_browser`, `devrules_desktop`,
`devrules_computer_goal`); other Agents receive the managed `computer-use`
Skill. `computer-use-selftest.mjs` is offline; the runtime smoke installs the Pi
projection into a clean profile and drives real headless Chrome. See
`docs/computer-use.md`.

`scripts/devrules-lib/orchestration/` owns the Agent-neutral governed
orchestration contract. A versioned JSON DAG declares bounded nodes,
dependencies, schemas, effects, allowed paths, exact capabilities/tools, and
graph/node token and time budgets. Compilation rejects cycles, unknown fields,
unsafe schema forms, arbitrary executable source, and resource requests beyond
the device-derived ceiling. The private journal binds run, session, repository,
task, and graph digests; exact resume revalidates independent successful nodes,
while explicit graph revision invalidates changed nodes and their descendants.
Workspace writes require the Git-worktree adapter, remain inside declared
paths, produce a bounded patch receipt, and clean the detached worktree without
changing the parent checkout. Run success never equals owner acceptance.

Pi composes `pi-declarative-orchestration-extension.ts` and exposes the single
namespaced `devrules_orchestration` tool. Worker sessions have an exact custom
tool closure and no ambient extensions, Skills, prompts, context, or built-ins;
the adapter is a gap filler for host capabilities Pi does not provide natively,
not a universal JavaScript workflow VM. Codex and Claude Code use their native
lanes capability by capability where current E2 evidence exists, and route only
remaining contract gaps through explicit degraded or adapter paths. The
contract, Pi harness, real Pi concurrency smoke, and native mapping probe are
replayed by `orchestration-contract-selftest.mjs`,
`pi-declarative-orchestration-extension-selftest.mjs`,
`pi-declarative-orchestration-runtime-smoke.mjs`, and
`native-orchestration-mapping-selftest.mjs`.

`xcode-verification-plan.mjs` turns an explicit project/workspace, scheme,
Simulator or physical-device UDID, tier, and test filters into one
`build-for-testing` command followed by reusable `test-without-building` lanes.
It fixes DerivedData at `<repo>/.build/devrules/xcode-derived-data` and nests
`artifact-run` inside each admitted `heavy-run`, so the live cache-runner PID
owns heartbeat and release for the actual Xcode child. It writes each keyed
attempt's build, test, and UI-test `.xcresult` to a distinct digest-suffixed
path under `<repo>/.build/devrules/evidence/<task>/`, passing each path to
`xcodebuild -resultBundlePath`. Use a fresh attempt key for every retry. The
plan rejects external, task-, UUID-, or timestamp-specific cache alternatives.
`swiftpm-verification-plan.mjs`
similarly emits one `swift build --build-tests` followed by any number of
`swift test --skip-build` filters against the project's stable `.build` cache.
Focused and broad plans also require project/task/attempt identity and emit the
`ios-heavy` claim, heartbeat, and outcome-specific release commands. The plan
starts no Xcode process: callers must inspect the applied claim and proceed only
when `startAllowed` is true; exit 75 queues the attempt without polling.
It is plan-only and never takes Simulator foreground ownership. Physical plans
use `devicectl` JSON preflight, `platform=iOS,id=...`, and process-bounded
`caffeinate -i`; they do not unlock, trust, pair, or change device settings.
The plan also emits a post-build `devrules apple app install` dry-run/apply pair
so explicit development `.app` installation follows the single canonical App
replacement policy on either destination.

`devrules apple physical-device audit` validates a repository-relative,
candidate-bound real-device receipt at `compatibility`, `session`, or
`candidate`. A passed candidate audit emits narrow adapters for TestFlight QA,
Apple Launch G8, and project full-audit external gates. The command is
read-only and rejects durable UDID, serial number, passcode, password, or
tester-email fields. `apple testflight record-qa --receipt <path>` imports that
same exact-Build receipt into the existing TestFlight QA state machine.
`devrules-lib/hooks.mjs` keeps compatibility-registry derivation and legacy
metadata normalization out of the main CLI. `routing/root.json` and the domain
manifests are the single authored shared catalog; `devrules/hooks/hooks.json`
is generated compatibility output that initialization may filter for older
project runtimes.

`devrules-lib/runtime-location.mjs` owns the device-local locator, validation,
configuration, and launcher installation. `devrules-lib/runtime-launcher-source.mjs`
owns the self-contained stable launcher, including recovery after the prior
template path becomes unavailable. `devrules-lib/workspace-runtime.mjs` owns
workspace path identity, explicit template-binding comparison, and offline-root
status so the main CLI does not duplicate or grow those contracts.

Read scope:

- Git metadata and candidate source files in the requested repository;
- project-local `devrules/config.json`;
- `$CODEX_HOME/AGENTS.md`, Codex/Cursor `hooks.json`, Claude Code
  `settings.json`, Pi `AGENTS.md`/`settings.json`/managed extension, managed
  hook assets, and
  the device runtime locator profile.

Write scope:

- `code-health.mjs`: none;
- `global-devrules.mjs --apply`: only its marked Codex/Pi `AGENTS.md` blocks,
  managed Codex/Cursor/Claude Code hook command entries, Pi's named extension
  and exact skill exclusion, the named hook assets,
  their routing and repository-activity cores, and
  `device-maintenance-bootstrap-core.mjs`;
- `idle-resource-maintenance.mjs install-agent --apply` / `ensure-agent
  --apply`: the per-user macOS
  LaunchAgent or Windows Task Scheduler entry plus its generated wrapper and
  logs under `~/.config/devrules`; `apply --apply` removes only planned aged
  build/cache paths after a process-activity re-check and safely unowned
  Simulator resources;
- `idle-resource-maintenance.mjs process-claim|process-heartbeat|process-release
  --apply`: only the lock-protected, atomic device-local managed-process
  registry under `~/.config/devrules/`; `process-cleanup --apply` sends a
  graceful signal only to proven orphan process-group leaders;
- `run-selftests.mjs`: temporary test fixtures and runner-owned child process
  groups only. It checks process-slot admission once before the serial batch,
  isolates POSIX children into exact groups, cleans those groups on a true
  operation deadline or interruption, and fails a nominally successful test if
  descendants remain after its direct child exits. The default per-test
  deadline is five minutes; the measured broad `devrules-sync-selftest.mjs`
  integration lane receives fifteen minutes, while an explicit `--timeout-ms`
  remains authoritative for every selected test;
- `idle-resource-maintenance.mjs priority-set|priority-clear --apply`: only the
  lock-protected, atomic device-local project priority/lifecycle registry under
  `~/.config/devrules/`; automatic activity scoring remains read-only;
- `idle-resource-maintenance.mjs lane-configure|lane-claim|lane-heartbeat|lane-yield|lane-release
  --apply`: only the lock-protected, atomic device-local execution-lane
  registry under `~/.config/devrules/`; it starts no child process and sends no
  notification;
- `idle-resource-maintenance.mjs artifact-claim|artifact-heartbeat|artifact-release
  --apply`: only the lock-protected, atomic device-local task-artifact registry
  under the platform user's devrules config directory; `artifact-cleanup
  --apply` removes only exact reclaimable descendants after apply-time
  ownership, boundary, and identity revalidation; `artifact-audit` is always
  read-only even when a threshold trigger is present; `artifact-coverage` is a
  bounded Git-tracked read-only diagnostic; `artifact-run --apply` additionally
  creates or reuses only the declared exact descendant and executes only the
  explicit child command after `--`;
- all `*-selftest.mjs` suites: temporary directories only.

## macOS Keychain Search-List Health

`node scripts/macos-keychain-search-list.mjs --json` is a read-only diagnostic
for the per-user macOS Keychain search list. It reports whether the canonical
login keychain is present, first, and the user default, and detects the known
malformed login-keychain alias plus duplicate entries. It never unlocks a
keychain or reads a credential value.

`--apply` is the explicit device-local repair. It preserves every unrelated
unique keychain, moves the canonical login keychain to the front, removes only
the recognized malformed/duplicate login entry, restores the login keychain as
the default, and verifies fresh state. Non-macOS hosts return `unsupported`.
Use it through `workflows/macos-credential-prompts.md`; application-item ACL or
partition-list repair remains a separate one-attempt user-presence operation.

## Developer-Service Credential Interface

`devrules services credential` is the narrow exception to the generic rule
that devrules maintenance scripts do not modify credential stores or
environment files. It resolves one exact structured `credentialRef` from the
existing non-secret account registry.

Read scope:

- the selected account record and automation profile;
- non-secret macOS Keychain item presence, the selected GitHub CLI secure
  profile, or another protected runtime/tool/external-manager locator;
- for materialization, the exact repository, target-file shape, existing
  content, and `git check-ignore` result.

Write scope with `--apply`:

- `store`: one macOS Keychain generic-password item under service
  `devrules.developer-service-credentials.v1`, using the logical
  `credentialId` as its account key; an existing item requires `--replace`;
- `exec`: no durable write by devrules; one allowlisted child receives the
  credential as process environment or a task-owned `0600` protected file that
  is removed on exit;
- `materialize-env`: one credential-ID-managed block in an exact
  repository-local, Git-ignored regular file with mode `0600`;
- `clear-env`: only that managed block, removing the file only when no other
  content remains.

New protected-file and environment-file activation currently requires a POSIX
host where owner-only mode `0600` is verifiable. Windows fails closed until a
verified user-only ACL adapter exists, while `clear-env` remains available to
remove an existing managed block.

The command never accepts a secret as a CLI argument, never prints one, and
never exposes a raw-value `get` command. `store` uses the native hidden Keychain
prompt or a verified direct-ingestion adapter and stops after one timeout,
denial, or authentication failure. On non-macOS platforms,
`system-keychain` reports unsupported rather than creating a plaintext
fallback. A `tool-profile` locator shaped as `gh:<hostname>:<login>` uses the
verified GitHub CLI adapter to derive the selected secure profile in memory for
one process without changing the global active account. Other tool profiles
and external secret managers remain in their native adapters;
`runtime-environment` represents a protected host/CI injection, not a durable
environment-variable store.

The hidden Keychain prompt accepts one line. Structured references default to
`storage.encoding: utf8`; multiline file material declares `base64`, is stored
as one unwrapped encoded line, and is decoded only inside the bounded
activation path. Base64 does not weaken the requirement that the backend itself
be encrypted.

`exec --credential-env-file .env.local` is the account-specific compatibility path. It
loads only the runtime variable named by the selected profile, requires the
file to be Git-ignored and repository-local, enforces `0600` on POSIX, and
narrows `GITHUB_TOKEN_<ACCOUNT>` to child-only `GH_TOKEN`. Account source names
never include project suffixes. The local file is plaintext protected by
filesystem permissions, not an encrypted credential store.

All mutations default to dry-run and require `--apply`. Applied `exec` does not
support `--json` because the child owns stdout. Do not run environment dumps or
verbose auth diagnostics inside the credential-bearing child.

Verification:

```bash
node devrules/scripts/developer-service-credentials-selftest.mjs
```

The self-test uses only synthetic values, a temporary Git repository, a
runtime-environment fixture, and an injected in-memory backend. It never reads
or writes the user's real Keychain. It covers dry-run storage, status,
process injection, protected-file cleanup, managed `.env.local`
materialization/idempotence/clear, CLI passthrough, account namespace
validation, safe Keychain argument shape, and unsupported-platform failure.

## Apple App Store Launch Kit

`devrules apple launch` reads one explicit repository and one release-scoped
plan under `docs/app-store/releases/<candidate-id>/`. It scans local project
facts, validates evidence and volatile Apple policy limits, checks screenshot
format/dimensions/alpha and exact-build provenance, derives G0-G10 readiness
gates, and renders deterministic local drafts under that candidate's
`generated/` directory. The checked-in JSON Schema is enforced before scan,
render, or audit.

Read scope:

- the selected launch plan and its repository-relative evidence/assets;
- Git HEAD and working-tree state;
- one explicit XcodeGen target/configuration in an unambiguous `project.yml` or
  `project.yaml` anywhere in the selected repository (including nested native
  project roots), plus schemes, localizations, entitlements,
  privacy manifests, developer-services inventories, App Store assets, and
  legal sources in the selected repository.

Scanner v1 does not establish readiness from `.pbxproj`, workspace-only,
ambiguous target matches across generator files, incomplete, or unresolved
settings. The workflow remains reusable, but unsupported project formats fail
closed until another adapter supplies equivalent project facts. Target and
scheme are separate plan fields and are never inferred from one another. The
XcodeGen adapter discovers project definitions through a separate
directory-bounded walk; hitting the broader asset-inventory file cap is
reported as `inventoryTruncated` but cannot hide a root or nested
`project.yml`, and it never attests that the omitted asset inventory is
complete.

`generate-legal-site.mjs --check` is the local legal-publication source gate.
It deterministically compares eight locales × four routes and the copied app
icon against current resources, rejects missing or unexpected route files and
AppleDouble/desktop metadata, and never deploys. `--apply` regenerates only the
owned route files and strips only known metadata debris.

`apple-app-review-guideline-coverage.mjs check` compares a dated live-DOM
clause snapshot with only the Clause column of a project matrix. It expands
numeric ranges, rejects malformed/duplicate snapshots, and fails when any live
clause is missing. The snapshot records normalized-reader omissions so dynamic
policy content cannot disappear silently behind one extraction surface.

```bash
node devrules/scripts/apple-app-review-guideline-coverage.mjs check \
  --snapshot <app-review-guideline-snapshot.json> \
  --matrix <guideline-matrix.md>
node devrules/scripts/apple-app-review-guideline-coverage-selftest.mjs
```

Write scope:

- `init --apply` creates one missing launch plan and never overwrites it;
- `scan --apply` and `render --apply` write only the selected candidate's
  generated directory plus its provenance state;
- `render --apply` removes only obsolete, unchanged files that its provenance
  state proves were generated for that candidate;
- generated-file drift or an unowned existing target blocks the entire write.

The command never reads secret values or calls Apple, RevenueCat, a browser, or
an upload tool. It never saves metadata, privacy answers, prices, regions,
tester changes, review actions, or release actions. Those remain in the Apple
coordinator with separate approvals and readback.

The launch plan can enable complete screenshot localization as an explicit
owner policy: `screenshots.coveragePolicy` expands release locales across the
required iPhone/iPad classes and requires native review for each set. G5
separately requires legal native review and public-route readback; G6 requires
provider-backed subscription-level alignment; G9 requires every declared
physical device family for new-app/Information Needed evidence.
G9 also rejects unresolved bracket, angle, template, and bare placeholders in
all reviewer-facing completion fields; non-empty text alone is not submission
readiness.
Age-rating readiness likewise requires current capability-question answers and
provider-derived OS/region ratings; a historical label or source-only feature
inventory cannot close M09/G5.

### Launch Kit module map

Use the narrowest module that owns the question:

- `apple-app-store-launch-command.mjs` coordinates `init`, `scan`, `render`,
  and `audit` without owning domain parsing or persistence.
- `apple-app-store-launch-schema.mjs` validates launch plans against the
  checked-in schema.
- `apple-app-store-launch-project-facts.mjs` is the XcodeGen scanner adapter.
- `apple-app-store-launch-repository.mjs` owns repository-relative path safety,
  Git source fingerprints, and PNG/JPEG inspection.
- `apple-app-store-launch-generated.mjs` owns generated-package provenance,
  conflict preflight, pruning, and atomic writes.
- `apple-app-store-launch-artifacts.mjs` renders deterministic reader-facing
  and machine-readable drafts.
- `apple-app-store-launch-plan.mjs` creates the conservative initial plan.
- `apple-app-store-launch-validation.mjs` owns pure validation primitives;
  `apple-app-store-launch-evidence.mjs` owns evidence binding and freshness.
- `apple-app-store-launch-project-validation.mjs` owns local project/reference
  and screenshot validation.
- `apple-app-store-launch-release-gates.mjs` owns G5-G8 release evidence;
  `apple-app-store-launch-approval-gates.mjs` owns the separately authorized
  G9-G10 submission and public-release decisions.
- `apple-app-store-launch.mjs` coordinates G0-G10 and remains the stable public
  import surface.

The self-test preserves one public entry point while routing canonical fixture
context, temporary repository construction, audit regressions, and command
regressions to focused `apple-app-store-launch-selftest-*.mjs` modules. Every
handwritten Launch Kit module stays within the shared code-health review budget;
new behavior belongs in the module that owns its side effect or gate contract.

Verification:

```bash
node devrules/scripts/apple-app-store-launch-selftest.mjs
```

## Apple App Store Product Page Creative Kit

`devrules apple creative` owns a project-local creative plan and deterministic
audit views for App Store screenshot-poster and App Preview campaigns. `init`
creates one missing plan and never overwrites it. `audit --stage capture`
turns missing current raw UI into a page-scoped `capture-needed` queue without
pretending that a final-output check is a capture action; it also turns missing
repository-local capture files into that queue. `audit --stage
preflight` fails closed before composition when product truth, first-three
conversion story, asset fitness, hero/claim causal fit, rights, or the visual
system is incomplete. `audit --stage final` additionally checks that every
confirmed page has current locale-matched capture evidence, plus
full/contact/thumbnail review, self-critique evidence, poster
dimensions/alpha/hashes, freeze integrity, preview facts, and reproducibility
artifacts.

Read scope is one explicit repository, one explicit plan, and final-stage
repository-relative evidence/output paths. `render --apply` writes only
deterministic audit JSON and Markdown under the selected campaign's
`generated/` directory. The command never captures UI, creates artwork, calls
an image provider, changes product code, or writes App Store Connect.

Verification:

```bash
node devrules/scripts/apple-app-store-creative-selftest.mjs
```

## Apple TestFlight Release Control

`devrules apple testflight` owns the portable build ledger, current-device test
panel, defect carry-forward, exact formal candidate binding, and four explicit
user approval gates. Project repositories store only instance state and
generated review views; the command implementation and policy remain in the
shared template.

- `apple-testflight-control-state.mjs` owns the pure state machine, validation,
  QA/defect carry-forward, candidate fingerprint, and approval sequencing.
- `apple-testflight-control-repository.mjs` owns repository-relative path
  safety, Git delta evidence, material hashing, and state persistence.
- `apple-testflight-control-render.mjs` owns deterministic Chinese device-test
  and release-review views.
- `apple-testflight-control-command.mjs` coordinates dry-run/apply commands.

Writes default to dry-run. `--apply` may write only the selected repository's
`docs/testflight/` state/views and candidate review view under
`docs/app-store/releases/`. It never archives, signs, uploads, submits, or
releases an Apple build.

Verification:

```bash
node devrules/scripts/apple-testflight-control-selftest.mjs
```

## i18n Project Integration

`devrules i18n` is the zero-dependency, provider-neutral entry point for
discovering, initializing, implementing, validating, and continuously
maintaining multilingual product support. `i18n-maintenance.mjs` is a
compatibility wrapper around the same command implementation.

Read scope:

- configured source roots/globs for user-facing copy;
- configured locale resources such as `.xcstrings`, `.strings`,
  `.stringsdict`, JSON/JSONC/YAML/ARB, gettext, and Android strings/plurals;
- previous generated and approved inventories under the configured report directory.

Write scope with `--apply`:

- `devrules/reports/i18n/source-units.json`;
- `devrules/reports/i18n/product-surface-tree.json`;
- `devrules/reports/i18n/content-diff.json`;
- `devrules/reports/i18n/translation-jobs.json`;
- `devrules/reports/i18n/validation-report.json`;
- `devrules/reports/i18n/runtime-evidence.json`;
- `devrules/reports/i18n/audit-report.json`;
- `devrules/reports/i18n/source-units.approved.json`.

Common loop:

```bash
devrules i18n discover --repo <repo> --json
devrules i18n init --repo <repo> --source-locale <source> --locale <target> --apply --json
devrules i18n surface --repo <repo> --json
devrules i18n scan --repo <repo> --apply --json
devrules i18n diff --repo <repo> --apply --json
devrules i18n plan --repo <repo> --apply --json
devrules i18n validate --repo <repo> --apply --json
devrules i18n evidence --repo <repo> --input <observations.json> --apply --json
devrules i18n approve --repo <repo> --apply --json
devrules i18n audit --repo <repo> --stage runtime --apply --json
node devrules/scripts/i18n-maintenance-selftest.mjs
```

Commands default to dry-run and never call translation providers or rewrite
product source/locale files. `init --apply` writes project i18n configuration;
other apply commands write configured reports. `plan` produces exact
source/resource implementation proposals for the Agent or a project-owned
translator after provider, credential, cost, batching, review, and apply
boundaries are explicit.

## UI Execution Integration

`devrules ui` provides a zero-dependency, project-native-first UI execution
loop. It distinguishes discovered materials from an explicitly active
project-native or universal-floor authority, builds the product surface
graph shared at the identity layer with i18n, and turns consistency or
anti-template signals into questions and source-located actions.

The consequence model is intentionally asymmetric:

- visual/taste heuristics are `guidance` and do not fail validation;
- ambiguous surface mapping is `review`;
- missing authority/Skill/task activation, unchecked hard intent constraints,
  incomplete scans, repository path escape, stale runtime evidence/approval,
  and locally configured `ui.blockingRules` protect their exact implementation
  or approval claim as `blocker`.

With `--apply`, the command may write `devrules/config.json` during explicit
initialization and configured files under `devrules/reports/ui/`. It never
rewrites product source, installs dependencies, replaces hooks, or chooses a
visual direction.

```bash
devrules ui discover --repo <repo> --json
devrules ui init --repo <repo> --dry-run --json
devrules ui init --repo <repo> --apply --json
devrules ui surface --repo <repo> --apply --json
devrules ui analyze --repo <repo> --apply --json
devrules ui plan --repo <repo> --apply --json
devrules ui validate --repo <repo> --apply --json
devrules ui contract --repo <repo> --input <task-contract.json> --apply --json
devrules ui activate --repo <repo> --input <activation.json> --apply --json
devrules ui evidence --repo <repo> --input <observations.json> --apply --json
devrules ui approve --repo <repo> --apply --json
devrules ui audit --repo <repo> --stage runtime --apply --json
node devrules/scripts/ui-maintenance-selftest.mjs
node devrules/scripts/ui-task-governance-selftest.mjs
```

Evidence observations use exactly one dimension (`visual`, `interaction`,
`motion`, `accessibility`, or `performance`) and include platform, surface IDs, state,
viewport/device, appearance, locale, method, result, and a repeatable command or
bounded evidence reference. Results are `pass`, `partial`, `fail`, or
`not_observed`; incomplete results remain recordable and need a useful
limitation or note. A command cannot satisfy visual coverage, a screenshot
cannot satisfy interaction or accessibility coverage, and static evidence
cannot satisfy material motion. Schema v4 also binds the task/activation
digests, runtime artifact/process/instance identity, complete-range coverage,
hard-constraint checks, perceptual variant comparison, and separate
producer/evaluator/gate roles. Wildcard coverage must declare
`coverageMode: "all_discovered_surfaces"`; focused work should prefer exact
surface IDs. A passing `visual_comparison` observation needs a repeatable
command or reference/current/diff artifacts. Approval counts passing coverage
only and binds source, design-authority, surface, analysis, and evidence
digests; any relevant change makes the old approval stale.

## Apple Accessibility Label Audit

`devrules apple accessibility audit` validates one project-owned App
Accessibility plan copied from
`templates/ops/apple-app-store-launch/accessibility-label-plan.template.json`.
It reads only the exact repository-relative JSON supplied through `--plan` and
writes nothing. The command is cross-platform Node.js and supports concise
human output or `--json`.

The `draft` stage validates current official Apple policy-source coverage,
provider-observed device scopes, common tasks, all nine feature assessments,
evidence classifications, approvals, candidate binding, and provider boundary.
The `submission` stage additionally blocks pending responses, Simulator-only
claims, incomplete common-task coverage, missing exact-candidate physical
evidence, unapproved scope/feature decisions, unauthorized publication, and
missing terminal device readback.

```bash
devrules apple accessibility audit --repo <repo> --plan <project-relative-json> --stage draft
devrules apple accessibility audit --repo <repo> --plan <project-relative-json> --stage submission --json
node devrules/scripts/apple-accessibility-label-selftest.mjs
```

## Production Readiness Validator

`production-readiness.mjs` validates a project-owned JSON record created from `templates/ops/production-change-plan.template.json`. It is zero-dependency, cross-platform, and strictly read-only.

Read scope:

- the exact JSON file passed with `--plan`.

Write scope:

- none; there is no `--apply` mode.

The three stages are cumulative:

- `design`: architecture, impact-derived risk, compatibility, migration, rollout, rollback/recovery, observability, and planned verification;
- `preflight`: passed checks, upgrade paths, restore/recovery evidence, production-scale evidence, release status, and risk-based approvals;
- `post-release`: preflight plus monitoring completion, migration reconciliation, and cleanup ownership.

Human output is concise by default; `--json` provides stable machine-readable findings. Exit code `0` passes, `1` means readiness findings, and `2` means CLI/file/JSON error.

Verification:

```bash
node devrules/scripts/production-readiness-selftest.mjs
```

The self-test covers passing all stages, risk understatement, missing compatibility, unsafe native/browser-local migration atomicity, missing rollout stop criteria, incomplete restore/check evidence, critical approvals, premature closure, starter-template placeholders, CLI JSON output, and template/Hook integration. It writes only to an OS temporary directory and removes its fixture.

## Design System Scripts

Independent from `devrules.mjs`: zero-dependency Node tools for the UI design subsystem (entry: `devrules/design-readme.md`). They read `design.config.json` (not the devrules OS `config.json`).

```bash
node devrules/scripts/design-sync.mjs             # DESIGN.md -> design-tokens.css / tailwind.design.json / design-tokens.json + stamp
node devrules/scripts/design-sync.mjs --check     # verify DESIGN.md and generated artifacts are in sync (pre-commit/CI gate)
node devrules/scripts/design-lint.mjs             # local DESIGN.md quality checks; --online explicitly selects the external CLI
node devrules/scripts/design-guard.mjs            # scan source for hardcoded UI values and placeholder/AI-flavored copy
node devrules/scripts/design-guard.mjs --inventory  # aggregate legacy hardcoded values for audits
node devrules/scripts/design-inventory.mjs --root . --json  # read-only screen/component/style debt inventory
node devrules/scripts/design-inventory.mjs --root . --out docs/ui-refactor --apply  # write inventory reports
node devrules/scripts/design-refactor-state.mjs --state docs/ui-refactor/design-refactor-state.json  # validate phase state
node devrules/scripts/design-style-library.mjs extract --source ../app --id proposed-style --json  # read-only evidence preview
node devrules/scripts/design-style-library.mjs list  # discover named shared styles
node devrules/scripts/design-style-library.mjs find --query <name-or-use-case> --json  # ranked named-style discovery
node devrules/scripts/design-style-library.mjs prepare-image --manifest <private-intake.json> --id <id> --name <name> --description <description> --out <workspace> --json
node devrules/scripts/design-style-library.mjs synthesize-image --workspace <workspace> --json  # reviewed analysis -> macro profile + Style DNA + image/UI/game-art prompts
node devrules/scripts/design-style-library.mjs apply --style <id-or-name> --repo ../target  # conflict-safe dry-run
node devrules/scripts/design-image-style-evaluation.mjs --json  # image/UI/game-art transfer acceptance corpus
node devrules/scripts/design-ui-reconstruction-evaluation.mjs --json  # screenshot-only UI reverse/reproduction corpus
node devrules/scripts/design-pattern-library.mjs list  # discover product shells, scenes, primitives, and experiments
node devrules/scripts/design-pattern-library.mjs apply --pattern <id> --repo ../target  # reusable-pattern dry-run
node devrules/scripts/design-selftest.mjs         # template-maintenance self-test over .selftest fixture
node devrules/scripts/design-hooks-selftest.mjs   # git hook install + pre-commit design gate self-test
node devrules/scripts/landing-page-selftest.mjs   # landing-page workflow and routing contract self-test
```

Declared deviation from the dry-run default: `design-sync.mjs` writes its outputs directly because they are declared generated artifacts — stamped, hash-verified by `--check`, and never hand-edited. Shared modules live in `scripts/design-lib/` (config / frontmatter / colors / report).

`design-inventory.mjs` and `design-refactor-state.mjs` are conservative automation for UI refactor planning. They do not rewrite product source. `design-inventory.mjs` writes reports only with `--out ... --apply`; otherwise it prints a summary or JSON. `design-refactor-state.mjs` validates a state JSON file and can optionally verify artifact paths with `--check-files`.

`design-style-library.mjs` implements the shared named-style lifecycle. `extract`
scans UI evidence and writes only to an explicit review workspace with `--apply`;
source repositories stay read-only. Image intake adds a private-to-public
redaction gate, reviewed per-image observation, deterministic multi-image Style
DNA, and separate image/UI/game-art prompt compilation. `publish` and `apply` also default to
dry-run, refuse overwrite conflicts, and require `--apply` for writes. The style
package contract and command examples are in `devrules/design-hub/styles/README.md`.

`design-pattern-library.mjs` lists and inspects the lighter reusable experience
pattern catalog. `apply` accepts only `maturity: reusable`, writes the selected
contract under the target project's `docs/design/experience/patterns/`, defaults
to dry-run, and refuses differing existing content. Complete Experience Packs
remain owned by `design-experience-library.mjs`.

`design-selftest.mjs` is read-only for the template tree. It runs from
`devrules/.selftest` so the fixture's `design.config.json` is resolved the same
way a real project resolves its root config, asserts that sync/lint pass and
guard catches intended violations while honoring allowlist and inline
suppressions, verifies the shared conditional product-architecture contract
and its risk-tiered design/technical routing, verifies style
extraction/publication/application safety in temporary directories, then
creates a temporary Git repo to verify
`devrules.mjs init` and `batch sync-template` propagate product architecture,
design roots, release identity, and the named-style library. The propagation
check expects `git` to be available on `PATH`.

`landing-page-selftest.mjs` is read-only and deterministic. It verifies the
shared conditional rule/workflow/brief/template set, explicit template
selection, Claim Ledger statuses, conditional SaaS modules, dedicated hook and
indexes, one-way routing into design/SEO workflows, and aligned
manifest/CLI/changelog release metadata. Subjective copy
quality and browser conversion behavior remain project-level verification.

## Project Showcase

`devrules showcase` (standalone: `project-showcase.mjs`) builds and checks a
repository's self-contained showcase page (`docs/showcase/`, or
`docs/system-showcase/` in the devrules source). Workflow:
[`../workflows/project-showcase.md`](../workflows/project-showcase.md).

| Action | Read scope | Write scope | Default |
| --- | --- | --- | --- |
| `facts` | target repository manifests, CHANGELOG, tags, tracked files | none | read-only |
| `init` | target repository | creates missing `content.json` and `README.md` only | dry-run; `--apply` writes |
| `build` | repository facts, `content.json`, devrules registry identifiers (privacy scan) | `index.html` only | dry-run; `--apply` writes |
| `check` | same as build | none | read-only; exit 1 when a versioned page is stale |

```bash
devrules showcase facts --repo <dir> --json
devrules showcase init --repo <dir> --apply
devrules showcase build --repo <dir> --apply
devrules showcase check --repo <dir> [--version x.y.z] --json
node scripts/project-showcase-selftest.mjs
```

`--json` prints one JSON document with `target`, `action`, `run`
(`dry-run`/`applied`/`read-only`), `status`, `mode` (`versioned`/`unversioned`)
and `issues`. Node only; identical on macOS and Windows.

## Adding Scripts

Before adding a script, read:

- `devrules/rules/script-governance.md`
- `devrules/workflows/devrules-script-automation.md`
- `devrules/templates/devrules/script-automation.md`

## Hidden Pi continuation smoke

`pi-workflow-liveness-runtime-smoke.mjs --run [--extension-root <installed-dir>]`
launches real Pi fixture sessions with a local deterministic provider, native
Bash tools and temporary parser files. Four premature endings cover generic
permission, options, a next-step plan and a repairable blocker. Each must repair
the file and pass the original failing check, with one original user entry and
one hidden continuation entry. Completion settles without another message.
It calls no external model, changes no login or device configuration, and retains
fixture evidence in a temporary directory. Windows needs Pi's configured Bash
runtime; Windows live execution and model decision quality are unverified.

## Hidden Codex continuation probe

`codex-hidden-continuation-live-probe.mjs --run [--binary <native-codex>]`
checks actual same-thread empty-input app-server continuation against a failing
synthetic parser. It retains local fixture evidence, uses the ambient login and
model, and starts only a foreground ephemeral test thread with hooks disabled.
One user message, no hookPrompt items and the original check passing are required.
It neither attaches to Desktop tasks nor proves that their Stop hooks can reach
this endpoint. Windows native execution and rendered UI visibility require
separate live evidence.

## Codex executor dispatch

`codex-conductor.mjs` (library `devrules-lib/codex-conductor.mjs`) runs one work
package per `codex exec` for a planner session: `dispatch`, `followup`, `accept`,
`show`, `progress` (live view of a running package), `runs`, plus `send` (queue into an existing session) and `status` (read
its Goal row and latest turn). Runs are recorded under
`~/.local/share/devrules/codex-conductor/runs/`, including the files that
actually changed by product/test/paperwork kind, with files dirty before the
run marked `preexisting`. The executor is told not to
commit; the planner accepts and commits. `codex-conductor-selftest.mjs` drives a
fake Codex binary through primary and isolated lanes, rework and acceptance.
See `workflows/codex-executor-dispatch.md`.

## Goal autonomy verification

`autonomous-development-continuation-selftest.mjs` checks versioned presence
admission, exact-authority reuse, bounded failure recovery, independent work and
dependent acceptance. `project-lifecycle-control-selftest.mjs` additionally
exercises receipt import, diagnostic/repair dispatch, handoff persistence and
unchanged-attempt suppression, including rewritten evidence-only reports.

`goal-autonomy-selftest.mjs`, `goal-autonomy-boundary-selftest.mjs`, and
`goal-orchestrator-autonomy-selftest.mjs` verify source-bound criterion admission,
exact scoped authority, replay integrity, retained safety gates and bounded
continuation. `goal-progress-circuit-breaker-selftest.mjs` replays immediate
human-presence suspension, the three-turn causal adaptation trigger, non-resetting
bookkeeping activity and bounded resets from new evidence or changed authority.
When product files are observable, only a product change resets the fuse;
receipt and evidence commits count as `paperwork-without-product-change`.
`goal/product-delta.mjs` owns that path classification and product-state digest;
`codex-goal-product-stall-selftest.mjs` checks it against a real Git work tree,
keeps the `hooks/goal-product-delta.mjs` copy identical, and replays the Codex
private Stop accounting and next-native-turn repair context after configured stall triggers. Counts alone cannot authorize a Goal status mutation.
`goal-orchestrator-selftest.mjs` checks that unresolved obstacles never invoke a
write-capable Executor.

### UI task evidence bindings

`devrules-lib/ui/task-evidence.mjs` binds task targets and criterion checks to
passing current artifacts; `ui/evidence.mjs` owns report integrity and acceptance.
`ui-task-governance-selftest.mjs` covers missed targets, unbound/partial proofs,
tampered records, constraint continuity and explicitly permitted self-review.

### Task playbook shadow experiment

Retired on 2026-09-27; see `docs/task-playbook-shadow/README.md`. No script remains.

### Read-only Intelligence Kernel

`intelligence-kernel.mjs` and `devrules intelligence` expose read-only assessment, snapshot, replay and activation gating. `devrules-lib/intelligence-kernel/` owns proposal contracts, repository provenance and deterministic deliberation. `intelligence-kernel-all-selftest.mjs` aggregates the focused contract and behavior suites, including `intelligence-kernel-intake-selftest.mjs` for malformed inputs, activation replay, commit identity, dirty authority and missing owners. `intelligence-kernel-activation-intake-selftest.mjs` covers early-return bypass, action/current-authority binding and malformed gate input; `intelligence-kernel-activation-selftest.mjs` checks bound specialist/user receipts and actual CLI drift rejection.

The Intelligence Kernel Growth suites verify candidate-only state, locks, atomic replacement, strict input, replay-bound cycles, inventory confinement and source preservation. `intelligence-kernel-growth-migration-rehearsal.mjs --source-env DEVRULES_GROWTH_LEGACY_SOURCE` tests one explicit real legacy file in an owned sandbox without changing its source.

Phase6 preference source verification: `design-hub-preference-selftest.mjs` runs
`design-hub-preference-contract-selftest.mjs`, `design-hub-preference-synthesis-selftest.mjs`,
`design-hub-preference-resolution-selftest.mjs`, `design-hub-preference-promotion-selftest.mjs`,
`design-hub-preference-store-selftest.mjs`, `design-hub-preference-cli-selftest.mjs`,
`design-hub-preference-routing-selftest.mjs` and `design-hub-preference-module-selftest.mjs`.
The synthesis entry checks current proof-bound observations. Store tests inject
owned write/purge failures and verify rollback, bounded reads and user isolation.
These are synthetic source tests, not real preference pilots.

## Intelligence Kernel outcome learning

`intelligence-kernel-outcome-learning-selftest.mjs` verifies candidate lifecycle,
reference integrity, no-op updates, counterevidence and v1 read upgrade.
`intelligence-kernel-outcome-intake-selftest.mjs` reproduces twelve unsafe adapter
inputs. `intelligence-kernel-outcome-verification-selftest.mjs` covers bounded
artifact reads, receipt/window/criterion bindings, source independence, all nine
adapter payloads, privacy, CLI dry run and replay stability. Their isolated
helpers live in `intelligence-kernel-outcome-test-support.mjs`; fixtures never
qualify as real learning samples.
`intelligence-kernel-outcome-migration-rehearsal.mjs --source-env <NAME>
--phase4-ref <exact-accepted-sha>` imports one explicit real legacy source through
the accepted Phase 4 writer in a private archive sandbox, verifies current v2
read/no-op/write and restores the saved v1 backup. It never mutates the source.
The runtime owners `outcome-contract.mjs` and `outcome-verification.mjs` validate
strict records and owner-authored evidence files; `outcome.mjs`, `learning.mjs`
and `experience-feedback.mjs` coordinate through the single `growth-store.mjs`.

`system-audit-routing-selftest.mjs` verifies that existing system-change routing selects the Intelligence Kernel workflow for prompts, commands and owner paths; no-release requests stay outside release routing, explicit releases still route, and ordinary product edits are not captured.

`devrules-lib/retrospective-absorption.mjs` projects pending semantic reviews from
the existing ledger and binds source/version/cursor evidence. The absorption
selftest verifies incremental progress, shared history and interrupted writes;
automatic scan passes remain distinct from semantic reflection.

Design catalog consumers resolve the consolidated `design-hub/` children.
`devrules-sync-selftest.mjs --design-layout` exercises baseline-aware migration,
customized-file preservation and design catalog distribution. The same cases
run in its normal suite.

`pi-watcher-recovery-runtime-smoke.mjs` runs the actual installed Pi SDK and clean projected extension against a deterministic loopback model. It exercises strict isolated actors, native file observation, backup/restore/reconciliation and verify-only recovery without a second executor. `--changed-candidate` requires quarantine to remain after an actual post-restore file edit. This is host/SDK acceptance, not hosted-provider reliability or unsupported domain observer acceptance.

`execution-lane-controller-runtime-selftest.mjs` exercises native macOS ps truncation using only owned temporary child/controller processes. The old owner must fail the same live observation; current and normally converged owners must retain it until actual exit. This is a controller boundary check, with no product simulator or production lease mutation.

## Runtime location, test continuity and source identity

Runtime-location configuration remains an explicit apply-gated host action.
When `location install-launcher` observes that the resolved runtime config is
absent, it returns a copyable platform-quoted `location configure` next step;
it never creates that config or infers workspace ownership on the user's behalf.

Meaningful testing separates changed-test proof from untouched legacy debt.
Changed tests need a falsifiable challenge and evidence record, while template
apply records pre/post fingerprints and rollback touches only template-owned
bytes. Advisory legacy findings stay visible and cannot be restated as a clean
repository-wide result.

Explicit-base testing audits extend that same owner through
`scripts/devrules-lib/test-evidence-continuity.mjs`: pre-discovery base/HEAD/index
identity, the unique merge-base test tree, prior evidence and current test assets
produce a read-only continuity result. Deleted tests, lost recorded evidence and
source drift remain visible failures; unique byte-identical or clean staged
Git-identical moves retain their identity without claiming runner reachability
or semantic equivalence. Config/fixture/golden changes remain review signals,
untouched legacy warnings do not become universal blockers, and no free-form
waiver changes a failed result. The existing outcome-evidence owner retains
intentional contract-change acceptance. Without an explicit base, this lane
makes no continuity claim. Lane D of `workflows/meaningful-testing.md` composes
bounded migration slices, retained contracts, compatibility exit and current
proof under the existing code-change owner; it creates no route or lifecycle.
The migration sentinel corpus reuses the inert behavior evaluator and proves
only deterministic fixture grading until separately observed live trials exist.
Inventory excludes historical release/checkpoint copies only for the exact
shared-source manifest identity. Baseline ownership controls the same exclusion
in continuity checks; a new marker cannot hide prior project tests.

Project-memory retention reserves the active scope's injection budget before
filling the global bundle cap, so one noisy scope cannot evict every usable
anchor from another scope while capacity remains. Reflection replaces only the
source bundles covered by its bounded prompt. Projection writes may reclaim a
schema-valid, expired lease only after proving its owner process is gone, then
rechecking both filesystem and lease identity after quarantine; live,
malformed, or replaced locks fail closed.

Identity-sensitive external URLs whose exact acquisition failed, was gated, or
uses a substitute enter interpretation through the platform-specific route and
a content-addressed source receipt. The receipt binds the requested object path,
canonical identity, selected reader, completeness, freshness, and substitute
evidence; a shared platform label alone cannot turn another host or path into
the requested source. Ordinary successfully read public sources retain the
normal citation path. Failed, login-gated, partial, or unknown-freshness
acquisition blocks only source-dependent claims.

For public WeChat articles in cloud tasks, L0 selects the WeChat section of
`workflows/external-source-acquisition.md`. The current connected Firecrawl
reader performs a bounded exact-URL read; the existing source owner checks
identity and text completeness before the original domain research resumes.
A newly connected reader is changed capability evidence, not an instruction to
repeat an obsolete unavailable result. Images and embedded videos retain their
own unreviewed limitations. This path adds no crawler, credential access,
DevSpace prerequisite, paid upgrade, source-receipt schema or second owner.
Git delivery and normal template acceptance/apply govern later propagation;
a successful live read or Draft PR does not prove every host has adopted it.

## External-model route authentication

External-model routes keep authentication device-local and non-interactive:
the generated wrapper verifies that the selected dedicated login cache exists,
then lets the headless provider preflight prove whether it is usable. The
wrapper never attempts to unlock a keychain with an assumed password; locked,
unavailable, rejected, or interactive-login evidence remains fail-closed and is
classified without exposing credential content.

### Codex Goal fuse verification

`goal-fuse-product-selftest.mjs` verifies product-path selection and effective
Git/worktree identity. `goal-fuse-policy-selftest.mjs` verifies native-turn,
WAIT, probe, shadow and noncompliance budgets. Both use synthetic local data.
The product test accepts `--baseline-root <checkout>` for a behavioral red proof.

`goal-fuse-native-selftest.mjs` verifies the exact current-session Stop/tool lanes
without a Goal UserPromptSubmit. `--baseline-root <checkout> --case <case>` runs
behavioral red proofs against the original implementation. Cases: shadow,
native, noncompliance, wait, wait-duration, probe.
`goal-fuse-replay.mjs --json` reads only `fixtures/goal-fuse/*.jsonl` aggregate
features and writes one report to stdout. It never reads conversation text or
mutates a host Goal. `goal-fuse-replay-selftest.mjs` locks trigger numbers and
protects real product-change windows and the first 30 turns from probe false
positives. Probe rolling windows use the observed timestamps in the v2 fixture;
the original fixture remains historical and is never a silent fallback.
`goal-fuse-rule-selftest.mjs` checks the budget, screenshot review and rotation
contract; `--baseline-root <checkout>` proves the old rule text fails.
`goal-fuse-instruction-selftest.mjs` protects factual configuration/trigger
wording and prevents hook instructions from inventing a user's standing request.
`devrules goal-fuse report --json` reads the existing device ledger without
creating, repairing or installing anything. `devrules-lib/goal-fuse-report.mjs`
groups shadow would-block events by rule, opaque project and UTC date, with
count/firstAt/lastAt. Missing ledgers return absent/null, not zero. Partial
concurrent append records are counted as unknown; malformed records fail without
printing their contents. `goal-fuse-report-selftest.mjs` exercises the actual CLI,
cross-project/date aggregation, read-only byte/mtime proof and symlink rejection.

`hook-recovery-continuation-selftest.mjs` injects checker/registry/review faults,
executes installed-shape Codex/Claude/Cursor entries, and verifies Pi tool
restoration, explicit user pause and retained protected-action restrictions.
