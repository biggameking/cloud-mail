---
description: Bounded navigation for CLI implementation owners, state boundaries, and local verification.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# Runtime Library

This directory implements the local DevRules CLI. Start from the command
registration, follow its handler, and read only the affected state owner and
callers. This index locates implementations; it does not select routes, grant
authority, or replace the [canonical system map](../../system-map.md).

## Find the owner

`../devrules.mjs` resolves `cli-command-registry.mjs`. Direct handlers load on
demand; commands marked `legacy` enter `../devrules-legacy.mjs`. A registry's
mutability label describes a command family: inspect the selected subcommand's
`--apply` handling before executing it. Literal lookup can start with
`rg -n '<symbol-or-command>' scripts/devrules-lib/cli-command-registry.mjs`
and then the returned handler; follow relative imports for structural detail.

| Boundary | First implementation | State, effects, and closest proof |
| --- | --- | --- |
| Delivery packet | `delivery/manifest-contract.mjs`, `delivery/experience-contract.mjs`, `delivery/field-validation.mjs`, `delivery/source-identity.mjs`, `delivery/bundle-files.mjs` | Manifest/report semantics, the schema-v3 experience gate, and the shared field validators; literal Git identity and physical file boundaries; CLI adapter `../self-iteration-delivery.mjs`. Existing and boundary selftests use synthetic local fixtures. |
| Routing and activation | `routing-command.mjs`, `workflow-command.mjs`, `routing-shadow-log.mjs` (opt-in, prompt-free Agent-selection shadow records) | Authored `../../routing/` and activation/session logic in `../../hooks/`; `../routing-intent-precision-selftest.mjs`, `../workflow-session-selftest.mjs`. |
| Session and context selection | `session-command.mjs`, `context-boundary-core.mjs` | Device observations and context projection; `../session-snapshot-selftest.mjs`, `../context-boundary-selftest.mjs`. |
| Context/behavior evidence | [context-evaluation/](context-evaluation/README.md) | Metadata and isolated evaluations; `../context-evidence-plane-selftest.mjs`; synthetic proof is not a live Agent quality result. |
| Goal acceptance and continuation | [goal/](goal/README.md), `goal/index.mjs` | Event/replay and deterministic acceptance; `../goal-autonomy-selftest.mjs`, `../goal-autonomy-boundary-selftest.mjs`. |
| Pi context rotation | `pi-context-rotation-port.mjs`, `pi-context-rotation-supervisor.mjs`, `pi-context-rotation-runtime.mjs`, `pi-context-rotation-cli.mjs` | `../pi-context-rotation-runtime-smoke.mjs --run` verifies SDK/CLI continuation; `../pi-context-rotation-chain-smoke.mjs --run --recover` verifies successive SDK ownership and native-file recovery. Default CLI source/Desktop binding remains separate. |
| Goal fuse shadow observation | `goal-fuse-report.mjs` | Read-only metadata-ledger aggregation by rule, opaque project and UTC date; `../goal-fuse-report-selftest.mjs` proves counts, privacy and unchanged ledger bytes. |
| Project lifecycle | [project-lifecycle-control/](project-lifecycle-control/README.md) | Project evidence and bounded specialist handoff; `../project-lifecycle-control-selftest.mjs`. |
| Modules and host projection | `modules/catalog.mjs`, `modules/projection.mjs`, `modules/audit.mjs` | Authored `../../modules/` owns resource mappings; `../capability-module-engine-selftest.mjs`, `../capability-module-pi-parity-selftest.mjs`. |
| Template initialization and sync | `repo-init-audit.mjs`, `repo-initialize.mjs`, `repo-scan.mjs`, `repo-content-audit.mjs`, `repo-template-sync.mjs`, `template-sync.mjs` | Init/convergence, observed scan and content audit have separate owners. Missing template files use exclusive creation and existing files remain owned by the project. `../repo-initialization-boundary-selftest.mjs`, `../project-truth-apply-paths-selftest.mjs`, `../template-sync-ownership-selftest.mjs`, `../devrules-sync-selftest.mjs`. |
| Project showcase page | `project-showcase/core.mjs`, `render.mjs`, `facts-generic.mjs`, `facts-devrules.mjs`, `command.mjs` | Derives repository facts (generic or devrules-source adapter), validates the showcase `content.json`, renders `index.html`; read-only freshness gate consumed by `template-release-audit-command.mjs`, `source-release-plan.mjs` and the finalization planner; `../project-showcase-selftest.mjs`. |
| Template settlement | `template-settlement.mjs`, `template-auto-update-publication.mjs`, `template-sync-checkpoint.mjs` | Template-owned bytes follow the release: the maintaining device commits them alone, pushes and reads back only when the branch equals its fetched upstream and every entry/README change stays inside devrules-managed regions; upstream template-sync commits with equal bytes are followed losslessly. Project-owned paths stay with the project. `../template-settlement-selftest.mjs` uses a real bare remote, maintaining clone and replica; `../template-sync-checkpoint-selftest.mjs`. |
| Template consumption readback | `template-consumption-report.mjs` | Read-only, report-never-act: which released template each maintained project's own `devrules/` projection records consuming, and how far behind the installed release that is. Fails closed on untrusted state and refuses to invent an ordering. The baseline prefers the observed/installed release over the attempt's own `releases.current` and labels the choice in `comparedAgainst.baselineSource`, because a stale attempt record would otherwise understate every project's drift. Wired into `template status` via `includeProjectionConsumption`. `../template-consumption-report-selftest.mjs`, `../template-auto-update-history-selftest.mjs`. |
| Project `.gitignore` baseline | `gitignore-baseline.mjs` | A marker-delimited managed block merged into a project's own `.gitignore`, so the template can project generic ignore rules without owning the file. Deliberately **not** a `TEMPLATE_SYNC_ROOT_FILES` member: that list is whole-file copy semantics and would overwrite each project's own rules. Inserted at the top so the project's rules — including its `!` negations — keep last-match-wins; an existing block keeps its position; a block with a start marker and no end marker is refused rather than guessed at. `../gitignore-baseline-selftest.mjs`; CLI adapter `../devrules-legacy.mjs` (`repo gitignore-baseline`, dry-run by default). |
| Resident final-settlement handoff | `resident/settled-inbox.mjs`, `resident/settled-supervisor.mjs`, `../../hooks/pi-resident-settled-extension.mjs` | Metadata-only end-event inbox, targeted check runner, shutdown recovery and lease/branch admission; `directive.mjs` + `store.mjs` own final-answer completion/progress, default unlimited telemetry and native same-owner continuation. `../resident-operator-progress-selftest.mjs` challenges actual terminal and no-progress behavior. `../resident-operator-settled-selftest.mjs`; [contract](../../docs/operator-residency/settled-handoff.md). |
| Resident bounded research | `resident/research.mjs`, `resident/command.mjs`, `resident/supervisor.mjs`, `resident/mission-runner.mjs` | Vague intent → alternatives → reserved experiment → artifact-bound review → candidate lessons, via existing mission admission. `../resident-operator-research-selftest.mjs`; [contract and limits](../../docs/operator-residency/autonomous-research.md). |
| Resident discrepancy intake | `resident/surprises.mjs`, `resident/command.mjs`, `resident/supervisor.mjs`, `resident/mission-runner.mjs` | Private bounded event/review inbox; existing mission admission and runner own wake/dispatch. No automatic canonical promotion. `../resident-operator-surprises-selftest.mjs` exercises persistence and source CLI; [contract](../../docs/operator-residency/surprise-learning.md). |
| Filesystem persistence | `safe-files.mjs`, `template-sync-storage.mjs` | Atomic replacement, file locks, rollback ownership; `../safe-files-selftest.mjs` and `../template-sync-test-compatibility-selftest.mjs` verify failed replacements preserve original content. |
| Git and finalization | `git-repository.mjs`, `git-process.mjs`, `finalization-command.mjs` | Public Git environment/result/blob contracts stay in the repository façade; the transport owns deadlines, streams and process-group cleanup. Run `../git-process-selftest.mjs`, `../git-publish-readiness-selftest.mjs`, `../finalization-kernel-selftest.mjs`; historical failures and current repair evidence live in the [audit](../../docs/repository-audit/README.md). |
| Authority convergence | `authority-convergence.mjs`, `deferred-escalation.mjs` | Read-only verdict for the mutable authority source: topology classification over the coordination inventory, committed line-ending debt resolved through Git's own attributes, and deferred-episode age. Classification only — no Git mutation, and escalation reports rather than blocks. `deferred-episode` state lives in the 0600 device ledger and is owned by `device-commit-intake.mjs`; `authority-convergence.mjs` reads it. Run `../authority-convergence-selftest.mjs` and `../device-commit-intake-selftest.mjs`. |
| Evidence harvest | `evidence-harvest.mjs` | Read-only extraction of Debug-case **candidates** from milestone evidence a project already wrote. Pure classification over heading alias sets (primary signal: unresolved gates, calibrated at 24.4%; root cause at 9.8% is optional enrichment), fail-closed `unclassified` reporting, and a frozen `caseEligibility` that makes a candidate structurally ineligible to become a case. It never creates a case, never writes `memory/lessons.md`, and never invents an oracle, baseline, or causal status. Run `../evidence-harvest-selftest.mjs`. |
| Runtime/device/project identity | `runtime-location.mjs`, `project-portfolio-command.mjs` | Exact local roots and non-secret records; `../runtime-location-selftest.mjs`, `../project-portfolio-selftest.mjs`. |
| Maintained Skills | `skills-bundle-authority.mjs`, `skills-bundle-status.mjs`, `skills-bundle-projections.mjs` | Public register/adopt and re-exports → read-only status/proofs → projection trees/state; `skills-bundle-bootstrap.mjs` owns initial clone lifecycle and `skills-bundle-sync.mjs` owns locked synchronization, and `skills-bundle-verification.mjs` runs the policy's upstream checks on a fetched commit in a disposable worktree before it is adopted. Source reads stay in `skills-bundle-source.mjs`. Run `../skills-bundle-authority-selftest.mjs`, `../skills-bundle-verification-selftest.mjs`, `../skills-bundle-concurrency-selftest.mjs`, and `../skills-bundle-adopt-authority-selftest.mjs`; actual Skill content belongs to jax-skills. |
| Project directory contracts | `project-directory-contract.mjs`, `project-directory-layout.mjs`, `project-directory-runtime.mjs` | The facade projects managed contract files; layout owns profile/path admission, runtime owns local execution fingerprints/cache and observation candidates. `../project-directory-contract-selftest.mjs` and `../project-execution-cache-selftest.mjs` verify unchanged placement and rejection of incomplete reuse evidence. |
| Visual knowledge | `../design-lib/visual-knowledge.mjs`, `../design-lib/visual-knowledge-contract.mjs` | Loading/recommendation/composition consume the pure taxonomy/recipe/corpus contract. `../design-visual-knowledge-selftest.mjs` checks the real catalog, rights exclusions and deterministic composition. |
| Skill manifest integrity | `skills-manifest-contract.mjs`, `skills-manifest.mjs` | Pure schema, sealed-catalog proof and scoped payload derivation sit below file operations. Missing legacy entry digests require the unchanged whole closure; `../skills-manifest-boundary-selftest.mjs` and `../skills-profile-selftest.mjs`. Projection state rejects malformed persisted data before bootstrap or writes; `../skills-projection-state-selftest.mjs`. All manifest writers use the existing maintained-manifest lock and compare source/manifest observations; `../skills-manifest-concurrency-selftest.mjs`. |
| Execution lease identity | `execution-lane-identity.mjs`, `execution-lane-registry.mjs`, `execution-lane-storage.mjs` | Input normalization and owner/attempt equality feed the planner; the registry owns locked transitions and storage validates persisted state. `../execution-lane-input-boundary-selftest.mjs` checks rejected inputs preserve state and valid claims remain readable; queue and process behavior remain in their existing owners/tests. |
| Persisted queue integrity | `execution-lane-storage.mjs` | Global sequence uniqueness, lane/project/task owner uniqueness and the next counter are checked before planning or migration writes. `../execution-lane-persistence-selftest.mjs` proves invalid v1/v2 bytes remain unchanged. |
| Style-pack files | `../design-lib/style-library.mjs` | The same public v1/v2 pack owner validates real file containment and parsed values before apply/publish. `../design-style-boundary-selftest.mjs` and existing style catalog/DNA tests preserve valid output. |
| Wake identity | `execution-lane-queue.mjs`, `execution-lane-dispatcher.mjs` | Ready candidates, wake mutations and resume prompts carry the same explicit attempt ID and dependency digest. `../execution-lane-dispatcher-selftest.mjs` covers success, fast resume, failure and mismatched identity. |
| Execution phase and expiry | `execution-lane-registry.mjs`, `execution-lane-queue.mjs` | The registry clears completed bindings on fresh activation and old phases on rebind; observations bind the exact attempt/process. Queue expiry also governs the watchdog shortcut. `../execution-lane-phase-binding-selftest.mjs`, `../execution-lane-watchdog-expiry-selftest.mjs`. |
| Process exit evidence | `execution-lane-process-recovery.mjs`, `execution-lane-registry.mjs` | Recovery snapshots the full binding and attempt identity; the locked registry matches it and reports only reclaimed receipts. `../execution-lane-process-recovery-selftest.mjs` covers changed identities and bind-before-reap-lock races. |
| External capabilities | `external-capability-adoption-command.mjs` | Provider metadata, explicit adoption and execution remain distinct; `../external-capability-adoption-selftest.mjs`. |
| Registered-thread advice | `agent-thread-advice-command.mjs`, `agent-thread-advice.mjs`, `agent-thread-command.mjs` | `agent thread advise` prepares or checks caller-supplied advice against current registered state; it does not dispatch a model or change the main Agent's authority. Run `../agent-thread-advice-selftest.mjs` with `DEVRULES_ADVICE_FULL_CLI=1` for top-level dispatch. |
| UI component sourcing | `ui-component-sourcing-command.mjs`, `ui-component-sourcing.mjs`, `ui-registry-inspection.mjs` | The standalone CLI delegates project-first planning and bounded snapshot inspection; neither candidate discovery nor inspection grants project write authority. `../ui-component-sourcing-selftest.mjs` and `../ui-component-sourcing-hardening-selftest.mjs` cover early exits, source review and malformed input. |
| Privacy and evidence output | `retrospective-privacy.mjs`, `cli-io.mjs` | Redaction and command result formatting; `../retrospective-registry-selftest.mjs`, `../personal-data-records-selftest.mjs`. |
| Skill discovery and scoring | `skills-registry.mjs`, `skills-routing-score.mjs` | Registry inventories honor the caller environment; scoring is pure and retains namespace/negative-scope rules. `../skills-registry-boundary-selftest.mjs` and `../skills-terminal-selftest.mjs`. |
| Windows resource evidence | `windows-resource-pressure.mjs`, `windows-resource-capture-parser.mjs` | Native capture/sampling and admission use a pure CIM parser. The summary remaps requested paths against observed volumes; missing evidence never authorizes a start. `../windows-resource-pressure-selftest.mjs` covers units, types and scope without a live Windows host. |
| Maintenance plans and lease commands | `idle-resource-plans.mjs`, `idle-resource-lease-commands.mjs`, `idle-resource-plan-gates.mjs` | Plan builders receive seven explicit CLI adapters and retain existing family collectors. Lease commands preserve exact UDID/profile/boot/recovery checks. Enabled missing or unavailable child audits become visible deferred checks; apply keeps independent safe actions and failure precedence. `../idle-resource-plan-boundary-selftest.mjs` verifies text, scheduler summaries and exit semantics. |
| Managed process identity and lifecycle | `managed-process-identity.mjs`, `managed-process-inventory.mjs`, `managed-process-registry.mjs`, `native-process-time.mjs` | Identity owns registry uniqueness, planned/current native identity and lifecycle timing. Inventory rejects incomplete captures without dropping parent presence. Apply captures first, then reads the registry, so a heartbeat during capture protects the process; asynchronous signals are awaited. The standalone command owner preserves unavailable results as blocked. `../managed-process-boundary-selftest.mjs` uses temporary registries and synthetic signals. |
| Host companion proof and maintenance apply | `host-companion-identity.mjs`, `host-companion-inventory.mjs`, `host-companion-process-audit.mjs`, `idle-resource-apply.mjs` | Identity owns parent/policy/native-start checks; inventory admits only complete captures. Each apply action gets fresh evidence bound to its planned identity. Reports contain basename/hash, never raw argv. The apply owner retains artifact, simulator and managed-process dispatch; `../host-companion-boundary-selftest.mjs` uses synthetic signals. |
| Artifact discovery and removal proof | `idle-resource-project-artifacts.mjs`, `idle-artifact-safety.mjs`, `idle-resource-artifact-actions.mjs` | Discovery requires sound age, real parents and untracked Git index evidence for every project artifact family. It deduplicates physical targets; action construction removes cross-language duplicates and conflicting observations. Apply checks the same boundary again. `../idle-artifact-boundary-selftest.mjs` owns new boundary cases and the unchanged legacy artifact assertions; real cleanup is not exercised. |
| Windows pressure reclaim | `windows-pressure-reclaim.mjs`, `windows-reclaim-policy.mjs`, `windows-reclaim-state.mjs`, `idle-resource-windows-reclaim.mjs` | The watchdog adapter stages owned trees. Pure selection requires unique registered-root evidence; state advances under a lock; apply refreshes reliable memory pressure, then the complete process tree and current excess selection. Unknown identity/descendants defer; argv stays transient. `../windows-pressure-reclaim-selftest.mjs` uses synthetic termination and temporary state, not native Windows acceptance. |
| Idle resource options and timing | `../idle-resource-maintenance.mjs`, `idle-resource-options.mjs`, `idle-resource-policy.mjs`, `sampling-interval.mjs`, `idle-resource-output.mjs` | CLI defaults/flags are separate from runtime orchestration; JSON output summarizes the host process inventory unless `--detail` is passed. Shared sampling validation rejects timer overflow before observation; merged device booleans are strict. The large runtime entry remains under review. `../idle-resource-policy-boundary-selftest.mjs` covers invalid and exact-boundary values without real cleanup. |
| Global configuration | `../global-devrules-core.mjs`, `global-managed-entry.mjs`, `global-hook-config.mjs` | Installation orchestration consumes the byte-preserved managed entry and pure Codex/Cursor hook policy. Malformed containers, ambiguous markers and unreadable files fail before writes; foreign commands and metadata survive. `../global-config-boundary-selftest.mjs` owns negative fixture coverage. |
| Host global surfaces | `global-workbuddy.mjs`, `global-workbuddy-hooks.mjs` | Installation projects the shared host runtime hooks under surface-specific filenames and emits that surface's own settings container; the hook owner holds the WorkBuddy event table, the single shell-string handler with no argument array, and seconds-based timeouts. Surface selection stays explicit: default `all` installation does not mutate a WorkBuddy home. `../../integrations/workbuddy-host/selftest.mjs`, executed by `../host-capability-contract-selftest.mjs`, covers projection completeness, exactly-once event registration and idempotence. |
| Verification planning | `../verification-plan.mjs`, `verification-path-policy.mjs`, `verification-project-gates.mjs` | CLI/Git discovery and profile assembly consume pure path classification and project i18n/UI gates. Git failure is not an empty delta; exact paths and both rename sides retain their checks. `../verification-plan-boundary-selftest.mjs` and the existing plan/platform suites cover the boundary. |
| Knowledge compilation planning | `knowledge-compiler/README.md`, `knowledge-compiler/plan.mjs` | Ordered read-only intake gates produce one deterministic outcome and identity. P2 `selftest.mjs` and P4 `p4-selftest.mjs` cover distinct conformance phases; retained size warnings and functional findings remain separate in the audit ledger. |
| Design knowledge retrieval | `design-hub/retrieval.mjs`, `design-hub/retrieval-catalog.mjs` | Deterministic query ranking/receipts consume catalog adapters and project-context admission. `../design-hub-knowledge-retrieval-selftest.mjs` and real-catalog/module checks preserve filters, project ordering and distribution. |
| Project truth | `project-truth-core.mjs`, `project-truth-ledger.mjs`, `project-truth-freshness.mjs` | File/command orchestration delegates lossless ledger parsing, shared decision graph validation and observation freshness. Reconcile validates proposed static state; it does not certify live facts. `../project-truth-boundary-selftest.mjs` and `../project-truth-freshness-selftest.mjs` cover rejected writes, cycles, incomplete receipts and stale-fact repair. |
| Context tool evidence | `context-management/README.md`, `context-management/evidence.mjs`, `context-management/evidence-classification.mjs`, `context-management/evidence-summary.mjs` | Stable envelopes/projection/recovery separate from observed outcomes and bounded summaries. Running output is incomplete, failure counts stay visible, and failed reduction preserves raw messages with accurate telemetry. `../context-evidence-boundary-selftest.mjs` and Pi projection parity cover the boundaries. |
| Design preference storage | `design-hub/preference-store.mjs`, `design-hub/preference-store-files.mjs`, `design-hub/preference-store-state.mjs` | Public orchestration separates filesystem/lock boundaries from pure event state. Planning and replay use identical event ordering; read results recheck directory and lock stability. `../design-hub-preference-store-boundary-selftest.mjs` covers mixed precision, tie IDs and concurrent reads. |
| Design preference evidence | `design-hub/preference-resolution.mjs`, `design-hub/preference-promotion.mjs`, `design-hub/preference-evidence.mjs` | Resolution/precedence, promotion policy and grouped evidence have separate owners. Every supporting scope remains binding; neutral signals confer no preference authority. `../design-hub-preference-boundary-selftest.mjs` checks order independence and nondecreasing record versions. |
| Generic heavy process lifecycle | `heavy-process-runner.mjs`, `idle-resource-render.mjs` | Failure retains the exact owned child until exit; heartbeats serialize and drain before the one release attempt. Rejected or uncertain release stays failed. A non-started text result retains the lane-claim reason and any device-admission reason/limiting signals. `../heavy-process-boundary-selftest.mjs` and `../heavy-process-runner-selftest.mjs` cover lifecycle and result rendering. |
| Android heavy process lifecycle | `android-heavy-runner.mjs`, `android-heavy-contract.mjs`, `android-heavy-process.mjs`, `android-heavy-adapters.mjs` | Orchestration separates safe parameter/result contracts, child execution and lane/AVD adapters. Binding failure waits for close before release; timer admission rejects overflow. `../android-heavy-boundary-selftest.mjs` covers exact ordering with injected children and one bounded Node process. |
| Dashboard observations | `dashboard-snapshot.mjs`, `dashboard-sources.mjs`, `dashboard-contract.mjs`, `dashboard-activity.mjs`, `dashboard-resources.mjs`, `dashboard-alerts.mjs` | Read-only assembly delegates guarded source reads, timestamp/terminal contracts, activity and resource projection, and alerts. Future or incomplete evidence cannot become a fresh/available claim. `../dashboard-boundary-selftest.mjs` and the original snapshot integration entry verify these boundaries. |
| Git publication readiness | `git-publish-readiness.mjs`, `git-publish-branches.mjs`, `git-publish-host.mjs`, `git-repository.mjs` | Readiness policy keeps branch-upstream/fetch proof separate from host identity: when the selected remote is unavailable, one unambiguous configured `origin` may identify GitHub, but never satisfies upstream or fetch gates. Ambiguous origin URLs fail closed. `../git-publish-readiness-selftest.mjs` and `../git-publish-readiness-boundary-selftest.mjs` cover isolated Git/host failures. |
| Template activation | `template-auto-update-core.mjs`, `template-auto-update-activation.mjs`, `template-auto-update-refresh.mjs` | Locked attempt/history orchestration delegates exact runtime readback and rollback, then release-selected device refresh. Top-level status reflects the sentinel; failed runtime restore stops old surface writes. `../template-auto-update-boundary-selftest.mjs` uses isolated release repositories and injected refresh results. |
| Template release controls | `template-release-controls.mjs` | Withdrawal list, device pin and rollback selection from actual upgrade history. Ordinary synchronization blocks downgrade; recovery binds an exact installed release and preserves replacements. `../template-release-controls-selftest.mjs`. |
| Template rollback recovery | `template-rollback-projects.mjs`, `template-rollback-report.mjs` | Recover all registered local adopted runtimes, retain project additions and transaction backups, capture private configuration/global backups, sanitize diagnostic context and submit an independently read-back Draft PR. Report failure remains independent of recovery. `../template-rollback-selftest.mjs` uses real release repositories and an explicit GitHub API fake. |
| Release assurance | `release-assurance.mjs` delegates to `release-assurance-contract.mjs`, `release-assurance-plan.mjs`, `release-assurance-receipt.mjs` and `release-assurance-evidence.mjs` | Public API stays stable; audit, structure validation and file/date evidence have distinct owners. `../release-assurance-boundary-selftest.mjs` checks malformed inputs and real calendar bounds. |
| Android leases | `android-emulator-lease-registry.mjs`, `android-emulator-lease-contract.mjs`, `android-emulator-lease-reconcile.mjs` | Locked mutations use validated metadata; reconciliation requires exact process/ADB identity and preserves all recent release grace. `../android-emulator-lease-boundary-selftest.mjs` uses isolated inventories and files. |
| Simulator leases | `simulator-lease-registry.mjs` | Commands/claim planning call `simulator-lease-contract.mjs` for persisted identity, `simulator-lease-reconcile.mjs` for evidence classification, and `simulator-lease-storage.mjs` for locked replacement. `../simulator-lease-boundary-selftest.mjs` and the existing registry/reconcile tests use isolated fixtures. |
| Batch readiness and workspace sync | `batch-workspace.mjs`, `batch-readiness.mjs` | Workspace sync retains its scope and propagation context; readiness owns Git inspection and initialization counts. `../batch-git-readiness-selftest.mjs` checks dry-run, fetched and deferred targets. |
| Conversation commands | `retrospective-command.mjs`, `retrospective-command-options.mjs`, `retrospective-run-builder.mjs`, `retrospective-query.mjs` | Public dispatch and mutations → validated options → report preparation or read-only queries. `../retrospective-command-boundary-selftest.mjs` proves invalid configuration preserves prior evidence; source intake remains separately authorized. |
| Device maintenance scheduler | `device-maintenance-agent.mjs`, `device-maintenance-agent-spec.mjs` | Lifecycle/rollback/status → platform wrapper and schedule rendering, release-only retention and bounded owned-log rotation. `../device-agent-boundary-selftest.mjs` covers isolated preparation failures; `../idle-resource-maintenance-selftest.mjs` covers caller behavior. Neither proves live platform execution. |
| Goal role orchestration | [goal/](goal/README.md), `goal/orchestrator.mjs` | One round owns role isolation, selected-claim admission, candidate lifetime and ordered evidence events. `../goal-orchestrator-boundary-selftest.mjs` covers out-of-scope and duplicate evaluator output in source and DSH. |
| Conversation source parsing | `retrospective-sources.mjs` → `retrospective-source-jsonl.mjs`, `retrospective-source-conversations.mjs`, `retrospective-source-stores.mjs`, `retrospective-source-antigravity.mjs`; shared primitives in `retrospective-source-shared.mjs` | Read only the requested format. `../retrospective-source-boundary-selftest.mjs` checks callback failures, chronology and selective cache replay; source recovery/checkpoint selftests cover established formats. `retrospective-run-state.mjs` owns cache migration; ledger/review command share representation admission. |
| Conversation progress | `retrospective-ledger.mjs` | Deterministic epochs and replica identity; semantic reflection stays distinct from scan counts. `../retrospective-ledger-boundary-selftest.mjs` checks source restoration across initial, cooldown, revisit and saturated states. |
| Skill dispatch | `skills-dispatch-command.mjs`, `skills-dispatch-index.mjs`, `skills-route-migration.mjs` | CLI entry → read-only sealed index; explicit migration owns writes and refuses outward or non-regular targets. `../skills-route-migrate-selftest.mjs`; actual maintained Skill edits still belong to the bundle source. |
| Style DNA | `../design-lib/style-dna.mjs`, `../design-lib/style-dna-contract.mjs` | Consensus synthesis consumes the import contract. `../design-style-dna-boundary-selftest.mjs` verifies numeric confidence and distinct evidence-family support; the existing DNA selftest covers synthesis and legacy compatibility. |
| Project memory | `project-memory/projection.mjs`, `project-memory/storage.mjs` | Projection owns current-truth selection, cold history retrieval, rendering and search; storage owns filesystem discovery and private-state admission. `../project-memory-selftest.mjs` proves malformed and foreign-project state cannot be silently overwritten. The Pi parity test covers this projected directory. |
| Knowledge lifecycle observations | `knowledge-compiler/lifecycle-observation.mjs`, `lifecycle-source-observation.mjs`, `lifecycle-observation-primitives.mjs` | Events and source drift share exact identity checks; imports remain reachable through the public facade and declared module resources. The boundary selftest covers malformed logs without granting mutation authority. |
| Knowledge compilation | [knowledge-compiler/](knowledge-compiler/README.md) | Inert candidates, source rights and explicit materialization; `knowledge-compiler/selftest.mjs`, `knowledge-compiler/evaluation-contract-selftest.mjs` for malformed evaluation records, plus the selected P4–P8 tests. |
| Apple launch readiness | `apple-app-store-launch-command.mjs`, `apple-app-store-launch.mjs` | Command loads the schema and system date; the G0–G10 coordinator delegates evidence, repository, release, preparation and approval checks to existing helpers. Run `../apple-app-store-launch-selftest.mjs`; its policy helper covers date chronology. Synthetic fixtures do not prove live Apple policy or publication. |
| UI, design and office families | [ui/](ui/README.md), [Design Hub review](design-hub/README.md), `design-hub-command.mjs`, [workrules/](workrules/README.md) | Domain contracts and project consumption; use the selected child's checks, not a global runtime test as visual acceptance. |
| Test selection and execution | `selftest-catalog.mjs`, `selftest-runner.mjs`, `release-smoke.mjs` | Dependency selection, resource keys, process groups and verdicts; an explicit `files` list must name existing tests. `release-smoke.mjs` runs the candidate's `registry/release-smoke.json` set on the exact committed HEAD for pre-publication audit. `../selftest-catalog-selftest.mjs`, `../run-selftests-selftest.mjs`, `../release-smoke-selftest.mjs`. |

