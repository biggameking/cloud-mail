---
description: Guidance-first coordinator for establishing and continuously applying one project-native UI execution contract.
ownership: shared
governs: product
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: owner-mandate:automatic-project-ui-convergence-2026-08-21
review_after: 2027-02-21
escape_condition: task does not inspect or change a user-facing surface, or the repository has no user interface or user-facing content surface
escape_scope: rule-applicability
decision_owner: project
side_effects: local
---

# UI Execution Contract

This workflow activates automatically when prompt or edited-path evidence shows
that a devrules-governed task changes a user-facing surface: a focused change, a
new page or component, an audit/refactor, or an explicit request to establish a
unified UI standard. The user does not need to name this workflow or restate
the consistency requirement.

This workflow coordinates existing design owners. It does not impose a
universal visual style, replace a project's design authority, or make every
design preference a gate.

## Outcome

Give the Agent enough product, surface, design, and evidence context to make
good UI decisions autonomously, while keeping mechanical consistency
repeatable:

1. one product-surface identity shared by design, localization, and tests;
2. one explicit active authority binding: current project-native materials, or
   `devrules_floor_only` when no project authority exists yet;
3. one recoverable semantic-owner registry for reusable controls, dialogs,
   cards, forms, navigation, feedback, and layout patterns;
4. affected legacy dialects either converged to the canonical owner or recorded
   as a bounded deliberate exception/deprecation with an owner and exit;
5. concise surface and component contracts where they add real clarity;
6. actionable diagnostics that explain intent instead of merely rejecting
   style;
7. one deliberate visual direction and a fresh rendered critique loop for the
   affected surface;
8. fresh runtime evidence for the affected surface and state; and
9. one versioned task-intent and feedback contract whose active hard
   constraints are rechecked after every iteration; and
10. incremental rechecks only when relevant inputs change.

When the user explicitly asks to establish or unify a project's UI standard,
the completion set includes a project-native contract (or a focused update to
the existing one), a component/token owner map, reachable state rules, and an
evidence/verification map. Updating this shared workflow alone is not a
substitute for recording the project's actual values and exceptions. Native OS
dialogs are documented as capability-bound exceptions; product confirmations
remain owned by the project's Modal/Dialog component.

## Guidance-First Consequence Model

Classify findings by consequence, not by aesthetic preference:

| Level | Use | Default Agent behavior |
| --- | --- | --- |
| `guidance` | A likely improvement, heuristic, convention, or taste-sensitive signal. | Read the evidence, apply the useful direction, or keep the current choice when product context justifies it. No waiver or approval is required. |
| `review` | The active authority, product intent, affected state, or implementation mapping is ambiguous enough to risk inconsistency. | Inspect the smallest missing context, make a reversible judgment, record the reason only when it will matter later, and continue. |
| `blocker` | An active user preserve/remove/add/prohibit/locked/fact/terminology constraint is violated or unchecked; authority or required Skill activation is absent; evidence is untrustworthy or insufficient for the exact visual, interaction, motion, accessibility, runtime-identity, or full-range claim; a path escapes the repository; an approval is stale; or a protected safety/accessibility/product boundary would be misrepresented. | Pause only the protected implementation or completion claim, name the missing or failed boundary, repair the cause, rerun the same check, and continue. |

Ordinary choices about gradients, radius, cards, whitespace, density,
typography, imagery, copy tone, or motion are `guidance` by default. A project
may deliberately promote a named rule to blocking in its local configuration,
but devrules never upgrades taste into a universal gate.

## Authority And Mode

Discovering a document does not activate it. Before implementation, record one
explicit authority binding with status, scope, current paths/digest, approved
assets, token owners, component/surface specifications, archive paths, and
precedence. Start in `project_native` mode when current project evidence exists.
Locate the existing product/IA source, design
documents, platform assets, theme or token files, reusable components,
reference implementations, and repository-native checks. Prefer production UI
evidence over an unused template.

