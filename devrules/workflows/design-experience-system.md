---
description: Classify and absorb an external design, Agent UI, or visual-explanation source into the smallest original contract that owns its reusable behavior.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Workflow · design-experience-system（体验设计吸收、模板与组合）

## Activation and promised outcome

Use when the user provides a repository, URL, archive, design system, Agent UI,
template collection, or similar source and asks to absorb, learn from, standardize,
or add it to the devrules design/template engine. Also use when the user asks to
select, compose, validate, publish, or apply an Experience Pack.

The outcome is an original, product-neutral Experience Pack, Visual Explanation
Contract, Design Pack boundary, or deterministic UI Blueprint composition. It is
not a source-code import, branded clone, invented product specification, renderer
adoption, or permission to write into an application automatically.

Use the lighter `templates/ui/experience-patterns/` contract when the reusable
result is only a product shell, bounded scene, interaction primitive, or
capability-gated experiment. Promote it to an Experience Pack only when shared
surfaces, resolving states, six scenarios, and deterministic previews are all
meaningful rather than ceremonial.

## 1. Keep the five contracts separate

| Contract | Owns | Must not own |
| --- | --- | --- |
| Product/Surface Contract | journeys, navigation, surfaces, regions, information ownership | visual values or framework implementation |
| Experience Pack | states, transitions, actions, confirmation, renderers, recovery, scenarios | brand identity or product facts |
| Visual Explanation Contract | reader question, semantic model, visual grammar, output context, source-fidelity ledger, layered visual proof | product workflow state, brand identity, or a mandatory renderer |
| Design Pack v2 | visual language, semantic DTCG tokens, typography, shape, depth, motion | workflow state or product IA |
| Component/Platform adapter | concrete components, handlers, and platform mapping | unbounded Agent-generated code |

Motion ownership follows the same separation. A Design Pack may define motion
rhythm, easing, emphasis, and visual continuity. An Experience Pack defines the
trigger, reachable states, transition meaning, interruption/recovery, and
fallback outcome. A platform adapter selects CSS, GSAP, Three.js, WebGPU, or a
native API without making that library part of the reusable behavior contract.

`ui-blueprint.json` binds these contracts with immutable behavior and design
digests. Changing a Design Pack must not change the Experience Pack behavior
digest. Changing the experience must not silently retain stale preview evidence.

## 2. One-link intake is read-only first

Acquire or inspect the exact source revision through the applicable source/browser
lane. Do not install dependencies, run the source, open its preview server, follow
symlinks, or expose credentials. Then run:

```bash
node devrules/scripts/design-experience-library.mjs absorb \
  --source <isolated-source> --source-url <canonical-url> \
  --revision <immutable-revision> --id <candidate-id> --json

# Consume a validated browser observation without requiring source checkout.
node devrules/scripts/design-experience-library.mjs absorb \
  --evidence <design-evidence-bundle.json> --id <candidate-id> --json
```

For browser-backed evidence, follow the acquisition lane and write the strict
Design Evidence Bundle from `templates/devrules/`. It must reference the
External Acquisition Receipt and describe at least two observed states per
interaction, including trigger, visual change, motion properties, interruption,
and reduced-motion/narrow fallbacks. It must not contain screenshots, source
bytes, secrets, personal data, URL queries, or local absolute paths.

The report detects Design Systems, Surface/Skin contracts, Component Catalogs,
state models, HITL, event protocols, tool/artifact renderers, replay/trace,
templates/skills/plugins, preview/sandbox boundaries, and independent visual
explanation clusters spanning semantic/layout grammar, output artifacts, and
visual-integrity verification. Every finding receives one explicit disposition:

- `copy` — exceptional; requires reviewed rights for the exact bytes and assets;
- `adapt` — retain a generic contract shape but re-author devrules-native content;
- `abstract` — retain only the portable architectural principle;
- `reference` — evidence or a caution, with no implementation reuse;
- `reject` — identity, product copy, private data, insecure behavior, or accidental complexity.

The automated default never grants `copy`. A license file is evidence, not a
permission conclusion. Write only the report and synthesis checklist to an empty
review directory after inspecting the dry-run.

Classify the owning artifact before authoring:

- reusable product surfaces, states, transitions, approvals, renderers, and
  recovery route to an Experience Pack;
- reusable visual values, typography, shape, depth, and motion language route to
  a separate Design Pack;
- diagrams, charts, maps, timelines, and other explanatory artifacts route to a
  Visual Explanation Contract when semantic/layout grammar, output context,
  source fidelity, and visual proof are the load-bearing reusable behavior;
- a bounded shell, scene, or interaction primitive routes to the lighter UI
  experience-pattern catalog;
- genuinely mixed sources keep each contract independent instead of selecting a
  broad pack merely because adjacent keywords appear.