## Inspect the changed boundary

For ordinary work, read one row's entry, the relevant function, and its direct
callers. Expand to the system map only for cross-domain authority, state,
projection, or recovery questions. These files are navigation starting points,
not exhaustive dependency lists. New behavior belongs in the existing owner;
placing files in a new directory does not create an authority boundary.

Shared primitives have many consumers. A change to `safe-files.mjs`, privacy
redaction, Git identity, or the test runner requires tracing the affected
callers before selecting regressions. Narrow literal search and project-native
structure tools are preferable to reading every sibling file.

Initialization and batch commands depend on `repo-template-sync.mjs`, which
does not import its callers. Skill manifest/profile readers depend on
`skills-bundle-source.mjs` and `skills-observations.mjs`; bundle commands may
coordinate profiles and manifest maintenance above them. Observations keep
their existing explicit write path; bundle source lookup remains read-only.
The former public entrypoints retain re-exports. Run
`node scripts/library-dependency-boundaries-selftest.mjs` for those entrypoints
and their relative literal `.mjs` import graph, including dynamic imports.
Computed imports and host projection graphs require their own checks.

The DSH bundle projects `safe-files.mjs` alongside Goal and orchestration files:
run `node scripts/dsh-build.mjs` after changing a projected source and verify
`node scripts/dsh-integration-selftest.mjs`; maintain the source owner only.

