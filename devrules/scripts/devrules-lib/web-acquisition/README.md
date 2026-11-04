---
description: Structural index for bounded web acquisition, source contracts, and the network destination boundary.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# Web Acquisition

`index.mjs` (`createWebAcquisition`) composes the `search`, `fetch`, `retrieve`
and `check` operations over a shared cache; `providers/` holds search adapters and
`contract.mjs` owns the shared receipt contract.

## Network boundary

`network-policy.mjs` normalizes bracketed IPv6 URL hosts before deciding whether
DNS is needed. Literal IPv4, IPv6, and IPv4-mapped IPv6 addresses are classified
directly; loopback, private, link-local, documentation, and other blocked ranges
fail before transport, and every redirect hop repeats resolution and
classification to resist rebinding.
