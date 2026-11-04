---
description: Read-only Phase 2 workflow for deterministic, rights-aware design knowledge retrieval and source governance.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Design Knowledge Retrieval — Phase 2

## Entry

Use this workflow when an Agent needs reusable design mechanisms, a reviewed Design/Experience Pack, source metadata, an adapter candidate, or a clean-room author brief.

Do not use it to replace project product/design authority, exact reference reproduction, open direction generation, runtime UI evidence, or dependency adoption review.

## 1. Bind current project truth

For project-bound work:

```bash
devrules design-hub status --repo <repo> --json
devrules design-hub brief --repo <repo> --input <brief.json> --json
devrules design-hub intent compile --repo <repo> --input <brief.json> --json
```

Copy only public project, authority, and Intent digests into the Knowledge Query context. Keep private product text out of shared evidence.

## 2. Author a strict query

Start from:

```text
templates/design-hub/knowledge-query.template.json
```

Specify one actual design problem, target, deterministic `asOf`, surface family, platforms, desired mechanisms, excluded mechanisms and anti-references, research/stale opt-ins, and a bounded result count.

“Make it beautiful” is not valid retrieval intent.

## 3. Inspect the local registry

```bash
devrules design-hub knowledge status --json
```

This verifies the reviewed local catalog graph and digests. It does not contact external sources.

## 4. Retrieve

```bash
devrules design-hub knowledge retrieve \
  --input <knowledge-query.json> \
  --project-input <project-knowledge.json> \
  --json
```

Omit `--project-input` for non-project retrieval. A project context must match the query project, authority, and Intent digests.

The receipt contains bounded local metadata and portable mechanisms, corpus digests, filters, deterministic ranking, exclusions, adoption boundaries, and limitations. Project-private summaries are local-caller output only; do not copy them into shared Git or public delivery evidence.

## 5. Interpret results

Apply results in owner order:

1. project authority;
2. project-relevant Experience Pack;
3. project-relevant Design Pack;
4. original Recipe/Preset/Taxonomy mechanism;
5. standard or adapter metadata;
6. reference-only evidence;
7. explicitly opted-in research/benchmark evidence.

A result marked reference-only, review-required, research-only, or benchmark-only is not implementation authorization. `notFor` removes a result rather than merely reducing its score.

## 6. Audit freshness

```bash
devrules design-hub source freshness \
  --as-of <YYYY-MM-DD> \
  --json
```

For one source:

```bash
devrules design-hub source review-plan \
  --id <source-id> \
  --as-of <YYYY-MM-DD> \
  --json
```

These commands are local and metadata-only. Current URL, license, release, or repository verification remains a separate authorized web-acquisition task.

## 7. Clean-room handoff

An authorized observer creates a strict `clean-room-observation` with no source identity, then runs:

```bash
devrules design-hub clean-room author-brief \
  --input <observation.json> \
  --json
```

The author combines only portable mechanisms with current project authority and authentic content. Reject the handoff when source identity is necessary or when the brief would reconstruct a distinctive source composition.

## 8. Exit criteria

A retrieval task is complete only when:

- authority and Intent digests are current;
- the actual reviewed catalogs loaded without normalization errors;
- result and exclusion reasons are inspectable;
- all IDs are safe and unique;
- project authority remains first;
- `notFor`, blocked, stale, research, and benchmark boundaries are enforced;
- no external bytes or shared leakage of project-private output occurred;
- no result was represented as a selected design direction;
- the actual project design workflow remains responsible for implementation and runtime acceptance.