Several `hooks/pi-*.mjs` files intentionally import paths that exist after
module projection. Check the projected target tree through `modules/projection.mjs`
before treating source-relative resolution alone as a broken import.

### Project parallelism and replica records

Project-parallel coordination extends the Git and portfolio owners with exact
worktree roots, unfinished-operation markers, branch reachability, base
revision, path ownership, and one publication owner. Stashes are observable but
advisory and are never auto-deleted. A primary worktree whose Git metadata is
stored in a separate directory is normalized only when that listed path exactly
matches the current worktree's absolute Git directory; linked worktrees retain
their own identities. Daily project adoption consumes only exact
accepted pending decisions through explicit `--adopt-approved`; discovery and
ambiguous background claims remain disabled.

Project portfolio records may bind additional exact repository replicas to a
logical device without changing the project's active-device assignment. The
recorded path, provider identity, remote, observed branch, and evidence basis
make that checkout eligible for the bounded replica Git lane; they do not
promote the device or authorize branch publication by themselves.

### Resource observation and heavy-work admission

```text
macOS / Windows host -> native process + memory inventory
                     -> machine-wide process-slot count
                     -> mobile-build candidate filter
                     -> bound controller ancestry + descendants
                     -> starting | active | idle | unknown phase
                     -> physical-phase pilot admission
                     -> execution-lane reconcile / release

macOS host -> simulator-runtime memory collection
           -> memory_pressure -Q effective headroom
              + os.freemem() raw diagnostic
              + sysctl swap observation
           -> active-build-processes bounded process inventory
              -> active | steady | residual | unknown lifecycle
           -> exact PGID / serial / AVD grouping
           -> CPU + RSS + process-count fractional weight
           -> weighted-compatibility admission
```

