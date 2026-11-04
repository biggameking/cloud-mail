---
name: plan-game-production
description: Turn a new or existing game concept into a risk-driven, stage-gated production system with canonical design documents, work packages, asset engineering, validation, and handoff. Use for concept reconciliation, a single source of truth, complete planning or automation-ready packages, industrial game documentation with PRD/data/traceability/QA/simulation/deliverables, large-project decomposition across systems, combat, numerical balance, levels/content, UI/UX, narrative/localization, operations/commercial, and technical/data capabilities, cross-system experience curves and tuning, prototypes, vertical slices, milestone audits, saved-state continuation, or repository handoff. 中文意图包括游戏制作规划、玩法梳理、工业化游戏资料包、大型游戏专业拆分、系统策划、战斗策划、数值策划、关卡内容、UI/UX、运营商业、完整PRD、资产管线、阶段验收和跨设备交接。Do not use for an isolated implementation, bug fix, or single asset with an already accepted specification.
metadata: {"ownership":"shared","governs":"agent","activation":"conditional","enforcement":"advisory","decision_owner":"project","side_effects":"local"}
---

# Plan Game Production

## Mission

Convert a game idea or an inconsistent project archive into a living, testable production system. Produce enough detail for the current risk and stage; never mistake document volume for product evidence.

Keep the Skill generic. Store game-specific facts, values, engine choices, assets, and decisions only in the target project.

## Select the operating mode

Choose one mode before writing:

| Mode | Evidence | First action |
| --- | --- | --- |
| `New` | Idea, notes, or conversation only | Progressive intake; create the minimum authority layer |
| `Adopt` | Existing documents, sheets, code, or assets | Inventory and reconcile; do not initialize a parallel structure |
| `Continue` | User asks to continue a long-running project | Validate saved state and select the next ready item |
| `Change` | A design, scope, data, or production contract changes | Impact map, displaced scope, regression and migration plan |
| `Gate` | Milestone audit or acceptance request | Verify evidence and return the decision allowed by the accepted gate contract |
| `Handoff` | User requests repository cleanup, publication, archive, or another-device continuation | Reconcile state and Git, validate a fresh checkout, then produce a bounded continuation prompt |

For `New`, ask at most 1–3 questions per round. Read discoverable facts instead of asking. Classify every uncertain input as `Accepted fact`, `Assumption`, `Open question`, `Constraint`, or `Excluded scope`.

## Select the delivery profile

The delivery profile is independent of the operating mode and project stage. Choose the lightest profile that satisfies the request:

| Profile | Use when | Added contract |
| --- | --- | --- |
| `Core` | The project needs the minimum authority and saved state | Existing core files only |
| `Complete` | Every relevant discipline needs an Outline authority | Existing `--complete-package` behavior |
| `Production system` | The project needs automation, asset engineering, portable validation, repository policy, or handoff | Existing `--production-system` behavior |
| `3D production overlay` | Meshes, materials/textures, rigs, animation, LODs, collision, DCC export, or engine import are material production lanes | Add `--3d-production`; it implies `--production-system` and adds source-to-runtime 3D contracts without choosing a DCC or engine |
| `External integrations overlay` | The project explicitly needs companion-tool discovery, assessment, selection, or controlled execution | Add `--external-integrations`; it implies `--production-system` and adds four companion contracts without a second state |
| `Industrial package` | The user asks for an industrialized/complete development package, formal project dossier, full PRD, data-and-test contracts, or reproducible Office/PDF/ZIP delivery | Add `--industrial-package`; it includes `Complete` and `Production system` without changing their standalone behavior |
| `Large-scale disciplines` | A large or highly coupled project needs second/third-level design ownership, fine-grained authorities, or cross-system numerical governance | Add `--large-scale-disciplines`; it includes `Industrial package`, registers every capability lane, and materializes separate specs only after applicability and ownership are resolved |

An industrial package increases specification and delivery depth. It does not promote the project stage, prove gameplay, invent test evidence, or make every conditional discipline applicable.

## Non-negotiable contracts