`project_native` is an automatic execution mode, not an exemption. On the first
qualifying UI task after devrules becomes available, recover enough of the
product-wide authority and owner inventory to identify competing visual
dialects, select the healthy canonical owners, and create one convergence
ledger for the remainder. A focused delivery must make its affected owners,
surfaces, reachable states, and directly reusable consumers `affected-ready`;
it must not preserve an accidental dialect merely because it predates devrules.
Only an explicit all-surface audit may claim `product-complete`, but later UI
tasks continue the same ledger automatically instead of starting another
standard.

A read-only UI review does not authorize convergence writes. It still resolves
the active authority and reports owner/drift gaps, but records
`read-only-analysis` for implementation-only obligations and makes no claim
that the affected UI was changed or accepted.

Treat `docs/design-materials/` as the first project design authority when it
exists. Read its applicable standards before planning or changing UI, and map
each affected surface/component back to the relevant standard. A contradictory
implementation is evidence to reconcile; it does not silently override the
documented standard.

When no project-native authority exists, explicitly activate
`devrules_floor_only`. This keeps the universal structure, semantic,
accessibility, intent-preservation, and evidence floor active without
inventing project colors, type, radius, components, or brand assets. A routine
focused task need not manufacture a design-system document merely to pass. If
the requested work needs durable project-specific visual or component
decisions that current production evidence cannot settle, establish the
smallest affected project authority first and switch the binding to
`project_native`.

Before substantive UI or content-structure work, run a **standard sufficiency
gate** against the affected surface and the Required Design-Materials Baseline
below. A directory or overview document is not sufficient evidence by itself.
If active project materials are internally contradictory or too coarse to
decide the affected hierarchy, component, token, state, content, responsive,
or platform behavior, refine only the affected authority from current
production evidence before implementation continues. Absence alone selects
the explicit universal floor; it does not silently activate discovered files
or authorize a visual redesign.

## Task Intent And Feedback Contract

Before the first edit, compile the active request into
`devrules/reports/ui/task-contract.json`. This contract is the task-local
authority for user intent, not a new project style system. It records objective,
role, primary task, affected surfaces, platform/device/state targets,
information hierarchy, primary/secondary actions, visual and motion direction,
acceptance criteria, and regression risks.

Classify every active hard statement into `mustPreserve`, `mustRemove`,
`mustAdd`, `mustNot`, `mustChange`, `locked`, `terminology`, or `productFacts`.
Words such as “must”, “keep”, “remove”, “do not”, “cannot”, “not an option”,
and their language equivalents are hard-constraint signals, not ordinary taste
guidance. Each item receives a stable ID, target, source, and status. Later
feedback appends to the feedback ledger, links to constraint IDs, records
supersession explicitly, and keeps every rejected alternative marked for
regression. Conflicting active constraints block implementation until their
authority or supersession is resolved; the Agent must not choose the easiest
interpretation silently.

When the user asks whether a spatial or whole-object change is understood,
resolve the material ambiguity before the first edit. Record `needs-alignment`
in this same contract while it remains unresolved; this blocks activation, not
read-only investigation. A clear request still proceeds directly. Describe the
observable result (including text direction and available space), not only an
implementation enum. For a whole-object transform, use existing constraints
to name its title, content, axes, legend and markers as applicable; component
file boundaries do not define the user-visible object.

Each active or rejected feedback constraint must be linked from an acceptance
or regression criterion via `constraintRefs`. Preserve the source and timing
of new requirements instead of projecting them into earlier turns. A changed
implementation and matching assertion are not independent intent evidence;
check the complete object in the target state, including fit and overflow.

Run `devrules ui activate` after the contract. Its receipt binds the task to the
current authority digest and exact sealed `ui-visual-quality` Skill content,
including a complete-read usage statement. A Skill name in routing output,
`pending`, `no-tool-dispatch`, or a discovered document is not activation
evidence.

### Dissatisfaction during ongoing development

Read `ui-execution-contract/dissatisfaction-diagnosis.md` when the user expresses current dissatisfaction with an existing UI (for example “我对当前 UI 不满意”, “各页面不统一”, or “the UI looks generic”).

## Project-First External Component And Motion Sourcing

Read `ui-execution-contract/external-component-sourcing.md` when browser, Electron-web, or Tauri-web UI work needs a component or motion pattern the project inventory does not already provide.

