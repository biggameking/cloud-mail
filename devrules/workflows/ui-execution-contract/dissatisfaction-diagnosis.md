---
description: Diagnose current dissatisfaction with an existing UI by recovering the referent, classifying the root cause, and converging through the project UI contract.
ownership: shared
governs: product
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: owner-mandate:automatic-project-ui-convergence-2026-08-21
review_after: 2027-02-21
escape_condition: the current request does not express dissatisfaction with an existing user-facing surface
escape_scope: rule-applicability
decision_owner: project
side_effects: local
---

# UI Contract Detail: Dissatisfaction during ongoing development

On-demand section of `../ui-execution-contract.md`, read when the user expresses current dissatisfaction with an existing UI (for example “我对当前 UI 不满意”, “各页面不统一”, or “the UI looks generic”).
The contract is unchanged by the split.

## Dissatisfaction during ongoing development

Current complaints such as “我对当前 UI 不满意”, “界面还是不好看”,
“各页面不统一”, “总在调细节”, or “the UI looks generic” activate diagnosis
without requiring the user to name a workflow. Recover the referent from the
active product/task first. An isolated “不满意” with no recoverable UI referent
requires alignment; never guess another project. Quoted examples, excluded UI
work and backend complaints do not authorize UI work.

Preserve the complaint in this task's feedback ledger. Inspect the real
application root, current production screens and shared owners. Explain why
earlier work did not satisfy the request; distinguish observed causes from
hypotheses. A complaint starts reflection and diagnosis. Continue an already
authorized repair, but preserve an explicit diagnosis-only or no-code boundary.
A read-only diagnosis can return findings in the response; do not manufacture
a stored contract or passing render evidence when the user forbids writes.

Assess two axes independently, even when one looks healthy:

| Axis | Diagnose from | Successful outcome |
| --- | --- | --- |
| Project consistency | Active semantic tokens/assets, type roles, spacing, component variants, state rules, platform adaptations and actual consumers. | One project-native standard with reusable implementation owners and repeatable conformance checks. |
| Visual direction | Authentic rendered composition, hierarchy, density, typography, imagery/material, motion and product specificity. | A coherent direction with convincing actual pixels; token adoption alone cannot establish this. |

For implementation, merge `templates/devrules/ui-refinement.template.json`
into the existing task contract as `uiRefinement`; use its schema, not a second
state machine. Bind baseline captures and the current project standard by hash.
For each finding record cause, affected surfaces, real owner paths, selected
remedy, change, recurrence check and existing acceptance/regression criterion
IDs. Include each implementation owner in the task's `scope.sourcePaths`.
`devrules ui contract`, `activate`, `plan`, `evidence`, `approve` and
`audit` remain the execution owners. Compiler and approval checks reject a
missing axis, dropped finding, stale standard/baseline, missing owner or
unbound visual criterion. A written diagnosis is not a quality verdict.

Choose the remedy from the evidence:

- Missing/contradictory standards: refine the project's existing authority via
  the Adopt mode of `design-system-adoption.md`; record actual values, semantic roles,
  variants, state rules, owner paths and deliberate platform exceptions.
- Healthy standard with implementation drift: repair shared owners and their
  affected consumers through `design-refactor-existing-project.md`.
- Coherent components but weak overall appearance: revisit direction and
  composition through `design-read.md`, then use the same refactor workflow.
- Weak subjects/materials/imagery: use the existing `visualProduction` route
  and asset/sample gate; changing renderer names is not a remedy by itself.
- State, interaction or platform defects: repair the production flow through
  the actual stack while preserving business, data and service contracts.

Use the least disruptive sufficient incremental/hybrid/full-redesign mode from
the existing refactor workflow. “Make the whole UI coherent” authorizes visual
convergence, not a change to product capability, information architecture or
business logic. A satisfactory existing direction can be retained; explicit
rejection of that direction cannot be neutralized by token conformance.

Stabilize one representative production slice with authentic content and a
revealing non-happy state before propagating a broad visual decision. Then
roll it out through shared owners and the surface/state inventory. For a
product-wide claim set `uiRefinement.scope=product`: every discovered screen,
route and shell must be in the task scope. A single polished screen cannot
close a product-wide claim. Normal task evidence still covers each declared
platform/viewport/state; exceptions or unavailable targets remain explicit.

Close each finding through its current criterion evidence, compare before and
after pixels, and verify both axes again. Update the same project standard,
component examples and regression check so later work reuses the accepted
decision. Meaningful new feedback reopens the relevant finding and invalidates
old approval. Do not promise that standards eliminate all future design work,
or use a score, document count or repeated screenshot count as acceptance.
