---
name: develop-game
description: Implement, repair, test, or integrate exactly one already-accepted and bounded game execution package, including gameplay, engine code, data, UI, audio, 2D/3D assets, performance, saves, tools, or build work, and return reproducible candidate evidence plus a validated execution receipt. Use for 开发游戏、实现玩法、修复游戏问题、制作或接入游戏资产、执行已规划的游戏工作包 when canonical project state, package identity, write boundary, acceptance, and evidence requirements already exist. Do not use to invent or reconcile the game plan, approve design or stage gates, absorb an external repository, promote a reusable capability, or release without separate authority.
metadata: {"ownership":"shared","governs":"agent","activation":"conditional","enforcement":"advisory","decision_owner":"project","side_effects":"local"}
---

# Develop Game

## Mission

Execute one coherent game-production increment from an accepted package to
reproducible candidate evidence. Optimize for a playable, reviewable result,
not for broad code or content volume.

This Skill is the leaf executor in a governed chain:

- `$plan-game-production` owns canonical game facts, work/package definitions,
  readiness, project state transitions, and gate decisions.
- `$integrate-game-production-tools` owns external-source assessment,
  Capability Pack/adapter maturity, locks, and binding proposals.
- `$run-game-production` may lease and dispatch this exact accepted package,
  then reconcile its candidate receipt. It owns no implementation or gate.
- `$develop-game` consumes those accepted contracts and writes only within the
  declared implementation boundary. It never accepts its own output.

## Admission Gate

Before editing, resolve all of the following from project files rather than
chat memory:

1. project identity and repository instructions;
2. canonical game/design/technical sources and current stage gate;
3. one dependency-ready `StateWorkItemID` and `ExecutionPackageID`;
4. goal, scope, exclusions, dependencies, affected contracts, write boundary,
   deliverables, acceptance references, test IDs, evidence destination,
   rollback, and approval boundaries;
5. exact source revision or a stable filesystem snapshot identity;
6. any external capability binding by ID, version, digest, allowed purpose,
   and current lock validation.

If a material field is missing, conflicting, or unaccepted, do not invent it.
Return a compact upstream gap for `$plan-game-production`. If an external tool
or method is proposed but not validated and bound, route it to
`$integrate-game-production-tools`.

Read [execution-contract.md](references/execution-contract.md) for admission,
change, and stop rules. Read [evidence-and-gates.md](references/evidence-and-gates.md)
and [deterministic-production-evidence.md](references/deterministic-production-evidence.md)
before claiming a result. Read [three-dimensional-production.md](references/three-dimensional-production.md)
when 3D content is involved.

## Select One Mode

| Mode | Use |
| --- | --- |
| `implement` | Add the accepted player-facing behavior or production capability. |
| `repair` | Reproduce and fix a bounded defect without redesigning accepted intent. |
| `experiment` | Run the package's time-boxed risk experiment and preserve its result. |
| `asset` | Create, revise, import, or integrate accepted visual/audio/content assets. |
| `verify` | Produce missing focused, playable, visual, performance, save, build, or device evidence without changing product intent. |

One invocation may contain several mechanical steps, but it owns one package
and one evidence decision. Split work when write boundaries, acceptance owners,
or rollback units differ.

## Execution Loop

1. **Orient.** Read the nearest repository guidance, canonical registry,
   package, state item, current gate, affected contracts, and existing tests.
   Run the project-local structural/state validator before work.
2. **Declare the boundary.** Restate player outcome, hypothesis or defect,
   package IDs, allowed paths, exclusions, budgets, checks, evidence paths,
   rollback, and protected actions. Preserve unrelated user changes.
3. **Validate inputs.** Reproduce the baseline behavior where applicable.
   Validate bound capability locks before use. Missing, drifted, suspended, or
   untrusted capability identities fail closed.
4. **Implement the smallest complete slice.** Keep domain decisions in the
   owning game layer; keep engine, rendering, editor, platform, persistence,
   and external-tool code behind their existing boundaries. Do not widen the
   package to make a failing hypothesis look successful.
5. **Prove the outcome.** Run the focused automated checks and the package's
   representative Agent-operated play/build/asset path. Add save, migration,
   determinism, accessibility, localization, performance, platform, visual,
   or provenance evidence only when affected.
6. **Inspect and record.** Review the complete scoped diff and generated
   artifacts. Preserve raw evidence at declared project paths. Create an
   execution receipt v3 from `assets/schemas/game-execution-receipt.schema.json`
   and validate it with `scripts/validate_execution_receipt.py`. Record whether
   dispatch was direct or came from `$run-game-production`; for runtime dispatch,
   copy the runtime task ID, lease generation, and plan handoff ID, never the
   lease token.
7. **Return candidate evidence.** Report pass/fail/blocked truthfully,
   limitations, rollback readiness, and the exact upstream acceptance owner.
   Do not change a state item to `accepted`, pass a stage gate, promote a pack,
   push, publish, spend, use credentials, or release unless a separate
   authority and workflow explicitly cover that action.

## Evidence Minimum

A `candidate` receipt requires:

- exact project, work-item, package, source, mode, and write-boundary identity;
- an exact reproduction context: build/environment/engine/tool identity and,
  when applicable, fixed seed, scene or fixture, camera, state predicate and
  reached-state truth; a genuine non-applicability requires a reason;
- every changed path within the declared write boundary;
- `outcome_class`, a `playable_delta_id` for a player-visible increment (or
  explicit null/`none` for enabling, risk-reduction, and maintenance work), and
  a `product_outcome` that states the player-visible delta or the no-delta
  reason plus the next integration checkpoint;
- `artifact_maturity_observation` with `authority` set to
  `candidate_observation_only`; the executor and runtime may observe a
  candidate maturity, but may not promote it above the plan-owned current
  maturity;
- at least one executed check and no failed, blocked, or not-run check;
- for `player_visible` work, a complete `player_visible_proof` containing an
  exact launch command, direct input, start state, play peak, terminal state,
  representative capture, and matching artifact/build identities, plus at
  least one passed representative playable/build/runtime path;
- for non-player work, explicit `product_outcome.player_visible_delta=false`,
  `no_player_delta_reason`, and `integration_checkpoint`;
- `authority_scope` (including its digest), evidence-economy metadata, and
  candidate artifact identities, raw evidence paths, and honest limitations;
- for art/content packages, a locked `style_preflight` with style-bible hash,
  canary and fixed-state review evidence; feedback revisions and superseded
  brief references must be recorded. Other packages mark it not applicable.
- immutable capability identity for every external reusable method or adapter
  used by the package.

Tool success, file presence, editor appearance, generated reports, or this
Skill's receipt alone never proves project acceptance.

## Completion Standard

Stop when the bounded implementation and declared proof are complete, the
receipt validates, the diff contains no unexplained path, rollback remains
possible, and the owning plan/gate can independently decide whether to accept,
revise, or reject the candidate evidence.