### Visual production before page expansion

Every new UI task contract includes `visualProduction` from the existing task
template and `ui-visual-production.schema.json`. Explain the route in a short
user-facing update before substantive visual implementation. Identify the
affected regions, their visual demand, appearance, behavior, production route,
tool availability, provenance and observable acceptance criteria. Classify
ordinary controls explicitly; do not manufacture imagery for a simple form.
Bind a supplied design image with `reference.path` and `reference.sha256`.

Use existing assets, generated imagery, offline 3D rendering, realtime 3D or
native geometry according to the actual visual and interaction requirement.
Fixed-view 3D appearance does not require a realtime engine. Spatial
manipulation cannot be satisfied with a still image. A renderer name never
establishes asset quality: default meshes and materials can be stand-ins too.

Delivery work must not replace required complex subjects, illustrations,
models, textures or material effects with crude assembled basic shapes,
gradients, paths or default meshes. Intended simple geometric design and real
interface controls remain valid. Only an explicitly classified
implementation-only technical prototype may use stand-ins, with its authority
and exit condition recorded; a look-and-feel prototype does not qualify.
Unavailable tools leave the affected visual work unverified. Select another
capable route with an explicit reason or retain the limitation; never silently
lower the visual requirement.

`stage: sample` permits asset exploration and independent functional work.
Before `stage: integration` expands a complex or core-asset composition,
produce the asset and inspect it inside a representative target-size surface.
The region's `sample` points to a SHA-256-bound JSON review containing the
compiler-returned `visualProductionDigest`, region/surface/target identity,
bound source or original brief, current asset and rendered composition,
per-dimension observations, remaining defects and a retain/change route verdict.
See the visual-production reference in the current UI Skill for art direction;
the executable review contract is documented in `docs/ui-visual-production.md`.

Activation refuses integration without a current passing sample. Approval and
runtime audit reread the artifact bytes and require the reviewed composition to
match an actual current visual observation. A failed subject/material review,
stand-in, unresolved capability, stale file or change-route verdict blocks the
affected integration/acceptance claim. Repair may replace the asset production
route instead of endlessly tuning layout. A sample-only task remains progress;
it cannot claim integrated delivery. Existing saved contracts can be inspected,
but must acquire this decision before activation or renewed acceptance.

File bindings and declared verdicts prove consistency only. The reviewing
Agent must inspect the pixels and challenge subject, material, composition and
integration separately; it cannot infer beauty from a hash, score, build or
filled-out report. Existing interaction/accessibility acceptance still applies.

Inspect representative screens, reusable components, tokens/themes/assets,
content patterns, responsive/platform behavior, and current checks;
distinguish intentional repeated language from accidental inconsistency; then
record one coherent standard and the evidence used to infer it. Do not ask the
user to restate choices that the code and rendered product already make
consistently. A focused task may refine only the affected standard sections,
but it must make them detailed enough that implementation no longer requires
page-local visual policy.

Use `devrules_managed` only when the repository already adopted it. Use
`adoption_task` only when the user explicitly asks to establish, consolidate,
or migrate the repeatable UI system. Adoption may add project-local config and
reports; it does not authorize a visual redesign, dependency installation,
hook replacement, or broad source rewrite.

### Required Design-Materials Baseline

The baseline must be detailed enough to prevent every task from renegotiating
UI details. Cover the applicable portions of:

- product surface map, primary journeys, P1/P2/P3 content hierarchy, navigation,
  content structure, terminology, tone, and authentic-data rules;
- semantic color, typography, spacing/grid, size/density, shape/radius,
  border/elevation, imagery, iconography, and motion foundations;
- component anatomy, variants, composition constraints, interactive states,
  empty/loading/error/recovery states, and deliberate exceptions;
- responsive/adaptive behavior for the actual product shape: desktop, iOS,
  Android, Web, WeChat Mini Program, game UI, or an explicit multi-platform
  mapping rather than a lowest-common-denominator layout;
- accessibility, localization/expansion, input/focus, reduced motion, contrast,
  performance, and platform convention boundaries; and
