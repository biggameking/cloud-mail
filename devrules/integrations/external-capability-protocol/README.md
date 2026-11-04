---
description: Canonical cross-repository record protocol for governed external capabilities.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
---

# Federated External Capability Protocol

This directory defines the portable record layer used when devrules, a
growth/content product, a trading domain, or another governed domain needs an
external repository, tool, Skill, MCP server, API, package, or connector to
provide one narrow capability.

It extends the existing owners; it does not replace them:

- `external-capability-providers/` describes reviewed candidate Providers.
- `external-capability-sidecars/` records universal intent and private
  device-realization separation.
- the existing project adoption registry decides whether one exact project has
  accepted one exact source and capability;
- Host capability and routing owners decide whether an internal workflow may
  request a capability;
- domain repositories decide their own privacy, cost, publication, compliance,
  and financial boundaries;
- an Adapter owns the fixed operation used to invoke one Provider offer;
- product, content, and trading owners decide whether returned output may be adopted.

The complete intake and local handoff is
[`ONBOARDING.md`](ONBOARDING.md).

## Core identity

```text
Provider         = who supplies capability
Capability       = provider-neutral, testable ability
ProjectAdoption  = exact project decision to consider an exact source
DomainBinding    = where and under what ceiling that offer may be considered
Adapter          = fixed narrow operation; never arbitrary shell or arbitrary URL
Realization      = current private device installation and health evidence
MatchPlan        = read-only explanation; never execution authority
InvocationPlan   = exact content-addressed proposal for one call
Receipt          = observed call outcome and boundary evidence
```

A repository URL alone is not a callable capability. A Provider offer is eligible
only when source, offer, project adoption, domain binding, Adapter, device
realization, permissions, budgets, evidence, and expiry all match exactly.

## Required records

`v1/protocol.schema.json` describes these closed portable records:

1. `devrules-capability-request`
2. `devrules-external-capability-domain-binding-catalog`
3. `devrules-external-capability-adapter-catalog`
4. `devrules-external-capability-realization-catalog`
5. `devrules-external-capability-match-plan`
6. `devrules-external-capability-invocation-plan`
7. `devrules-external-capability-invocation-receipt`

The existing `devrules-external-capability-adoptions` registry remains the
project-owned adoption authority. It is an input to resolution and is not copied
into this protocol.

The executable validator is
`scripts/devrules-lib/federated-external-capability-contract.mjs`. The schemas are
portable projections for domain repositories; executable source remains the
current behavior owner.

## Match outcomes

| Status | Meaning |
| --- | --- |
| `READY` | Project adoption, Provider, binding, Adapter, and device evidence are current. This still grants no execution. |
| `READY_DEGRADED` | A reviewed pilot or degraded runtime is usable only because the request explicitly permits degraded service. |
| `NEEDS_REALIZATION` | The source, project adoption, binding, and Adapter exist, but this device lacks current enabled healthy realization evidence. |
| `NEEDS_REVIEW` | Project adoption, source health, domain binding, or Adapter conformance is missing or candidate-only. |
| `BLOCKED` | A hard mismatch, drift, expiry, excluded scenario, permission, budget, project decision, or safety boundary failed. |

Hard gates run before deterministic ordering. A score may never override a hard
failure.

## Project adoption is mandatory

The resolver consumes the existing project adoption registry and binds its
digest, project reference, adoption ID, and adoption-record digest into the
MatchPlan and InvocationPlan.

Therefore:

```text
Provider registered != project adopted
domain binding approved != project adopted
device installed != project adopted
project adopted != invocation authorized
```

A missing or merely proposed adoption returns `NEEDS_REVIEW`. A rejected,
retired, or superseded adoption returns `BLOCKED`. Source drift invalidates the
old adoption.

## Permanent non-authority

Every MatchPlan and InvocationPlan carries an all-false authority object.
Protocol records never authorize:

- installation or update;
- execution or routing;
- credentials, secrets, network, or data egress;
- arbitrary filesystem or global mutation;
- publication or Production mutation;
- signing, capital exposure, or any financial action.

The host must separately obtain the authority owned by its domain and runtime.
A successful receipt remains candidate evidence until the applicable product,
content, or trading owner accepts it.

## Read-only commands

```bash
node scripts/devrules.mjs capability external resolve \
  --request <capability-request.json> \
  --providers <provider-catalog.json> \
  --project-adoptions <project-adoptions.json> \
  --bindings <domain-bindings.json> \
  --adapters <adapter-catalog.json> \
  --realizations <device-realizations.json> \
  --json
```

After a `READY` or explicitly permitted `READY_DEGRADED` result:

```bash
node scripts/devrules.mjs capability external plan \
  --request <capability-request.json> \
  --providers <provider-catalog.json> \
  --project-adoptions <project-adoptions.json> \
  --bindings <domain-bindings.json> \
  --adapters <adapter-catalog.json> \
  --realizations <device-realizations.json> \
  --input-ref <input:opaque-id> \
  --output-workspace-ref <workspace:opaque-id> \
  --json
```

Neither command executes the Adapter.

## Compatibility rule

Domain repositories pin protocol version, Provider source digest, and offer
digest. The project adoption owner separately pins the source and capability.
A changed Provider source, offer, adoption, Adapter, policy, health receipt, or
expiry invalidates the old match. There is no silent forward compatibility.

## No universal runner

The protocol intentionally contains no command string, executable path, caller
URL, HTTP method/path, container arguments, or unrestricted output path. Those
details belong inside a reviewed Adapter implementation. Adding them to a
request, binding, plan, or receipt fails exact-shape validation.

## Inert until adoption

The federated external-capability path is likewise inert until explicit
adoption and realization. Its schemas, provider/sidecar catalogs, operational-
fit gate, resolver, bounded invocation request, and content-addressed receipts
carry zero implicit install, execution, credential, network, or output-adoption
authority. Candidate health or compatibility never upgrades that boundary.
