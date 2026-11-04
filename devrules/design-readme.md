---
ownership: shared
governs: product
activation: explicit
enforcement: advisory
decision_owner: project
side_effects: local
---

# design-readme · Managed Design Toolkit And UI Outcome Boundary

This is the operating manual for the devrules managed-design toolkit. It is not
an always-on managed toolchain and does not make `DESIGN.md`, `designmd`,
generated tokens, design hooks, scorecards, or a particular component stack
mandatory for repositories that contain devrules.

The project-wide UI **outcome contract is different from managed-tool
adoption**. Whenever prompt or edited-path evidence shows that a task changes a
user-facing surface in a repository governed by devrules,
`workflows/ui-execution-contract.md` applies automatically. `project_native`
means “use this project's owners and mechanisms”; it never means “UI consistency
is optional”. The Agent must recover or establish one active standard, reuse or
extend its semantic component owners, reconcile affected legacy drift, and
produce fresh rendered evidence without waiting for the user to repeat those
requirements.

The overall Agent entry remains `always-readme.md`. Do not copy this document or
`rules/design-agent-rules.md` into `AGENTS.md`, `CLAUDE.md`, `WARP.md`, or another
Agent entry. Agent entries point to devrules; project design facts remain in the
project's selected source of truth.

## Activation Contract

Classify the target before following commands in this manual:

| Mode | Evidence | What applies |
| --- | --- | --- |
| `project_native` | Default when the project uses its own design docs, platform assets, components, scripts, or has not declared managed tooling. | Follow or establish the project's existing system and satisfy the automatic UI outcome contract. Only this manual's managed mechanics—`DESIGN.md`, `designmd`, `design:*` aliases, managed hooks, generated token files, changelog, and scorecards—are `N/A`. |
| `devrules_managed` | Repository guidance/configuration explicitly adopts this toolkit, or an existing `DESIGN.md` plus its declared config/scripts is confirmed active. | Use only the managed artifacts and commands actually declared by that project. |
| `adoption_task` | The user explicitly asks to initialize, adopt, port, extract, or apply this managed system/style. | The selected adoption workflow may propose local artifacts within scope. Dependencies, hooks, CI changes, and broad UI migration remain separate decisions. |

The presence of `devrules/`, a template, or an unused script is not managed-tool
adoption. A template update or project sync can make tooling available without
activating that toolchain for the project. It does, however, make the shared UI
outcome contract available to routing. When evidence is ambiguous, remain
`project_native`, infer settled choices from the current product and code, and
ask only when a genuine product-direction conflict affects the requested work.

## What The Toolkit Provides When Selected

- A guidance-first `devrules ui` surface graph, analysis, planning, evidence,
  and approval loop that remains useful in project-native mode.
- A source-backed UI quality reference that separates surfaces, task patterns,
  reusable components, semantic tokens, primitives, and evidence capability.
- An optional `DESIGN.md` format for semantic tokens plus design rationale.
- Local sync, check, lint, guard, inventory, and refactor-state scripts.
- Conditional design workflows for direction, component/page work, audits,
  refactors, and deliberate system adoption.
- An optional Design Pack v2 library with DTCG tokens, deterministic offline
  previews, external-source absorption, rights-aware evidence, validation,
  dry-run application, conflict protection, and explicit publication.
- An optional Experience Pack v1 library with machine-readable Surface contracts,
  state transitions, guarded actions, artifact renderers, six acceptance scenarios,
  deterministic UI Blueprints, and independent Design Pack composition.
- An optional Visual Explanation Contract for diagrams, charts, maps, timelines,
  and similar artifacts, separating semantic truth, layout grammar, output
  context, source fidelity, accessibility, and layered visual proof without
  imposing a renderer.
- Local hook examples for repository-native design checks. GitHub Actions
  examples are intentionally excluded by the universal automation policy.

These are composable tools, not a required bundle. A project can select only the
pieces that fit its stack and mark the rest `N/A`.

## Decision And Source Boundaries

| Source | Owns | Does not own |
| --- | --- | --- |
| Project product/IA source | Capabilities, journeys, navigation, surfaces, product decisions, and ownership. | Visual values and technical modules. |
| Project-native design source | Existing asset catalogs, theme/style code, components, platform conventions, design docs, or linked design systems. | Product decisions outside its contract. |
| Managed `DESIGN.md` (only when adopted) | Selected semantic tokens, component semantics, interaction/design rationale, motion, and visual/accessibility guidance. | Product capabilities, navigation ownership, or technical architecture. |

