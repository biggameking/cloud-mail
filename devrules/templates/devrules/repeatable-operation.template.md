---
title: Repeatable Operation Recipe
description: Seed template for an Agent-readable, tool-neutral repeated human-operation procedure with dynamic inputs, coherent interaction variation, capability binding, and resume behavior.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - repeated browser or desktop procedures
  - content and asset entry with changing invocation data
  - project-local Agent workflows
  - procedures that may resume after interruption
use_when:
  - One stable procedure should be reused without rediscovering its steps.
  - Text, content, images, files, accounts, or items change between runs.
do_not_use_when:
  - The task is one-off and no reusable procedure is requested or evidenced.
  - A full batch manifest is already owned by a more specific workflow.
outputs:
  - operation recipe
  - capability map
  - interaction profile
  - semantic steps
  - resume and acceptance contract
related_rules:
  - devrules/rules/repeatable-operation-contract.md
related_workflows:
  - devrules/workflows/repeatable-task-automation.md
last_reviewed: 2026-07-31
---

# Repeatable Operation Recipe

Copy this seed into the consuming repository and replace the placeholders.
Keep product, account, platform, selector, coordinate, installation, and tool
facts local. Delete unused optional fields instead of filling them with noise.

```yaml
recipe:
  id: replace-with-stable-operation-id
  version: 1
  intent: TODO
  completionPredicate: TODO
  owner: project-local

inputs:
  required:
    - name: item.id
      description: Stable invocation or item identity.
    - name: TODO
      description: TODO
  optional: []
  invariants:
    - Variable content, media, files, or account references do not change the
      stable procedure.

preconditions:
  - id: precondition-01
    observe: TODO
    predicate: TODO

capabilities:
  required:
    - name: surface-observe
      binding: auto
      setupRef: null
      fallback: TODO
    - name: semantic-target
      binding: auto
      setupRef: null
      fallback: TODO
  optional:
    - name: pointer-control
      binding: auto
      setupRef: null
      fallback: omit-pointer-variation
    - name: keyboard-input
      binding: auto
      setupRef: null
      fallback: semantic-input

interactionProfile:
  preset: steady
  seed: null
  tempo:
    actionGap: contextual
    feedbackPause: observable-state
  patience:
    reobserve: contextual
    attemptBudget: TODO
  burst:
    lowRiskGestures: occasional
    confirmedSideEffects: never-repeat
  pointer:
    pathStyle: capability-selected
    targetBias: capability-selected
  typing:
    mode: mixed
    cadence: contextual
    burstSize: contextual
    correctionStyle: occasional-before-submit
  interruption:
    allowedAfterSteps: []
    resumeDelay: contextual
    resumeObservation: TODO
  stepOverrides: {}

steps:
  - id: step-01
    observe: TODO
    decide: TODO
    act:
      capability: TODO
      operation: TODO
      input: TODO
    verify: TODO
    durableEffect: false
    checkpoint: TODO
    onMismatch: TODO

outputs:
  artifacts: []
  readback:
    - TODO

recovery:
  lastVerifiedState: TODO
  reconcileAfterInterruption: TODO
  avoidDuplicateEffect: TODO
  nextObservation: TODO

pilot:
  representativeInput: TODO
  acceptance:
    - TODO

promotion:
  currentScope: project-local
  sharedCandidateEvidence: []
```

For an ordinary reusable procedure, this recipe is the complete durable
artifact. When batch item state, cross-session continuation, or side-effect
reconciliation is required, reference this recipe from
`repeatable-task-run.template.json` and freeze its version and fingerprint in
the run record.