- enforcement mapping: authoritative source files, tokens/components, native
  lint/build/tests, representative runtime evidence, comparison method, and
  the change conditions that invalidate prior evidence.

Prefer semantic rules and representative examples over a catalog of unexplained
literal values. Preserve necessary platform or product differences explicitly
instead of forcing superficial sameness.

The baseline must also maintain an actionable reusable-component registry for
the affected product surface: owner/source, semantic purpose, anatomy,
variants, states, token dependencies, composition rules, and intentional
exceptions. Every reusable component must consume the shared semantic
standards through the project's native mechanism—tokens, theme values,
variants, platform assets, or equivalent—and new surfaces must reuse or extend
that owner before creating a parallel local style. A later global adjustment
must be expressible at the standard or shared-owner layer and cascade to its
consumers; repeated page-local values or near-duplicate components are a
standard defect to repair, not a normal delivery shortcut.

### Multi-theme Presentation-Surface Contract

Read `ui-execution-contract/presentation-surface-contract.md` when the change touches an overlay or presentation (popup, popover, sheet, dialog, action menu), a settings or form row, or a project that supports more than one theme.

### Standard Decision Status And Progressive Coverage

Do not canonize the current implementation merely because it is common. Every
material visual, content, pattern, component, or token decision encountered by
the affected scope should resolve to one project-native status:

- `canonical`: the current preferred owner or rule; new work consumes it;
- `deprecated`: still present for compatibility, with consumers, replacement,
  migration owner, rollback, and retirement condition recorded;
- `experimental`: an isolated exploration that may inform the standard but
  cannot present itself as a reusable owner or accepted product-wide rule;
- `exception`: a deliberate brand, chart, platform, accessibility, or business
  difference with reason, scope, owner, and re-evaluation trigger; or
- `accidental`: an unsupported inconsistency to repair rather than document as
  another valid dialect.

Build coverage progressively. A focused change first makes the affected
standard, owners, surfaces, and reachable states `affected-ready`; it does not
need to document unrelated product areas. Expand coverage as later work touches
new areas, and use `product-complete` only after an explicit all-surface audit.
Experiments may run in isolated preview, prototype, or feature-flag lanes, but
before normal acceptance they must become canonical, remain a bounded explicit
exception, or be removed. Maintain one migration/exception ledger in the
project's design-materials authority instead of scattering TODOs across pages.

### Automated Conformance And Evidence Chain

For every UI or content-structure change, the autonomous check should emit an
affected-scope chain:

```text
standard decision/status -> token or owner -> component/pattern -> surface/state -> repeatable evidence
```

Use project-native commands and the applicable `devrules ui validate`,
`evidence`, and `audit` reports to check, where observable:

- affected design-materials presence and granularity; automated discovery can
  prove presence and freshness, while the Agent must assess semantic sufficiency;
- unauthorized literal-value drift, near-duplicate owners, and standard/token/
  component mapping;
- representative component variants and reachable loading, empty, error,
  recovery, focus, disabled, and other applicable states;
- visual comparison at representative devices/viewports plus interaction,
  accessibility, localization/expansion, and performance evidence; and
- current authority, source, surface, evidence, exception, and migration
  identities so a later change invalidates stale approval.

Do not install new tooling merely to fill this list. Report unsupported checks
as `not_observed` with limitations, use current repository-native equivalents,
and never treat a static score or screenshot as proof of semantic design quality.

## Product Surface Graph

Treat the interface as one graph, rendered as a tree where that is easier to
read:

```text
product -> journey -> route/screen -> region/overlay -> component -> state
```

Stable surface IDs bind:

- entry, exit, parent, route, source paths, and representative states;
- the surface's primary task and P1/P2/P3 information hierarchy when known;
- component use and test/evidence locators;
- UI, localization, accessibility, and runtime evidence projections.

The graph stores semantic relationships. Colors, spacing, radius, typography,
elevation, and motion values remain owned by the active design authority and
semantic component/token contracts.

Discovered structure is evidence, not invented product architecture. Route or
screen hierarchy inferred from source is advisory until project evidence
confirms it. Missing descriptive fields guide the Agent toward the next useful
inspection; they do not block ordinary UI work.

