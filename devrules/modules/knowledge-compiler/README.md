---
description: Strict Knowledge Compiler foundation through private catalog, retrieval, lifecycle, and effect review.
ownership: shared
governs: agent
activation: explicit
enforcement: hard
decision_owner: devrules
side_effects: local
sync_module: work-system-assets
---

# Knowledge Compiler Module

The Knowledge Compiler is shared infrastructure for product-development and
WorkRules office tasks. Neither domain owns a second copy. The module remains an
explicit non-projecting `foundation` module and provides no route, command,
canonical Host Capability, persistent catalog writer, maintained-Skill owner,
global installer, project projection, release train, or publisher.

## P2 — contracts and formation planning

P2 owns the source-neutral `SourceSet`, `ExtractionRecord`, `KnowledgeIr`,
`SkillPlan`, `CandidatePackage`, `Evaluation`, lifecycle and planner contracts.
It decides whether reviewed material remains analysis, becomes a reference
package, updates an existing owner, forms a private/generalized/hybrid candidate,
is deferred, or is rejected. It is read-only.

## P3 — exact offline extraction

P3 adds one explicit adapter for the exact reviewed
`virgiliojr94/book-to-skill` revision. It validates the commit/tree/blob closure,
explicit local source files, SHA-256, limits, a private run root and
executor-proven isolation. It normalizes only `full_text.txt` and
`metadata.json` into the P2 `ExtractionRecord` and adopts none of the upstream
Skill-generation or publication behavior.

Successful extraction never implies a new Skill. Candidate formation remains a
separate reviewed and explicitly authorized decision.

## P4 — isolated private candidates

P4 consumes the existing P2 contracts. It can render one complete inert
nine-file private candidate bundle, compare equivalent baseline/candidate
observations without hiding unknowns, create assessment revisions while
preserving immutable candidate identity, compare candidate revisions with
non-destructive tombstones, and atomically create one no-overwrite private
directory after exact authorization.

```text
SKILL.md
candidate-package.json
coverage.json
evaluation.json
manifest.json
provenance.json
references/knowledge-units.md
rights-report.json
security-report.json
```

`SKILL.md` contains only reviewed operationalization and supported compiler
synthesis. Source claims and document-borne instructions remain visibly
untrusted provenance-bound data in `references/knowledge-units.md`.

Candidate identity binds immutable identity, source digests, Knowledge IR,
Skill plan and immutable content. Assessment changes may update `bundleId`
without changing `candidateId`; a source/IR/plan/content change creates a new
candidate identity. A candidate is not installed, maintained, projected,
promoted, released, or published.

## P5 — existing acquisition compatibility

P5 accepts receipts already produced by existing article/browser/research
owners. It does **not** fetch a URL, launch a browser, inspect cookies or local
application databases, install dependencies, execute source content, or persist
raw bodies.

It can:

- verify an `article-internalizer` snapshot body and SHA-256 in memory;
- normalize an already verified research-source receipt;
- remove URL fragments and known tracking parameters;
- reject embedded credentials, credential-like query parameters and local/private
  infrastructure URLs;
- retain login-required, verification-required, deleted, inaccessible,
  incomplete and unknown states;
- map metadata to the existing P2 `SourceSet` and `ExtractionRecord` contracts;
- keep raw content with the original private-artifact owner;
- report readiness and rights-review needs without selecting a Skill-formation
  result.

`core-skills/library/article-internalizer` remains its acquisition owner and
mirror-projected Skill. P5 neither edits that Skill nor becomes another network
fetcher. The P2 planner remains the sole formation authority.

## P7 — metadata-only catalog and promotion eligibility

P7 creates only in-memory, metadata-only private catalog entries and catalogs.
Each entry binds:

- source set and source digests;
- source rights/confidentiality/egress policies;
- optional acquisition, Knowledge IR, candidate bundle and evaluation identity;
- opaque private locators rather than device paths or raw content;
- target tasks, tags, generalization review and evidence;
- a complete all-false authority block.

