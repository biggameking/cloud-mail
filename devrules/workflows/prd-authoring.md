---
description: Draft, review, and approve the PRD plus upfront conventions that every downstream lifecycle phase consumes — closing the lifecycle's front-end gap (no workflow owned PRD creation).
ownership: shared
governs: product
activation: explicit
enforcement: gate
decision_owner: user
side_effects: local
---

# PRD Authoring

## Start

Triggered explicitly when a product idea exists but no Approved PRD does.
Inputs: the idea in any form (rough intent, research brief, feature request
on an existing product), plus whatever constraints are already known
(platform targets, budget, deadlines, existing design system, store
accounts). Check whether an Approved PRD already exists for this product —
if one does, route to the product-development-lifecycle instead; this
workflow never rewrites an approved document.

## Interview

1. Read whatever the human already provided; extract the problem statement,
   target users, and success signals without inventing any of them.
2. Ask only for gaps that block implementation: missing users, missing
   success criteria, unresolved platform constraints, unstated budget or
   deadline. Batch questions; never interrogate one item at a time.
3. Prefer proposing concrete options over open questions ("subscription vs
   one-time purchase" beats "what is the business model?"). Every proposal
   is labeled as a proposal.
4. Record each accepted answer as a decision line with the accepting actor;
   the human owns all product decisions in this phase.

## Draft

Produce the PRD with this minimum structure (extend, never shrink):

- Problem and users — who hurts, how, today.
- Goals and non-goals — what this product will and will not do.
- Success criteria — observable, ideally measurable; each criterion names
  how it will be verified.
- Scope — the release-defining capability list (the PRD↔ship matrix seeds).
- Platform and constraints — targets, accounts, budget, deadlines, design
  system bindings.
- Risks and open questions — labeled with owners and needed-by phases.
- Upfront conventions — the standing decisions downstream phases consume
  without re-asking: branch and release conventions, verification depth,
  store strategy, privacy stance, kill criteria.

The Approved PRD, with its approver and date, is the product-definition
evidence that `product-development-lifecycle.md` consumes. The project
lifecycle control plane only observes PRD presence as `product_definition:
in_progress`; there is no separate lifecycle state file to advance.

## Review

1. Self-check the draft against the minimum structure and the interview
   decisions; every open question must have an owner or be explicitly
   deferred with consequences stated.
2. Present the draft for human review as a bounded diff against the
   structure — not a wall of text. Highlight anything inferred (labeled) vs
   recorded from the interview.
3. Iterate until the human explicitly approves. Approval is a user-gated
   decision; no agent self-approves a PRD.

## Approve and Hand Off

1. On approval, mark the document status as Approved with the approver and
   date in the file header.
2. Hand control to the product-development-lifecycle workflow with the
   approval evidence. If this project already uses a validated lifecycle
   state file, update it through that project's approved transition path.
3. The PRD becomes the first authority input for every downstream phase;
   changes after approval go through a visible revision entry, never silent
   edits.
4. When the user asks to turn the approved PRD into an execution plan, design
   materials, and a development handoff, invoke the maintained
   `prd-to-development` Skill by name (it is explicit-only). It consumes the
   approval evidence as lifecycle P0 input and starts implementation only when
   the user asks to build.

## Contract

- Inputs: idea + known constraints.
- Outputs: Approved PRD (with upfront conventions section) and approval
  evidence for downstream lifecycle work.
- Human gates: PRD approval (explicit, user-owned). Agent autonomy:
  interview batching, drafting, structural self-checks.
- Failure mode: an approved-looking PRD no human actually read — prevented
  by the explicit approval gate and labeled inference.
