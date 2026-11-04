---
title: Agent And Model Selection Boundary
description: User-approved delivery-stage model routing for Agent tasks, separate from product API parameters and protected against silent model upgrades.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: user
side_effects: none
applies_to:
  - Agent-readable devrules rules, workflows, templates, and operating guides
use_when:
  - Selecting a host model and effort for planning, minimal foundation/core, detailed delivery, major-module audit, or audit remediation.
  - Reviewing whether shared guidance is portable across Agent/model choices.
  - Migrating legacy per-document model declarations.
do_not_use_when:
  - The product itself is choosing an AI provider or request shape; that belongs to project architecture and implementation.
outputs:
  - approved delivery class and host model selection
  - upgrade proposal requiring explicit user approval when the mapping changes
---

# Agent And Model Selection Boundary

The user and host retain final control of the active Agent, model, and reasoning
controls. A direct per-task user selection outranks the delivery profile below.
When the host can create or hand off a task with an explicit model and effort,
use the currently approved delivery profile to balance outcome quality against
compute cost. This profile governs Agent task selection only; it never chooses
an AI model or request parameter inside the product being built.

## Approved Delivery Profile

The current user-approved profile is:

| Delivery class | Evidence | Model and effort | Cost-quality intent |
| --- | --- | --- | --- |
| Product and delivery planning | The project is initially reconciling `docs/execution-plan`, `docs/design-materials`, PRD, architecture direction, traceability, or cross-phase development planning. | `gpt-5.6-sol`, `xhigh` | Spend the strongest deliberate reasoning where a weak plan would multiply downstream rework. |
| Minimal foundation and core slice | The task establishes only the technical skeleton, durable boundaries, and the smallest truly differentiating end-to-end product or gameplay path needed to prove the architecture. | `gpt-5.6-sol`, `medium` | Spend frontier implementation capacity only where an early structural mistake would multiply later cost. Stop before feature breadth or ordinary detail work. |
| Logic-bearing detailed module delivery | The accepted skeleton and critical path exist; the task implements the majority of production code: ordinary and large feature modules, stateful UI, integrations, diagnosis, tests, polish, repair, and bounded hardening. | `gpt-5.6-luna`, `max` | Give sustained implementation volume to the delivery model while retaining deep reasoning for real logic and uncertainty. |
| Deterministic mechanical delivery | The task is bounded, reversible, follows an already-proven pattern, changes no durable architecture/data/security/product contract, and has repeatable acceptance evidence—for example a mechanical rename, fixture update, standard-driven style migration, or routine generated adaptation. | `gpt-5.6-luna`, `high` | Avoid paying maximum reasoning cost where the decision has already been made; verification does not weaken. |
| Major-module code audit | A coherent capability module has been implemented and tested by detailed delivery and is ready for independent acceptance. Audit the complete module boundary, callers, data/state flow, failure paths, security, performance, and tests without editing. | `gpt-5.6-sol`, `xhigh` | Buy strong independent reasoning once per meaningful module boundary, not once per file, slice, or commit. |
| Audit remediation control and risk-bearing repair | A current major-module audit has accepted P0/P1, architecture, state-consistency, concurrency, security/privacy, data migration, public-contract, or otherwise high-consequence findings. | `gpt-5.6-sol`, `medium` | Sol owns triage, high-risk implementation, the consolidated remediation boundary, and final acceptance. |
| Delegated local audit repair | Sol remediation control classifies an accepted finding as local, mechanical, low-consequence, and fully covered by explicit regression evidence. | `gpt-5.6-luna`, `high` | Let Luna execute bounded P2/P3 or mechanical fixes while Sol retains remediation ownership and final acceptance. |

Classify from the task outcome and current accepted phase evidence, not from a
filename alone. A task that edits an execution plan while implementing a small
detail remains detailed delivery; a task that changes the real architecture or
core product contract returns to the applicable stronger class. Split mixed
work at a real phase boundary instead of choosing one expensive model for an
entire long initiative.

Foundation/core work must remain intentionally small. Its done boundary is the
technical skeleton plus the minimum critical vertical slice and fresh proof
that later modules can build on the chosen contracts. Before handing off, it
must leave a dependency-ordered, acceptance-backed implementation plan for all
remaining feature breadth and detail; Luna owns that work. “Core” is never a
synonym for every important feature, every shared component, or the whole MVP.

Detailed delivery owns most actual coding. Use Luna `max` for logic-bearing
features, state, integration, diagnosis, and materially uncertain UI/content
behavior. Luna `high` is allowed only when the task is deterministic, bounded,
reversible, already patterned, carries no durable contract or protected-risk
change, and has repeatable acceptance evidence. A lower effort never reduces
tests, review scope, or completion evidence; uncertainty returns the work to
Luna `max`.

After Luna completes and tests each
major module, submit the entire coherent module to a fresh Sol `xhigh`
read-only audit. A major module is a stable product-capability boundary with
meaningful behavior and dependencies, not an arbitrary file, ticket, or small
slice. Sol `medium` owns the remediation batch: it classifies findings, directly
repairs high-consequence logic and contracts, defines evidence, and makes the
final acceptance decision. It may delegate only local mechanical P2/P3 fixes
to Luna `high`; those edits return to the same Sol-owned remediation batch for
review and fresh proof. Do not spend this audit cycle on every commit: batch
work at real module boundaries, and do not claim audit closure from review
prose without fresh tests after remediation.