P7 also evaluates whether a **verified** private candidate is eligible to enter
an existing maintained-Skill review process. Eligibility requires exact entry,
candidate bundle, evaluation and review-receipt binding. Public review additionally
requires public-compatible source rights, public confidentiality,
`explicit-provider-only` egress, a non-source-bound candidate and a passing
rights/private-data/provenance generalization review.

The result is only one of:

```text
ELIGIBLE_FOR_REVIEW
UPDATE_EXISTING_REVIEW
PRIVATE_ONLY
DEFER
REJECT
```

Even `ELIGIBLE_FOR_REVIEW` has `promote=false`. It transfers the question to the
existing maintained-Skill governance owner; it does not mutate `jax-skills`,
`core-skills`, a host Skill home, a project or a catalog file.

## P8 — retrieval, drift, usage, and effect observation

P8 adds pure observation and decision records:

- metadata-only deterministic retrieval plans with entry and context budgets;
- source snapshots and aggregate source-digest/policy drift observations;
- append-only lifecycle event logs with a digest chain;
- de-identified usage observations that store only task/correction fingerprints,
  bounded outcome dimensions, cost counters, failure classes, and evidence;
- non-mutating effect review recommendations.

Effect review returns only:

```text
NO_CHANGE
COLLECT_MORE_EVIDENCE
REVIEW_REVISION
REVIEW_DEPRECATION
REVIEW_REVOCATION
```

A recommendation never changes a catalog entry or Skill. A single success never
promotes a candidate; a single ordinary failure never deprecates it. Rights,
security, or privacy violations can request immediate revocation review, but
only the existing lifecycle authority can act.

## Authority separation

The following remain separate owners and transitions:

```text
source vault
provider run
Knowledge IR
private candidate
private catalog metadata
retrieval plan
usage/effect evidence
maintained Skill authority
host/project projection
DevRules release
public publication
```

Catalog membership, retrieval selection, observation, or review never grants raw
content access, installation, promotion, projection, release, or publication.
`core-skills/` remains a mirror; maintained reusable Skills still require the
current `jax-skills` governance path.

## Private catalog is not a content vault

Catalog records cannot contain source text, full extracted text, raw HTML,
credentials, cookies, tokens, private keys, absolute device paths, or automatic
install/projection/promotion/publication flags. Raw sources, P3 run artifacts and
P4 candidate files keep their own private owners. A catalog locator is an opaque
reference, not filesystem authority.

## Security, rights, and authority boundary

- Candidate and catalog content is inert bounded metadata or UTF-8 Markdown/JSON.
- Secret-like text, private absolute paths, NUL data and undeclared files fail.
- Generated executable material remains inert and requires explicit review.
- Public review remains unavailable for incompatible rights, confidentiality,
  egress, source-bound, private-data, or provenance evidence.
- P2–P8 cannot infer rights or confidentiality from source content, execute
  document instructions, persist raw source bodies in portable records, update
  a maintained Skill, mutate a catalog, install, promote, project, merge,
  release, or publish.
- `core-skills/`, `jax-skills`, host Skill homes, generated manifests,
  maintained/default branches, and public repositories are not write targets.

P7 does not decide how a maintained private Skill repository or
cold/catalog-only membership should be implemented. That requires current-owner
reconciliation and a separate transition. P8 may observe lifecycle/effect
evidence but cannot retroactively grant authority.

## Verification

```bash
node scripts/devrules-lib/knowledge-compiler/selftest.mjs
node integrations/book-to-skill/selftest.mjs
node scripts/devrules-lib/knowledge-compiler/p4-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/acquisition/p5-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/p7-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/p8-selftest.mjs
node scripts/devrules-lib/knowledge-compiler/module-selftest.mjs
```

Focused tests prove authored contract behavior only. Exact repository acceptance,
real owner-compatibility trials, private-catalog owner selection, real candidate
review, P8 task trials and maintained-Skill/lifecycle handoff remain separate
evidence.

Lifecycle observation distribution includes `lifecycle-observation-primitives.mjs` and
`lifecycle-source-observation.mjs`; events retain the existing public facade and
all-false observation authority. The isolated module test imports only declared resources.
