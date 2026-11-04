---
description: Source-backed UI quality principles and system boundaries for project-native design execution.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# UI Quality Foundations

Use this reference when establishing, auditing, or materially changing a
product UI system. It turns durable design theory and proven open-source
practice into Agent decision guidance. It is not a visual style, a mandatory
design-system migration, or a universal checklist for every small UI change.

The active project authority, real user task, platform conventions, authentic
content, and runtime evidence remain decisive.

The universal part is an execution and quality floor, not a visual house
style. Every UI task preserves explicit user constraints and product facts,
uses one active authority binding, keeps purpose/hierarchy/action semantics
legible, respects accessibility and platform behavior, and supports completion
claims with claim-matched runtime evidence. Projects remain free to own color,
type, geometry, density, imagery, iconography, component voice, and motion
language.

## Quality Model

A strong interface satisfies three layers together:

1. **Utility** — the user can understand and complete the intended task.
2. **Integrity** — structure, behavior, language, accessibility, abstraction,
   and system vocabulary remain coherent across relevant surfaces and states.
3. **Craft** — composition, typography, spacing, imagery, motion, and detail
   make the experience precise, calm, and recognizably made for this product.

Visual novelty cannot compensate for weak utility or integrity. Simplicity does
not mean removing useful context; it means making purpose and consequence
clear. Delight should reinforce agency, continuity, or brand character rather
than delay the task. Abstraction integrity means the interface presents the
user's product world rather than exposing the implementation topology behind
it.

Use these durable questions:

- **Purpose:** What user task, state, relationship, or deliberate expression
  earns this element's place?
- **Agency:** Can the user predict the result, see system status, undo or
  recover, and choose rather than be coerced?
- **Clarity:** Does the interface use the user's language, familiar
  signifiers, visible hierarchy, and recognition instead of recall?
- **Restraint:** Is every emphasis device doing distinct work, or is decoration
  compensating for weak structure?
- **Thoroughness:** Are edge states, content extremes, localization,
  accessibility, and platform adaptation designed rather than treated as
  cleanup?
- **Continuity:** Does this feel like the same product across neighboring
  surfaces without erasing meaningful differences?
- **Abstraction:** Could the target user understand and complete the task
  without knowing the product's API, database, service, queue, deployment, or
  internal state-machine design?

These questions synthesize Apple’s principles of purpose, agency, simplicity,
craft, flexibility, and delight; Dieter Rams’s useful, honest, unobtrusive, and
thorough design; Don Norman’s signifiers, constraints, mapping, and feedback;
and Nielsen’s visibility, consistency, error prevention, recognition, control,
and recovery heuristics. Apply the reasoning, not a master's visual signature.

## System Vocabulary

Keep these owners distinct:

| Layer | Owns | Admission question |
| --- | --- | --- |
| **Surface** | A task context: journey, route/screen, region/overlay, state, entry, and exit. | What is the user's intent here, and what evidence identifies this boundary? |
| **Pattern** | A reusable solution to a user problem, often composed from several components. | Is the same task/problem recurring, and is the proposed solution understood well enough to teach? |
| **Component** | A reusable semantic interaction or presentation unit with behavior and state. | Do repeated consumers need one shared owner, or is this still local composition? |
| **Semantic token** | A project meaning such as primary action, danger text, compact row gap, or raised surface. | Does the name describe purpose across themes/platforms rather than a raw value? |
| **Primitive token** | A raw palette, dimension, type step, duration, or other implementation value. | Does it support semantic decisions without leaking directly into product meaning? |

Dependency direction is one way:

```text
primitive/global -> semantic/alias -> component/control -> pattern -> surface
```

Prefer platform semantic values and the project's existing vocabulary. A
component may consume semantic tokens; semantic tokens must not depend on a
particular component. A surface should not create a new primitive vocabulary
to settle a local visual disagreement.

## Product And Implementation Model Boundary

A frontend is not a diagram of the backend. Keep the product-facing semantic
model distinct from the implementation model while allowing explicit contracts
between them:

