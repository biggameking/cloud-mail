---
description: Add or extend a UI component under the project's design contract and component inventory.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Workflow · design-new-component（新增或扩展组件）

Use when a reusable UI component or an existing component variant is needed.

## 1. Confirm the project's system

Classify design tooling using `rules/design-agent-rules.md`, then locate the
project's component directory, public component API, design guidance, tests, and
platform conventions. A missing `DESIGN.md` is normal in `project_native` mode.

## 2. Check reuse before adding surface area

In order:

1. reuse an existing component as-is;
2. extend an existing component with a coherent, evidenced variant;
3. compose existing primitives locally when the need is surface-specific; and
4. add a shared owner only when repeated consumers need materially different
   anatomy, behavior, or semantic responsibility.

Do not create a near-duplicate in feature code. Do not stretch an existing
component into unrelated responsibilities merely to avoid a new type.
Do not add a component merely to complete a generic inventory. Record the
recurring user/task need, current consumers, nearest healthy owner, and why a
local composition is insufficient when that judgment will matter later.

When this inventory proves a real gap in a compatible web/React project, follow
the project-first sourcing lane in `ui-execution-contract.md`. Consider the
reviewed candidate catalog without waiting for the user to name a library, but
keep discovery, exact-item inspection, adoption, project writes, and product
acceptance separate. A gallery match is not a fifth reuse outcome and does not
authorize installation or a near-duplicate owner.

Read `integrations/external-capability-providers/ui-component-sources.md` for
scenario selection, actual input formats and source-specific rights/fit limits.
Missing first-acquisition snapshot or rights facts create a bounded review task,
not a fabricated fulfilled constraint. An explicit existing-motion audit can
retain the existing component while reviewing its motion; it does not require
inventing a missing control. Inspect ordinary style effects for project-native
adaptation rather than blanket-rejecting the source or overwriting its theme.
Resolve relevant findings before project writes; existing authority is unchanged.

## 3. Define the contract

Use the repository's existing component documentation or test convention to
record the necessary anatomy, variants, sizes, states, semantic styling,
accessibility, usage, and non-goals. In `devrules_managed` mode the project may
use `templates/design-component-spec.md` and register the result in its active
`DESIGN.md`; otherwise those artifacts are `N/A`.

Include only states the component can actually enter. Cover focus or platform
navigation, disabled and loading semantics, labels, text scaling, and motion
preferences where applicable.

Keep surface, pattern, component, semantic token, and primitive token ownership
distinct as described in `rules/ui-quality-foundations.md`. Use a one-way token
dependency from primitive/global through semantic/alias to component/control.

## 4. Implement through project-native boundaries

Follow the project's component location, naming, style source, and dependency
policy. Use its semantic assets/tokens when they exist. Do not introduce a token
generator, component library, or package dependency just because a devrules
template mentions one.

If the project has generated design artifacts, update their confirmed source and
run the declared generator; never hand-edit outputs.

## 5. Verify

Discover and run the relevant repository commands: focused component tests,
typecheck/build/lint, design checks if adopted, and the closest preview or visual
test. Inspect representative content and all affected states at appropriate
sizes and appearance modes.

Report visual, interaction, and accessibility evidence separately as `pass`,
`partial`, `fail`, or `not_observed`, including method limitations. A component
fixture does not by itself prove its integrated product journey.

## Completion

- Reuse/variant/new-component choice is justified by the actual component API.
- The implementation and documentation/tests agree on behavior and states.
- Accessibility and representative visual states were checked.
- No unrequested tool, hook, CI workflow, or parallel design source was added.