1. Assign each fact to one editable canonical source. Aggregated PRDs and summaries reference domain authorities; they do not duplicate them as a second truth.
2. Label unverified content `Candidate` or `Provisional`. Record confidence, validation method, owner, and latest decision stage.
3. Plan from player outcome and project risk. Prototype the most dangerous assumption before expanding content or architecture.
4. Give every non-trivial task a goal, scope, exclusions, affected contracts, acceptance, evidence, owner, and displaced work.
5. Maintain project state on disk. Never infer “where to continue” from chat memory.
6. Treat authored data, generated data, assets, builds, saves, and evidence as versioned contracts with named owners.
7. Require a playable experiment or explicit evidence before promoting a stage. Generated documents alone cannot pass a gameplay or release gate.
8. Keep engine, genre, monetization, multiplayer, narrative, AI-image generation, and live operations conditional. Do not inject them when the project does not require them.
9. Preserve provenance and licenses for every external or generated asset.
10. Do not create a complete-looking fictional production plan by inventing budgets, dates, market facts, balance values, or test results.
11. For a Skill-enabled new project, provide [01-new-game-production-system-bootstrap-zh.md](assets/prompts/01-new-game-production-system-bootstrap-zh.md) as the reusable initialization entry. After initialization, provide [02-stage-gated-continuous-development-zh.md](assets/prompts/02-stage-gated-continuous-development-zh.md) for stage-gated long-running development. When the same process must run in plain ChatGPT without this Skill, provide [chatgpt-master-prompt-zh.md](assets/prompts/chatgpt-master-prompt-zh.md) instead. Preserve each prompt's modes, state, evidence, gate, and honesty contracts; do not reduce it to a role-only prompt.
12. Separate domain authority (`docs/game`), execution orchestration (`docs/execution-plan`), and material engineering (`docs/design-materials`). They cross-reference one another but never become competing truth sources.
13. Keep one work-state authority. Planning tables are views and contracts; accepted progress is changed only through the declared state transition and evidence.
14. Treat a portable repository-local validator as the minimum structural gate. Its PASS does not prove gameplay, visual quality, device behavior, or release readiness.
15. Repository cleanup, remote creation, merge, push, and branch deletion require explicit user authorization and exact-target checks. A request to plan these actions is not authorization to execute them.
16. When a user explicitly identifies as the sole developer and delegates routine internal discipline sign-off, record that delegation as an `Accepted fact` and assign work/review to named professional hats or agent identities. Missing fictional staff is not a blocker. Delegation never substitutes for package evidence and does not imply spending, credentials/privacy, public release, destructive actions, or external legal commitments.
17. Treat a missing free, reversible local development capability as work to provision, pin, probe, document, and roll back—not as a user question or terminal blocker. Escalate only after reproducible installation/repair attempts fail or the action crosses an approval boundary such as payment, credentials, external terms, production/public mutation, or material destruction.
18. An explicit owner attestation may serve as provenance and allowed-use evidence for owner-created or AI-generated project assets when its scope and date are recorded. It does not replace tool/model metadata for new generations, third-party/trademark screening, visual review, editing/cut QA, engine import, device/context acceptance, or release review.
19. Keep the Skill project-agnostic. Never copy a source project's name, acronym, repository path, identifier prefix, fixed content count, engine decision, stage decision, staffing assumption, or game rule into the default workflow. Named games and engines may appear only as explicitly optional, replaceable examples. Define document-type abbreviations locally when needed; never reuse an unrelated project's acronym as a project identity, namespace, role, or file prefix.
20. Treat large-team job names as mappable capability hats, not a universal staffing chart. Register every relevant capability, assign one canonical authority, and create a separate sub-spec only when it has an independent rule boundary, owner, change cadence, or gate. Resolve conditional lanes to `Required`, `Deferred`, or `Not applicable`; do not leave them silently missing.
21. Hand one bounded package directly to `$develop-game`, or hand a durable/multi-package production window to `$run-game-production`, only after every dependency-ready package has a complete accepted execution contract. The runtime may project packages, lease work and reconcile candidate receipts; it cannot implement, alter project state or accept a gate. The planning Skill validates returned candidate evidence and owns every later state/gate decision.
22. When natural-language intent, references or slice scope are material, compile them into the governed GameIntent, art-direction grammar and vertical-slice contracts in [intent-and-art-direction-compilers.md](references/intent-and-art-direction-compilers.md). Preserve sources and uncertainty; do not turn a plausible compiler output, fixed quality score or generic profile into accepted product truth.

