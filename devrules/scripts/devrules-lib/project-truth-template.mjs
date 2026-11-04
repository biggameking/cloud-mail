export function renderInitialProjectTruth({
  date,
  imported,
  candidateInbox,
  emptyLedger,
}) {
  const legacySection = imported
    ? `\n\n## Legacy Product Intent Import\n\nThe following pre-existing ledger was preserved losslessly during migration. Reconcile its active claims into the managed Truth Ledger; while this section remains, it is historical migration evidence rather than a second current authority.\n\n${imported}`
    : '';
  return `# Project Truth

This is the compact, project-local source of truth for durable user requirements and preferences, owner-declared external facts, observed project reality, constraints, decisions, non-goals, and carefully labeled inferences. It is not a transcript.

## Authority Boundary

- The user's current instruction wins for user intent.
- Live repository, runtime, provider, and approved-source evidence wins for the current state in its own scope.
- This document preserves claims that are otherwise expensive or impossible to reconstruct. A stale or conflicting claim must be labeled; it must not silently override current evidence.
- Private conversation history is candidate evidence only. A bounded, redacted, project-matched candidate inbox may be initialized here, but no candidate is promoted into the Truth Ledger automatically.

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
- Last reconciled: ${date}

## Truth Ledger

${emptyLedger}

## Historical Candidate Inbox

This managed inbox is bootstrap evidence, not current project authority. Reconcile only consequential, still-current claims into the Truth Ledger and then keep conflicts, supersession, scope, and freshness explicit.

${candidateInbox}

## Maintenance Notes

Keep claims compact and consequential. Record provenance, scope, freshness, conflicts, and supersession explicitly. Supporting history remains in \`decisions.md\`, reusable experience in \`lessons.md\`, and generated repository facts in \`project-profile.md\`.${legacySection}
`;
}
