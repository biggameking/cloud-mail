---
title: Game Stage Gates
description: Form for defining game production stages by evidence instead of labels or dates.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
last_reviewed: 2026-07-13
---

# Stage Gates

## Stage Vocabulary

Define locally; do not assume prototype, vertical slice, alpha, beta, MVP, or release candidate have universal meanings.

| Stage | Purpose | Entry evidence | Exit evidence | Explicit exclusions | Decision owner |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## Gate Detail

### Stage: <!-- name -->

- Player-visible outcome:
- Highest risk retired:
- Required playable path:
- Required content sample and quality bar:
- Design/playtest evidence:
- Evidence lane: automated runtime / Agent playthrough / actual-player research:
- Gate source, current causal dependency and applicable stage:
- Agent-executable test command or concrete interaction and observed result:
- Unverified human feedback, its later trigger and unaffected work:
- If a technical probe is required: exact uncertainty and next playable integration checkpoint:
- Architecture/data/save evidence:
- QA/performance/export evidence:
- Capacity and contingency:
- Exit decision: advance / repeat / reduce / stop

## Scope Cut Ladder

| Priority | Keep/cut candidate | Player consequence | Dependency consequence | Decision point |
| --- | --- | --- | --- | --- |
| Must | | | | |
| Should | | | | |
| Could | | | | |

## Approval

- [ ] Each stage has measurable entry and exit evidence.
- [ ] Labels cannot be confused with a different document's scope.
- [ ] The next stage fits capacity with contingency.
- [ ] Failure to pass a gate has a defined decision path.
- [ ] The first product increment contains input, rules, feedback, a representative scenario, outcome and restart; a technical scaffold alone is not a playable increment.
- [ ] Actual-player research is required only for its explicit subjective question after a relevant playable build exists; ordinary functional testing uses available runtime automation or Agent play.
- [ ] A missing research participant, later release requirement or internal approval does not block independent authorized development.