## Core procedure

### 1. Establish context and authority

- Locate repository instructions, current project state, canonical registry, stage definitions, accepted decisions, evidence, and data sources.
- In `Adopt`, inventory every candidate source by domain, status, owner, editability, and last validation. Extract conflicts before editing.
- In `Adopt`, if candidate stage vocabularies conflict and no accepted stage authority exists, use the default `Intake` only as the reconciliation workflow stage, keep `gate_status=not_ready`, and block a reconciliation item with the conflict IDs. Do not choose a candidate stage or invent an unresolved stage. Preserve an already accepted stage until an explicit change decision replaces it.
- In `New`, first capture the project display name and target planning root. Create the minimum core: brief, assumptions/questions, canonical registry, discipline coverage, stages, decisions, risks, core design, roadmap, and one state file.
- Do not persist a project state until display name and stable project ID are confirmed. In chat-only intake, use an explicitly non-persistable `DraftState` with null unknown identity fields instead of inventing placeholders.
- Use `scripts/init_game_production.py` only for an empty/new planning root. Dry-run first. Never run it over an adopted repository without an approved path mapping.
- For an explicitly requested complete initial package, pass `--complete-package` so the initializer also scaffolds linked Outline authorities for every discipline. Leave non-applicable lanes explicit instead of deleting their coverage rows.
- When the user requests a full-flow automation framework, material-production workspace, repository handoff, or a portable project skeleton, add `--production-system`. Combine it with `--complete-package` for the complete automation-ready package. This adds orchestration, material engineering, handoff, repository, and validation contracts without claiming that the product has passed a gameplay gate.
- When the user explicitly requests external-tool discovery, assessment, selection, or controlled execution, add `--external-integrations`. It implies `--production-system` and scaffolds exactly four companion-owned contracts: `docs/execution-plan/external-integrations.md`, `data/external-tools-register.csv`, `docs/execution-plan/external-capability-bindings.csv`, and `data/integrations.lock.json`. Empty templates are valid until a tool is selected. Do not add an external overlay to industrial or large-scale profiles unless this flag is explicitly passed.
- When 3D content is an accepted production lane, add `--3d-production`. It implies `--production-system` and scaffolds the 3D profile, asset contract, source-derived graph, mesh, material/texture, rig/animation, LOD/collision, deterministic export/import, and acceptance contracts. Do not add it to 2D/audio-only projects. An external 3D repository still requires the separate integration overlay and `$integrate-game-production-tools` review.
- When the user requests an industrialized game documentation package, formal project dossier, full PRD, direct-development specification set, or reproducible Office/PDF/ZIP delivery, add `--industrial-package`. It implies `--complete-package --production-system`, deepens the same canonical authorities instead of creating competing PRDs, and adds authoring registers, industrial traceability, package validation, and delivery tooling.
- When a large or highly coupled project requires fine-grained system, combat, numerical, level/content, UI/UX, narrative, operations, or technical/configuration ownership, add `--large-scale-disciplines`. It implies `--industrial-package`, creates the complete capability and numerical-governance registers, and leaves conditional lanes unresolved until project evidence determines applicability. Use the project-local materializer only after a row is `Required` and a separate authority is justified.

Read [workflow-and-gates.md](references/workflow-and-gates.md) for phase questions, evidence, and gate decisions.

### 2. Frame the product and highest risks

