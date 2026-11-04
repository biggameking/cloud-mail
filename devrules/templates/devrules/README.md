---
title: devrules Domain Templates
description: Index for project-local devrules structure, maintenance, reusable Agent operation recipes, and conditional run-state contracts.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - repositories initialized with devrules
  - template evolution work
  - multi-repository engineering systems
  - repeated Agent-operated procedures and tasks
use_when:
  - A repository needs a project-local devrules instance.
  - The template system itself is being reviewed or extended.
  - A repeated procedure needs a tool-neutral recipe or optional resumable manifest.
do_not_use_when:
  - A task only needs a domain implementation template.
  - A repository has not opted into devrules.
outputs:
  - instance structure
  - memory contract
  - entry binding policy
  - maturity checklist
  - repeatable operation recipe and conditional run-state contract
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/devrules-initialize.md
  - devrules/workflows/devrules-audit.md
  - devrules/workflows/devrules-memory-maintenance.md
  - devrules/workflows/devrules-feedback-update.md
  - devrules/workflows/devrules-evolution-review.md
  - devrules/workflows/repeatable-task-automation.md
  - devrules/workflows/devrules-retrospective.md
  - devrules/workflows/devrules-experience-intake.md
  - devrules/workflows/capability-module-engine.md
last_reviewed: 2026-08-29
---

# devrules Domain Templates

Use this domain when initializing or maintaining a repository-local devrules
instance, or when a devrules-routed task needs a reusable Agent action/run
contract.

## Templates

| Template | Use For |
| --- | --- |
| `devrules-instance.md` | Project-local directory structure, entry binding, memory files, and maturity checklist. |
| `system-blueprint.md` | Portable system design for Agent-neutral entry binding, workspace initialization, context anchors, automation, and memory loops. |
| `workspace-initialization.md` | Batch adoption from a shared template `devrules/` directory into sibling Git repositories. |
| `cloud-phase-report.md` | Portable current-phase report with exact source/PR evidence, remaining criteria and a bounded next step; it creates no scheduler or independent Goal state. |
| `project-truth.md` | Maintaining one compact authority for durable requirements, preferences, owner-declared external facts, observed project reality, causal constraints, conflicts, freshness, consequences, and current gaps. |
| `memory-feedback-loop.md` | Turning daily Agent interactions into concise project-local memory and evolution suggestions. |
| `debug-case.template.json` | Starting input for a privacy-safe, platform-aware Debug experience case. |
| `debug-case.schema.json` | Canonical persisted Debug case contract, including causal confidence, attempts, verification, recurrence, applicability, and abstraction signals. |
| `script-automation.md` | Designing safe cross-platform scripts under `devrules/scripts/`. |
| `automation-opportunity-audit.md` | Auditing discovery, standardization, execution, verification, recovery, and observability before promoting repeated manual work into reusable automation. |
| `repeatable-operation-intake.template.json` | Strict privacy-safe semantic input selected from an approved recorder analysis before deterministic draft compilation. |
| `repeatable-operation-intake.schema.json` | Validation contract for recorder-derived semantic intake; raw capture content is excluded. |
| `repeatable-operation.template.md` | Default project-local recipe for stable procedure, dynamic inputs, abstract capabilities, coherent interaction profiles, semantic steps, and resume behavior. |
| `repeatable-task-run.template.json` | Conditional full run state for batches, cross-session continuation, duplicate-effect protection, item checkpoints, and final reconciliation. |
| `external-acquisition-receipt.template.json` | Strict input for a bounded read-only external channel/backend probe and its authorization and fallback boundary. |
| `external-acquisition-receipt.schema.json` | Canonical receipt contract proving acquisition status without granting source or promotion authority. |
| `retrospective-report.template.md` | Rendering a private weekly coverage, findings, candidate, decision, and effectiveness report from redacted local Agent evidence. |
| `conversation-review-input.template.json` | Recording a complete chronological long-conversation review with mapped user steering, goal revisions, causal findings, and existing-owner reconciliation before private retrospective import. |
| `experience-intake-report.md` | Tracing external cases into capabilities, execution-chain coverage, reviewable additions/changes/removals, and approved monitored promotion. |
| `browser-execution-observation.template.json` | Optional content-free input for one meaningful browser flow observation and later descriptive P2/P3 comparison. |
| `browser-transition-preflight.template.json` | Optional enum-only input for a lightweight pre-transition check that permits a changed-state retry but stops an unchanged repeat. |
| `external-capability-adoptions.schema.json` | Canonical project registry shape for versioned external Agent capability adoption, provenance, authority, privacy, lifecycle, reviewed observation, and candidate-only evolution. |
| `external-capability-adoptions.template.json` | Valid empty reference registry; initialize and reseal through the CLI rather than copying its placeholder project identity. |
| `external-capability-behavior-event.template.json` | Content-free device-local behavior event that immediately collapses into a daily aggregate; never add prompt, arguments, output, path, URL query, or credentials. |
| `external-capability-observation.template.json` | Explicitly accepted, bounded reviewed case input for the project registry. |
| `external-capability-migration.template.json` | Explicit capability mappings for legacy packages not covered by a fixed reviewed compatibility mapping. |
| `capability-runtime-event.template.json` | Content-free field-effect event for one exact promoted implementation revision; it aggregates privately and cannot transition lifecycle state. |
| `model-support.md` | Recording the host/user model-selection boundary and project-owned compatibility evidence without choosing an Agent or model. |
| `external-workflow-adoption-review.md` | Extracting the smallest non-overlapping increment from an external Agent workflow or harness. |
| `ui-task-contract.schema.json` | Canonical generic contract for affected UI task scope, hard constraints, feedback continuity, targets, acceptance, regression, motion, variants, and review requirements. |
| `ui-task-contract.template.json` | Project-neutral starting input for `devrules ui contract`; it records intent without selecting a visual style or framework. |
| `ui-activation-input.template.json` | Complete-read usage binding for the exact sealed `ui-visual-quality` Skill resolved for the active task. |
| `ui-source-brief.template.json` | Project inventory and constraints for read-only component sourcing; missing authority facts remain explicit and never authorize an installation. |
| `ui-runtime-evidence.template.json` | Schema-v4 runtime identity, full-range, hard-constraint, review-role, motion, variant, and observation input for current UI acceptance. |

## Maintenance Rules

- Keep these templates aligned with `devrules/always-readme.md` and core rules.
- Do not add project-local private context here.
- Promote only general patterns that apply across multiple repositories or project families.
- Use the external-workflow adoption review only during explicit template maintenance; it must not become a normal-task lifecycle.
- Use the experience-intake report when a public source is proposed as devrules evidence; its concise adjustment plan is backed by a complete case trace, it supports system reduction as well as addition, and it never imports raw external content as authority.
- Represent durable cross-host Agent plugin, MCP, Skill, workflow, connector,
  or Kernel topology through `modules/*/module.json` and
  `workflows/capability-module-engine.md`; project adoption and lifecycle state
  remain separate authorities.
