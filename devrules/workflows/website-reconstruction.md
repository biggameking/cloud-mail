---
description: Compose existing browser, Design Hub, UI and product modules into a source-to-running-website reconstruction workflow.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Website Reconstruction

## Outcome and entry

Use when asked to clone, rebuild, recreate or migrate the visible experience of
one or more websites. **“克隆 https://example.com” is a complete request.** Resolve
the current project from context; when absent, create a separate task-owned project
using the existing project-init owner. Do not ask the user to repeat engineering
defaults or supply a workflow name. A bare URL without a cloning request,
repository cloning, research-only source analysis and image-only
UI work do not start website implementation.

### Defaults carried by the workflow, not the user's prompt

Preserve a healthy existing stack and unrelated routes; use the reference's actual
content, assets where usable, visual language and responsive behavior. Discover
linked same-site primary pages needed for the main visible journeys, share their
navigation/foundation, and implement observed local functions. Capture desktop,
mobile and a meaningful intermediate width; test loading, reversal, history,
state isolation and failures when relevant. Build, run, compare and repair without
waiting for another instruction. Deliver the running site and visible residuals.

An explicit deep-page URL starts with that page and its necessary linked states;
a site-root request includes the primary navigation and principal public journeys,
not silently just its hero. Do not expand infinitely through archives, search
permutations, other origins or accounts. Record discovered coverage and continue
the primary journey; state remaining branches rather than guessing full-site parity.
Keep routine choices internal. Ask only for a material unresolved target/overwrite,
access or product decision that cannot be resolved from context. Existing protected
actions still need their own authority; unavailable services are not silently mocked.

The result is **running project code**, the requested route/state coverage, and
reference-to-local comparisons. A registered source, observation JSON, plan,
component brief, scaffold build or static screenshot is not that result.
Continue authorized implementation after observation; do not end with another
proposal or a request to say “continue” when an executable next step is clear.

This is whole-site orchestration, not another visual-comparison loop, browser,
Agent scheduler or product framework. It composes the following existing owners:

| Step | Reuse | Output consumed by the next step |
|---|---|---|
| Inspect source | `web-acquisition`, `computer-use`, `rules/browser-execution-lane.md` | Actual rendered states, geometry, content and resource observations |
| Interpret scope | Design Hub intent and reference observation when needed; current project brief | Route map, fidelity targets, renderer regions and function levels |
| Resolve assets/components | Design Hub knowledge/Experience Packs and current component inventory | Reviewed reusable primitives/assets, not forced restyling |
| Specify and build | `ui-execution-contract.md`, project-native code/architecture, native subagents | Integrated route code with component state and actual function implementations |
| Compare and repair | `reference-ui-reproduction.md`, `ui-fidelity-engineering` or `ui-visual-quality` | Fresh reference/current comparisons and corrected largest residuals |
| Verify functions | Current product test, persistence, API and accessibility owners | Behavior, data round-trip and failure/recovery proof |
| Deliver/use elsewhere | Existing project handoff; AutoGrowth receives real product evidence | Runnable code, preview, limits and version-bound marketing material |

Exact reproduction does **not** require an open-ended art-direction contest,
all Design Hub phases, preference promotion or a new Session. Its visual authority
is the requested reference. Use those optional modules only for a real unresolved
design decision, selected component gap or approved rebranding. Do not run every
module merely because it exists.

## 1. Select the actual result, not a misleading “full clone” label

Default to a high-fidelity, functioning frontend: preserve the requested visual
language, layout, responsive rules and observable interactions. Build required
browser-local behavior rather than replacing it with cosmetic animation.
Separate four axes in the existing project task/brief:

| Axis | Examples | Required proof |
|---|---|---|
| Visual/layout | Type, spacing, layering, page geometry, breakpoints | Same-state/viewport real-browser comparison |
| Interaction | Menu, tabs, scroll-driven state, drag, keyboard, transitions | Before → actual input → after, including reversal/recovery |
| Browser-local function | Calculation, filter/sort, editable state, local persistence, export, audio | Actual outputs, round-trips and applicable error cases |
| Remote business/service | Accounts, payments, search corpus, server data, recommendations | Authorized API/domain implementation and integration tests |