- Define target player, player promise, minute-to-minute actions, core loop, short/medium/long loops, pillars, non-goals, failure signals, platform, capacity, and quality target.
- When inputs are conversational or adjective-heavy, compile a `Candidate` GameIntent and art-direction grammar before expanding documents or dispatching production. Bind their accepted identities/digests into the vertical-slice and work-package contracts.
- Build a system/resource/decision map. Show how player actions change state and create the next choice.
- Rank product, gameplay, usability, technical, content, production, commercial, and release risks by impact × uncertainty × cost of late discovery.
- Design the smallest experiment sequence that attacks the highest unresolved risk, with success, stop, and deletion conditions.

### 3. Materialize only required discipline documents

Use the deliverable matrix in [output-contracts.md](references/output-contracts.md). A request for a “complete initial package” means coverage across every relevant discipline, with explicit statuses and links—not equal depth or invented detail everywhere.

For the `Industrial package` profile, read [industrial-package-mode.md](references/industrial-package-mode.md), then apply [industrial-package-domain-contracts.md](references/industrial-package-domain-contracts.md) and [industrial-package-validation.md](references/industrial-package-validation.md). The industrial layer must:

- deepen the existing product and discipline authorities rather than duplicate them;
- separate prose intent, structured authoring data, generated exports, evidence, and packaged deliverables;
- preserve the full outcome → requirement → design → work/data/asset → test → evidence → gate-decision chain;
- keep commercial, live-operations, multiplayer, narrative, localization, platform, and engine lanes conditional;
- distinguish `Planned`, `Blocked`, `Excluded`, `Verified`, and `Accepted` instead of treating file presence as completion.

For `Large-scale disciplines`, also read [large-scale-discipline-decomposition.md](references/large-scale-discipline-decomposition.md). Maintain the eight capability families and their project-level applicability in `data/authoring/discipline-decomposition.csv`. Keep the existing broad documents as family authorities until a row has a justified independent boundary. Then preview and apply `tools/materialize_game_discipline.py`; update the registry instead of creating an untracked parallel specification.

Treat numerical design as a horizontal authority across combat, systems, economy, progression, rewards, content pacing, difficulty, operations, and player-experience curves. Require parameter families, dependency/impact edges, target-versus-observed curves, reproducible simulations, telemetry metrics, tuning experiments, version drift, and rollback. Never turn target curves or seed values into observed facts.

Apply the quality contracts in [discipline-standards.md](references/discipline-standards.md). At minimum cover:

- product and system design;
- combat or interaction rules when applicable;
- balance, economy, progression, content data, and simulation needs;
- level, encounter, map, onboarding, and accessibility;
- UI/UX states and feedback;
- art, animation, VFX, audio, narrative, localization, and licensing as applicable;
- engine architecture, data, save, performance, tooling, build, and release;
- QA, playtest, evidence, production dependencies, and stage gates.

### 4. Build the execution and automation system

- Convert accepted roadmap scope into dependency-ordered work packages. Give every package an ID, stage, source authority, write boundary, dependencies, acceptance, evidence path, rollback, and state item.
- For an executable package, also declare the executor, execution-receipt destination, exact source identity, deterministic reproduction context, runtime profile, protected actions, and any immutable external-capability bindings. Invoke `$develop-game` directly for one bounded increment; use `$run-game-production` for durable queueing, parallel independent packages, recovery, incident, snapshot, cost or cross-session operation.
- Maintain explicit traceability: player outcome → canonical requirement → work package → implementation or asset → test → evidence → gate decision.
- Keep planning status out of the canonical state machine. A package becomes complete only when its referenced state item reaches `accepted` with saved evidence.
- Treat the optional external companion as a bounded overlay: it performs discovery, assessment, selection and execution; the formal project register is curated and does not include every submitted repository. Rejected, needs-review and unavailable candidates remain outside the selectable catalog. Bindings map selected capabilities to existing state work items and execution packages for planning authorization only; they never represent progress. Tool output is Candidate evidence until the normal work-package, evidence and gate contracts accept it.
- Define one repeatable loop: orient → select ready work → declare boundary → optionally project through the run layer → execute through `$develop-game` → reconcile candidate evidence → save evidence → let the owning plan/gate decide state → refresh derived views → choose the next item.
- Install a repository-local, standard-library validator when the workspace is expected to move between devices or Agents. Validate links, identifiers, CSV shape, dependency DAGs, state references, material mappings, generated artifacts, and Git conditions appropriate to the requested handoff.
- Use `docs/design-materials` for asset registers, review boards, batch plans, cut specifications, cell maps, import presets, provenance, and in-engine acceptance. Runtime atlases and source boards are different artifacts with different acceptance.
- Use `docs/handoff` for prerequisites, startup order, known risks, verification commands, and the next bounded task. Do not put volatile progress into the startup prompt when state files can carry it.

