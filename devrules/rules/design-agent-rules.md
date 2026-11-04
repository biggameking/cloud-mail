---
description: Classify design work as project-native or devrules-managed and route it to the correct design workflow.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Design Work Governance

This rule governs how an Agent works with a repository's design system. It does
not require a particular design-system format, package manager, token generator,
component library, scorecard, or Agent entry file.

## Always Applicable

For every UI change:

1. Apply the **Frontend Perspective & Product Abstraction Boundary** below before
   choosing page structure, components, copy, or visual treatment. Begin from
   the target user, primary goal, user journey, information hierarchy, reachable
   states, recovery, and intended experience. APIs, schemas, services, jobs,
   storage, orchestration, and architecture are implementation constraints; they
   are never the default information architecture or interface vocabulary.
2. Resolve one active project-wide UI standard and its semantic component
   owners. Treat healthy repository guidance, components, platform conventions,
   and product decisions as the authority; when they are missing or conflict,
   establish the smallest affected-ready project-native baseline from current
   product evidence. Do not create a parallel design system merely because
   devrules contains one.
3. Reuse or extend the nearest healthy owner for shared controls, dialogs,
   cards, forms, navigation, feedback, and layout patterns. Repair or classify
   affected legacy drift instead of copying it into another page-local variant.
4. Preserve accessibility: keyboard or platform navigation, focus, labels,
   contrast, touch targets, text scaling, reduced motion, and meaningful states
   must remain appropriate to the target platform and changed surface.
5. Use authentic product content and representative data. Do not ship lorem
   ipsum, fabricated metrics or endorsements, internal implementation detail,
   or generic AI marketing filler as product copy.
6. Verify the changed surface in proportion to risk. Use the project's existing
   tests and preview path, then inspect representative content, states, viewport
   or device sizes, and appearance modes when they are affected. Meaningful
   visual work requires a fresh render, critique of the dominant visible defect,
   repair, and rerender; a build or static scan alone is not visual evidence.
7. Keep product capability, navigation, data behavior, and service contracts
   outside a visual-only change unless the user explicitly expands scope.

These are outcome requirements. They do not prescribe the files or commands a
project must use to satisfy them.

## Frontend Perspective & Product Abstraction Boundary — Mandatory

Within the automatically activated, hard `ui-execution-contract`, this section
is a blocking product-quality boundary rather than optional aesthetic advice.
The frontend and backend exchange data and behavior through contracts, but they
serve different models:

| Model | Organizes around | May influence UI as |
| --- | --- | --- |
| **User-visible product model** | the user's objects, goals, actions, decisions, consequences, progress, and next steps | information architecture, navigation, content hierarchy, interaction, copy, state feedback, and visual composition |
| **Implementation model** | APIs, schemas, tables, services, modules, workers, queues, schedulers, storage, caches, providers, deployment topology, and orchestration | capability, latency, consistency, security, failure, and data constraints behind the interface |

The implementation model must not become the product model merely because it is
convenient for the code. A page tree that mirrors services, a settings screen
that mirrors configuration keys, a status panel that mirrors a state machine,
or copy that mirrors an exception payload is an abstraction failure unless the
target user's actual task is to operate those exact concepts.

### Frontend intent checkpoint

Before substantive UI or content-structure implementation, recover or write the
smallest useful frontend intent:

```text
target user:
primary goal:
entry context:
successful outcome:
P1 / P2 / P3 content and actions:
happy path, decision points, and recovery path:
internal concepts to hide, translate, or explicitly justify:
```

Then design the applicable loading, empty, partial, success, error, offline,
permission, interruption, and recovery states. Do not begin from endpoint lists,
database entities, backend modules, event names, or whatever data shape happens
to be easiest to render.

A missing backend contract may block implementation of a capability. It does
not authorize inventing a technical interface, surfacing raw internals, or
organizing the page around the missing contract. Keep the product-facing design
coherent and record the implementation dependency separately.

### Default-hidden implementation detail

Unless a target-user need is explicit and evidenced, keep these out of ordinary
user-facing navigation, headings, labels, body copy, badges, tables, toasts,
dialogs, empty states, error states, onboarding, and visual emphasis:

- API routes, HTTP methods, payload shapes, transport headers, status codes, and
  protocol vocabulary;
- database table or column names, raw primary keys, UUIDs, storage paths, and
  serialization fields;
- service, module, worker, queue, job, cron, scheduler, webhook, cache, retry,
  replica, shard, and orchestration names;
- stack traces, raw exceptions, log lines, internal error codes, debug dumps,
  and implementation-only state-machine values;
- deployment environment, infrastructure provider, model/provider version,
  feature flag, build, region, container, process, and internal dependency
  detail;
- tokens, cookies, sessions, credentials, authorization material, connection
  strings, private URLs, or any other secret-bearing value; and
- architecture diagrams, developer diagnostics, or engineering process status
  placed on a normal product surface merely to make implementation visible.

The last category is not a ban on developer tools. It is a ban on making
engineering internals compete with the user's task when they are not the task.
Sensitive values remain prohibited in incidental UI and diagnostics. Dedicated,
user-authorized credential-management flows follow their security/privacy owner
and deliberate reveal/copy controls; technical-audience status grants no such
authority.

### State and copy translation contract

Translate an implementation event into product meaning before rendering it. The
user-facing state should answer these questions where relevant, without forcing
empty labels or redundant explanations:

1. **What happened in the user's language?**
2. **What does it mean for the user's current task or data?**
3. **Is action required now?**
4. **What is the single clearest next step or recovery path?**

Examples:

```text
Bad:  POST /api/v1/import returned 422; worker retry 2/5
Good: This file could not be imported. Check the date column and try again.

Bad:  users.sync_state = queued
Good: Your changes are waiting to sync.

Bad:  cache invalidation failed
Good: Your latest changes may take a little longer to appear. Refresh in a moment.
```

Recovery advice must follow observed causes: never infer that data was saved,
that a retry is safe, or that a particular field is wrong from an opaque error.
Do not expose a technical cause merely because it exists. Include cause detail
only when it changes the user's decision, recovery, trust, legal consequence, or
support path. Keep labels concise; put explanation at the point of need rather
than turning the interface into backend documentation.

### Progressive disclosure and legitimate exceptions

Technical detail may be user-facing only when all of the following are true:

1. the identified target user is a developer, administrator, operator, analyst,
   support specialist, auditor, or another role whose real task depends on that
   detail;
2. the detail is the product object they must inspect or manipulate, not an
   unrelated fact about how this product happens to be implemented;
3. the primary task, hierarchy, action, and recovery remain understandable
   without decoding an unstructured dump;
4. optional depth is placed behind a clearly named details, diagnostics,
   developer, audit, or support disclosure when it should not dominate the main
   flow; and
5. sensitive, private, security-relevant, or unnecessary internal data is
   removed or redacted.

Even a developer console must distinguish summary from evidence, current state
from raw history, actionable signal from noise, and safe copy from secret-bearing
output. “Technical audience” is not permission to render a database dump,
stack trace, or every internal field by default.

### Blocking acceptance conditions

Do not claim a UI change complete while any affected surface has an unresolved
condition below:

- information architecture or navigation is named after backend topology rather
  than user tasks and product concepts;
- the user must understand an API, schema, worker, queue, database, deployment,
  or internal state machine to complete an ordinary product task;
- raw errors, logs, codes, identifiers, retry counters, configuration keys, or
  architecture/process details are visible without an evidenced target-user
  need;
- loading, empty, partial, success, error, offline, permission, or recovery
  behavior merely exposes backend state instead of communicating user impact
  and a next step;
- optional diagnostics compete visually or interactionally with the primary
  task instead of using appropriate progressive disclosure;
- page structure, component boundaries, labels, or status surfaces were chosen
  for implementation convenience without a product-facing rationale; or
- the core journey cannot be completed smoothly without avoidable technical
  knowledge, hidden state, unexplained transitions, or a manual workaround.

Repair the product abstraction first, then refine visual craft. A polished
architecture diagram masquerading as a consumer interface still fails this
boundary.

## Feedback-to-Standard Closure

Treat corrective user feedback as evidence about the design contract, not as a
request for another isolated patch. When feedback says that a new surface does
not follow the project's established visual or interaction standard:

1. Name the observable mismatch and the intended user outcome. Do not reduce a
   semantic problem to spacing or color when the user cannot tell what a field,
   value, or action means.
2. Trace each affected element to one canonical project owner: token/theme,
   component, pattern, platform adapter, or documented product rule. Reusing a
   color while bypassing the owner's layout, states, accessibility, or control
   behavior is not conformance.
3. Repair or extend the smallest owner that can make the behavior consistent;
   do not keep a page-local clone merely because the first implementation is
   already written. If no owner exists, establish the project-native owner
   before adding more consumers.
4. For settings and forms, make the label, explanation, current value or
   preview, result feedback, accessibility semantics, and persistence model
   observable. When the project uses autosave, do not add a redundant Save
   action; when it requires an explicit commit, show the unsaved state and
   commit boundary.
5. After every correction, rerender the affected state and compare it with the
   stated standard. Source inspection and a passing build prove ownership or
   compilation, not visual convergence.
6. If the same class of mismatch can recur, or one correction reveals that a
   page can bypass the owner, add the smallest repository-native guard at that
   boundary (for example an owner-routing assertion, focused regression test,
   or design-lint rule). Documentation alone is not a recurrence guard.

Do not declare the work complete while a known correction remains only in the
task narrative. The durable result is the smallest combination of canonical
owner, project check, and fresh rendered evidence that prevents the next
surface from repeating the same mistake. This closure applies to both the first
implementation and every subsequent correction; it is not a request for
unbounded refactoring.

## Stated-Constraint Ledger

Across a multi-turn UI conversation, keep every constraint the user has stated
(position, alignment, size, spacing, what must not move, what must be removed,
what must stay unchanged) as one running checklist for the affected surface.
Before replying about a UI change:

1. Rerender the installed or previewed surface the user actually looks at.
2. Check each stated constraint, including ones from earlier turns, against that
   capture. Report any constraint still unmet instead of implying completion.
3. Change only the attributes the user named in a fine-tuning request; do not
   restyle neighbouring elements, and do not revert decisions the user already
   accepted. Record accepted decisions in the project's design source (or a
   layout contract check) before iterating further.

Reference fidelity is the user's judgment. Show side-by-side captures and list
the remaining visible differences; never self-declare a reference replication
as passed from scores, overlays, or pixel metrics alone.

## Minimal Product Surfaces

These preferences recur across products and are defaults unless the project's
own standard says otherwise:

- no explanatory or meta copy that describes the interface to the user;
- no internal identifiers, revisions, paths, raw capability tags, or decorative
  "AI-style" accents on user-facing surfaces;
- no wrapper card, frame, or group container unless it carries meaning; group
  titles sit outside cards and carry no icon;
- after an information-architecture change, each capability keeps one entry
  point; menus must not duplicate tabs or on-page actions;
- a change preview is built on a capture of the current UI and alters only the
  proposed element, so unchanged elements stay recognisable.

## Operating-System Access And App Identity

Request operating-system permissions, keychain items, protected folders, device
enumeration, or costly external calls only from the user action that needs them,
never on launch or page open. Builds that need such access keep one stable
signing identity so grants persist. Development builds use a distinct name,
bundle identity, and secret namespace from the release build and never read the
release build's keychain items. Fix repeated prompts in the product itself so a
fresh install on any device behaves the same; a device-specific adjustment is
not a fix.

## Multi-theme Surface Isolation

When a project has multiple visual themes, treat each theme as a scoped
presentation identity. Carry the identity from the project or workspace
preference through the selected style, resolved theme, semantic owner, and
rendered surface. Trace overlays as `trigger -> presentation host -> visible
container -> content/state -> dismissal -> underlying surface`; every node must
resolve to the same active theme.

The shared owner must own the visible popup, sheet, dialog, and action-menu
chrome. For named themes, a system host is positioning/transport only. Native
platform UI is allowed only as an explicit capability-bound exception with an
owner, reason, scope, and exit or re-evaluation condition. Page-local raw
popover/presentation chrome/system-menu wiring is a bypass for named themes;
record existing bypasses as deprecated or exception with a migration owner and
exit rather than copying them to new surfaces. A theme change must invalidate
stale overlays and dismiss or recreate them so no previous theme chrome leaks
into the new one.

