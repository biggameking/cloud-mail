---
description: Reusable workflow for designing, implementing, and visually verifying multi-step product tours, onboarding walkthroughs, coach marks, and spotlight-guided interactions.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
maturity: experimental
evidence_basis: recurring-product-tour-iteration-2026-08-21
review_after: 2027-02-21
decision_owner: project
side_effects: local
---

# Guided Tour Interaction Iteration Workflow

Use this workflow when a product tour, onboarding walkthrough, coach mark,
spotlight, guided demo, or other multi-step teaching flow is being designed,
implemented, debugged, localized, or visually reviewed.

The goal is not a particular number of steps. The goal is a truthful learning
path: the user sees the product change, sees the exact destination that the
lesson describes, understands one concept, and can continue without guessing
what the product did.

This workflow is deliberately platform- and storage-model-neutral. A product
may use workspaces, projects, documents, accounts, local fixtures, or no
container concept at all. Replace the isolation terms with the product's real
data boundary instead of copying another product's vocabulary.

## Activation And Scope

Use it for:

- new or reordered onboarding steps;
- spotlight, coach-mark, pointer-path, or guided-click behavior;
- navigation into tabs, menus, popovers, sheets, dialogs, editors, or settings;
- demo fixtures, replay behavior, reset/exit behavior, and completion handoff;
- terminology, example-data, or multilingual changes inside a tour;
- visual QA of target geometry, layering, animation, timing, or modal behavior.

Do not use it as a reason to redesign unrelated product screens, invent a
container model that the product does not have, or claim full visual coverage
without fresh runtime evidence.

## Product Truth Before Editing

1. State the teaching goal, affected platforms, supported locales, data
   boundary, and completion evidence in one short contract.
2. Inventory the current tour model, persisted step identifiers, scenarios or
   branches, fixture factories, copy catalog, locale files, route/sheet state,
   anchor/geometry sources, and existing UI tests.
3. Reconstruct the intended learning path from a new user's question, not from
   the current implementation order. Teach the product's concepts and their
   relationships before asking the user to create or edit them.
4. Do not force an arbitrary step count. Remove repetition, combine lessons
   that do not teach a distinct idea, and keep creation actions after the
   concepts they depend on.
5. Keep persisted raw step identifiers stable when the product stores them.
   Use an explicit teaching-order list or migration map instead of silently
   changing the meaning of an existing value.

## The Per-Step Contract

Every step must be describable as this state machine:

`stable state → visible user action → route/sheet settles → final content target mounts → target is spotlighted → lesson card opens → continue/exit`

Record these fields for every step:

- `sourceState`: the exact screen, tab, selected item, scroll position, and
  modal state before the action;
- `actionTarget`: the real control the user would tap, including its center and
  accessibility identifier;
- `action`: the product action and the visible transition it causes;
- `settledState`: the route, popover, sheet, editor, or detail state that must be
  mounted before the lesson is shown;
- `contentTarget`: the exact control, card, row, field, or panel that the copy
  explains after the action;
- `copy`: concise concept explanation, a concrete example using the current
  fixture, and the next user decision;
- `exitOrBack`: what happens when the user exits, goes back, or replays;
- `nextState`: the state that the next step requires, including any return to a
  parent screen.

The `actionTarget` and `contentTarget` may be the same only when the visible
control itself is the lesson. If tapping a button opens a menu, dialog, sheet,
editor, or settings detail, the button is the action target; the opened
surface/content is the spotlight target. Never circle the opener and describe
content that is still hidden.

## Navigation, Layering, And Timing

Use the normal product interaction sequence:

1. Keep the current lesson visible while the pointer demonstrates the action.
2. Move the pointer to the actual action target's center and show a visible tap
   pulse with enough time for an average user to follow it.
3. Collapse or dismiss the current lesson before routing if the overlay would
   cover the next control.
4. Perform the real tap/route/sheet change.
5. Wait for the destination page, menu, editor, or settings detail to mount and
   settle. Publish a readiness signal from the real destination view.
6. Draw the spotlight around the real destination content. Only after the
   spotlight is visible should the lesson card expand from that spotlight.
7. Keep the next action disabled until the destination state is truthful.

For every popup, menu, sheet, and dialog, verify:

- it is in the topmost presentation layer and is not visually behind a sibling
  scroll view, header, dimming layer, or underlying page;
- its appearance does not reflow or corrupt the underlying page layout;
- the overlay's coordinate space matches the target's coordinate space;
- dismissal happens before a route or tab action that would otherwise be
  physically covered;
- the next step begins only after the destination's content target exists.

Settings and nested navigation require an explicit parent/child sequence:

`enter settings → spotlight the specific setting row → activate the row →
spotlight the detail/options → return to settings before the next row`.

Do not treat entering a parent screen as if the user had already selected a
child setting. The same rule applies to menus, creation flows, and any nested
editor.

## Geometry And Motion

Use real, runtime-published anchors or frames from the production view. Resolve
all frames in one documented coordinate space and convert them once at the
overlay boundary. The target rectangle must be the final visible content, not
an estimated screen coordinate.

Required geometry checks:

- target is mounted, non-empty, on-screen, and belongs to the current step;
- safe-area, scroll offset, navigation bar, tab bar, sheet, and keyboard
  changes are included in the frame calculation;
- anchor updates are handled when a view rebuilds or settles after navigation;
- no hard-coded x/y, screen-fraction guess, stale previous-step frame, or
  invisible background control is used to make a transition appear to work;
- target bounds have a sensible inset and touch/accessibility size without
  clipping the described content;
- every step has a captured visual checkpoint at its target state.

The spotlight should reveal itself as motion, not a flash. Prefer a short
center-out expansion or a top-left-to-final-bounds reveal, using the product's
motion language. Sequence it as:

`destination settles → spotlight expands → card scales/fades from spotlight →
copy becomes readable`.

Use a reduced-motion path that preserves state order and target correctness,
even when movement is shortened or removed. Tune the delay and pointer speed
for human comprehension; a test-only fast path must not hide missing mounts or
incorrect geometry.

## Fixture And Replay Isolation

The tour's sample data must be deterministic and semantically aligned with its
copy. If a lesson teaches a class directory, use class-directory fields and
records; if it teaches subscriptions, use subscription fields and records.
Every alternate scenario needs its own matching fixture and localized example
terms.

Replay rules:

- reuse one isolated, stable demo scope when the product supports persistent
  demo data;
- keep that scope hidden, non-operable, or otherwise outside normal user data
  according to the product's real model;
- replay must repair/reseed that same scope rather than creating an unbounded
  new scope each time;
- exiting must be immediate and must not mutate the user's existing data;
- completion may offer a new empty user scope or a copied example only through
  an explicit choice, with the product's normal creation path;
- automated tests must use an explicitly disposable destination or app sandbox
  when they reset data. Never erase a real development device merely to make a
  tour test repeatable.

If the product has no workspace/project/container concept, implement the same
contract with a private fixture repository, isolated account, or in-memory
scenario and document the chosen boundary.

## Copy And Localization

Treat terminology as a product glossary, not a per-step synonym exercise.
Choose one user-facing term for each concept and use it consistently across
titles, details, buttons, examples, accessibility labels, tests, and all
locales.

For every semantic change:

1. update the source copy and its example data together;
2. review every supported locale, including pluralization, word order, tone,
   button length, and whether technical terms are natural for that region;
3. check that translated examples still describe the visible fixture;
4. run the repository's localization validation and inspect the longest and
   shortest layouts;
5. avoid translating an implementation term literally when the product has a
   clearer established user term.

## Verification Contract

Use the smallest complete proof for the changed boundary:

### Model and persistence

- ordered steps teach concepts before dependent creation actions;
- alternate scenarios have the intended entry point and step count;
- persisted step migration, exit, replay, and completion choices are covered;
- isolated demo data is reused and user data remains unchanged.

### Interaction chain

- run the full intended path from first step through completion;
- run every branch that opens a menu, dialog, sheet, editor, or settings detail;
- assert the action target and final content target separately;
- assert the next step cannot advance while its real target is absent;
- test back, exit, relaunch/resume, direct progress navigation, and the first
  optional replay scenario when supported;
- capture a screenshot or equivalent visual artifact for representative
  popovers, editors, settings details, and the completion handoff.

### Visual and accessibility checks

- inspect compact phone dimensions and any supported regular-width layout;
- inspect light/dark appearance, dynamic type, and reduced motion when they can
  affect the overlay or copy;
- verify topmost layering, no underlying layout reflow, target alignment,
  readable contrast, touch target size, and accessibility identifiers/labels;
- install the newest build on the project-selected physical device when the
  task is device-facing, preserving its existing app data.

Report what was actually inspected. A passing compile or UI test alone is not
visual proof of target alignment.

## Retrospective And Self-Iteration

After each round, record the smallest reusable lesson with:

- observed symptom and exact step/state;
- root cause (model ordering, route lifecycle, geometry source, layer ownership,
  timing, copy/locale, fixture, or test isolation);
- production fix and focused regression proof;
- whether the lesson is product-specific or safe to generalize;
- the next audit question for every similar step.

Promote a rule into this shared workflow only when it has a distinct trigger,
an independent contract, and evidence from repeated or cross-project use. Keep
new guidance advisory/experimental until those observations justify stronger
enforcement. Never encode a product-specific noun as a universal requirement.

## Completion Checklist

- [ ] Scope, intended learning path, data boundary, and done evidence are stated.
- [ ] Every step has separate source, action, settled state, and content target.
- [ ] Navigation and modal transitions wait for real destination readiness.
- [ ] Spotlight geometry comes from production anchors in one coordinate space.
- [ ] Spotlight and card appear in a readable animated sequence.
- [ ] Menus, sheets, dialogs, and settings details are topmost and do not reflow
      the underlying page.
- [ ] Fixtures, replay, exit, completion, and test isolation preserve user data.
- [ ] Copy, examples, terminology, and all locales are aligned.
- [ ] Full path, branches, back/exit/relaunch, visual states, and accessibility
      checks have fresh evidence.
- [ ] The retrospective records the root cause and the reusable next check.