Read [automation-and-handoff.md](references/automation-and-handoff.md) for the operating model, work-package contract, validator boundary, repository workflow, and cross-device handoff.

### 5. Coordinate professional passes

If subagents are available, the main conversation acts as producer plus lead system designer and delegates bounded work. If not, perform the same roles sequentially as explicit review hats.

- In a solo project with explicit delegation, use the accountable owner plus delegated professional hat/agent identity; do not invent staffed humans or leave routine roles unassigned.
- Separate the implementing identity from the accepting reviewer for material-risk work. A delegated internal signature records responsibility, not automatic acceptance.
- Activate one owner and at most two reviewers at once.
- Split four-or-more-discipline work into a design pass and a technical/QA pass.
- Prevent concurrent edits to the same canonical or state file.
- Specialists propose evidence and memory deltas; the main conversation resolves authority and writes governance state.
- QA may block acceptance but may not rewrite product intent.

Read [specialist-routing.md](references/specialist-routing.md) before delegating or defining a multi-Agent workflow.

### 6. Plan content and assets from accepted scope

- Derive every asset from an accepted or explicitly candidate content/system ID. Do not brainstorm thousands of assets independently of scope.
- Separate concept/reference boards from production-ready sprites, models, UI, animation, VFX, and audio.
- Lock style, scale, perspective, readability, technical budgets, provenance, source formats, export settings, and in-engine acceptance before batch production.
- Use `AssetID` for individual deliverables. Use optional `BoardID`/`BatchID` only when grouped generation or outsourcing materially helps production.
- Treat generated imagery as `ReviewNeeded` until provenance, visual, cutout, scale, and in-engine QA pass.
- Accept a scoped owner attestation as provenance/use-permission evidence for the assets it explicitly covers, while keeping every later material gate independent.
- Use `assets/templates/art-asset-masterplan.md`, `assets/templates/art-batch-status.csv`, and `assets/templates/art-generation-log.md` when a project needs a concrete batch ledger. In an automation-ready package, place the corresponding operational files under `docs/design-materials` and add cut, cell-map, provenance, import, and in-engine acceptance contracts. Use `assets/templates/balance-table-schema.md` when the balance authoring contract needs fields and sample rows.
- Use `scripts/next_art_batch.py` to select a batch only after blocking review states and `BlockedReason` values are resolved. Use `scripts/transition_art_batch.py` to preview or atomically apply a legal board transition; `Accepted` requires new `--review-evidence`, while `Imported` requires new `--engine-evidence` and `--qa-status Passed`. Use `scripts/inspect_art_board.py` for mechanical image checks; its result never replaces visual, license, or in-engine review.
- After changing Skill scripts, templates, or state contracts, run `python scripts/selftest.py` and the system `skill-creator` validator before publishing the Skill.

Read [state-and-art-pipeline.md](references/state-and-art-pipeline.md) when state transitions, manifests, generated assets, batch continuation, or import handoff is in scope.

### 7. Validate, decide, and update state