Transient surfaces also have a shared geometry contract. Choose the semantic
surface type first—menu/pop-up button for mutually exclusive choices, anchored
action menu for nearby commands, dialog for confirmation, and sheet for a
larger task—then keep its owner consistent from trigger through dismissal.
For an anchored menu or popover, size to the content category with a
trigger-width floor and an explicit cap; keep it adjacent to the trigger with a
connector/arrow or an intentional flush edge; clamp near the trigger without
reflowing the page; and resolve the final position before an edge-origin reveal.
Never animate a card from the trigger center into a distant final rectangle or
use a viewport-sized shell because the content's intrinsic width was not
measured. Reduce Motion removes spatial transforms, and any material motion is
accepted only with normal-speed dynamic evidence on the actual target.

For settings/forms, use a leading label/detail group and a trailing control or
value group; give the trailing control layout priority instead of inserting an
arbitrary fixed column gap. Make meaning, localized value, preview/feedback,
accessibility semantics, and persistence observable. Autosave does not need a
redundant Save action, while destructive restore/reset requires confirmation.
Verify representative theme families, light/dark modes, localization
expansion, text scaling, reduced motion, and reachable states with a fresh
render. A build, static scan, or interaction pass alone does not prove visual
theme isolation.

## Design Tooling Activation Contract

Before using any managed-design instruction, classify the repository:

This classification chooses the mechanism, not whether the UI outcome contract
applies. UI routing activates that contract automatically from task or edited-
path evidence in every devrules-governed repository.

| Mode | Evidence | Agent behavior |
| --- | --- | --- |
| `project_native` | The project has its own design docs, component system, platform conventions, scripts, or no declared managed tooling. This is the safe default when evidence is unclear. | Follow the repository's own process. Read `docs/design-materials/` first when present. Before substantive UI/content work, check whether it is detailed enough for the affected hierarchy, components, tokens, states, responsive/platform behavior, and content rules. If it is absent or too coarse, first establish or refine a detailed project-native standard from current code and runtime evidence. All reusable components must consume or explicitly map to that standard so later shared changes cascade instead of accumulating page-local variants. Devrules-specific `DESIGN.md`, `designmd`, `design:*` scripts, generated token files, changelog, and scorecards remain `N/A` unless already adopted. |
| `devrules_managed` | Repository guidance or configuration explicitly adopts the devrules design system, or an existing `DESIGN.md` plus its declared config/scripts is confirmed as active. | Treat the project's managed artifacts as authoritative and run only commands actually declared by that repository. |
| `adoption_task` | The user explicitly asks to initialize, adopt, port, apply, or extract a devrules design system/style. | The matching adoption workflow may propose or create managed artifacts within the requested scope. New dependencies, local hooks, hosted workflows, and broad migration still require their normal task scope, approval, and fit checks; an explicit project GitHub Actions `deny` remains binding. |

A lone template file, an unused script, or the presence of `devrules/` is not
enough to infer adoption. If activation matters and repository evidence
conflicts, report the ambiguity and continue with safe project-native work until
the user or repository owner resolves it.

Do not copy this rule body into `AGENTS.md`, `CLAUDE.md`, `WARP.md`, or another
Agent entry. Agent entries point to the authoritative devrules entry; project
design facts remain in the project's chosen design source.

## Command Discovery

Never assume `npm`, `designmd`, or a `design:*` script exists.

1. Read the nearest repository guidance and package/task manifests.
2. Discover the relevant formatter, lint, token sync/check, component test,
   build, preview, and accessibility commands already declared by the project.
3. Run only the smallest relevant discovered set. If an expected managed command
   is absent, mark it `N/A` or use an existing equivalent; do not install a tool
   or invent a package script solely to satisfy this rule.
4. A workflow may name a bundled devrules script when the user has explicitly
   selected that workflow. Treat command snippets as examples until their path,
   runtime, and adoption are confirmed in the target repository.

## Working With Existing Systems

- Reuse existing primitives before adding a near-duplicate. Add a variant or a
  new component only when it represents a real, reusable semantic difference.
- Make visual values consistent through the project's chosen mechanism: native
  platform assets, semantic tokens, theme variables, component variants, or
  another established source. Literal values may be valid for brand assets,
  charts, third-party embeds, or platform-specific cases; document exceptions in
  the repository's normal place when one exists.