## UI Execution Standard

The standard is a decision order, not a house style. Work from meaning toward
form:

1. **Product truth** — identify the user, current intent, entry condition,
   desired outcome, next decision, and real content.
2. **Information architecture** — establish P1/P2/P3 importance, reading order,
   grouping, disclosure, and the relationship between this surface and its
   parent/children.
3. **Interaction** — make affordance, consequence, focus, feedback, recovery,
   keyboard/touch behavior, and state transitions understandable.
4. **Platform and system** — reuse the nearest healthy pattern, semantic
   component, tokens, assets, navigation convention, and accessibility model.
5. **Visual composition** — use grid, alignment, type, contrast, rhythm, and
   negative space to express the hierarchy already decided.
6. **Polish** — refine optical alignment, imagery, icon fit, copy rhythm,
   responsive behavior, performance, and motion without changing product
   meaning by accident.
7. **Evidence** — exercise the affected task and states, compare against the
   actual authority, and record separate visual, interaction, accessibility,
   and performance conclusions when applicable.

This order synthesizes durable lessons from modernist restraint, typographic
grid systems, information design, human-centered affordance and feedback,
Japanese simplicity, editorial composition, and platform-native interface
craft. It applies their reasoning rather than copying any master's surface
style.

### Composition Lenses

| Lens | Agent question | Common repair |
| --- | --- | --- |
| Purpose | What user decision or task earns this element's place? | Remove it, combine it with its owner, or move it behind progressive disclosure. |
| Hierarchy | Can the P1 content and action be found before reading every word? | Reorder content; strengthen type/contrast/alignment before adding decoration. |
| Grid | Do edges, baselines, columns, and spacing form a small coherent rhythm? | Align to the project grid and semantic spacing; keep optical exceptions explicit. |
| Grouping | Is proximity enough, or is a real boundary needed? | Prefer spacing, heading, and divider; add a container only when it represents a meaningful unit. |
| Affordance | Can the user predict what is interactive and what will happen? | Use familiar control semantics, precise labels, visible focus/pressed states, and immediate feedback. |
| Restraint | Is each color, radius, shadow, image, icon, and motion doing distinct work? | Remove redundant emphasis and let one deliberate expression carry the brand. |
| Information | Is data ink serving comparison and decision rather than ornament? | Reduce chrome, label directly, use appropriate precision, and reveal technical detail on demand. |
| Continuity | Does this surface feel made by the same product team as its neighbors? | Reuse semantic vocabulary; repair the shared primitive when the inconsistency repeats. |

### Visual Direction And Choice Space

Classify visual work as `established`, `open`, `reference-study`,
`exact-reproduction`, or `audit-repair` before selecting a method. Established
work follows the active system. Exact reproduction routes to the governed
fidelity workflow. A reference study extracts portable relationships and keeps
a `retain / reinterpret / reject / unknown` ledger without promising pixel
identity.

For open direction, record a compact direction card: audience/task, density,
observable tone, dominant structural family, hierarchy strategy, type roles,
palette logic, component/material language, imagery stance, motion stance, one
product-specific signature move, and one anti-reference. Choose structure from
content relationships before styling. Independently decide macrostructure,
alignment/proportion, typography, palette/emphasis, component voice,
imagery/material, and motion/state feedback.

When a broad or high-impact brief has several credible directions, compare two
or three low-cost candidates that differ structurally and use the same authentic
content. Select one using task fit, product specificity, state/content extremes,
responsive transformation, and implementation/asset risk. Do not average them
into a generic hybrid, and do not require variants for a routine settled-system
change.

### Anti-Template / Anti-AI Guidance

Do not begin from a fashionable visual recipe. The following are diagnostic
signals, not bans:

- gradients, glowing color fields, glass, or dramatic shadows without a named
  brand, depth, state, or focus purpose;
- every section becoming a rounded floating card, every control becoming a
  pill, or many unrelated radius values accumulating locally;
- a giant headline/hero or oversized metric pushing the real product task
  below the fold;
- repetitive three-column feature cards, icon-plus-slogan blocks, ornamental
  badges, or fake dashboards used where the content has another natural
  structure;
