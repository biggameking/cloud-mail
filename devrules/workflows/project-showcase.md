---
description: Build and maintain a repository's self-contained showcase page — narrative for investors and decision makers plus macro architecture for builders — from repository facts and an evidence-bound narrative, versioned with the repository.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
maturity: experimental
review_after: 2026-12-31
evidence_basis: owner-request:project-showcase-2026-09-30; reference implementation docs/system-showcase in the devrules source
escape_condition: The request is a one-off explanation of a single concept (use visual-explainer), a marketing landing page for end users (use landing-page), or only outbound copy.
escape_scope: rule-applicability
---

# Project Showcase Workflow

Use this workflow when the user wants a repository — private or public, any
language — explained as one self-contained HTML page that is both a pitch
(what problem, how it works, what is proven, what is risky) and a macro
technical map (architecture, module collaboration, flows). The page lives in
the repository and, for a versioned repository, is part of every release.

It does not replace `visual-explainer.md` (one-off explanations),
`landing-page.md` (end-user marketing sites) or `outbound-product-copy.md`.
Facts stay owned by the repository: its code, manifests, CHANGELOG, tags and
documents. The page is a projection and never a status authority.

## Engine

| Command | Effect |
| --- | --- |
| `devrules showcase facts --repo <dir> [--json]` | Read-only: version source, release history, file/test/language inventory, showcase directory. |
| `devrules showcase init --repo <dir> --apply` | Scaffold `docs/showcase/content.json` and `README.md`; never overwrites. |
| `devrules showcase build --repo <dir> [--apply]` | Validate the narrative against repository facts, scan for private data, render `index.html`. |
| `devrules showcase check --repo <dir> [--version x.y.z]` | Read-only freshness verdict; exit 1 when a versioned page is stale. |

Projects that carry `devrules/scripts` can run
`node devrules/scripts/project-showcase.mjs <action> --repo .` instead.
Implementation: `scripts/devrules-lib/project-showcase/`.

## Modes

- **Versioned** — the repository has a version source (`template.json`,
  `package.json`, `pyproject.toml`, `Cargo.toml`, `VERSION`, or `vX.Y.Z` tags).
  Every release must prepend a `reviews` record bound to the new version (and
  to that version's CHANGELOG section digest when one exists) and rebuild the
  page. `devrules finalize` automatic releases, the devrules source release
  audits, and `workflows/release.md` treat a stale page as a blocker.
  A repository versioned only by `vX.Y.Z` tags reads its version from the
  latest tag, so its page can only be bound after tagging; add a `VERSION`
  file (or a manifest version) when the page must be current before the tag.
- **Unversioned** — no version source. Generate on request; `check` reports
  drift but does not gate. Offer to add a version source only if the user
  wants release-bound pages.

## Procedure

1. **Scope and visibility.** Confirm the target repository and whether it is
   public. For a public repository assume every sentence is published: no
   private repository or device names, internal hosts, customer data,
   unpublished strategy, credentials or personal accounts. Read the
   repository's own `AGENTS.md`/README first; never import another
   repository's content.
2. **Facts.** Run `devrules showcase facts`. Then read the repository's real
   authorities: README, architecture docs, manifests, entry points, main
   packages, tests, CHANGELOG. Record what each component really does from
   code, not from names.
3. **Scaffold.** `devrules showcase init --apply` if no showcase exists. The
   scaffold intentionally fails validation until the narrative is authored.
4. **Author `content.json`** (Chinese by default, or the user's language):
   - `hero`: one-line position, a short lede, four one-sentence cards
     (problem, approach, status, risk).
   - `architecture.scene`: 6–10 real parts (people, tools, core modules,
     stores, external systems) with positions, connections and a 6–12 step
     story of one request/job flowing through them. Every node maps to real
     code (`owners`) or a real actor.
   - `scenario`: a sequence across 3–4 lanes showing where the system acts
     in a concrete use case. Label it `演示案例` unless it is a recorded real
     case; hypothetical inputs are never presented as observed runs.
   - `components` (generic repositories): the main modules with `name`,
     one-line `summary`, a concrete `example`, `requires` (real dependencies)
     and `evidence` paths; `groups` partition them. Dependencies drive the
     layered "build from the foundation" map and the collaboration chains.
   - `workflow` (optional): the main task or delivery flow as a snake layout.
   - `capabilities`: status `implemented` (with a `verify` command that was
     actually run), `in-development`, `planned`, or `no-evidence`, each with
     evidence paths. Never present plans as done.
   - `investor`: changes, scalability, risks, unknowns. `metrics` need a
     `source` path; no market size, growth, revenue, user counts or returns
     without a verifiable source — list them under "no data" instead.
   - `areas` (optional), `quality`, `technicalLimits`, `extension`, `glossary`,
     `maintenance`, `sources`.
   - Use `{{version}}`, `{{releaseCount}}`, `{{moduleCount}}` and other
     placeholders instead of typing numbers.
5. **Build.** `devrules showcase build --apply`. Fix every validation issue at
   its source; never edit `index.html`.
6. **Verify visually.** Open the file in the in-app browser at desktop width
   and at 375 px: navigation jumps, every animation plays in logical order,
   every clickable element responds, no horizontal overflow, no clipped text.
7. **Review for truth and privacy.** Re-read every claim against evidence;
   confirm the safety scan passed; for a public repository re-check names and
   links manually.
8. **Commit** the three files (`content.json`, `index.html`, `README.md`) with
   the task. For a versioned repository, record the review in `reviews`.

## Release duty (versioned repositories)

At every release, after the version and CHANGELOG are prepared: re-read the
new CHANGELOG section, update capability status, risks, scene, components and
examples as needed, prepend the review record (`check` prints the expected
version, revision and digest), rebuild, and run `devrules showcase check`.
Replacing a version number alone does not pass: the digest binds the review to
the exact release notes, and new/removed components or facts make the page
stale until rebuilt. Historical pages live in each release tag.

## Presentation contract

These are owner decisions from the reference implementation; keep them.

- Visual first, few words: one sentence per card; explanations appear on
  selection, next to the thing selected, with a concrete example.
- Diagrams show relationships and order (who → whom, then what), and
  animations advance step by step in logical order with a caption; never a
  flat tiling of boxes.
- No code identifiers, file paths, event names or kebab-case module ids on the
  reading surface. Use plain names; paths live only in folded "技术依据" and
  the maintainer appendix.
- Cool translucent glass background with multi-hue accents; no coloured
  accent stripe on a card's left or top edge; selection never shifts a card
  sideways; expansion happens in place.
- Offline, self-contained, keyboard operable, reduced-motion respected, and
  readable at 375 px.

## Done

Build passes, `check` reports `current`, desktop and mobile were inspected in
a real browser, the safety scan passed, and every non-derived claim has an
evidence path or is explicitly labelled as having no evidence.