- Do not edit generated artifacts directly. First confirm that a file is
  generated and locate its declared source and regeneration command.
- Record durable design decisions in the project's existing source of truth. In
  `devrules_managed` mode that may be `DESIGN.md`; in `project_native` mode it may
  be `docs/design-materials/`, code, asset catalogs, Figma-linked docs, ADRs, or
  component documentation. `docs/design-materials/` is the coordinating
  project standard when present; link to specialized owners instead of copying
  competing definitions.
- Classify affected standard decisions as `canonical`, `deprecated`,
  `experimental`, `exception`, or `accidental`. Experiments do not silently
  become reusable owners; deprecated and exception states need bounded
  consumers, owner, migration or re-evaluation conditions, and evidence.
- Establish detailed coverage progressively for the affected scope, then use
  product-wide completeness only after an explicit all-surface audit. UI
  acceptance should trace standard status through owner/component, surface and
  representative runtime evidence.

## Content Quality

Prefer concise interface copy that helps the user act or understand their own
data. Remove placeholder text, internal API/database/cache explanations, empty
headings, redundant feature tutorials, and unsupported claims. Every status,
error, empty-state, progress, and help string must pass the state-and-copy
translation contract above; a raw implementation term defaults to failure until
an evidenced target-user need justifies it. Legitimate exceptions include
concise empty-state guidance, format or consequence help, accessible labels,
onboarding the user requested, progressively disclosed diagnostics for an
applicable technical role, and evidence-backed marketing content.

Judge copy in context: removing it should not make the task, consequence, state,
or accessibility meaning less clear.

## Workflow Routing

Use only the smallest applicable workflow:

- An original logo, brand mark, launcher icon, or app icon is created or
  materially redesigned: `logo-app-icon-generation.md`. This is a
  model-generated graphic-design lane, not an ordinary UI-icon task.
- A user-provided screenshot, mockup, Figma file, or other explicit visual
  reference must be reproduced with high observable fidelity:
  `reference-ui-reproduction.md`.
- Direction is materially open or a broad redesign is requested:
  `design-read.md`.
- Existing visual treatment changes: `design-change.md`.
- A component or page is added: `design-new-component.md` or
  `design-new-page.md`.
- An existing UI is being audited or refactored: `design-audit.md` or
  `design-refactor-existing-project.md`.
- The user explicitly requests managed-system adoption, initialization, porting,
  style extraction, or style application: the matching adoption workflow.

Missing devrules-specific managed-tool paperwork alone never blocks a
project-native UI change. Missing or contradictory affected-scope design
authority, an unowned near-duplicate component, unresolved affected legacy
drift, a failed Frontend Perspective & Product Abstraction Boundary, or absent
fresh UI evidence does block a claim that the UI work is complete. Escalate to
the user only for a real unresolved product, safety, accessibility,
authorization, or data-integrity decision; otherwise repair the project-native
standard and implementation autonomously.

## Completion Evidence

Report:

- the activation mode and evidence used;
- the project-native or managed design source followed;
- the target user, primary task, entry, outcome, P1/P2/P3 hierarchy, happy path,
  recovery path, and applicable reachable states used to design the surface;
- implementation concepts hidden or translated, the resulting user-facing
  state/copy, and every explicit technical-detail exception with its target-user
  rationale and disclosure level;
- the discovered checks actually run and their fresh result;
- the representative surfaces, content, states, devices/viewports, and
  accessibility behavior inspected; and
- any `N/A` managed artifacts or checks and why they were not applicable.

Fixed review scores are advisory only when a project has explicitly adopted the
matching rubric. Acceptance otherwise depends on the project's own criteria and
the observed severity of unresolved issues, not a devrules-wide numeric cutoff.
Evidence directories contain candidate observations, not approval authority.
For reference-bound work, stale or mismatched hashes, incomplete requested
scope, or disagreement between diagnostics and the perceptual verdict blocks
the completion claim regardless of report volume or an `APPROVED` status word.
When a project has reference designs, a demo or readiness claim requires a
fresh runtime capture compared with them; flow tests alone do not establish
visual readiness.