- Run `scripts/validate_game_state.py` before continuation and before a gate.
- If the project contains `tools/validate_game_production_workspace.py` or a declared equivalent, run it before handoff and after structural changes. Use optional Git checks only when the requested acceptance requires them.
- If the project contains `industrial-package.json`, run `tools/validate_industrial_package.py` at the appropriate `structure`, `content`, or `delivery` gate. Build the ZIP only after the delivery gate passes; record its manifest, integrity result, and limitations.
- If the project contains `large-scale-production.json`, resolve every capability lane before its content gate. A large-scale structure PASS only proves that the taxonomy, authorities, registers, templates, and materialization route exist; it does not prove that every lane is applicable or production-ready.
- Use `scripts/next_work_item.py` to select work only after dependencies are accepted.
- Use `scripts/transition_work_item.py` for controlled status changes; preview by default and apply explicitly.
- Save evidence before accepting a work item or stage.
- End each gate with only the domain decision declared by its accepted contract. Map that decision to the compact persisted readiness status described in `state-and-art-pipeline.md`.
- Update the canonical source, affected tests, displaced scope, risk register, decision record, and state in one coherent change.

## Continuation rule

When the user says “continue”:

1. Find and validate `game-production-state.json` or the project's declared equivalent.
2. Read the canonical registry and current stage gate.
3. Report active or blocked items first.
4. Otherwise select the first dependency-ready item.
5. State its inputs, write boundary, acceptance, evidence, and risks.
6. Invoke `$develop-game` for one bounded increment, or `$run-game-production` for a durable/multi-package run that dispatches to `$develop-game`; otherwise preserve the same plan/runtime/executor/receipt boundaries explicitly.
7. Independently inspect and validate its candidate evidence and execution receipt.
8. Save accepted evidence, then atomically update state through the declared transition tool. A valid receipt alone never accepts the item.

If state and files disagree, stop and reconcile. Do not guess.

## Handoff rule

When the user requests cleanup, publication, or another-device continuation:

1. Validate canonical documents, state, execution packages, material registers, generated artifacts, and tracked/untracked files.
2. Inspect ignore/attributes rules, current branch, all local branches, configured remotes, divergence, and repository identity before any mutation.
3. Preserve unrelated user changes. Merge only work whose scope and verification are understood; do not delete an unmerged branch merely because its name looks temporary.
4. Pull or fetch before push when a remote exists. Resolve conflicts by canonical ownership and evidence, not by selecting one side wholesale.
5. Treat archives and other byte-sensitive deliverables as binary (`-text`) and verify hashes when exact reproduction matters.
6. After publication, validate a fresh shallow clone or clean checkout with the repository-local commands.
7. Write the continuation prompt from verified repository identity, prerequisites, startup commands, authority order, current state, known risks, and the next bounded package.

The handoff is complete only when remote/branch/commit identity is reported, the fresh-checkout verification result is recorded, and no local-only necessary file is omitted.

## Package maintenance boundary

The workspace validator, industrial-package validator, bootstrap compiler, and
end-to-end selftest are intentionally cohesive distribution entrypoints. They
have explicit file-level code-health exceptions because splitting their
transactional schema/fixture flow during managed-package adoption would add
more release risk than clarity. Do not add unrelated responsibilities to them.
Remove each exception when helper extraction can preserve its CLI, deterministic
outputs, validation semantics, and complete selftest coverage without a
compatibility shim.

## Completion standard

Declare the planning task complete only when:

- relevant disciplines have canonical owners and explicit coverage status;
- assumptions, exclusions, risks, and unresolved choices are visible;
- system, data, content, asset, technical, QA, and production dependencies agree;
- stage goals have observable acceptance and named evidence;
- the smallest next experiment targeting the highest unresolved risk is identified;
- saved state matches the documents;
- work packages, dependency views, and traceability rows agree with that state;
- required material assets have source, production, cut/import, provenance, and in-engine acceptance contracts;
- the portable validator passes for the structural scope it actually checks;
- when the industrial profile is requested, its profile manifest, source/data registers, industrial traceability, QA/simulation contracts, deliverable register, validation reports, and reproducible package manifest agree;
- when the large-scale layer is requested, all capability lanes have explicit applicability and one authority, materialized specs match the registry, required lanes have owners/reviewers/requirements/tests, and the numerical dependency, experience-curve, simulation, telemetry, tuning, version, drift, and rollback chain validates;
- any requested repository handoff has a verified remote identity, clean intended branch, fresh-checkout evidence, and usable continuation prompt;
- no unverified claim is presented as completed evidence.