| Boundary | Product-facing model | Implementation model |
| --- | --- | --- |
| Primary organizing unit | user goal, object, action, decision, consequence, progress, next step | endpoint, table, service, module, job, worker, queue, cache, provider, deployment unit |
| Surface structure | journey, screen, region, disclosure, task state | source directory, schema shape, service topology, orchestration sequence |
| Language | familiar product terms and human-readable state | transport, storage, protocol, code, exception, log, and infrastructure vocabulary |
| Failure communication | what happened, user impact, whether action is needed, and a recovery path | status code, exception, retry count, stack trace, raw state-machine value |
| Evidence | task completion, comprehension, visual hierarchy, interaction, accessibility, recovery | logs, traces, metrics, payloads, database records, service health |

Backend behavior still constrains the interface. Latency affects loading design;
partial consistency affects progress and recovery; permissions affect available
actions; failures affect state coverage. The constraint must be translated into
product meaning rather than copied into navigation, headings, component names,
or user-facing copy.

Use a default-deny rule for implementation detail on ordinary product surfaces.
API routes and status codes, raw identifiers, table and field names, worker or
queue names, scheduler and webhook detail, cache or retry state, stack traces,
logs, deployment/provider/model versions, configuration keys, feature flags,
sessions, tokens, and architecture/process detail stay hidden unless the target
user genuinely needs that exact concept to decide, operate, diagnose, audit, or
recover.

When a state crosses the boundary, translate it through four questions:

1. What happened in the user's language?
2. What changed for the user's current task or data?
3. Is an action required now?
4. What is the clearest next step?

Optional diagnostics belong behind an appropriately named details, support,
developer, audit, or diagnostics disclosure when they should not dominate the
primary journey. A technical-product exception still needs hierarchy,
actionability, safe redaction, and separation between concise summary and raw
evidence. Secrets, credentials, private URLs, authorization material, and
unrelated internals never become acceptable UI merely because the audience is
technical. Dedicated user-authorized credential-management interfaces follow the
security/privacy owner and deliberate reveal/copy controls described in
`design-agent-rules.md`; this is no exception for incidental diagnostic leaks.

Before polishing a surface, run the natural-interface test:

- can the target user identify the primary purpose and action without reading
  implementation vocabulary;
- does the information hierarchy follow the user's decision sequence rather
  than the system's execution sequence;
- do loading, empty, partial, success, error, offline, permission, and recovery
  states explain user impact and next action; and
- are legitimate diagnostics subordinate or progressively disclosed instead of
  competing with the task?

A visually refined surface fails quality if it requires avoidable backend
knowledge or exposes engineering process as product content.

## Cross-Platform UI Standard Contract

When a project owns more than one desktop or mobile target, establish one
project-native UI contract before polishing individual pages. The contract
belongs in the project's design-materials or architecture documentation and
must name the actual token/component owners used by the codebase.

At minimum, record:

- semantic color, typography, spacing, radius, border, elevation, motion, and
  icon rules, including the small set of allowed values and their roles;
- reusable component anatomy, variants, focus/hover/pressed/disabled/loading/
  empty/error states, and composition constraints for buttons, inputs, cards,
  dialogs, toasts, navigation, and page sections;
- one project-owned Modal/Dialog for product confirmations and forms. Native OS
  surfaces remain an explicit exception only for capabilities that require the
  operating system, such as file/folder selection, permission prompts, or
  secure credential UI;
- state feedback precision and recovery behavior. Progress displays must use
  enough precision for the task (two decimal places for model downloads when
  sub-percent changes are observable), expose throughput when available, and
  disable dependent controls until their required local data exists;
- desktop/mobile adaptation rules. Share semantics, tokens, copy, and state
  contracts, while allowing layout and platform adapters to differ for input,
  navigation, windowing, storage, and permissions; and
- an evidence map: authoritative files, representative states/viewports,
  interaction/accessibility checks, and the native build or contract commands
  that prove the affected boundary.

Do not let a page invent a second spacing/radius/shadow vocabulary or call an
OS confirmation dialog for a product-owned decision. If a new component or
exception is necessary, register its owner, reason, scope, and retirement or
migration condition in the project contract before implementation.

