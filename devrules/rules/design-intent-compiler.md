---
description: Deterministic, authority-bound, read-only Design Intent compilation for Design Hub Phase 1.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Design Intent Compiler — Phase 1 Rule

## Capability

Phase 1 adds exactly one capability above the Phase 0 foundation:

```text
design.intent@1
```

It depends on `design.hub-contract@1` and may inspect an authority-current Design Brief, compile a deterministic Design Intent Graph, build a Surface Graph and authentic content/state fixture set, preserve unresolved decisions, and render a compact Markdown projection.

## Authority order

The compiler does not discover product meaning from popularity or generic UI patterns. Its inputs are ordered as follows:

1. the current explicit user instruction represented in the reviewed Brief;
2. current product/IA authority;
3. approved project design authority;
4. production components, themes, assets, and manifests;
5. an optional explicit digest-only preference context;
6. shared knowledge and external references only in later retrieval phases.

A stale project, product, or design authority digest blocks compilation. Equal-priority authorities are reported as a conflict rather than silently merged.

## Frontend perspective and product abstraction

Intent compilation must preserve the boundary already owned by the automatic
`ui-execution-contract` and `rules/design-agent-rules.md`. The Design Hub does
not infer interface structure from repository or backend topology.

Using the existing Phase 1 structures rather than a new schema or capability:

- organize the Surface Graph by target user, user journey, task, product object,
  decision, consequence, entry, exit, and reachable state—not by endpoint,
  database entity, service, module, worker, queue, scheduler, provider, or source
  directory;
- preserve P1/P2/P3 content and action hierarchy, happy path, decision points,
  recovery path, and authentic user-facing language when authority provides
  them;
- treat API, schema, storage, service, orchestration, latency, consistency,
  permission, and failure facts as implementation constraints or provenance,
  not as default navigation, headings, labels, components, or product copy;
- use authentic content/state fixtures to express what happened, user impact,
  whether action is required, and the next step rather than copying raw status
  codes, exceptions, retry counters, internal identifiers, logs, or state-machine
  values;
- retain implementation concepts that must stay hidden or be translated as
  affected-scope constraints, and retain optional diagnostics as progressively
  disclosed content only when current product authority justifies a target-user
  need; and
- keep a developer, administrator, observability, infrastructure, support, or
  audit exception explicit when the technical detail is the user's actual work
  object. “Technical audience” alone is not sufficient authority, and secrets
  or unrelated internals remain prohibited.

When current product authority cannot determine whether a technical concept is
a legitimate user object or an implementation leak, preserve the question in
the unresolved-decision ledger. Do not resolve it by copying the current code,
backend vocabulary, common dashboard patterns, or an Agent preference.

This projection adds no new Phase 1 field. It constrains how existing Surface
Graph, authentic content/state, authority, protected behavior, and unresolved-
decision structures are populated and interpreted.

## Deterministic output

The same Brief, authority graph, project-native owner graph, and explicit preference-context digests must produce byte-equivalent JSON and Markdown projections. The compiler must not include clocks, random values, absolute local paths, raw repository URLs, private source text, candidate renders, or model observations.

## Open decisions

Every unresolved question remains visible in the unresolved-decision ledger. A blocking product or design decision makes the intent `blocked`; the compiler must not fill it with a default, current accidental implementation, or common SaaS pattern.

## Mode boundary

- `established`: candidate generation is not required.
- `open` and `audit-repair`: direction generation is deferred to `design.direction-synthesis@1`.
- `reference-study`: no product direction is generated.
- `exact-reproduction`: execution remains owned by `ui-fidelity-engineering`.

## Write boundary

`brief` and `intent compile` are read-only. Intent output is coordination evidence and cannot become product or design authority merely because it exists. Phase 1 must not write `docs/design-materials/`, `DESIGN.md`, tokens, components, assets, product code, preference stores, or runtime evidence.

## Explicit non-capabilities

Phase 1 does not implement knowledge retrieval, direction generation, critic execution, aesthetic acceptance, pairwise preference learning or persistence, project design-system compilation, production adapter installation, or portfolio evolution.
