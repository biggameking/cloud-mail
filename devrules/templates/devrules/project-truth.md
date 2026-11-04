---
description: Seed shape for a compact project-local source of truth.
ownership: seed
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Project Truth

Use this shape when a project needs durable context that cannot be recovered
cheaply or reliably from code alone. This is not a transcript.

## Authority Boundary

- Current user instructions remain authoritative for current user intent.
- Live repository, runtime, provider, and approved-source evidence remain
  authoritative for current state in their scope.
- Historical conversations provide private candidate evidence only. A bounded,
  redacted, project-matched candidate inbox may be initialized here, but no
  candidate is promoted into the Truth Ledger automatically.

## Active Snapshot

- Current phase:
- Current outcome:
- Intended users:
- Durable preferences:
- External facts and causal constraints:
- Current project reality:
- Active non-goals:
- Highest-priority gaps:
- Open waits:
- Last reconciled:

## Truth Ledger

<!-- DEVRULES:PROJECT-TRUTH-LEDGER-START -->
### PT-001 — Short consequential title

- Kind: requirement
- Claim: A compact statement that future work can act on.
- Authority: current-user
- Verification: direct
- Scope: the project area affected by this claim
- State: active
- Freshness: durable
- Source: date and compact source pointer
- Last confirmed: YYYY-MM-DD
- Consequence: What this changes for future decisions or implementation.
- Relations: none
<!-- DEVRULES:PROJECT-TRUTH-LEDGER-END -->

Allowed kinds are `requirement`, `preference`, `external-fact`,
`observed-fact`, `decision`, `constraint`, `non-goal`, and `inference`.
Allowed states are `active`, `clarified`, `superseded`, `satisfied`, `stale`,
and `conflict`. Freshness is `durable`, `verify-before-use`, or `snapshot`.

## Historical Candidate Inbox

This managed inbox is bootstrap evidence, not current project authority.
Reconcile only consequential, still-current claims into the Truth Ledger and
then keep conflicts, supersession, scope, and freshness explicit.

<!-- DEVRULES:PROJECT-TRUTH-CANDIDATES-START -->
- Status: not-run
- Last private index: none
- Matched sessions: 0
- Available evidence: 0
- Stored candidates: 0
- Privacy-filtered candidates: 0

_No project-matched historical candidates were available for this bootstrap._
<!-- DEVRULES:PROJECT-TRUTH-CANDIDATES-END -->

## Maintenance Notes

Keep claims compact and consequential. Put supporting decision history in
`decisions.md`, reusable experience in `lessons.md`, and generated repository
facts in `project-profile.md`. Put only unresolved core-source conflicts that
block the active outcome in `Highest-priority gaps`; link the resolved decision
and supersession in the ledger rather than copying PRDs, plans, or visual
specifications into this file.

`Open waits` makes a wait admitted on one device visible on every device.
Record only the identifier line that `devrules lifecycle overview` proposes
(`record-wait-in-active-snapshot`), separate entries with `; `, and remove an
entry once its resume condition is met.