Capacity accounting and queued-waiter liveness deliberately use separate
evidence streams: the heavy-run controller is excluded from fractional heavy
capacity but is included in its own complete waiter-liveness sample. An empty
or failed process inventory is explicitly incomplete, so it cannot prove that
a local waiter exited or justify parking it; reconciliation waits for a
complete identity sample while preserving the weighted same-project and
cross-project lane contract.

On Darwin, a valid `memory_pressure -Q` free-percent sample is the effective
`availablePercent`/`availableBytes` consumed by admission; `os.freemem()` stays
available as `rawFreePercent`/`rawFreeBytes` for diagnostics. Sustained swap
saturation remains visible but cannot set current pressure or escalate by
itself. The process inventory does not use root PID 1 as a grouping key, does
not charge known idle daemons or zombie helpers as active work, and keeps
residual processes visible separately from active occupancy. A requested
weighted task must fit the lane capacity budget; the current fractional
headroom is reported as advisory context, while the live pressure breaker
governs memory safety. If effective sampling, process identity, or lifecycle
evidence is
unavailable, the existing fail-closed memory/process/lease/ownership gates
remain authoritative.

When `heavy-run` does not start a child, its default text renderer preserves the
lane-claim reason and any separate device-admission reason or limiting signals.
The JSON result retains the full claim receipt for machine inspection.