For every meaningful visible control record `implemented`, `demo`, `unavailable`
or `not-requested`, with the actual function and next test. These describe reality,
not four alternative ways to claim completion. A requested function that remains
demo/unavailable is unfinished. A click counter is not search; changing a waveform
drawing is not synthesis; saving local JSON is not compatibility with the source
project format. Do not quietly downgrade requested functionality to meet a score.

Visual copying does not recover hidden servers or private data. Use an existing
authorized backend when supplied; otherwise independently implement the agreed
behavior or keep the dependency explicit. Missing remote access should not block
independent frontend sections. Never bypass authentication or perform source-site
payments/deletions/publication as part of an indiscriminate click sweep.

For “copy the layout but use our brand/content”, mark the intended differences
before comparing. Study-only requests remain with reference study; do not build.

## 2. Reconnaissance and output map

Inspect current target routes, stack, reusable components and approved design
first. Retain working React/Vue/Svelte/static/native boundaries; a Next.js template
is an option for a compatible **new** project, not permission to migrate an old one.

In the existing project design-materials/research directory, record a compact map:
source origin/path/state → target route → required viewports → region renderers →
shared assets/components. Keep query/fragment variants separate as states without
inventing duplicate routes. Redact secrets from query observations. Check actual
target-path collisions and framework special segments before writing. Update an
existing route only when that exact update belongs to the request.

Use an initial whole-page pass to find navigation, fixed/sticky regions, scroll
containers, assets, major sections and interdependencies. Then inspect each
section's states while implementation proceeds on earlier ready sections.
Observe desktop, a relevant intermediate breakpoint and mobile; reproduce the
source's actual constraint model, not three unrelated screenshot layouts.

For multiple routes, test real links, deep-link reload, browser Back/Forward and
query/hash state—not only clicks that change a panel in place. Check shared
navigation's active state and mobile open/closed reset, and preserve unrelated
routes. A canvas state counter is not proof of a preserved drawing: compare actual
pixels/geometry after navigation, reload, undo/clear and resize/DPR changes; use
normalized pointer coordinates and test touch when the source supports it.
Measure root/container scroll-padding separately from section scroll-margin;
adding them together into a section-only guess can match an anchor while still
misplacing canvas focus/centering. Include the open mobile menu and widths around
the observed responsive transition, not just two far-apart viewport screenshots.

Inspect interactions in this order: passive load/time → controlled scroll →
hover/focus → permitted local clicks/drag/keyboard. This avoids implementing a
scroll-driven section as click-only tabs. Observe reversible states and record
inferences separately from measurements; a rendered change does not reveal the
source's private algorithm or exact IntersectionObserver configuration.

## 3. Acquire usable evidence, including non-DOM regions

Use existing browser execution tools. The optional browser-side helper
`scripts/design-lib/website-observation.mjs` exports `observeWebsiteRegion`.
Load its function through the already-authorized browser's evaluate operation
on a selected region. It starts no browser, navigates nowhere, clicks nothing,
reads no cookies/storage/form values and downloads no assets. It is not an
autonomous crawler or a complete visual/semantic extractor.

Capture screenshots and observations in the **same state**. The helper preserves
computed reset values and ordered text/element content, records selected geometry,
pseudo-elements, sanitized link destinations, active/disabled control states and
image/video sources, and reports limits explicitly.
Native browser/layout tools may supply additional observations instead of this
helper. Do not embed the entire page or all resource bytes into every Agent prompt.

| Region | Acquisition and implementation route |
|---|---|
| DOM/CSS | Computed properties + text + box geometry + screenshots; rebuild with project components |
| SVG | Geometry/visual observation and reviewed source/asset when authorized; helper alone does not recover all SVG paths |
| Canvas/WebGL/chart/game | Screenshot + input/state traces + coordinate mapping; implement native drawing and real state, not a background screenshot |
| Video/Lottie | Inspect actual media and playback; do not rebuild a video frame as dozens of faux controls |
| Shadow DOM/iframe | Inspect exposed/authorized content through the existing frame tools; inaccessible areas stay unknown |

