---
description: Phase 3 workflow for compiling same-content, structurally distinct, unselected design direction candidates in a device-private workspace.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Design Direction Synthesis — Phase 3 Workflow

## Entry

Use this workflow only for an open, high-impact or flagship design task that genuinely benefits from two or three materially different directions.

Do not use it for ordinary established UI maintenance, exact screenshot/Figma reproduction, one-component adjustments, unsettled product content, or work that already has an accepted direction.

## 1. Bind current authority

Run the accepted earlier phases first:

```bash
devrules design-hub status --repo <repo> --json
devrules design-hub brief --repo <repo> --input <brief.json> --json
devrules design-hub intent compile --repo <repo> --input <brief.json> --json
devrules design-hub knowledge retrieve --input <query.json> --project-input <project-knowledge.json> --json
```

The Intent and knowledge receipt digests become immutable inputs to Phase 3.

## 2. Lock comparable content

Create one `contentLock` with the same Surface and fixture IDs, state matrix, viewport matrix, locale, appearance, product-content digest, protected-behavior digest and approved literal metrics. Do not author separate content for separate candidates.

## 3. Author candidate seeds

Create two or three candidate seeds from current project authority and eligible Phase 2 mechanisms. Each seed defines all eight axes, a product-specific signature move, all anti-reference responses, owner mappings, asset gaps, implementation risk and fallback.

A seed is rejected before compilation when it relies on generic filler, fake metrics, unjustified blue–purple gradients, false containment or review-only external source metadata.

## 4. Compile and validate

```bash
node scripts/design-hub-direction.mjs compile \
  --request <direction-request.json> \
  --intent <design-intent.json> \
  --knowledge <knowledge-receipt.json> \
  --json
```

Compilation verifies all digest and authority bindings, compiles mechanism provenance, creates axis fingerprints and enforces every pairwise diversity threshold.

## 5. Plan and apply the device-private workspace

```bash
node scripts/design-hub-direction.mjs workspace plan \
  --candidate-set <candidate-set.json> \
  --workspace-root <device-private>/design-hub/candidates \
  --created-at <ISO> \
  --json
```

Review the returned plan digest, then apply only to the candidate workspace:

```bash
node scripts/design-hub-direction.mjs workspace apply \
  --candidate-set <candidate-set.json> \
  --workspace-root <device-private>/design-hub/candidates \
  --created-at <ISO> \
  --expected-plan-digest <sha256:...> \
  --json
```

The workspace contains `candidate-set.json`, `review-board.html`, `README.md` and `workspace-receipt.json`. The target project is not modified and the Review Board is offline and non-selecting.

## 6. Review boundary

At Phase 3, reviewers may inspect structural separation, identify invalid inputs, reject all candidates, or request a retry with the same locks. They may not claim a selected winner, aesthetic approval, learned preference, runtime fidelity or project-authority promotion.

## 7. Reject both

```bash
node scripts/design-hub-direction.mjs retry \
  --candidate-set <candidate-set.json> \
  --reason "<why all candidates fail>" \
  --required-change "<one concrete required change>" \
  --json
```

The retry preserves Intent, knowledge and content-lock digests.

## 8. Cleanup

```bash
node scripts/design-hub-direction.mjs workspace clean \
  --workspace-root <device-private>/design-hub/candidates \
  --workspace-id <candidate-set-id> \
  --expected-candidate-set-digest <sha256:...> \
  --json
```

Cleanup fails when managed files drift or unexpected files are present.

## Exit criteria

Candidate compilation, diversity checks, workspace integrity, zero-project-write evidence and all relevant repository regressions must pass. Candidates remain unselected and outside project authority.