`weighted-compatibility` remains the portable default. A device may opt into
`physical-phase-pilot` only after the live A/B runner observes its native
process counters, a real active-to-idle transition, five bounded quiet-release
rounds, matched direct/governed throughput, observer CPU/RSS, and zero ghost
occupancy. The process-slot count remains machine-wide while detailed parsing
is limited to recognized mobile/build processes and the exact bound controller
family. Windows creation time and working set remain native evidence rather
than translated macOS fields. A first Windows sample may be `starting`; the
runner samples again within the real CPU phase and requires a later `active`
sample before accepting the idle transition. Slow Windows CIM resource data is
shared for at most ten seconds during that transition; process and CPU phase
samples stay fresh, and native free memory remains a current critical-pressure
circuit breaker. Windows CIM parsing is isolated in `scripts/devrules-lib/windows-resource-capture-parser.mjs`;
`windows-resource-pressure.mjs` retains native capture, sustained sampling and admission.
Requested paths are resolved against the captured volume evidence before admission.
Sustained Windows pressure sampling remains owned by idle
maintenance. Qualification is per device and does not propagate through Git or
a release.

The execution-lane watchdog reports scheduler health separately from queue
completion. Fresh normal `waiting` heartbeats are healthy; missing, failed or
stale operational evidence retains its existing health gate. This observation
does not grant a lease or prove that queued work has completed.