When a budget cuts off content, continue only the affected subtree/remaining
text under the same state or declare that scope incomplete. Do not infer absence
from omitted keys or promote a truncated observation to an exhaustive spec.
Bounded observation is useful even when a different region needs another channel.

## 4. Assets and shared foundation

Identify layered backgrounds, foreground images, icons, video posters, fonts,
responsive image candidates and pseudo-elements. Asset records use the existing
project manifest: source, selected state/current resource, intrinsic dimensions,
rights, local path and adaptation. Public visibility is not redistribution rights.
Unknown/denied resources need an explicit alternative; never silently replace a
distinctive asset and still call the result exact. Do not distribute font files.

Establish site-scoped typography, tokens, common layout, shared components and
types **once** before parallel builders. Preserve other routes' globals and APIs.
Inspect real primitive dependencies; upstream descriptions may lag their code.
Namespaced source/page keys prevent collisions; use the project's path owner,
not URL strings concatenated into filesystem or shell commands.

## 5. Component specification → immediate implementation

Use `templates/design-hub/website-component-brief.template.md` as a concise view
of existing project facts, not mandatory duplicate paperwork. Each independently
built region needs content, geometry, appearance, allowed state transitions,
asset references, target files, reuse boundaries and observable acceptance.
Preserve unknowns instead of inventing precise numbers.

Once the foundation and a region's brief are ready, implement that region while
observing the next. Native parallel Agents are optional; give disjoint write
paths and shared APIs, plus the relevant compact spec and images. Split work by
dependencies and actual complexity, not a universal 150-line rule. Sequential
work is valid when parallelism costs more or source states are tightly coupled.

Implement through the actual project route and production components. Bring
state management, client calculations, files/media and permitted APIs into the
same integration, not a disconnected attractive demo. Use local component/type
checks between edits and a complete project-native build at integration; do not
repeat an expensive full build for every label.

## 6. Reference-to-runtime correction and function checks

Now read `reference-ui-reproduction.md` and execute its existing comparison loop;
it is needed at this stage rather than bulk-loaded before source reconnaissance.
The required visual evidence is unchanged. Fix global geometry
and hierarchy before typography, assets, spacing and micro-details. For each
required route/state/viewport, compare the source observation with a fresh runtime
capture; diagnose largest residuals and repair their actual owner. Wrong spec
means re-observe; correct spec but wrong output means fix code; unavailable asset
means disclose the fidelity constraint. Do not change the reference to make a
candidate pass. Preserve calibrated project thresholds, not an invented universal
similarity percentage or a full-page score hiding a broken critical region.

Function checks are independent: actual navigation, scroll model, state isolation,
edit persistence, valid/invalid file import, exported output, search/filter
results, audio when required, loading/empty/error/retry and relevant keyboard/touch
access. Reset before/after states consistently. Source random content needs a
captured reproducible dataset or an explicit comparison policy, not an excuse to
ignore all dynamic areas. Do not report privacy-sensitive evidence publicly.

## 7. Deliver a usable website

Provide the runnable project/real preview, source-to-target route map, reference
and implementation comparison, verified interactions/functions and remaining
differences. The user should be able to see and operate the result; reports and
metadata support it, not replace it. A shell build is insufficient. Material
missing requested behavior remains unfinished even when visuals are convincing.

AutoGrowth may then use the actual product revision for approved promotional
content. It does not become a second website builder or source of product truth.
Extract a reusable pattern into Design Hub knowledge/Experience Packs only when
the result is independently useful and rights-safe; never copy another site's
brand/content or failed prototype as a universal default.

## Source methods and scope

The upstream [clone-website Skill](https://github.com/JCodesMore/ai-website-cloner-template/blob/f50066df3f4bdca057d3b239be6f49f17724bb13/.agents/skills/clone-website/SKILL.md)
contributes section observation, state-before-code, foundation-first and component
handoff methods. This workflow adapts those methods to project-native modules and
retains explicit completeness/function/rights boundaries. The upstream's default
frontend scope and its pixel-perfect ambition are not proof of arbitrary backend
or full-site equivalence. There is no claim of a measured universal advantage over
other workflows; evaluate complete outputs on actual tasks.
