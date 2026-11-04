---
description: Spend the lowest setting that meets a stated need; frequency and load do not scale together.
ownership: shared
governs: agent
activation: always
enforcement: advisory
decision_owner: project
side_effects: none
maturity: validated
evidence_basis: docs/work-system-audit-remediation-2026-09.md
review_after: 2026-12-19
escape_condition: A measured requirement, a contractual obligation, or a safety bound justifies the higher setting.
escape_scope: rule-applicability
---

# No over-engineering

Resource spend is derived from the stated need, never from a feeling that "more often" or
"more safe" must be better.

## The asymmetry that matters

**Doubling a poll frequency does not double the load.** Request count, log volume, storage
growth, alert noise, rate-limit and ban exposure, and debugging cost all scale with it, so
the real effect is commonly a multiple. The same asymmetry applies to concurrency,
replicas, retries, collection breadth and retention.

## Rules

- **Default to the lowest setting that meets the need.** Write the need down first — how
  soon must this be known, how accurate, how complete — then choose frequency and size.
  With no requirement to point at, take the lowest.
- **Raise it only on measured evidence** that the current setting is insufficient.
- **Decouple "notice early" from "check often."** Low-frequency data gets low-frequency
  polling, and timeliness comes from change detection and event escalation.
- **Do not pre-build unrequested extension**: no abstraction, cache, scheduler or config
  knob added for a future that has not been specified.

## Scheduled work

Write the need before the cadence: how soon must this be known, and what breaks
if it is late. With no requirement to point at, take the lowest cadence.

- Match the producer, not the habit. A consumer stage checks no faster than its
  input can change, runs once per produced unit by default, and is phase-aligned
  after its producer instead of colliding with it.
- Keep frequent checks cheap. A no-op run still costs a process, a log line and
  debugging attention; gate network, model and write work behind pending
  detection, cooldowns and budgets so frequency never multiplies real load.
- Write the cadence down. The unit and its adjacent document state the chosen
  cadence, its reason, the catch-up semantics, and the measurement that would
  change it; a review that finds no requirement lowers the spend.

## Before raising the spend, answer three questions

1. Does the requirement actually need this?
2. Is there a cheaper mechanism with the same effect?
3. Who set the current value, and on what basis?

## Worked example

An instrument registry changes rarely — products appear occasionally, contract addresses
almost never move. It was polled daily and now runs weekly, with an immediate escalation for
the changes that matter (a contract address appearing or disappearing, a product added or
withdrawn, a halt toggling). Timeliness is preserved by the escalation, not by the frequency.
