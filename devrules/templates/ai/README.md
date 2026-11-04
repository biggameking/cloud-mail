---
title: AI Domain Templates
description: Index for AI middle-platform patterns covering providers, routes, prompts, agents, long-running runtimes, governed memory, workflows, on-device inference, and template extraction.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - AI-native products
  - AI-assisted SaaS features
  - content generation systems
  - agentic automation
  - long-running coding, research, or autonomous Agent products
  - accountable knowledge, context-graph, and decision-support products
  - persistent and shared Agent memory products
  - translation and extraction pipelines
  - mobile and native on-device inference
use_when:
  - A project calls external or local AI models.
  - AI behavior must be configurable, observable, or reusable across features.
  - Prompts, agents, routes, or generated templates need product-grade management.
  - Decisions, evidence, causal links, and point-in-time truth must remain
    explainable across retrieval, persistence, and export.
  - Agent memory must remain source-grounded, permissioned, correctable,
    recoverable, and bounded across capture and retrieval.
do_not_use_when:
  - A one-off script can call a single model with no product surface.
  - The project already has a mature AI platform and only needs a local bug fix.
outputs:
  - AI service boundary
  - model routing policy
  - prompt management plan
  - agent management plan
  - workflow and evaluation plan
  - long-running Agent runtime and recovery evaluation plan
  - accountable context-graph and decision-provenance plan
  - governed Agent-memory architecture and evaluation plan
  - on-device inference evaluation plan
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/debug-root-cause.md
  - devrules/workflows/devrules-audit.md
last_reviewed: 2026-08-21
---

# AI Domain Templates

AI capability should be treated as a platform layer, not a scattering of direct provider calls. The useful separation is:

1. Provider adapters and request execution.
2. Model registry and model discovery.
3. Feature routes that choose models and fallback behavior.
4. Prompt registry and effective prompt resolution.
5. Agent definitions that compose prompts, variables, tools, and workflow steps.
6. Observability, usage, rate limits, and admin configuration.

## Recommended Reading Order

| Task | Read |
| --- | --- |
| Build a provider-neutral AI service | `ai-service.md` |
| Route features to different models | `model-routing.md` |
| Manage prompts, versions, overrides, and variables | `prompt-management.md` |
| Manage preset and custom agents | `agent-management.md` |
| Build single-agent, multi-agent, pipeline, learning, or revision flows | `agent-workflows.md` |
| Evaluate a persistent coding, research, or autonomous Agent runtime | `long-running-agent-runtime.md` |
| Build an accountable context graph or decision-support knowledge layer | `accountable-context-graph.md` |
| Build or evaluate persistent, shared, human-governed Agent memory | `governed-agent-memory.md` |
| Evaluate local AI for a mobile or native app | `on-device-inference.md` |
| Extract reusable templates from examples or documents | `template-factory.md` |

## Domain Principles

- Prompt definitions and agent definitions are separate assets. A prompt can be reused by many agents; an agent can compose many prompts.
- Feature routes should express product intent, not provider names. For example, route by `longform_polish`, `entity_extraction`, or `repo_analysis`, then resolve to a model.
- Runtime code should accept a resolved execution plan rather than reading every configuration source directly.
- User overrides should be explicit, scoped, and reversible.
- Usage accounting and observability belong near the execution boundary, not only in UI state.
- Failed AI calls should produce debuggable evidence: route, provider, model, prompt version, token/size estimate, latency, and sanitized error category.
- Keep shared Agent governance model-neutral. Product-owned provider adapters
  and request parameters belong in the project only after that project selects
  the provider and capability.
- Keep client presentation separate from long-running execution authority.
  Treat generation-aware replay as an optimization and a coherent durable
  snapshot as the recovery baseline.
- For effect-bearing Agent turns, keep the pre-effect route separate from the
  post-effect outcome and order independent postcondition validation before
  durable writeback, accounting, and projection readback.
- An ordered journal makes progress resumable, not exactly-once. Close the
  effect-to-receipt crash window with idempotency, durable intent/outbox, or
  authoritative reconciliation; otherwise surface uncertainty.
- Keep self-refinement supplemental, scoped, evidence-backed, conflict-checked,
  and reversible. Do not let an Agent silently rewrite immutable authority or
  grow durable state beyond what users and runtime surfaces can inspect.
- Process isolation is not a security sandbox. Model-generated code and
  untrusted repositories need a real restricted execution boundary.
- Treat an on-device bridge, native engine, model/weights, and optional adapter
  as separate versioned artifacts. Require physical-device evidence and keep
  model proposals outside app authorization and side-effect ownership.
- Keep evidence and decisions in a canonical, provenance-bearing record.
  Treat graph indexes, embeddings, caches, and exports as rebuildable
  projections; similarity is neither truth nor authority.
- Keep Agent-memory content and asset control distinct: resolve explicit
  bindings plus current ACL before retrieval, label imported results with
  provenance, and never let a shared service token impersonate user-level
  authorization.
- Make memory capture durable and observable. Stable event identity, an outbox
  or durable receipt, idempotent replay, atomic cursor advancement, dead-letter
  recovery, and typed write failure take priority over silent availability.
- Inject only compact governed state; expose large raw history, documents, and
  code knowledge through bounded read-only tools by default.
- Distinguish when a fact was valid in the world from when the system learned
  it. Retraction should preserve history; purging must propagate through every
  derived copy without retaining sensitive content in a tombstone.

## Case Patterns To Borrow

- Separate model configuration, route policy, provider resolution, request building, prompt building, and response parsing.
- Keep prompt definitions and agent definitions as first-class concepts so custom agents do not duplicate every prompt.
- Use provider adapters and feature-specific services so product logic stays independent from provider selection.
- Separate prompt-manager UI from agent runtime memory, streams, safety review, and persistence.
- Treat agent definitions, routing rules, and workflow design as operational product surfaces.
- Separate child admission from completion, and mutation retry from uncertain
  side-effect reconciliation in long-running runtimes.
- Treat typed turn phases as an executable receipt chain; a phase list or
  source-shape test is not proof that the side effects or recovery window work.
- Verify recovery claims with concurrency, restart, version-skew, and real
  process-fault evidence rather than only mocked happy paths.
- Separate first asset acquisition from steady-state offline inference, and
  preserve a tested missing/corrupt-asset fallback.
- Make evidence-to-decision and causal links typed and inspectable, return
  source identities with retrieval results, and never hide random embeddings,
  silent empty results, or metadata loss behind a successful status.
- Separate raw events, atomic memories, scenario context, long-lived profiles,
  reviewed Skills, and source knowledge when their provenance, lifecycle, and
  context-assembly roles differ.