The project remains the decision owner. Product/architecture review is selected
by actual risk; missing IDs, briefs, Design Reads, or devrules-specific paperwork
does not itself block a safe UI change.

## Optional Managed Pipeline

When a project explicitly adopts the complete generated-token path, its local
pipeline can be:

```mermaid
flowchart LR
  D["Project DESIGN.md\nselected semantic source"] -->|"explicit design-sync"| T["Generated token artifacts"]
  T --> P["Project primitives and components"]
  P --> U["Product surfaces"]
  U -->|"project-selected review and checks"| V{"Verified change"}
  V -->|"durable managed decision, when needed"| D
```

Running sync is explicit; generation is not a background side effect. The
project defines output paths, whether outputs are committed, which components
consume them, and which checks are blocking. Never hand-edit a confirmed
generated file.

## Directory Reference

```text
devrules/
├── design-readme.md               this opt-in manual
├── DESIGN.template.md             optional managed source template
├── DESIGN.example.md              illustrative managed design example
├── design.config.json             bundled tool configuration
├── design-guard.allow.json        optional guard exceptions with reasons
├── rules/
│   ├── design-agent-rules.md      conditional shared design governance; not copied into Agent entries
│   └── ui-quality-foundations.md  source-backed quality, system, and evidence reference
├── design-hub/styles/                 named style catalog and lintable style packs
├── design-hub/experience-packs/              executable interaction/state/template catalog
├── workflows/
│   ├── ui-execution-contract.md   guidance-first cross-platform coordinator
│   ├── design-read.md             risk-based direction review
│   ├── design-change.md           focused project-native or managed change
│   ├── design-new-component.md    component reuse/contract/implementation
│   ├── design-new-page.md         page/surface construction and verification
│   ├── design-audit.md            project-native or managed audit
│   ├── design-refactor-existing-project.md  risk-based incremental refactor
│   ├── design-system-adoption.md  explicit initialize / adopt / extract / apply / port
│   ├── design-absorb-external-source.md explicit rights-aware external absorption
│   └── design-experience-system.md external experience/visual-system classification, absorption, composition, and application
├── scripts/
│   ├── ui-maintenance.mjs         product-surface graph, guidance, evidence, approval
│   ├── ui-maintenance-selftest.mjs cross-platform UI workflow regression suite
│   ├── design-sync.mjs            managed source compiler and --check mode
│   ├── design-lint.mjs            managed source validation
│   ├── design-guard.mjs           optional source/content guard and inventory
│   ├── design-inventory.mjs       read-only UI inventory/debt scanner
│   ├── design-refactor-state.mjs  optional refactor-state validator
│   ├── design-style-library.mjs   absorb/build/catalog/extract/validate/publish/list/apply packs
│   ├── design-experience-library.mjs absorb/build/compose/catalog/validate/publish/apply Experience Packs
│   └── design-selftest.mjs        shared-tooling regression suite
├── hooks/
│   ├── design-pre-commit.mjs      optional local managed check
│   └── design-install-hooks.mjs   explicit local hook installer
└── templates/                     optional briefs, specifications, reports, and examples
    └── design/visual-explanation-brief.md semantic, fidelity, accessibility, and verification contract
```

Templates are aids, not mandatory project artifacts. Project-native locations,
formats, and acceptance criteria take precedence.

## Routing

