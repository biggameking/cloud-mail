---
description: Turn already-owned facts into a grounded, zero-background visual explanation with an offline HTML artifact and layered acceptance evidence.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Visual Explainer Workflow

Use this workflow for `/eli5`, `/visual-explainer`, or an explicit request for
a picture-like, large-visual sparse-text, or self-contained HTML explanation.
It owns presentation and comprehension only. The selected architecture,
incident, debugging, network, security, product, or other domain retains facts,
diagnosis, decisions, and final source authority.

## Inputs and prerequisites

- the reader question, intended audience, and understanding or decision the
  artifact must enable;
- the selected domain owner and its current source, observation, inference, and
  unknown evidence;
- an output path owned by the target project; and
- the maintained `visual-explainer` Skill projected from the `jax-skills`
  bundle.

First apply the visual-usefulness gate in
`templates/design/visual-explanation-brief.md`. If prose, a short list, or a
table communicates the relationship just as well, use that smaller form and
do not manufacture a visual deliverable.

## Execution

1. Resolve the fact owner before choosing a visual grammar. If a cause,
   behavior, or tradeoff is unresolved, run the owning investigation or review
   workflow first. An explanation may show an explicit unknown; it may not
   turn uncertainty into a settled picture.
2. Complete only the relevant parts of the Visual Explanation Brief: reader
   question, semantic model, selected grammar, output context, source-fidelity
   ledger, static/accessibility contract, and verification matrix.
3. Invoke the `visual-explainer` Skill. Build the overview before supporting
   scenes, use real domain terms, and keep wording sparse without deleting
   load-bearing qualifications.
4. Run the Skill's validator against the current artifact. Repair every
   structural, evidence-reference, accessibility, or offline-safety failure,
   then rerun the same command.
5. Inspect fresh desktop and narrow renders. On Codex or ChatGPT Desktop, use
   `rules/browser-execution-lane.md` and
   `workflows/codex-browser-execution.md`; on another host, use its approved
   current local renderer. Check reading order, label fit, connector clarity,
   overflow, focus, non-color meaning, print behavior, and the complete
   reduced-motion/static outcome.
6. Reconcile rendered findings with the source-fidelity ledger. A clean render
   does not prove facts, and a passing validator does not prove visual quality.

## Outputs and acceptance

Return:

- one self-contained project-owned HTML artifact;
- the exact reader question and selected visual grammar;
- a scene-to-evidence ledger using `source`, `observation`, `inference`, and
  `unknown` classifications;
- a passing validator result; and
- fresh desktop and narrow render evidence tied to the current artifact.

Acceptance requires all three independent claims to pass: source fidelity,
structural/offline safety, and rendered comprehension. Record quantitative
integrity separately when size, position, area, length, or color encodes data.

## Failed gates and continuation

- A validator failure protects delivery of the artifact. The artifact owner
  repairs it and reruns the exact validator; source investigation and other
  unaffected in-scope work may continue.
- A render defect protects the visual-quality claim. Repair and rerender the
  same current artifact at the failed context.
- Missing or contradictory facts protect the affected semantic claim. Return
  the issue to the selected domain owner or label it `unknown`; never fill the
  gap with a plausible diagram.
- A missing bundle Skill protects cross-host contract parity. Report the
  missing projection and use the bundle synchronization authority; do not copy
  a projection or create a second devrules Skill owner.

The protected completion claim resumes when the same artifact and fact base
pass their original checks. A permanent inability to access required facts or
the maintained Skill must remain an explicit limitation rather than a false
success.

## Memory and when not to use

Update project truth or decisions only when the explanation resolves a durable
fact or decision not already owned elsewhere. Do not store the temporary
layout process as memory.

Do not use this workflow for unresolved diagnosis by itself, ordinary product
UI implementation, decorative illustration, raw dashboard/chart production,
or an explanation that is clearer as short prose or a table.
