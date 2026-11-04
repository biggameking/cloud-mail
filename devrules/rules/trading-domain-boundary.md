---
description: Trading is a domain boundary, not a devrules content domain; the domain rules are owned by the user's trading authority.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: none
maturity: validated
evidence_basis: docs/work-system-audit-remediation-2026-09.md
review_after: 2026-12-19
escape_condition: The work is ordinary engineering that happens to touch a trading codebase; then only the general standard applies.
escape_scope: rule-applicability
---


> **Enforcement declaration.** `advisory` here is deliberate and means the rule is
> followed by reading it, not blocked by a compiled gate. devrules' enforcement-truth
> audit treats `hard` and `gate` as claims that a compiled entry exists in
> `hooks/gate-registry.json`, and claiming one without it is exactly the gap that audit
> exists to find. Compile a gate first, then raise this declaration.
# Trading domain boundary

devrules is the general product-development standard. Trading is a **domain**, and its
rules are owned by the user's trading authority, not restated here. This document declares
the boundary so work lands in the right place instead of being absorbed into the general
layer.

## What this domain covers

Work whose weight is on **trading itself** rather than on building software:

- markets, venues, instruments, contract identity;
- sources, registries, evidence and authenticity of market claims;
- research, backtesting, paper and shadow simulation;
- execution, approvals, capital envelopes, risk and kill controls;
- reconciliation, accounting, audit and incident review;
- monitoring of prices, conditions and corporate actions.

## Ownership

| Layer | Owner |
|---|---|
| Trading **domain rules** — method, sources, instrument identity, authority boundaries, execution policy | the user's **traderules** authority |
| **Engineering practice** applied to trading work — architecture, git, testing, diagnosis, delivery, release | **devrules**, unchanged |

**The general standard does not weaken because the domain is specialised.** A trading
service still needs the cross-cutting invariants, still commits at functional granularity,
still investigates to a bounded conclusion, and still spends the lowest resource setting
that meets a stated need.

**devrules does not restate trading rules.** Duplicating them here would create a second
authority that drifts, and the user would have to maintain the copy on every device.

## Where the authority is expected

The trading authority is a separate checkout owned by the user, typically alongside this
project. Consult its own entry points rather than this file:

- its hard invariants and current truth;
- its principles for source authenticity, instrument identity and sediment placement;
- its workflows for concrete trading jobs.

## Degradation: authority not present

If the trading authority cannot be reached:

1. Say so plainly, with the path that was expected.
2. Continue with the **general engineering standard**, which still applies in full.
3. Do **not** invent trading rules, and do not treat a plausible-sounding practice as
   approved. A missing authority means the domain is ungoverned, not that anything goes.
4. Treat any trading action with financial consequence as a protected action requiring
   explicit user authority; absence of the authority file is never permission.

## Two index dimensions, not two more locations

A trading lesson is indexed by **product form** — web console, WeChat mini-program, mobile
app, desktop app, CLI, service — and by **theme** — market data, monitoring, research,
execution, risk, accounting, source authenticity, instrument identity, corporate action.
These decide how a lesson is *found*, not where it is *stored*.

Form and theme also distinguish which domain owns a lesson: a rule about a trading
**product's** behaviour belongs to the trading domain even when it is expressed as product
design, while a rule about **web products in general** belongs to the general product
standard regardless of the product being a trading console.