| Situation | Smallest route |
| --- | --- |
| Establish or continuously apply a consistent UI execution standard | `workflows/ui-execution-contract.md` plus `devrules ui`; visual heuristics remain guidance unless the project explicitly promotes a named rule. |
| Ordinary UI work in a project without managed adoption | The routed `ui-execution-contract.md` is required; follow project-native authority and use only the smallest applicable specialist continuation. `devrules ui init` may enroll the project-native maintenance runner, but it does not adopt the managed token/toolchain bundle. |
| Materially open direction or broad redesign | `workflows/design-read.md` at a risk-proportionate depth. |
| Focused style, component, or page work | `design-change.md`, `design-new-component.md`, or `design-new-page.md`. These support project-native mode. |
| Requested audit or existing-UI refactor | `design-audit.md` or `design-refactor-existing-project.md`; managed artifacts remain optional. |
| Explicitly initialize managed tooling, or migrate an existing project into it | `design-system-adoption.md` (Initialize or Adopt mode). |
| Absorb an external repository, URL, or content corpus into templates | `design-absorb-external-source.md`, then the pack build/validation/publication gates. |
| Absorb Agent UI, dynamic UI, workflow, state, HITL, renderer, trace, or artifact patterns | `design-experience-system.md`; create an original Experience Pack and compose it with a separate Design Pack. |
| Absorb a diagram, chart, map, timeline, or visual-explanation system | `design-experience-system.md`; classify it independently, then use `templates/design/visual-explanation-brief.md` without forcing an Experience Pack or renderer adoption. |
| Explicitly extract/apply/port a project-owned design system or style | `design-system-adoption.md` (Extract, Apply or Port mode). |

`workflows/landing-page.md` and the product-architecture workflow activate from
their own product risk and task signals. This manual does not make them universal
prerequisites.

## Explicit Adoption Checklist

Before any local write, record:

1. who selected adoption and the requested scope;
2. the current project design authority and how duplication will be avoided;
3. the target stack, runtime, package/task runner, and generated-file policy;
4. which artifacts and commands are selected versus `N/A`;
5. representative UI and accessibility evidence needed to show behavior is
   preserved or intentionally changed.

Then follow `workflows/design-system-adoption.md`. Do not install dependencies or
hooks merely because the bundled scripts support them. GitHub Actions workflows
are prohibited rather than an adoption choice.

## Direct Script Commands

These commands are valid when the devrules instance exists at the shown path and
the project has selected the corresponding managed capability. Direct Node
commands avoid assuming a package manager alias:

```bash
node devrules/scripts/design-lint.mjs
node devrules/scripts/design-sync.mjs
node devrules/scripts/design-sync.mjs --check
node devrules/scripts/design-guard.mjs
node devrules/scripts/design-guard.mjs --inventory --format json
node devrules/scripts/design-inventory.mjs --root . --json
node devrules/scripts/design-refactor-state.mjs --state <state-file> --check-files --json
node devrules/scripts/design-style-library.mjs list
node devrules/scripts/design-experience-library.mjs list
node devrules/scripts/design-selftest.mjs
```

If the repository explicitly declares package scripts such as `design:lint`,
`design:sync`, `design:check`, `design:guard`, or `design:audit`, use its actual
package manager and script names. Do not add aliases solely to satisfy this
manual.

## Tool Reference

| Tool | Purpose | Selected options and effects |
| --- | --- | --- |
| `design-sync.mjs` | Compile an adopted `DESIGN.md` into configured CSS/theme/DTCG outputs. | `--check` is read-only; without it the command writes configured outputs. `--design` and `--out` select paths. |
| `design-lint.mjs` | Validate an adopted managed source with bundled checks and optional official integration. | Local checks are the default; `--online` explicitly permits the package-on-demand CLI, `--offline` remains a compatibility alias for local-only execution, and `--format json` produces structured output. |
| `design-guard.mjs` | Scan selected source paths for configured literals, arbitrary values, fonts, and placeholder patterns. | `--staged`, `--inventory`, `--format json`, and `--strict`; severity and scope come from project config. |
| `design-inventory.mjs` | Inspect page/component/style evidence and design debt. | `--json` is read-only output; `--out <dir> --apply` writes the selected reports locally. |
| `design-refactor-state.mjs` | Validate an adopted refactor-state file. | `--state`, `--check-files`, and `--json`; the state file itself is optional. |
| `design-style-library.mjs` | Absorb external sources and build, catalog, extract, validate, publish, list, or apply Design Packs. | Write-capable subcommands are dry-run first and require `--apply`; absorption never executes source code, and publish/apply preserve conflicts. |
| `design-experience-library.mjs` | Classify external design/experience/visual-explanation sources, validate/build/list/catalog Experience Packs, compose UI Blueprints, and publish/apply reviewed packs. | Intake never executes the source; source classification produces artifact-specific completion outputs; compose/publish/apply are dry-run first, generated previews are offline and deterministic, and differing targets fail closed. |
| `design-install-hooks.mjs` | Install the local managed pre-commit integration. | Local write; run only after explicit project selection and review existing hook ownership. |
| `design-selftest.mjs` | Exercise shared managed-tool behavior and fixtures. | Intended for devrules/tool maintenance, not as a universal product check. |

