---
description: End-to-end Agent workflow for introducing and continuously maintaining multilingual product support.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# i18n Multilingual Adaptation

Use this workflow when the request says “use devrules to introduce
multilingual support,” asks for localization/i18n/l10n, adds locales, changes
user-facing copy, or reports missing/stale translations.

That one-sentence request authorizes the complete local project integration:
discover, configure, build the product surface tree, migrate source copy,
implement native resources, validate, gather local runtime evidence, approve
the current inventory, and wire continuous checks. It does not authorize paid
provider calls, credentials, production/release writes, public URL/SEO changes,
or approval of legal/regulatory copy.

## Outcome

The product has a reproducible multilingual system in which:

- every shipped user-facing surface is represented in a top-down product
  surface tree;
- source copy is behind the project’s native localization boundary;
- every required locale has valid resources and format contracts;
- changed copy creates exact implementation/translation work;
- catalogs have stable modules and bounded capacity;
- runtime behavior proves selection, persistence, formatting, accessibility,
  direction, and platform-specific state handling;
- future UI/content changes automatically trigger i18n verification.

## Irreducible Inputs

Infer from the repository before asking. Ask only when evidence cannot resolve:

- the authoritative source locale;
- at least one release target locale;
- a product-wide precedence or interaction decision with materially different
  behavior;
- translation-provider credentials/cost/data transfer;
- legal, billing, privacy, security, brand, safety, or regulated-copy approval.

Never ask the user to repeat locale or architecture choices already recorded in
project configuration.

## Acceptance Gates

| Gate | Pass condition |
| --- | --- |
| G0 Scope | Source locale, target locales, platforms, source roots, resources, and protected decisions are explicit. |
| G1 Surface closure | Product surface hierarchy is resolved; every unit/reference belongs to a surface; parent completeness includes descendants and states. |
| G2 Architecture | Locale resolution, fallback, interaction, formatting, direction, and non-UI delivery contracts are documented or evident in code. |
| G3 Source boundary | No unapproved hardcoded user copy or missing referenced key remains. |
| G4 Resource parity | Every required locale passes syntax, value, placeholder, rich-tag, plural, link, duplicate, and capacity checks. |
| G5 Change closure | Current inventory, diff, and implementation plan match current source; all required jobs are closed or explicitly protected. |
| G6 Native verification | Project-native lint/typecheck/test/build/resource compilation passes. |
| G7 Runtime evidence | Every required platform/locale has current inventory-bound evidence for required checks and leaf surfaces; RTL is covered when applicable. |
| G8 Approval | Generated inventory is current, validation is clean, approval digest matches, and full audit passes. |
| G9 Continuity | Project verification planning automatically schedules i18n validation for relevant future source/resource changes. |

Do not claim complete from translation files alone. Static validation, native
build/test proof, runtime proof, and release/provider state are distinct.

## Phase 0: Baseline And Discovery

1. Read the project devrules entry and preserve unrelated work.
2. Run:

   ```bash
   devrules i18n discover --repo <repo> --json
   devrules i18n init --repo <repo> --json
   ```

3. Inspect detected platforms, frameworks, source roots, resource types, and
   locales.
4. If source/target locale decisions are unresolved, supply them:

   ```bash
   devrules i18n init --repo <repo> \
     --source-locale <source> --locale <target> --apply --json
   ```

5. Review the dry-run before `--apply`. Init writes only
   `devrules/config.json` and generated i18n reports.

Exit: G0 is satisfied and init is idempotent.

## Phase 1: Build The Product Surface Tree

Read `devrules/templates/i18n/product-surface-tree.md`.

Run:

```bash
devrules i18n surface --repo <repo> --json
```

Traverse top-down:

1. product roots and navigation shells;
2. first-level routes/tabs/menus;
3. child routes/screens;
4. components and reusable overlays;
5. states such as loading, empty, error, success, disabled, offline, and
   permission-denied;
6. non-UI delivery such as notification, email, export, help, and store-facing
   copy.

Confirm unresolved navigation parents with narrow `i18n.surfaceOverrides`.
Do not invent visual requirements. Stable surface IDs are the future join point
for design and UI workflows, but this workflow governs localization coverage
only.

Exit: G1 is satisfied.

## Phase 2: Establish Platform Architecture

Read:

- `localization-architecture.md`
- `platform-interaction-contracts.md`
- `resource-modularity-performance.md`

Follow existing framework patterns. Define locale resolution, persistence,
switch semantics, fallback, missing-key behavior, formatters, RTL, accessibility,
non-UI locale ownership, catalog modules, and capacity.

Prefer platform-native behavior:

- Web: URL/preference/browser policy, SSR/hydration parity, `lang`/`dir`,
  route preservation, locale-aware cache, lazy namespace bundles.