- arbitrary “premium” purple/blue accents, excessive monospace, technical
  labels, model/version chips, or implementation status that the user does not
  need;
- too many simultaneous emphasis devices: accent color, bold type, border,
  shadow, elevation, animation, and icon all competing for the same message;
- generic claims, idealized placeholder metrics, duplicated explanation, or
  copy organized around system internals instead of user outcomes; and
- responsive behavior achieved by shrinking a desktop composition rather than
  reprioritizing content and controls.

For each signal, ask whether the active project authority and product context
make it intentional. Keep an unusual choice when the answer is yes. When the
answer is no, simplify structure first; do not merely restyle the symptom.

## Surface And Component Contracts

Do not require paperwork for a trivial change. When a surface or component is
complex, reused, disputed, or likely to outlive the current task, recover or
record the smallest durable contract.

A surface contract can describe:

- stable surface ID, parent/entry/exit, primary task, and representative user;
- P1/P2/P3 information order, regions, primary and secondary actions;
- source paths, component dependencies, authentic content/data boundaries;
- meaningful states and transitions reached by this change;
- responsive/adaptive decisions across relevant viewport, device, input, text
  size, appearance, and locale conditions;
- accessibility semantics, focus/reading order, error recovery, and motion
  alternatives; and
- runtime evidence locators and protected product/design boundaries.

A reusable component contract can describe:

- semantic role and when not to use it;
- anatomy, content limits, variants, sizes/density, and composition rules;
- default, hover/focus/pressed/selected/disabled/loading/error states that
  actually exist;
- input methods, feedback, accessibility semantics, localization expansion,
  responsive behavior, and motion;
- semantic token/asset dependencies and the project-native implementation
  owner; and
- representative examples plus deliberate exceptions.

Do not clone a component to solve a page-local styling disagreement. Repair or
extend the shared owner when the behavior is truly shared; keep one-off
composition local when abstraction would erase meaningful differences.

## State, Adaptation, And Motion

State coverage follows reachable risk, not a universal four-state checklist.
Inspect the states this change can enter: initial, loading/progress, partial,
empty, populated, selected, editing, validation, offline, permission denied,
error, success, destructive confirmation, or restored session as applicable.

Responsive and adaptive evidence covers changes in information priority and
interaction, not only screenshots at several widths. Consider viewport/device,
safe areas, input mode, orientation, text size, locale expansion/RTL,
appearance, reduced motion, contrast, and platform conventions when they can
change the result.

Motion should explain continuity, causality, hierarchy, or feedback. Prefer the
smallest duration and distance that makes a state change legible. Avoid motion
that delays the primary task, animates everything equally, fights direct
manipulation, or becomes the only carrier of meaning.

## Execution Loop

When the first-class command is present, use the smallest applicable portion:

```bash
devrules ui discover --repo <repo> --json
devrules ui init --repo <repo> --dry-run --json
devrules ui surface --repo <repo> --json
devrules ui contract --repo <repo> --input <task-contract.json> --apply --json
devrules ui activate --repo <repo> --input <activation.json> --apply --json
devrules ui plan --repo <repo> --json
devrules ui validate --repo <repo> --json
devrules ui evidence --repo <repo> --input <json> --dry-run --json
devrules ui approve --repo <repo> --dry-run --json
devrules ui audit --repo <repo> --stage runtime --json
```

Writes require `--apply`. The UI runner may write project-local configuration
and reports only; it never rewrites product source or chooses a visual
direction. The generated plan points to exact surfaces, source paths, evidence,
and likely next actions so the Agent can implement through project-native
tools.

On the first routed UI task, if UI source exists and the first-class runner is
available but project-local UI guidance is not initialized, run `discover`,
preview `init`, then apply `ui init` inside the authorized UI task. This enrolls
the project-native graph/report loop only; it is not adoption of `DESIGN.md`, a
token generator, hooks, dependencies, or a visual style. Reuse the resulting
digests and reports until relevant inputs change.

For a normal UI change:

1. discover the current authority and affected surface; explicitly activate
   project-native materials or the universal floor, then run the standard
   sufficiency gate;