## Named Style Operations

Use only inside an explicit extraction/application task:

```bash
# Read-only discovery and validation
node devrules/scripts/design-style-library.mjs list
node devrules/scripts/design-style-library.mjs validate --style <style-id>

# External absorption: deterministic read-only intake before review-workspace write
node devrules/scripts/design-style-library.mjs absorb \
  --source <isolated-source> --source-url <url> --revision <revision> \
  --id <candidate-id> --json

# Design Pack v2 build and catalog are dry-run first
node devrules/scripts/design-style-library.mjs build --style <style-id> --json
node devrules/scripts/design-style-library.mjs catalog --json

# Extraction: first preview JSON, then write only to an approved review directory
node devrules/scripts/design-style-library.mjs extract \
  --source <repo-a> --source <repo-b> \
  --exclude <relative-surface> \
  --id <style-id> --name "<name>" --json
node devrules/scripts/design-style-library.mjs extract \
  --source <repo-a> --source <repo-b> \
  --exclude <relative-surface> \
  --id <style-id> --name "<name>" --out <review-dir> --apply

# Application: dry-run before local write
node devrules/scripts/design-style-library.mjs apply \
  --style <style-id> --repo <target> --json
node devrules/scripts/design-style-library.mjs apply \
  --style <style-id> --repo <target> --apply
```

Publishing a style is a separate shared/external-scope decision. Follow the
style workflow, review private/product identity boundaries, validate the pack,
and dry-run before any explicit publish apply.

## Guard Exceptions

An adopted guard can allow a legitimate brand, chart, third-party, generated, or
platform-specific value. Keep the exception in the project's chosen mechanism
and require a useful reason. The bundled allowlist shape is:

```jsonc
{
  "rule": "no-hex-color",
  "file": "src/components/brand/Logo.tsx",
  "match": "#FF5A00",
  "reason": "fixed licensed brand asset",
  "date": "2026-07-04"
}
```

The bundled inline form is:

```tsx
// design-guard-allow: no-hex-color -- fixed licensed brand asset
<path fill="#FF5A00" />
```

Projects using another lint/exception system should keep their native form.

## Writing A Managed DESIGN.md

When this format is deliberately selected:

1. Use concrete references and product evidence instead of adjective piles.
2. State semantic roles, usage boundaries, and meaningful negative constraints.
3. Put machine-readable values in tokens and durable reasons in prose.
4. Preserve authentic content, accessibility, target-platform behavior, and
   current product boundaries.

The format is a project-owned design source, not a mechanism for devrules to
choose the product's visual language.

## FAQ

**Does every repository with devrules need `DESIGN.md`?**

No. `project_native` is the default. Use the repository's existing design system
unless the project/user explicitly selects managed adoption.

**Can the official `designmd` CLI be used?**

Yes, when the project has deliberately selected that dependency and its package
execution policy permits it. On Windows, the `designmd` alias avoids `.md` file
association collisions. For an already approved package-on-demand invocation:

```bash
npx -p @google/design.md designmd lint DESIGN.md
```

Do not download or install it merely because this manual documents the command.
The bundled lint is local-only by default; use `--online` only after the project
or user explicitly selects the package-on-demand dependency and network access.

**What if the project already owns Git hooks?**

Do not replace them. Review the existing hook manager and integrate only if the
project explicitly selects the managed check. Running the installer is a local
write, not an implied setup step.

**Should generated design outputs be committed?**

Follow the repository's generated-file policy. If the adopted system commits
outputs, keep source and outputs in the same reviewed change and verify with
`design-sync.mjs --check`. Otherwise regenerate them through the declared build
path.

**How are dark mode, charts, third-party UI, or fixed brand colors handled?**

Use the project's existing theme and exception model. In the complete managed
format, `colors-dark` can generate a `.dark` scope and custom semantic groups can
represent charts. Legitimate non-token values can remain documented exceptions.

**Can a failing local design hook be skipped?**

Follow the project's hook and incident policy. If an authorized emergency bypass
is used, report the skipped evidence and run the equivalent check before claiming
success. A bypass must not turn an unknown failure into a passing result.