## Cost And Quality Observation Loop

When the host exposes usage evidence, record it at major-module acceptance
without inventing unavailable numbers:

- model, effort, elapsed time, and input/output usage for planning, delivery,
  audit, and remediation tasks;
- first-pass focused/integrated test result and time to accepted module;
- audit findings by P0/P1/P2/P3 or the project's equivalent severity;
- remediation owner, reopened finding count, and escaped defects discovered
  after acceptance; and
- total observed Agent cost or usage per accepted major module.

Review the profile after roughly 30 days or 8–12 accepted major modules,
whichever produces useful evidence. A low serious-finding yield may justify a
proposal to reduce audit frequency for proven low-risk module classes. A high
serious-finding yield requires better plans, acceptance criteria, delivery
inputs, or tests before weakening audit. Sustained remediation effort above
roughly one quarter of module delivery effort is a diagnostic signal, not an
automatic threshold. Any resulting model/effort mapping change still requires
the explicit approval below.

Apply this profile when creating the next lifecycle task or dispatching a
separately owned task. The current task cannot silently change its own model;
when its active selection materially mismatches the class, finish the safe
bounded slice or use the normal fresh-task handoff. Never create a successor
solely to optimize a trivial model mismatch.

## Dynamic Upgrade And Approval

Model names are a dated compatibility mapping, not permanent architecture.
When the host exposes newer models, propose a replacement by role rather than
by version number:

1. map the candidate to planning, minimal foundation/core, logic-bearing or
   deterministic delivery, major-module audit, remediation control, or
   delegated local-repair work;
2. compare observed capability, latency, and cost for representative tasks;
3. preserve or improve the current quality floor and cost-quality rationale;
4. show the old and proposed mapping plus evidence and fallback; and
5. obtain explicit user approval before changing the approved profile.

Until approval, keep the last approved mapping. Availability alone, a newer
name, a benchmark headline, or a host default is not approval. Record an
approved replacement in this canonical policy (and release it through normal
devrules governance) so projects do not drift independently.

## Shared Rule

- Shared documents inherit the current runtime selection; they do not repeat a
  model compatibility declaration in each file.
- A direct user-selected task model is never replaced or silently supplemented
  by the delivery profile.
- Shared rules describe goals, evidence, permissions, and capability needs.
  When a capability is unavailable, report the gap or use a portable path that
  preserves the requested outcome.
- Do not translate the Agent delivery profile into provider request fields in
  product source, shared product templates, or application runtime code.

## Runtime Effort Calibration

Reasoning depth follows uncertainty; execution and verification rigor follow
consequence. The current model or reasoning selection never raises a task's
implementation lane, authorization, or proof surface by itself.

- When the host exposes a selection that is materially stronger than the task
  needs, optionally advise the user once and continue through the lightest
  sufficient path. Do not pause low-risk work merely because the selected
  effort is higher.
- When the exposed selection is materially weaker than the task needs, advise
  the user. Pause only a protected high-risk mutation whose reliable completion
  requires the missing capability; safe inspection and reversible work may
  continue.
- When the host does not expose the current model or reasoning selection, do not
  infer it or manufacture a mismatch warning.
- Keep replacement proposals dated and evidence-backed. Only a user-approved
  mapping becomes the active Agent delivery profile.

Use additional reasoning to identify the correct owner, reject weak options,
and reduce the solution. Do not convert model uncertainty into extra
fallbacks, guards, configuration, abstractions, tests, gates, Agents, or
workflow steps.

## Portable workflow density

The dated delivery mapping is a preference for authorized task dispatch, not an
allowlist for devrules. A user-selected Astra, Sol, Luna, GLM, DeepSeek or another
model retains the same outcome and safety contracts on Codex, Pi, Claude Code,
Cursor or another host. No model name alone proves ability or inability. Do not
create a task or switch a provider merely to match the table.

Start with the task's uncertainty, consequences and observed host capabilities.
Use concise outcome/constraint instructions where sufficient; add a bounded
checklist, example, checkpoint or specialist method only when the task needs it
or observed behavior misses the contract. Templates are reusable aids unless an
applicable owner explicitly makes an obligation mandatory. Reduce scaffolding
when evidence shows equivalent reliable results. Record model/host identity only
when exposed, and send recurring outcome evidence to existing retrospective and
learning owners without automatically rewriting global policy.

## Product Boundary

A product may intentionally use OpenAI or another provider and may expose model
and request controls. Those are product architecture decisions owned by that
project. devrules may help evaluate them when the task explicitly concerns the
product's AI integration, but it must not preselect them through a global
overlay or universal workflow.

Provider-specific examples must therefore be conditional on a provider already
selected by the project. They are examples or adapters, not shared defaults.

## Compatibility Evidence

Record compatibility findings in focused test results, release notes, or a
project-local decision when the distinction matters. Do not turn observed
compatibility into executable routing metadata unless the project itself owns
that router.

Legacy per-document `model_support` declarations are ignored during project
operation and removed during an explicit v3 migration. Their former `default`
or `preferred` values never override the host selection.
