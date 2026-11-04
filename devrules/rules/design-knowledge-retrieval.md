---
description: Phase 2 owner, ranking, rights, freshness, project-local privacy, and clean-room boundaries for Design Hub knowledge retrieval.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Design Knowledge Retrieval — Phase 2 Rule

## Purpose

Phase 2 implements one read-only capability:

```text
design.knowledge-retrieval@1
```

It retrieves bounded design mechanisms and source metadata from existing owners. It does not become a new Product, Design Pack, Experience Pack, Recipe, Style, component, asset, or project-design authority.

## Mandatory owner order

1. current project product/design authority;
2. explicit project preference evidence, when supplied by an implemented reader;
3. project-native production owners and authentic content;
4. original Experience Packs;
5. original Design Packs;
6. original devrules recipes, presets, and taxonomy;
7. canonical standards and reviewed adapter metadata;
8. reference-only material;
9. research-only or benchmark-only material, only when explicitly requested.

A lower owner may propose a portable mechanism. It cannot override a higher owner, change product truth, or normalize accidental production drift into a rule.

## Rights and privacy boundary

External records are metadata. Retrieval must not download, execute, clone, install, or return third-party source bytes, screenshots, prompts, book bodies, model weights, fonts, media, or assets. A repository license is not permission for every asset or service.

Project-authority entries are different from external references: a bounded project-local summary and relative source path may be returned to the same local caller when the query is bound to matching project, authority, and Intent digests. Such private output must remain local. It cannot enter shared Git, public validation fixtures, the shared source atlas, public delivery evidence, telemetry, or external model/service egress.

Credentials, environment values, Authorization headers, cookies, private keys, database connection strings, absolute local paths, and secret-bearing values are always forbidden.

`blocked` sources never enter results. `research-only`, `benchmark-only`, and stale sources are opt-in and retain explicit adoption boundaries.

## Deterministic retrieval

A query binds one actual design problem, an explicit `asOf` date, target, locale, surface family, platforms, authority digests when project-bound, desired/excluded mechanisms, opt-ins, and a bounded result count.

The same registry, catalogs, query, authority context, and `asOf` date must produce the same byte-equivalent receipt. Result and exclusion identifiers must be unique and safe. Project-authority results must remain ahead of shared results.

## Fit and notFor

A semantic match alone is insufficient. `notFor` is an exclusion boundary.

A source metadata record returns no executable mechanism. A runtime or adapter record remains review-required until separately adopted by the project. Generic “modern UI” matches cannot outrank current project authority.

## Clean-room boundary

An authorized observer may produce a portable-mechanism observation. The author receives only an identity-stripped brief and must independently synthesize for the current project.

The brief must not contain source names, URLs, brands, assets, copy, distinctive composition, or protected subject matter. Deterministic filtering can catch direct leakage but cannot prove independent authorship; final review remains required.

## Freshness

Phase 2 can audit `reviewAfter` against a supplied date. It does not claim current online verification unless a separate authorized acquisition workflow supplies fresh evidence.

A stale source is review-required and cannot be hidden by a high semantic score.

## Completion gate

Completion requires:

1. strict contracts and unknown-field rejection;
2. catalog path/digest binding;
3. real reviewed catalogs load successfully;
4. bilingual ontology convergence;
5. project-authority-first ranking;
6. `notFor` exclusion;
7. blocked/research/benchmark/stale controls;
8. deterministic receipts and safe unique identifiers;
9. source freshness and clean-room boundaries;
10. no network, source ingestion, dependency, project write, background process, or GitHub Actions;
11. module, CLI, routing, host capability, and Phase 0/1 regression integrity.

Phase 2 does not generate directions, evaluate aesthetics, learn preferences, compile project code, or evolve shared knowledge.