2. compile the task contract and feedback ledger; fail on conflicting hard
   constraints, then bind the active authority and resolved Skill receipt;
3. read the applicable design-materials standard and preserve product intent,
   authentic content, and platform conventions;
4. reuse or extend the nearest healthy component and semantic vocabulary;
   verify the component consumes the shared standard instead of duplicating
   page-local visual policy;
5. inspect the affected owner and its directly reusable consumers for legacy
   dialects; converge accidental drift now, or record a deliberate bounded
   exception/deprecation with its owner and exit condition;
6. implement one affected surface slice;
7. render the actual surface at representative viewport/device and state
   boundaries; critique the pixels for hierarchy, composition, rhythm,
   typography, color, assets, overflow, interaction cues, responsive
   transformation, and product specificity;
8. classify the dominant visible residual, repair that family, and render again
   while material defects remain in scope rather than making untraceable
   multi-axis tweaks;
9. compare the result to the documented content, component, token, state, and
   platform rules; update the standard only when the product decision itself
   intentionally changed;
10. recheck every active hard constraint and rejected feedback alternative;
11. read guidance/review findings and resolve those relevant to the task;
12. run the project-native visual, interaction, motion, accessibility, and build/test
   evidence appropriate to the change; and
13. separate producer, evaluator, and gate phases; then bind approval only to
   the current task, activation, source, authority, surface, and evidence
   digests.

Run this compliance loop autonomously for every relevant UI/content-structure
change. Recheck only affected standards and surfaces during ordinary delivery;
use all-discovered-surface coverage for an explicit product-wide audit. A
static scan, design-materials file, or screenshot alone is not completion:
combine mechanical consistency checks with representative runtime evidence.
Do not wait for human visual sign-off when the documented authority and
Agent-observable evidence resolve the decision; escalate only a genuine
product-direction conflict or protected boundary.

### Evidence Scope And Claim Boundary

Runtime evidence is intentionally scoped to the claim being made:

- use `scope.coverageMode: "explicit"` with concrete stable surface IDs and a
  short `basis` for a focused change, regression repair, or one journey slice;
- use `scope.coverageMode: "all_discovered_surfaces"` with `surfaceIds: ["*"]`
  only for a deliberate product-wide audit; and
- omitted scope remains a backward-compatible full-product claim, never an
  implicit focused approval.

Every required evidence dimension must `pass` for every surface inside the
declared scope. Record each conclusion as `pass`, `partial`, `fail`, or
`not_observed`, together with its method, basis, confidence, and limitations.
Only `pass` satisfies approval coverage. Focused approval is
`ready_with_guidance`: it approves the affected surfaces without pretending
that unobserved screens, states, appearances, locales, input modes, devices,
or assistive technologies were checked.

Schema v4 runtime evidence also records target, source revision, artifact/build
identity, process and instance identity, launch state, capture source,
stale-instance check, restart check, and complete-range coverage when the task
requires it. A visual pass requires a hash-bound rendered capture or comparison;
an interaction pass requires a repeatable interaction run and artifact; a
material motion pass requires a normal-speed dynamic capture. A repository
test command cannot fill any of those fields by itself.

When the task contract declares an `anchored-overlay`, the interaction evidence
also requires passing structured anchor assertions for every declared target,
state, surface, and top/middle/bottom trigger position. The validator computes
content-width bounds, attachment gap, trigger/menu alignment, and trigger-frame
movement from the recorded rectangles; the assertion must identify a connector
or deliberate flush edge. Self-authored summary numbers or a command-only pass
do not satisfy the contract. If motion is material, pair the interaction run
with a normal-speed dynamic capture that shows the final-rect/edge-reveal
behavior and a separate reduced-motion observation when that preference is
supported.

For requested variants, record the compared variant IDs and perceptual axes.
Function names, colors, opacity, or stroke differences alone cannot satisfy a
claim of clearly different directions. The evidence must cover the
contract-required shape, layout, material, motion, rhythm, identifier,
interaction, or spatial distinctions, plus normal-speed dynamic evidence when
motion is material.

