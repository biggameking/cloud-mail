---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Evidence, cost, and context

## Evidence envelope

Bind every claim to the exact package, source/build identity, environment,
artifact digest, capture method, and limitation. For temporal or visual
evidence also record seed, scene/save fixture, camera, state predicate, whether
the target state was reached, tool/engine versions, and relevant metrics.

The evidence envelope also records `OutcomeClass`, `PlayableDeltaID` when the
package is `player_visible`, and the candidate `observed_maturity`. The plan's
current/target maturity is not copied into a run result as if run had promoted
it. For `enabling`, `risk_reduction`, and `maintenance`, require
`no_player_delta=true` plus an integration checkpoint or named risk; these
results cannot satisfy a player-visible maturity claim.

Profile requirements are structured and individually addressable. A
requirement includes a stable ID, claim, evidence type, state predicate,
requiredness, and identity/reproduction rule. Reconciliation must prove each
required ID with matching package/build/artifact identity. A generic `passed`
check, a file-presence claim, or a screenshot without its state proof does not
close a required requirement.

For a player-visible claim, the minimum proof bundle normally includes a
reproducible launch command, direct input path, start state, representative
play peak, terminal state, capture, and matching build/artifact identity.
Additional evidence is required for the declared target (for example,
external playtest, performance, save/migration, or accessibility). Run reports
candidate sufficiency; the plan/gate owns acceptance.

File presence or a screenshot is not sufficient when the claim concerns a
dynamic state, gameplay path, performance, persistence, or integration. A
candidate may combine:

- structural/schema and deterministic logic checks;
- representative Agent-operated play/build paths;
- fixed-state screenshots or recordings;
- performance/device evidence for declared targets;
- save/migration/provenance/accessibility/localization evidence when affected;
- genuinely experiential player evidence for subjective claims.

Run reconciliation verifies identity, integrity, state predicates, and
declared checks. The plan/gate independently judges whether those facts satisfy
the package and project outcome.

## Cost and stopping

Record actual observed units and currency separately from budgets. A budget
warning opens a decision or change request; it does not authorize spend,
rollback, abandonment, reduced evidence, or scope change. Retry only after a
new hypothesis or changed evidence. Stop unchanged attempts, preserve the
failure, and expose the smallest missing decision.

Every package has an evidence budget with expected and observed bytes/time,
retention class (`hot` or `cold`), deduplication key, raw-evidence policy, and
reproduction recipe. Keep the smallest bundle that proves the contract;
deduplicate identical artifacts by identity and do not retain caches,
temporary logs, `.pyc`, or other incidental output as evidence. A bundle that
grows without reducing the named risk or producing its named player delta
opens a compression/replan signal. Budget numbers are review signals unless
the project contract makes one a hard limit.

## Context handoff

A handoff contains only what the next Agent needs:

- exact plan/handoff/package/runtime identities and hashes;
- current operational state, active leases, incidents, and snapshots;
- candidate receipts/evidence and unresolved limitations;
- failed attempts and rejected hypotheses;
- outcome class, playable delta, observed maturity, evidence budget, and any
  successor/replan signal;
- protected facts and forbidden changes;
- next safe action and the references required for it.

Do not use chat transcripts as runtime state. Store structured facts and paths;
keep private prompts, secrets, and raw provider output out of shared artifacts.
