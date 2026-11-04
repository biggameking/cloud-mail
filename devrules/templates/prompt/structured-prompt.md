---
title: Structured Prompt
description: Human-readable contract for prompt interpretation. Machine validation uses structured-prompt.schema.json plus semantic validators.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: user
side_effects: none
---

# Structured Prompt

Use this contract only when `rules/prompt-middle-layer.md` triggers. Clear work
stays on the direct path. Validate with `devrules prompt structure` or
`devrules prompt validate`.

## Core Record

| Field | Contract |
| --- | --- |
| `schemaVersion` | `1` |
| `recordId` | Content-derived local record identity when emitted by the helper. |
| `modality` | `text` or `voice`. |
| `source` | `verbatim`, `inferred`, or `reconstructed`. |
| `intent` | One sentence naming the user's final outcome. |
| `goals` | Bounded deliverables or result conditions. |
| `acceptance` | Observable completion conditions; required for anchored work. |
| `constraints` | Legacy strings or structured conditions; never automatic blocking authority. |
| `tradeoffs` | Negotiable items with a reversible default. |
| `inputs` | Referenced files, URLs, identifiers, or artifacts. |
| `openQuestions` | At most one material unresolved question. |
| `routeHints` | Domain and optional leaf candidates. |
| `voiceFidelity` | Reconstructed, verbatim, and low-confidence spans for voice input. |
| `expectedSideEffects` | `write`, `network`, `external`, or `none`; scope metadata only. |

## Outcome Mode

`outcomeMode` is optional for legacy documents and emitted by current helper
output. It owns the current turn's final disposition independently from
`expectedSideEffects`.

| Field | Contract |
| --- | --- |
| `mode` | `executable`, `read_only`, or `unspecified`. |
| `basis` | `explicit_read_only`, `explicit_executable`, `concrete_product_issue`, `semantic_executable`, or `insufficient_evidence`. |
| `requiredPhases` | Canonical `implement, verify`, or `diagnose, implement, verify` for a concrete problem. Empty otherwise. |
| `terminalEvidence` | For executable work only: `implemented_and_verified`, `no_change_required_proven`, `retained_protected_blocker_after_unaffected_work_exhausted`. |

Canonical combinations:

```yaml
# Concrete current-product defect
outcomeMode:
  mode: executable
  basis: concrete_product_issue
  requiredPhases: [diagnose, implement, verify]
  terminalEvidence:
    - implemented_and_verified
    - no_change_required_proven
    - retained_protected_blocker_after_unaffected_work_exhausted
expectedSideEffects: [write]

# Explicitly read-only turn
outcomeMode:
  mode: read_only
  basis: explicit_read_only
  requiredPhases: []
  terminalEvidence: []
expectedSideEffects: [none]

# Deterministic evidence is insufficient
outcomeMode:
  mode: unspecified
  basis: insufficient_evidence
  requiredPhases: []
  terminalEvidence: []
expectedSideEffects: [none]
```

`unspecified` is not permission to infer read-only. A named no-change boundary
limits only that surface. The CLI rejects contradictory mode/write combinations
and `none` mixed with another side effect.

## Goal Alignment

`goalAlignment` is optional and only justified when complex input mixes the
outcome, suggested method, locks, allowed changes, non-goals, or material
assumptions.

| Field | Contract |
| --- | --- |
| `schemaVersion` | `1` |
| `goalAnchorId` | Content-derived `ga-<24 hex>` identity for the protected target. |
| `interpretationId` | Content-derived `gi-<24 hex>` identity for the wider mutable interpretation. |
| `outcomeSource` | `explicit`, `conversation`, `repository`, `platform`, or `safety`; never inferred for a protected outcome. |
| `outcomeSourceRef` | Required for non-explicit resolvable sources. |
| `solutionPreferences` | Suggested or required methods. Only required methods enter the protected anchor. |
| `lockedConstraints` | Decisions/properties this task may not change. |
| `allowedChanges` | Exact surfaces this task may alter. |
| `nonGoals` | Adjacent results that must not replace or enlarge the request. |
| `assumptions` | Material beliefs with confidence, impact, validation mode/plan, default decision, and evidence references. |

Protected goal identity covers:

```text
intent + goals + acceptance + required solutions
+ locked constraints + allowed changes + non-goals
```

The wider interpretation identity additionally covers advisory solutions,
provenance, assumptions, general constraints, tradeoffs, and the retained
question. Evidence-location changes may update `interpretationId` without
pretending the user's goal changed.

## Relationship Between The Three Contracts

```text
goalAlignment      -> what result and boundaries must remain stable
outcomeMode        -> whether this turn must execute or remain explicitly read-only
expectedSideEffects -> which operation lanes may be touched
```

None substitutes for another. A goal anchor cannot override an explicit
read-only request. A workflow receipt cannot satisfy executable terminal
evidence. A `write` hint cannot prove implementation or completion.

## Structured Constraints

For complex input, a structured constraint may contain:

| Field | Meaning |
| --- | --- |
| `item` | Exact condition. |
| `source` | `explicit`, `repository`, `platform`, `safety`, `inferred`, or `legacy`. |
| `sourceRef` | Evidence owner/location when applicable. |
| `strength` | `hard` only for an authoritative requirement; otherwise `soft`. |
| `blocking` | Proposed current blocking effect; the Goal owner revalidates it. |
| `appliesTo` | `current`, `downstream`, `unavailable`, or `not-applicable`. |
| `defaultDecision` | `proceed`, `defer`, or `ask`. |
| `protects` | Exact outcome or risk protected. |
| `actorKind` | Human/platform/external organization versus Agent/workflow/fictional role. |
| `authorityClass` | Exact protected boundary or `none`. |

Do not convert an inferred preference, unavailable target check, internal role,
or downstream release condition into an all-task blocker.

## Privacy And Compatibility

- Legacy documents may omit `outcomeMode` and `goalAlignment`.
- When either object is present, schema and semantic validation must pass.
- JSON output is the structured prompt itself and contains no device-local
  ledger path.
- The device-local ledger stores only bounded summaries and an input digest,
  never raw input, raw voice text, secrets, hidden reasoning, or full protected
  alignment text.

## Validation

```bash
devrules prompt validate <structured-prompt.json> --json

devrules prompt validate <structured-prompt.json> \
  --expect-goal-anchor <accepted-ga-id> --json
```