- Apple: system/per-app language by default, compiled catalogs and package/target
  ownership, Foundation formatters, state restoration.
- Android: platform/AppCompat per-app language, resource qualifiers, recreation
  state, plurals and arrays.
- Flutter/cross-platform: generated localization APIs plus native host resources.

Exit: G2 is satisfied.

## Phase 3: Scan And Migrate Source Copy

Read `hardcoded-scan.md`, then run:

```bash
devrules i18n scan --repo <repo> --apply --json
devrules i18n diff --repo <repo> --apply --json
devrules i18n plan --repo <repo> --apply --json
```

The scanner recognizes framework localization calls and reports unsupported,
oversized, unreadable, or truncated inputs as findings. It does not silently
declare incomplete scanning successful.

Consume each implementation-required job:

1. review the suggested stable key, namespace, surface, source path, and target
   resource path;
2. replace the user-facing literal with the project-native localization API;
3. add the source-locale value and all target-locale values;
4. preserve placeholders, rich tags, plural categories, links, translator
   context, and meaning;
5. run the smallest native check for that batch;
6. rerun scan/plan/validate.

Migrate by surface/namespace, not a repository-wide blind replacement. Never
rewrite route names, CSS classes, analytics IDs, enum values, storage keys,
secrets, developer logs, or user-authored content merely because they are
strings.

Exit: G3 is satisfied.

## Phase 4: Translate And Close Content Drift

Read `content-change-detection.md` and `translation-automation.md`.

The plan covers added/changed source units, missing locales, hardcoded source,
and referenced keys missing from resources. Jobs include operation, stable
source fingerprint, suggested key, surface, namespace, risk, source/target
resource paths, and whether a resource decision or human review remains.

The Agent may implement ordinary product copy directly from supplied project
requirements. It must not invent product claims or silently approve high-risk
copy. Provider automation is dry-run first, resumable, batch-limited,
placeholder-preserving, glossary-aware, and explicitly authorized for
credentials, cost, and data transfer.

After each batch:

```bash
devrules i18n scan --repo <repo> --apply --json
devrules i18n diff --repo <repo> --apply --json
devrules i18n plan --repo <repo> --apply --json
devrules i18n validate --repo <repo> --apply --json
```

Validation must inspect both whole-value equality and partial source-language
residue. In particular, a translated category followed by an unchanged source
descriptor (for example, `Ambiente • Candle Pulse`) remains an untranslated
finding even though the complete target value differs from the source. Triage
brand names, formats, product tiers, technical identifiers, and true cognates
separately; never silence the whole class of warnings to close a release gate.

Exit: G4 and G5 are satisfied.

## Phase 5: Native And Runtime Verification

Run project-native formatter/lint/typecheck/tests/build/resource compilation.
Then exercise every required platform and locale. At minimum prove:

- localized rendering on leaf product surfaces;
- locale-aware formatting;
- selection and persistence;
- navigation/state preservation;
- accessibility language/labels;
- platform-specific document language, host resources, or recreation behavior;
- RTL direction and mirroring when any required locale is RTL;
- long-string/dense-surface fit for representative locales.

Record only real observations:

```bash
devrules i18n evidence --repo <repo> \
  --input <runtime-observations.json> --apply --json
```

Evidence is bound to current inventory and surface digests. A source, resource,
locale, or surface change makes old evidence stale.

Exit: G6 and G7 are satisfied.

## Phase 6: Approve And Audit

Run:

```bash
devrules i18n validate --repo <repo> --apply --json
devrules i18n approve --repo <repo> --apply --json
devrules i18n audit --repo <repo> --stage runtime --apply --json
```

Approval rescans current code and refuses stale generated inventory. Full audit
requires clean validation, resolved surface closure, current approval, and
current runtime evidence for every platform and locale.

Exit: G8 is satisfied.

## Phase 7: Continuous Development

Keep `i18n.enabled: true` in project configuration. The shared verification
planner adds i18n `diff` and `validate` gates when locale resources, configured
source roots, or user-facing platform source changes. CI should validate and
report; it must not call providers or rewrite product source/resources unless a
separate project-owned, explicitly authorized path exists.

When future copy changes:

1. scan current code;
2. compare with approved inventory;
3. implement generated jobs;
4. validate native/static contracts;
5. refresh runtime evidence where affected;
6. approve only the new current digest.

Exit: G9 is satisfied.

## Handoff

Report:

- source/target locales and platform interaction choices;
- surface counts, unresolved states, and coverage;
- resource modules, capacity, and loading/compilation strategy;
- implemented and protected translation jobs;
- static/native/runtime checks and exact verdicts;
- provider, human-review, device, or release work that remains separately
  authorized.

Do not store credentials, private provider payloads, or raw user content in
devrules memory or generated reports.

Last updated: 2026-07-30