Record the method and its limits. A screenshot can support a visual conclusion
but cannot prove interaction or accessibility by itself. A visual comparison
must retain hash-bound reference, current, comparison, and structured verdict
artifacts together. `devrules ui evidence` recomputes those hashes, checks that
the verdict covers the same surface/state/viewport, and rejects non-empty
contradictions or incomplete perceptual rows. A command string, populated
evidence directory, artifact count, or self-authored score is not a verdict.
Use `limitations` to name important unobserved conditions instead of turning
them into ceremonial blockers.

## Design Judgment

Use these principles as questions, not house style:

- Does every visible element serve a user task, state, content relationship,
  platform convention, or deliberate brand expression?
- Is hierarchy established by information importance, grid, type, grouping,
  and contrast rather than decorative containers?
- Are controls familiar, legible, mapped to their consequences, and followed
  by immediate useful feedback?
- Does whitespace express relationship instead of merely making the page look
  sparse?
- Are cards, gradients, glass, shadows, large radii, and motion carrying a
  named semantic purpose, or are they generic decoration?
- Is technical detail visible because the target user needs it, rather than
  because the implementation happens to know it?
- Does the result use authentic content and real assets instead of idealized
  placeholders or generic AI copy?

An unusual visual decision is valid when the active design authority and
product context support it. Consistency means one coherent language, not one
universal aesthetic.

## Specialist Continuations

- Runnable interaction prototypes, generated interaction boards, or transfer of an approved prototype to the real application: `ui-execution-contract/interaction-prototype.md`.


- Multi-platform surface roles, destination ownership, or desktop/mobile/tablet
  adaptation: `multi-platform-product-development.md` with
  `templates/ui/multi-platform-adaptation.md`.
- Open or materially changed product capabilities/navigation:
  `product-architecture-review.md`.
- Open visual direction or broad redesign: `design-read.md`.
- Focused existing UI change: `design-change.md`.
- New component or variant: `design-new-component.md`.
- New page or major view: `design-new-page.md`.
- Existing-product audit: `design-audit.md`.
- Existing UI consolidation/refactor: `design-refactor-existing-project.md`.
- Explicit managed-tool adoption: `design-system-adoption.md`.
- Exact reference reproduction: `reference-ui-reproduction.md`.

Select only the continuation that owns the real change.

## Done

The affected UI work is complete when:

- product intent and the active design authority remain traceable;
- `docs/design-materials/` contains the current detailed project standard, or
  the task proves that no user interface/content surface exists;
- the affected reusable controls and patterns resolve to one canonical owner,
  with no new page-local near-duplicate and no unclassified affected legacy
  dialect;
- the affected surface/source/state mapping is current enough to guide the
  change;
- relevant guidance was applied or consciously superseded by stronger project
  evidence;
- fresh rendered evidence covers the affected direction, representative
  viewport/device boundary, and the most revealing reachable state;
- no unresolved blocker invalidates the exact approval or evidence claim;
- reference-bound evidence has current artifact hashes, exact scope coverage,
  passed structured perceptual rows, and no unresolved diagnostic contradiction;
- visual, interaction, and accessibility evidence are reported separately;
- old evidence is not promoted across changed digests; and
- future relevant changes can recover the same context without making
  unrelated changes pay the UI verification cost.

Do not declare UI quality from a score, static scan, or screenshot alone.

## Task evidence matching

Runtime acceptance checks every declared task surface, platform, viewport/device,
state, and required evidence dimension against current passing observations.
A narrower evidence scope cannot silently reduce the task contract. Maintain
`criterionChecks` for every acceptance criterion and regression risk, using
current passing artifact paths and the declared evidence dimensions. A command,
a baseline-only capture, or a partial/failed observation is not passing proof.
Resolve contradictory current observations before claiming completion. Evidence
content changes invalidate its semantic digest and require recording it again.

Task constraints retain group, meaning, target type, and source identity through
iteration; supersede old entries instead of rewriting them. Independent review
remains required when the task contract says so. An explicitly permitted
phase-separated self-review records that limitation without manufacturing a
human confirmation request. Existing v4 evidence can be rerecorded with current
criterion mappings; scan/planning and incomplete evidence recording remain usable.
