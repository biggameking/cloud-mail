---
description: Tool-neutral contract for turning a stable human-operated procedure into an Agent-readable recipe with coherent interaction variation, capability binding, verification, and resume behavior.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Repeatable Operation Contract

Use this rule when a repeated manual or UI-assisted procedure should become a
reusable Agent capability. It defines the semantic recipe the Agent reads. It
does not define a standalone runner, browser wrapper, tool bus, background
service, vendor dependency, or product boundary.

Concrete account, platform, page, content, asset, command, and installation
facts belong to the consuming repository. The shared contract stays portable.

## Two Artifacts, Loaded By Need

| Artifact | Default use |
| --- | --- |
| `templates/devrules/repeatable-operation.template.md` | Default. Describe one stable procedure, its variable inputs, capability needs, interaction profile, steps, checkpoints, and acceptance. |
| `templates/devrules/repeatable-task-run.template.json` | Conditional. Add durable item state only for a batch, cross-session continuation, duplicate-effect risk, or final reconciliation. |

A reusable recipe does not require a manifest, daemon, database, external API,
or packaged automation runtime. Do not create the full run manifest merely
because a procedure has several steps.

## Recorder Intake Boundary

An approved recorder analysis may seed a recipe draft, but raw recordings,
frames, clipboard content, narration, window titles, full URLs, session
identifiers, credentials, and absolute private paths must never enter the
shared compiler. The accepted input is the strict, selected JSON contract in
`templates/devrules/repeatable-operation-intake.template.json`.

Validate first with the zero-write default:

```bash
node scripts/repeatable-operation-intake.mjs \
  --repo <consumer-repo> \
  --input <repo-relative-intake.json> \
  --out <repo-relative-draft.md> \
  --dry-run --json
```

Use `--apply` only to create a new project-local draft after review. The
compiler refuses unknown input fields, privacy-bearing capture summaries,
repository escape, symlink traversal, and replacement of different existing
content. Its output deliberately keeps `executionEligible=false` and
`promotionEligible=false`; a human- or Agent-reviewed owner must resolve every
listed contract field, bind authority and capabilities, and pass the normal
representative pilot before any execution. A recorder observation is evidence,
not execution authority.

## Recipe Contract

Separate the procedure from the values that change on every invocation:

- stable intent and completion predicate;
- variable text, content, media, files, account/profile references, and item
  identifiers;
- observable preconditions and landmarks;
- abstract required and optional capabilities;
- semantic steps expressed as `observe -> decide -> act -> verify`;
- expected outputs, externally visible effects, and validation;
- interaction profile and step-level overrides;
- checkpoint, resume observation, and reconciliation behavior.

Coordinates, screenshots, recordings, delays, and one tool's action syntax may
be capture evidence, but they are not the portable contract. Keep them in a
project-local binding or example when they are genuinely required.

## Capability-Neutral Binding

Recipes name capabilities such as:

- `surface-observe`;
- `semantic-target`;
- `pointer-control`;
- `keyboard-input`;
- `clipboard`;
- `file-upload`;
- `window-control`;
- `local-command`;
- `artifact-readback`.

At execution time, the Agent maps those names to capabilities already available
in the current host or repository. A recipe may include an optional `setupRef`
with installation or configuration guidance, but shared devrules does not
vendor the dependency or assume that it is installed.

Prefer an already-available local or host capability that satisfies the
contract. A paid or remote API is an optional project-selected binding, never a
prerequisite of this shared system.

## Coherent Interaction Profiles

Interaction variation models one coherent operating style, not unrelated
random sleeps. Select one profile for a run and retain its seed when replayable
diagnosis is useful.

Suggested presets:

| Preset | Character |
| --- | --- |
| `careful` | Longer observation, deliberate targeting, smaller typing bursts, and more verification. |
| `steady` | Balanced pace, ordinary pauses, and consistent verification. |
| `brisk` | Shorter gaps and larger action or typing bursts while preserving step predicates. |
| `impatient` | Frequent re-observation and clustered low-risk gestures without replaying a confirmed side effect. |
| `custom` | Project-defined values for an evidenced procedure. |

The profile may shape:

- operation tempo and pause ranges;
- patience before re-observation;
- low-risk click or gesture bursts;
- pointer path and preferred target zone when the bound capability supports it;
- typing cadence, burst size, occasional pre-submit typo correction, and paste
  versus typed input;
- interruption points and the delay before resuming.

Profile values are correlated: a brisk or impatient run should not combine a
fast typing cadence with unrelated long pauses unless a step explicitly
requires them. Step overrides take precedence for uploads, destructive
transitions, final submission, or any other action whose own semantics require
extra verification.

If the selected capability cannot express a pointer path, target bias, or
keystroke cadence, preserve the semantic action and omit only that optional
variation. Never make one vendor-specific gesture a prerequisite of the recipe.

## Step And Checkpoint Contract

Every step records:

1. what must be observable before acting;
2. how the Agent chooses among allowed actions;
3. the semantic action and its variable input;
4. the observable success predicate;
5. whether the step creates a durable or externally visible effect;
6. the checkpoint and next observation used after interruption.

Checkpoint after a durable effect before moving to the next step. On resume,
re-observe the current surface, reconcile any effect created after the last
checkpoint, and continue from the last verified state instead of replaying the
recorded gestures.

An unavailable capability or lane-specific user-presence transition is local to
the affected step. Preserve the recipe and checkpoint, continue unaffected
work, and resume after fresh observable state. Do not make a generic
`PAUSED_NEEDS_USER` state part of every reusable operation.

## Project Locality And Promotion

Shared devrules owns this vocabulary, the coordinator workflow, and blank seed
templates. Each consuming repository owns its filled recipes, capability
bindings, setup references, account-neutral landmarks, and any necessary small
scripts.

Start project-local. Promote only the generalized portion that has independent
reuse evidence, and never promote a product name, private URL, account,
credential, or one host's tool syntax into the shared contract.

Last updated: 2026-08-03
