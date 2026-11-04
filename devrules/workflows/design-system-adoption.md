---
description: Explicitly initialize, adopt, extract, apply, or port a devrules-managed design system or named shared style.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Workflow · design-system-adoption（显式采用托管设计体系或共享风格）

## Activation

Use only when the user or repository owner explicitly chooses one of these modes:

| Mode | Use when |
| --- | --- |
| **Initialize** | a new project should get a devrules-managed design system |
| **Adopt** | an existing project's design system should move into managed artifacts |
| **Extract** | existing repositories should yield a portable, evidence-backed named style |
| **Apply** | a named shared style should be applied to a target as an editable project fork |
| **Port** | one project's whole design system should be forked into another project |

Ordinary UI work, maintenance and cleanup stay `project_native` and never
activate this workflow. A real UI improvement uses
`design-refactor-existing-project.md`; an external repository, URL, archive or
corpus to “吸收” into reusable templates first dispatches to
`design-absorb-external-source.md`. Use `design-read.md` only when product or
design direction is materially open.

## Shared contract (every mode)

- **One authority.** Inventory the current design authority, platform assets,
  components, style files, task runner, generated files, protected brand assets
  and representative surfaces before writing. If another authority exists,
  choose merge, explicit replacement, or cancellation; never overwrite silently.
  Keep Agent instructions centralized: the repository Agent entry points to
  devrules and never receives a copy of a design rule body.
- **Selected artifacts only.** Managed artifacts (a project-owned design source
  such as a design document, a design changelog, `design.config.json` with
  generated semantic assets, component specifications, style-pack files) are
  options, not a bundle. Record omitted items as `N/A`. Templates and packs are
  starting points adapted to the project.
- **No imposed tooling.** Discover the repository's own task runner and checks.
  Do not assume npm, add `designmd` or any other dependency, invoke
  package-on-demand tooling, or install a missing tool without explicit approval.
  Local hooks are a separate project choice needing normal authorization.
  GitHub Actions is never an option (`rules/hosted-automation-policy.md`);
  design checks run as declared local commands.
- **Read-only sources.** Source repositories stay unchanged. Never copy product
  copy, routes, credentials, customer data, business logic, analytics, private
  absolute paths, source changelogs, CI, hooks, Agent entry content, an entire
  `devrules/` instance, or distinctive identity without explicit authorization.
- **Dry run first.** When a bundled script (scanner, style library) exists at a
  confirmed devrules path, run it read-only or without its write flag, review the
  plan, then use its explicit apply mode. Do not rewrite production UI during an
  inventory phase.
- **Verify representative surfaces.** Compare at least one list/dashboard and one
  detail/form or long-content surface when both are in scope, with authentic
  content, relevant states, viewport or device sizes, appearance modes, focus or
  platform navigation, contrast, text scaling and reduced motion. Run the exact
  project-native checks discovered earlier. Generated outputs need one
  documented source and a repeatable check mode.

## Initialize

A new project does not automatically require a managed design document, Node,
Tailwind, shadcn, `designmd`, npm scripts, or hooks. If the project already has
a design system, prefer it or use **Adopt**. Record the target platform and
stack, existing design assets, source-of-truth choice, generated-file policy and
requested scope, then present the artifacts to be introduced. Connect semantic
assets or tokens to the existing UI stack without replacing unrelated
configuration; add primitives only for the first requested surfaces, using
`design-new-component.md` for reusable additions, and keep current UI intact
unless a redesign was requested.

## Adopt

The first managed source describes the valuable order that already exists; it is
not permission for an unrelated redesign. Alongside mechanical values, inspect
the navigation and patterns users rely on, brand, accessibility and
platform-native assets to preserve, repeated color, typography, spacing, shape,
motion and component states, implementation-focused copy that must not be
canonized, and known exceptions such as charts or fixed brand colors. Map
existing semantics into the managed source without forcing a token count or
naming scheme. Keep the old source until equivalence is verified, then migrate
with a no-new-debt ratchet: observe findings without blocking unrelated work,
migrate repeated roles incrementally, preserve documented exceptions, and
tighten only rules the migrated boundary already satisfies. Frequencies,
severities and gates are the owner's choice.

## Extract

Record exact source revisions, included surfaces, exclusions, source
relationships, proposed id and name, visibility, and the review/publish
boundary. A single-source extraction needs several representative surfaces and
component roles; multiple sources need explicit common, divergent and
source-specific classification. Identify typography jobs, semantic colors,
spacing rhythm, layout hierarchy, shape and depth, motion, states, component
rules, negative constraints and `notFor` cases, each backed by file or visual
evidence, and separate portable structure from brand or product identity.
Resolve incompatible signals deliberately; never average unrelated systems into
a generic style. Follow the selected library's pack contract and its validator
when present. Publication is a separate shared write: review the pack diff and
privacy boundary, dry-run publish, then apply; refuse overwrites, and evolve an
existing id only with a deliberate version, evidence, validation and catalog
update.

## Apply

Discover and validate the requested style read-only (`find --query` for a name,
alias, tag or use case; `show --style` for the resolved pack) and read its
`style.json`, application guidance, design source, provenance and constraints.
Compare users, core task, content, density, platform, accessibility and surface
types with `suitableFor`/`notFor`; stop, choose another style, or define a
deliberate hybrid if fit is poor. The target decides whether the applied source
becomes its managed authority. Integrate semantic roles through target-native
components, assets and task runner while preserving product structure and
content. For a reconstruction-capable pack, application also writes
project-editable `style-dna.json`, recipe JSON and rendered image/UI prompts
under `docs/design/`; the image prompt is not permission to restore a source
subject or identity, and the UI prompt is a brief, not production code. Record
style provenance and target-specific deviations in the target's existing design
or history location.

## Port

Porting is a higher-coupling choice than applying a portable style; if only the
visual language is wanted, use **Extract** and **Apply**. Record exact source and
target repositories and revisions, the artifacts in scope, licensed or brand
assets, component-code reuse permission and protected target behavior. Prefer
semantic roles and documented component behavior over a blind directory copy.
Validate fit against the target's users, tasks, density, content, platform and
accessibility; brand, typography, navigation, content hierarchy and platform
conventions belong to the target and may diverge deliberately. Create
target-owned history or provenance only if the target uses it.

## Completion

- The explicit mode, chosen artifacts and tool boundary are recorded; the target
  has one design authority and no copied Agent rule body or source identity.
- Only approved outputs were written after a dry run; source repositories are
  unchanged.
- Project-native checks and representative visual and accessibility inspection
  pass; generated outputs, when selected, are repeatable.
- No dependency, hook, CI workflow, history file or enforcement threshold was
  imposed without a project or user choice; unchosen items are `N/A`.
- For **Extract**, every portable decision has evidence; publication happened
  only when in scope, with overwrite protection and a reviewed diff.