## 3. Author the selected original contract

### Visual Explanation Contract

Use `templates/design/visual-explanation-brief.md`. First prove that a visual
materially outperforms prose or a table. Model source meaning separately from the
chosen layout grammar and visual style; record format, destination or reading
distance, detail, and audience independently. Imported coordinates, colors,
fonts, links, directives, labels, and embedded behavior are untrusted input.
Normalize facts, redraw them through the selected project-native grammar, and
record retained, merged, collapsed, dropped, and inferred content in a fidelity
ledger.

The static artifact must carry complete meaning and an accessible alternative.
Motion is optional, deterministic, and unable to hide missing meaning. Match
proof to the claim: semantic truth, structural/safety, geometry/legibility,
quantitative integrity when marks encode data, and representative rendered
freshness are separate evidence layers. Numeric complexity budgets are review
signals rather than universal blocking thresholds. Use the target project's
native format and renderer unless a separate adoption decision selects one.

Do not create an Experience Pack from a visual-explanation source unless the
source also establishes an independent reusable product runtime with meaningful
surfaces, states, actions, resolution, and scenarios.

### Experience Pack

Follow `design-hub/experience-packs/README.md`. Use authentic product facts when applying to
a real product; reusable library fixtures must be explicitly synthetic. Define:

1. fit and `notFor` boundaries;
2. entry surface, regions, and host-owned primary actions;
3. complete state vocabulary and resolving transitions for all waiting states;
4. component, action, risk/confirmation, and renderer catalogs;
5. happy, streaming, approval, denial, retry, and restored-session scenarios;
6. keyboard, focus, narrow viewport, non-color status, and reduced-motion rules;
7. source receipts plus retain/reject editorial decisions.
8. interaction checkpoints that preserve state meaning when motion is removed.

Before authoring, inspect the pattern catalog and reuse an applicable original
contract instead of rediscovering its fit, invariants, implementation boundary,
and fallbacks. Read only the selected entry. `research` and `experimental`
entries cannot become defaults without current target-platform evidence.

Use `design-pattern-library.mjs apply` for a reusable lightweight pattern. It is
dry-run first and conflict-safe. Use `design-experience-library.mjs apply` for a
complete Experience Pack; neither lane installs a framework or rewrites product
UI.

Critical common states may be omitted only with a machine-readable
`not-applicable` reason. High-risk actions always require confirmation. Every
approval branch resolves; cancel, unmount, disconnect, and restore cannot leave a
run silently hanging.

## 4. Compose and inspect before project application

```bash
# Validate source plus checked-in generated evidence
node devrules/scripts/design-experience-library.mjs validate \
  --experience <experience-id> --json

# Rebuild the pack's checked-in preview; dry-run first
node devrules/scripts/design-experience-library.mjs build \
  --experience <experience-id> --style <design-style-id> --json

# Compose an external review bundle; --out must be explicit
node devrules/scripts/design-experience-library.mjs compose \
  --experience <experience-id> --style <design-style-id> \
  --out <empty-review-directory> --json
```

Inspect all scenario previews, not only the happy path. Generated HTML is offline,
script-free, has no inline style, and exposes semantic experience/state hooks.
Validate visual hierarchy, authentic or labelled-synthetic content, overflow,
keyboard order, focus, approval legibility, error recovery, narrow viewport, and
reduced motion. Visual, interaction, accessibility, state-coverage, and rights
evidence stay separate.

## 5. Publish and apply are separate writes

Publishing to the shared library and applying to a project are different
decisions. Both are dry-run first, whitelist declared files, and fail on existing
different content.

```bash
node devrules/scripts/design-experience-library.mjs publish \
  --source <reviewed-pack-directory> --json

node devrules/scripts/design-experience-library.mjs apply \
  --experience <experience-id> --repo <target-repository> --json
```

Applying copies an editable project-local Experience Pack contract under
`docs/design/experience/`; it does not rewrite product UI, install a framework,
activate hooks, or apply a Design Pack implicitly. Implementation remains a
project-native change governed by the UI execution contract.

## Completion evidence

- canonical source URL, immutable revision, license/identity/privacy conclusion;
- deterministic v4 absorption report, owning-artifact classification, and
  explicit candidate decisions;
- for a Visual Explanation Contract: completed brief, source-fidelity ledger,
  accessible static outcome, and applicable semantic, structural, geometry,
  quantitative, and rendered proof;
- for an Experience Pack: original source, six scenario fixtures, rights
  evidence, and byte-identical rerun of generated previews with current hashes;
- for shared pack composition: three-Design-Pack orthogonality evidence;
- visual, interaction, accessibility, state, and rights review results;
- publication, composition, project application, and product implementation
  reported as separate statuses.
