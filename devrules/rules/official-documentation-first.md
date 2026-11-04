---
description: When investigating materials for a service or product, first thoroughly understand its official documentation before relying on any secondary source; applies to dedicated deep research and ordinary development-time search alike.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
maturity: experimental
review_after: 2027-02-19
escape_condition: The subject has no official documentation or the official documentation is genuinely inaccessible; or a secondary source is already explicitly sanctioned by the project as the authoritative reference.
escape_scope: rule-applicability
---

# Official Documentation First

Use this rule whenever the investigation involves a service, platform,
framework, SDK, protocol, or product that has official documentation — whether
in a dedicated deep-research task, or in ordinary code development when
searching for how to use or integrate something.

## Understand Official Docs Before Secondary Sources

When a subject has official documentation, read and thoroughly understand it
**first**, before relying on blog posts, Stack Overflow answers, AI-generated
summaries, community snippets, or courses.

- Locate the official documentation: the official site and docs domain, the
  official API reference, or the official repository's `README` / `docs`
  directory.
- Read the relevant sections in full and in the right order: prerequisites,
  concepts, API/reference, guides, limits/quota, versioning, and platform
  availability.
- Note version and date: confirm you are reading the documentation that
  matches the version or tier in use, since APIs and limits change.
- Verify the official facts before acting: confirm endpoint paths, parameters,
  required permissions, rate limits, payload shapes, or configuration keys
  against the official reference rather than trusting a snippet.

The goal is to build on the authoritative contract and avoid design or
implementation errors that originate from a wrong or outdated secondary
understanding.

## Secondary Sources Only As Clarification

After the official docs are understood, use secondary sources to fill genuine
gaps or illustrate patterns — not as the primary contract:

- Prefer content that cites or mirrors the official documentation.
- When a secondary source disagrees with the official docs, trust the official
  documentation unless it is proven outdated by the official change log or an
  authoritative official announcement.
- Do not invert the priority: never accept a blog snippet or AI answer that
  contradicts an official reference without resolving the conflict to the
  official source.

## If Official Docs Are Ambiguous

When the official documentation is incomplete or ambiguous:

1. Fall back to the official source of truth (source repository, protocol or
   specification text, official change logs, or official example projects).
2. Only then use reputable secondary sources, clearly attributed, to form a
   hypothesis.
3. Record the official citation for any material decision, conclusion, or
   implementation so the understanding is re-auditable.

## Relationship With Other Rules

- This rule sets the reading priority for every research or search that touches
  an officially documented service; it does not replace
  `rules/external-evidence-governance.md`, which governs whether external
  material may change devrules itself.
- `rules/open-source-implementation-reference.md` and
  `rules/large-feature-reference-reuse.md` govern repository study and reuse;
  for libraries with official docs, the official docs still take precedence
  over community examples when they conflict.
