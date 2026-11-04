---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Workflow and stage gates

## Contents

1. Intake and reconciliation
2. Risk-driven lifecycle
3. Gate evidence
4. Intake question bank
5. Change control

## 1. Intake and reconciliation

### New project

Capture only facts that change the route:

- one-sentence player fantasy and minute-to-minute action;
- target player, platform, input, session shape, and product intent;
- team size, experience, time, budget, tools, and target quality;
- references and the specific trait borrowed from each;
- engine or technical constraints, if decided;
- existing assets, rights, prototypes, research, and test evidence;
- explicit non-goals and success/stop signals.

Do not ask all questions at once. Ask 1–3 blocking questions, continue with labeled assumptions when safe, and surface the assumptions in the output.

### Existing project

Inventory sources using:

| Source ID | Path / locator | Domain | Editable? | Claimed stage | Claimed metric | Metric definition / denominator / window / data source | Owner | Evidence | Authority status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

Record conflicts separately:

| Conflict ID | Fact family | Source claims | Conflict type | Downstream impact | Evidence available | Decision owner | Resolution criterion | Status | Chosen authority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

Resolve claims using user direction, accepted evidence, player intent, feasibility, dependency impact, and testability—not filename recency. Assign one canonical file per fact family and mark unresolved claims provisional.

If candidate stage vocabularies conflict and no accepted stage authority exists,
use default `Intake` only as the reconciliation workflow stage, keep
`gate_status=not_ready`, and create a `blocked` reconciliation work item whose
`blocked_reason` lists the conflict IDs. This does not accept any candidate
stage. If a verifiably accepted stage already exists, preserve it until an
explicit change decision replaces it. Never add `Unresolved` as another stage.

## 2. Risk-driven lifecycle

| Stage | Question | Minimum outputs | Exit |
| --- | --- | --- | --- |
| Intake | What is true, unknown, constrained, and excluded? | Brief, registry, state, conflicts | Ready / Blocked |
| Product hypothesis | For whom is what experience valuable? | Player promise, loop, pillars, non-goals | Accept / Iterate / Kill |
| Risk framing | What could invalidate the project fastest? | Risk register, prototype order, stop conditions | Prototype Ready |
| Prototype | Does the key gameplay/UX/technical hypothesis hold? | Experiment, repeatable evidence, report | Keep / Iterate / Kill |
| Vertical slice | Can one small segment represent final quality and the whole pipeline? | End-to-end slice contract, budgets, QA | Production Ready / Iterate |
| Production planning | Are scope, capacity, dependencies, and pipelines closed? | Roadmap, content/asset/data/QA plans | Ready / Blocked |
| Iterative production | Can the team deliver stable playable increments? | Builds, tests, evidence, retrospectives | Accept / Iterate |
| Alpha/Beta/RC | Is functionality/content/release quality sufficient? | Defects, compatibility, performance, packaging | Promote / Block |
| Release/Learn | Can the product ship, recover, support, and learn? | Release, rollback, backup, support, retrospective | Release / Hold |

Projects may use different stage names. Preserve the project's accepted vocabulary and map these questions into it instead of adding a parallel lifecycle.

The table above is the default vocabulary for a new project. The stage-gates template uses the same rows. Do not collapse it into a second five-stage lifecycle.

`Handoff` is an operating mode, not a product stage. Repository cleanup, successful push, a portable validator PASS, or a fresh clone proves only the declared operational checks. None of them promotes a gameplay, vertical-slice, production, or release gate without that gate's domain evidence.

### Decision and state mapping

Gate decisions are domain outcomes; `gate_status` is only a compact persisted readiness category:

| Domain decision | Persisted `gate_status` | Meaning |
| --- | --- | --- |
| Ready, Prototype Ready, Production Ready, Accept, Keep, Promote, Release | `accepted` | Current gate contract passed |
| Iterate, Candidate, Hold | `candidate` | Direction remains under bounded revision |
| Block, Blocked | `blocked` | Named missing evidence or dependency prevents a decision |
| Kill | `accepted` | The gate decision is accepted, but the tested direction is stopped; record `last_gate_decision: Kill` and close/reject its work items |
| Not ready or no decision | `not_ready` | Gate review has not been reached |

Never infer the original domain decision from `gate_status`; record the decision and evidence in the gate document/decision log, and optionally in `last_gate_decision`.

## 3. Gate evidence

Every gate checks:

- one source per accepted fact;
- bounded scope and explicit exclusions;
- highest assumptions have validation owners;
- every output has owner, dependencies, acceptance, and evidence;
- failed checks remain failed;
- changed scope names displaced/deferred work;
- state, documents, data, assets, and build identity agree;
- the next stage uses the smallest meaningful experiment that attacks the highest unresolved risk.

Evidence by gate:

| Gate | Required evidence |
| --- | --- |
| Concept | Target player, promise, loop, pillars, exclusions agree |
| Prototype Ready | Risk hypothesis, time box, test method, success and kill conditions |
| Prototype Exit | Repro steps, build/seed, observations or measurements, Keep/Iterate/Kill |
| Vertical Slice | Reachable end-to-end experience; design, UI, audiovisual, technical, QA contracts |
| Production Ready | Capacity, dependencies, authored data, asset pipeline, save/performance/build/QA strategy |
| Milestone | Reproducible build, regression result, known defects, evidence index |
| Release | Export/install, migration, performance, licenses, accessibility, localization, privacy, backup, rollback |

## 4. Conditional intake questions

Ask only when the lane activates:

- New-project initialization: project display name, stable ID when needed, and target planning root before running the initializer. Until name and stable ID are confirmed, a chat-only state is an explicitly non-persistable `DraftState` with null unknown identity fields; do not invent a placeholder or write it as canonical state.

- Multiplayer/network: authority model, latency, security, hosting, moderation, offline behavior.
- Persistence: save scope, compatibility promise, privacy, backups, recovery.
- Commercial: business model, store/channel, pricing constraints, cost ceiling.
- Art/audio: target quality, source rights, internal capacity, editable masters, import formats.
- International release: locales, accessibility, rating, legal/regional obligations.
- Narrative-led product: narrative structure, branching, content volume, tools, localization and performance cost.
- Existing prototype: validated/invalidated assumptions, test identities, logs, observed failures.
- Deadline: capacity, dependencies, uncertainty buffer, and explicit scope cuts.

## 5. Change control

For a material change, record:

```text
Player outcome:
Hypothesis:
Changed contract:
Scope and exclusions:
Dependencies:
Displaced/deferred work:
Evidence and budget:
Regression or migration:
Decision owner:
```

Update the canonical source first, then affected data/assets/tasks/tests/state. Never “fix” disagreement by making every document independently editable.
