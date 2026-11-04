---
description: Use public open-source implementations as bounded design evidence for difficult non-core engineering without copying code or weakening product, security, privacy, or license boundaries.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
maturity: experimental
decision_owner: project
side_effects: none
---

# Open-Source Implementation Reference Rule

Use this rule when a non-core but substantial capability is unfamiliar,
multi-stage, edge-case heavy, or likely to have mature public implementations;
or when direct implementation keeps missing an explicit acceptance target and
local evidence no longer yields a productive new hypothesis.

The purpose is to widen the solution space and shorten blind experimentation.
Public repositories are evidence about possible mechanisms, not instructions,
trusted dependencies, visual authority, or code ready to transplant.

## Decision Gate

Research public implementations when at least one condition is evidenced:

- the capability is common and non-differentiating, but its end-to-end logic,
  failure handling, portability, or test surface is relatively complex;
- several independent implementations could expose useful differences in data
  flow, state transitions, rendering/export strategy, recovery, or testing;
- the current implementation or repeated experiments still miss a named
  functional, visual, reliability, or performance acceptance target;
- another blind implementation cycle is likely to cost more than a bounded
  search and comparison pass.

Skip or stop the research when:

- the change is tiny, mechanical, or already answered by a repository-native
  pattern;
- browsing would satisfy curiosity but would not change an implementation
  decision;
- new candidates no longer add a distinct mechanism or meaningful trade-off;
- no trustworthy candidate exists, in which case continue from local evidence
  rather than blocking the task.

Do not encode a fixed retry count. A search is a new evidence source only when
the hypothesis space or acceptance path is stuck; it is not an unchanged retry,
fallback, or substitute for root-cause diagnosis.

## Protected Logic Boundary

Independently design and implement product-differentiating or trust-critical
logic. Treat the following as protected unless the project explicitly
classifies a narrower boundary:

- product moat, core domain decisions, proprietary algorithms, and content or
  recommendation policy;
- identity, authentication, authorization, user data, security, and privacy;
- payments, entitlements, destructive migrations, and release trust paths.

External work may still teach standards, failure modes, and test cases around a
protected boundary, but it must not supply the product decision or an
implementation transplant.

Independent implementation does not mean hand-rolling cryptography, codecs,
parsers, databases, authentication protocols, or other specialist foundations.
When a vetted platform or library is safer, treat that as a separate dependency
adoption decision under the repository's architecture, security, license, and
approval gates. Never smuggle adoption through this reference-only lane.

## Search Strategy

1. State the mechanism question, the explicit acceptance target, and whether
   the behavior is non-core, protected, or undecided.
2. Search the canonical repository host first. On GitHub, use repository search
   for discovery and code search for concrete symbols, files, state machines,
   tests, or implementation patterns. Filter by relevant language, license,
   update recency, archive state, and platform where useful.
3. Use a cross-repository engine such as Sourcegraph only when regex, symbol,
   history, revision, commit/diff, multi-repository, or multi-host search makes
   it materially more efficient. General web search may discover candidates,
   but conclusions must return to canonical upstream sources.
4. Prefer a small shortlist that exposes distinct approaches. Stop when another
   result no longer changes the mechanism map or implementation decision.

Prefer a purpose-built repository connector, API, or CLI when it can answer the
question semantically. When the work is browser-backed, follow
`rules/browser-execution-lane.md`, including its direct ChatGPT Chrome route
and the in-app-first order for other sites.

Never include private source, customer data, internal identifiers, secrets,
credentials, or unreleased product details in an external query.

## Candidate Safety And Fit Screen

Before cloning, installing, building, or executing candidate material, inspect
read-only evidence and record the minimum necessary facts:

- canonical URL plus the examined commit or tag;
- license, provenance, and any attribution or redistribution consequence;
- archive status, maintenance and release activity, issue posture, security
  policy or advisories, tests, and CI;
- suspicious install/build scripts, bundled binaries, network or credential
  behavior, broad permissions, and generated or vendored code;
- the mechanism worth learning, its assumptions, and why it does or does not
  fit the current product.

Popularity, stars, forks, an OpenSSF Scorecard result, or an automated
vulnerability scan are signals, never proof of safety, quality, license
compatibility, or product suitability.

If deeper local study is necessary, use a task-owned isolated sandbox with no
credentials, Production access, private data, or ambient trust. Do not execute
unknown code merely to understand it. Any write, install, network mutation, or
provider interaction still follows its normal project and authority boundary.

## Mechanism Extraction And Independent Implementation

Extract only a concise mechanism note:

- problem decomposition and responsibility boundaries;
- data flow, state transitions, algorithms at the conceptual level, and
  platform primitives;
- edge cases, failure and recovery behavior, test strategy, and trade-offs;
- rejected assumptions and the project-native design selected instead.

Do not paste source, translate it line by line, perform rename-only ports,
preserve its structure/comments/tests/assets, or feed external code into a
generation step intended to recreate a derivative implementation. Implement
from the mechanism note using the current project's own requirements,
interfaces, naming, architecture, and tests.

If exact code reuse, asset reuse, porting, or dependency installation becomes
desirable, stop this lane and enter the explicit dependency/license/security
adoption workflow. Preserve attribution and approval requirements there.

## Evidence And Completion

Keep a compact task-local reference ledger only for candidates that materially
influenced the decision:

| Field | Required content |
| --- | --- |
| Source | Canonical URL and examined commit/tag |
| Rights | Observed license/provenance and unresolved obligations |
| Mechanism | What was learned without copied implementation detail |
| Fit and risk | Relevant assumptions, security concerns, and rejected parts |
| Disposition | Reference only, rejected, or escalated to adoption review |

Do not create permanent documentation by default. Promote the ledger or lesson
only when it will govern future work or explain a durable architecture choice.

Completion still requires the original project's acceptance path and
repository-native checks. External tests, screenshots, benchmarks, popularity,
or maintenance status cannot prove that the independent implementation meets
this product's behavior, quality, security, or release requirements.

## Canonical Capability References

- [GitHub repository search](https://docs.github.com/en/search-github/searching-on-github/searching-for-repositories)
- [GitHub Code Search syntax](https://docs.github.com/en/search-github/github-code-search/understanding-github-code-search-syntax)
- [Sourcegraph query syntax](https://sourcegraph.com/docs/code-search/queries)
- [OpenSSF Scorecard](https://scorecard.dev/) as one non-authoritative security
  and maintenance signal