### Retrospective absorption helper

`scripts/devrules-lib/retrospective-absorption.mjs` is a pure helper of the
existing conversation-review command and private ledger, not a source reader,
provider, scheduler, or new database. Its plan reuses native canonical replica
selection, includes ongoing conversations, distinguishes unindexed/unavailable
sources from completed work, and exposes total counts plus pagination.
An optional structured absorption binding adds explicit user-intent assessments
and ties a review to the observed unit, conversation, fingerprint, parser version,
record count, and prior review identity. It does not certify an immutable source
prefix or the Agent's semantic conclusions.

The existing private lock serializes apply; review artifacts precede the atomic
state checkpoint. Failed persistence cannot advance coverage, and exact replay
repairs missing persistence without consuming a scheduled review pass. Legacy
report-only input remains valid but cannot close semantic work. Source changes
and partial coverage remain pending; explicit repeated semantic review needs a
bounded reason. Retention may remove derived reports without erasing coverage.
The scheduled cadence and candidate decision/promotion/effectiveness owners are
unchanged. No short request authorizes a new provider, bulk transcript upload,
scheduler installation, shared-rule mutation, or publication by itself.

## Verify and keep context current

Use `node scripts/run-selftests.mjs --list --match <owner> --json` from the
repository root to inspect selection before running it. Review the selected
count and the actual assertions. `--changed` uses dependency tracing with a
conservative full fallback for unresolved executable inputs. `--match` and
`--suite` still limit that fallback. Empty filters fail with
`selection.status=not-verified`; unchanged or unrelated documentation inputs
report `not-required`, not execution evidence. Standalone repository-self-model,
Knowledge Compiler P2, task-playbook and book-to-skill tests are discovered;
Hermes and WorkBuddy stay under their host-capability aggregate. Selection is a
routing aid, not a claim that every changed behavior has an assertion.