## Pattern And Component Governance

Treat the design system as a maintained product, not a collection of polished
specimens.

Before adding a shared pattern or component, recover the smallest useful
evidence:

- the user need or recurring task it serves;
- current consumers, near-duplicates, and why local composition is no longer
  sufficient;
- the nearest healthy primitive/component/pattern and why reuse or extension
  is insufficient;
- behavior, reachable states, content boundaries, platform differences,
  accessibility semantics, and known exceptions; and
- an owner and maturity state such as `candidate`, `stable`, `deprecated`, or
  project-native equivalent.

Use the reuse ladder:

```text
reuse healthy owner -> extend a meaningful variant -> compose locally
-> add a shared owner only with repeated evidence
```

Do not assume that every product needs a Card, hero, dashboard tile, floating
panel, custom button, or fixed breakpoint set. Patterns solve user tasks;
components supply reusable behavior; neither exists to make an inventory look
complete.

When a shared owner changes, inspect representative consumers and states before
declaring convergence. Deprecation requires a replacement or an explicit
reason consumers may remain.

## Composition And Content

Build hierarchy with the smallest coherent vocabulary:

- order content by P1/P2/P3 user importance, then choose layout;
- organize screens around user tasks, product objects, decisions, consequences,
  and next steps rather than endpoints, schemas, services, jobs, or source
  modules;
- use alignment, type, contrast, proximity, and negative space before adding
  containers;
- let spacing express relationship, not merely increase emptiness;
- reserve strong color, elevation, radius, imagery, and motion for named
  semantic or brand work;
- use authentic data and product language; translate implementation states into
  user impact, required action, and recovery, and expose genuinely necessary
  technical detail through justified progressive disclosure; and
- adapt information priority and interaction to viewport, input, text size,
  locale, direction, appearance, and platform instead of shrinking one
  composition.

Gradients, glass, large type, cards, pills, dark themes, and animation are not
forbidden. They are weak defaults when they lack a product-specific job.

## Visual Direction And Rendered Acceptance

Visual quality is a first-class UI acceptance dimension, not an optional polish
pass. Match effort to scope: a small established-system fix may need one focused
render review, while a new surface or broad redesign needs an explicit direction,
representative states, and a wider evidence matrix.

Classify the work before composing:

- **established direction** follows the active project system and repairs the
  narrowest owner;
- **open direction** selects a concrete structural family and visual axes from
  product truth before choosing decorative finish;
- **reference study** records what to retain, reinterpret, reject, and leave
  unknown without implying pixel equivalence; and
- **exact reproduction** keeps stable reference/current/comparison evidence and
  uses the governed fidelity lane.

For open work, make macrostructure, alignment/proportion, typography, palette,
component voice, imagery/material, and motion independently intentional. A
memorable result should emerge from their coherent combination and one
product-specific move, not from a fashionable effect. When several directions
are genuinely plausible and the decision is high impact, compare a small number
of structurally distinct candidates with the same authentic content. Routine
changes do not need ceremonial variants.

After implementation, inspect fresh rendered pixels at representative
viewport/device and state boundaries. Source review and self-scoring cannot
prove hierarchy, rhythm, clipping, wrapping, asset fit, or aesthetic coherence.
Classify the dominant visible residual, repair it without random multi-axis
tweaking, and render again while material defects remain in scope.

## Accessibility Coverage

Accessibility is designed from the start and reported by observed scope.
Relevant coverage can include:

| Coverage | Typical evidence |
| --- | --- |
| Default and advanced states | Runtime inspection or state/preview fixtures |
| Keyboard, switch, remote, or other non-pointer navigation | Interaction run with visible focus and order |
| Screen reader semantics and announcements | Assistive-technology run or platform accessibility inspection |
| Touch/pointer target and alternatives to complex gestures | Runtime measurement and interaction |
| Contrast, text scaling, reflow, zoom, and content expansion | Platform-specific automated and runtime checks |
| Reduced motion, increased contrast, transparency, appearance | Relevant preference/device variants |

