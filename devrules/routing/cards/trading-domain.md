---
description: Generated leaf card for the trading-domain routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# trading-domain leaf card (generated)

Generated from `routing/domains/trading-domain.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Trading domain boundary: markets, venues, instruments, sources, research, execution, risk, reconciliation and monitoring. devrules keeps engineering practice and hands the domain rules off to the user's trading authority.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- trading-domain: The work concerns trading itself — markets, venues, instruments, contract identity, sources… → rules/trading-domain-boundary.md