Update this index when a listed entry, responsibility, side-effect boundary,
or verification owner changes. Update a child's README for detail and the
system map only when relationships change. Audit inventories and full logs are
cold evidence under the [audit package](../../docs/repository-audit/README.md);
they do not belong in the always-read context.

### Super Watcher source mechanics

`watcher-arguments.mjs` and `watcher-contract.mjs` retain the CLI and state
contract. Journal, migration, storage, run-control, supervisor and recovery
owners fence leases, archive complete history and reconcile quarantined state.
`watcher-pi-goal-adapter.mjs` binds the one supported native static-analysis
Goal path. These libraries do not establish installed model or OS wake proof.

`watcher-private-storage.mjs` checks current-user POSIX modes and native macOS ACLs at storage mutation/archive boundaries. `watcher-journal.mjs` checks modes on the opened snapshot descriptor and preserves atomic replacement reads. The native storage selftest rejects public modes/allow ACLs without touching user state; Windows ACL acceptance is not established.

Native Pi recovery proof: `../pi-watcher-recovery-runtime-smoke.mjs` exercises the installed SDK through a controlled loopback model; its negative mode proves changed candidates cannot clear quarantine.

`computer-use/` owns the CLI, CDP browser session, page snapshots, native Accessibility helper and bounded Jev action loop. Its Pi adapter invokes these same owners. Live browser proof uses an owned profile and local HTTP fixtures; desktop permission and provider acceptance remain separate.

Finalization convergence in `finalization/executor.mjs` fetches the maintained Skill authority before accepting consistency. A returned fail status or issues cannot be reported as verified convergence; historical peer drift remains advisory under the existing current-device policy.

Task artifact release retries preserve unchanged grace/retention identities.
`task-artifact-cleanup.mjs` owns exact-task closeout and scheduler reclamation;
`release-retention.mjs` owns selected-runtime version retention.
`memory-evolution.mjs` compacts only notes already reconciled into reviewed
owners and keeps one content-addressed original without heuristic promotion.