Automated accessibility tools are valuable but incomplete. Record what a method
checked and its limitations; do not turn an automated pass into a claim that
keyboard, screen reader, cognition, gesture, or human usability was observed.
Use WCAG as a shared outcome standard and platform guidance for native
interaction details.

## Evidence Ladder

Match evidence to the claim:

1. **Static diagnosis** locates likely drift; it does not prove rendered
   quality or task completion.
2. **Component/state fixtures or previews** exercise isolated variants; they do
   not prove the integrated journey.
3. **Runtime task evidence** proves the affected flow and feedback in the real
   product surface.
4. **Visual comparison** needs a stable environment and a reference/current/diff
   trail when pixel or snapshot equivalence is claimed.
5. **Accessibility evidence** states which automated, keyboard, assistive
   technology, text-size, appearance, or manual methods actually ran.
6. **Performance evidence** uses a trace or repeatable measurement appropriate
   to the affected interaction.

Static source, compilation, unit tests, and structure checks are level-B
implementation evidence. A fresh target render is level C; exercised
interaction, scrolling, and motion are level D; a separately identified
quality evaluation and recomputed gate are level E. Never relabel A/B evidence
as C/D/E. Record verified, partial, not-observed, failed, and still-manual
claims separately.

For visual-quality claims, retain the selected direction or reference, capture
conditions, and the fresh rendered artifact. A screenshot supports visual
claims only; interaction and accessibility still need their own evidence.

Record `pass`, `partial`, `fail`, or `not_observed` honestly. Incomplete
evidence guides the next useful check; it blocks only an approval claim that
depends on the missing proof.

## Source And Practice Ledger

These primary or maintainer-owned sources anchor the guidance:

| Source | Durable contribution |
| --- | --- |
| [Apple Human Interface Guidelines: Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles), [Layout](https://developer.apple.com/design/human-interface-guidelines/layout), and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) | Purpose, agency, platform adaptation, craft, accessibility from the start, and native target/interaction guidance. |
| [Dieter Rams: Ten principles for good design](https://www.vitsoe.com/us/about/good-design) | Useful, honest, unobtrusive, thorough, and “less, but better.” |
| [Don Norman: Signifiers, not affordances](https://jnd.org/signifiers-not-affordances/) and [Nielsen's usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) | Discoverability, mapping, feedback, consistency, error prevention, control, and recovery. |
| [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Testable accessibility outcomes including focus, reflow, target size, dragging alternatives, and accessible authentication. |
| [GOV.UK patterns](https://design-system.service.gov.uk/patterns/) and [component/pattern proposal process](https://design-system.service.gov.uk/community/propose-a-component-or-pattern/) | Separate task patterns from components and require evidence of user need before shared admission. |
| [Carbon accessibility status](https://carbondesignsystem.com/components/overview/accessibility-status/) | Explicit state, keyboard, screen-reader, automated, and manual coverage status instead of a binary badge. |
| [React Aria](https://react-spectrum.adobe.com/react-aria/getting-started.html) and [Radix Primitives](https://github.com/radix-ui/primitives) | Separate accessible behavior and interaction semantics from product styling. |
| [Spectrum design data](https://github.com/adobe/spectrum-design-data), [Fluent UI Apple design tokens](https://github.com/microsoft/fluentui-apple/wiki/Design-Tokens), and [Design Tokens Community Group](https://github.com/design-tokens/community-group) | Structured design data and one-way primitive/global, semantic/alias, and control/component token layers. |
| [Storybook testing](https://storybook.js.org/docs/writing-tests), [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots), [axe-core](https://github.com/dequelabs/axe-core), and [Swift Snapshot Testing](https://github.com/pointfreeco/swift-snapshot-testing) | State fixtures, interaction checks, environment-bound visual baselines, limited automated accessibility, and native snapshot evidence. |
| [Hallmark](https://github.com/Nutlope/hallmark/tree/13ac0ec7e148655948100b6396439e481361d690) | Structure-first direction, explicit choice axes, anti-default diagnostics, and progressive design guidance; its static examples and self-critique gates are inspiration rather than independent runtime proof. |

External references guide judgment; they do not silently become project
dependencies, mandatory tools, or new visual authority.
