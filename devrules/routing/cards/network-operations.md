---
description: Generated leaf card for the network-operations routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# network-operations leaf card (generated)

Generated from `routing/domains/network-operations.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Proxy, VPN, DNS, TUN, Mihomo/Clash, mobile tunnel, egress, AI provider eligibility, and network-performance troubleshooting.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- network-troubleshooting: A task diagnoses, configures, repairs, or records a proxy, VPN, DNS, TUN, Mihomo/Clash, mobile… → workflows/network-troubleshooting.md
- olares-service-access: A task explicitly targets Olares service access, app entrances, host-service bridging or protocol… → workflows/olares-service-access.md
