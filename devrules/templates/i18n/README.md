---
title: i18n Domain Templates
description: Entry point for full-product localization discovery, product-surface coverage, resource architecture, translation implementation, and continuous verification.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - web, mobile, desktop, and cross-platform products
  - product-shipped content, notifications, email, export, and help surfaces
use_when:
  - A project needs multilingual support or ongoing localization automation.
  - Existing hardcoded user-facing copy must be migrated.
outputs:
  - project i18n configuration
  - product surface tree
  - source and resource inventory
  - translation implementation plan
  - static and runtime acceptance evidence
related_workflows:
  - devrules/workflows/i18n-multilingual-adaptation.md
last_reviewed: 2026-07-30
---

# i18n Domain Templates

The phrase “use devrules to introduce multilingual support” activates the full
workflow, not a partial translation task. The Agent discovers the product,
establishes the locale and interaction architecture, closes copy from the
product surface tree top-down, implements resources through the project’s native
framework, validates static contracts, proves runtime behavior, and wires
future change detection.

## Reading Order

| Order | Template | Purpose |
| --- | --- | --- |
| 1 | `product-surface-tree.md` | Enumerate routes, screens, components, states, and non-UI copy without flat-scan omissions. |
| 2 | `localization-architecture.md` | Define locale ownership, fallback, formatting, and runtime boundaries. |
| 3 | `platform-interaction-contracts.md` | Select the correct language interaction for Web, Apple, Android, Flutter, desktop, and non-UI delivery. |
| 4 | `hardcoded-scan.md` | Detect and safely migrate user-facing literals and indirect localization calls. |
| 5 | `content-change-detection.md` | Bind current copy, resource records, and product surfaces to a fresh inventory. |
| 6 | `resource-modularity-performance.md` | Keep catalogs modular, owned, bounded, and loadable. |
| 7 | `translation-automation.md` | Turn changes into exact implementation and translation jobs. |
| 8 | `validation-self-heal.md` | Enforce parity, freshness, runtime proof, and safe repair boundaries. |

## Canonical Project Loop

Use the installed `devrules` CLI. The compatibility script remains available
for older repositories, but new documentation and automation use the CLI:

```bash
devrules i18n discover --repo <repo> --json
devrules i18n init --repo <repo> --source-locale <locale> --locale <target> --apply --json
devrules i18n surface --repo <repo> --json
devrules i18n scan --repo <repo> --apply --json
devrules i18n diff --repo <repo> --apply --json
devrules i18n plan --repo <repo> --apply --json
devrules i18n validate --repo <repo> --apply --json
```

The Agent then consumes the plan to edit product source and native locale
resources, rerunning `scan`, `plan`, and `validate` until static validation is
clean. External translation providers, credentials, material cost, and
regulated-copy approval remain explicit gates.

After platform-native runtime checks:

```bash
devrules i18n evidence --repo <repo> --input <observations.json> --apply --json
devrules i18n approve --repo <repo> --apply --json
devrules i18n audit --repo <repo> --stage runtime --apply --json
```

All mutating commands are dry-run by default. Shared commands write only
project configuration and i18n reports. Product source/resource edits are made
by the Agent through the project’s existing architecture and are verified by
the same loop.

## Non-Negotiable Principles

- The source locale and release target locales are explicit and project-local.
- Product coverage follows the surface hierarchy; a parent is complete only
  when every descendant surface and state is complete.
- Missing resources, hardcoded copy, stale inventories, placeholder/plural/tag
  drift, scan truncation, and unresolved surface ownership block acceptance.
- Development exposes missing localization instead of hiding it behind
  production fallback.
- Locale files are split by stable feature/surface namespaces and have an
  explicit capacity.
- Generated inventories and evidence are digest-bound; old reports cannot
  approve changed code.
- Provider calls and production/release writes are never implicit.
