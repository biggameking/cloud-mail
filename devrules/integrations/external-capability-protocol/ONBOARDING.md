---
description: Bounded onboarding and local handoff for governed external capabilities.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: devrules
side_effects: none
---

# External Capability Onboarding and Local Agent Handoff

## Purpose

Use this document when a task says that an external repository, tool, package,
Skill, MCP server, API, or connector should become a product-domain, trading,
or devrules “外挂”.

The goal is not to clone a repository into the core system. The goal is to
extract one narrow, testable capability and make it available through existing
owners without transferring upstream authority.

## First decision: how much to adopt

Evaluate each useful part of the external source separately.

| Disposition | Use when |
| --- | --- |
| `reference-only` | The source is useful as research or implementation evidence only. |
| `method-absorption` | A stable method belongs in an existing rule, workflow, or Skill; upstream runtime is unnecessary. |
| `sidecar-candidate` | The external tool itself may be useful, but source, health, Adapter, or domain review is incomplete. |
| `adapter-pilot` | A fixed narrow operation exists and can be tested behind a reviewed Adapter. |
| `maintained-integration` | Repeated strategic use justifies maintaining the Adapter internally. |
| `fork-or-native` | Required changes are deep enough that an explicit fork or internal implementation is safer. |
| `reject` | License, source, security, privacy, maintenance, overlap, or authority risk is not worthwhile. |

Do not accept or reject an entire repository merely because one part is useful.

## Canonical ownership

```text
devrules
  shared Capability vocabulary, Provider source, project adoption,
  Adapter contract, realization contract, resolver, plans and receipts

growth/content product
  growth scenarios, privacy, cost, account, content adoption and publication

trading domain products
  source classes, domain policy boundaries (for example F0-F5/X),
  credentials, signing, orders, capital, result-unknown recovery and
  reconciliation

device-private state
  actual installation path, availability, health and local enablement
```

Do not duplicate a cross-domain Provider record in each domain repository.
Domain repositories store only their own binding and policy projection.

## Intake sequence

### 1. Define the capability before naming the tool

Use:

```text
<domain>.<object>.<action>@<major-version>
```

Examples:

```text
media.asset.image-to-3d@1
media.video.deterministic-edit@1
growth.content.seo-brief@1
market.data.public-candles@1
research.strategy.backtest@1
```

The capability must have explicit input kinds, output kinds, supported scenarios,
excluded scenarios, quality evidence, and fallback.

A repository name, package name, or product slogan is not a capability.

### 2. Review and pin the Provider source

Record one immutable source revision in
`integrations/external-capability-providers/catalog.json`.

Required evidence:

- canonical source and exact revision/version;
- source content digest;
- publisher and license;
- concrete capability offers;
- supported and excluded scenarios;
- supported platforms and required project constraints;
- semantic-health receipt with expiry;
- candidate-only, zero-authority declaration.

Unknown health, mutable source, missing digest, or expired evidence stays
`NEEDS_REVIEW`.

### 3. Record universal intent separately from device installation

For ordinary unqualified “外挂” intent, use the existing sidecar catalog:

```bash
node scripts/devrules.mjs capability sidecar plan \
  --repo . \
  --id <sidecar-id> \
  --display-name <name> \
  --source 'git:https://github.com/<owner>/<repo>.git#<40-char-commit>' \
  --capability <capability-id> \
  --apply --json
```

This records synchronized intent only. It must not clone, install, update, or run
the source.

### 4. Create the project adoption decision

Use the existing project adoption owner:

```bash
node scripts/devrules.mjs capability adoption plan \
  --repo <project-root> \
  --host <host> \
  --kind <package|agent-plugin|skill|mcp-server|connector> \
  --source <exact-source> \
  --capability <capability-id@version> \
  --reason '<bounded reason>' \
  --json
```

Review and apply through the existing adoption lifecycle. The federated resolver
will not return `READY` without an exact active project adoption.

A project adoption is not a domain binding, installation, or execution grant.

### 5. Add the domain-owned binding

The applicable domain repository records:

- exact Provider and capability;
- source and offer digests;
- allowed scenarios, hosts, and platforms;
- permission and resource ceilings;
- evidence and expiry;
- candidate-only output authority;
- fallback.

Growth/content products must preserve separate content adoption and publication owners.
Trading domain products must apply their own domain policy gate before the
common binding can become active.

### 6. Implement one fixed Adapter operation

An Adapter may use a local CLI, library, MCP, OpenAPI operation, container, or
native connector, but its public contract must expose only fixed operation
parameters.

Never accept:

- arbitrary shell command or arguments;
- caller-controlled executable;
- caller-controlled URL, API base, method, or path;
- unrestricted output path;
- secret discovery;
- upstream README, Prompt, Skill, or MCP metadata as executable instruction;
- installation or update as an invocation side effect.

The Adapter receives conformance evidence and an expiry. A candidate Adapter
returns `NEEDS_REVIEW`.

### 7. Realize the sidecar on one device

After separate source review and installation:

```bash
node scripts/devrules.mjs capability sidecar realize \
  --repo . \
  --id <sidecar-id> \
  --device-id <privacy-safe-device-id> \
  --data-root <private-root> \
  --installation-state installed \
  --checkout <canonical-non-symlink-checkout> \
  --availability available \
  --health healthy \
  --checked-at <UTC> \
  --enable \
  --apply --json
```

Raw paths remain device-private. Source or digest drift invalidates realization.

### 8. Resolve, then plan

Create a project-scoped `CapabilityRequest` and run:

```bash
node scripts/devrules.mjs capability external resolve \
  --request <request.json> \
  --providers <providers.json> \
  --project-adoptions <project-adoptions.json> \
  --bindings <domain-bindings.json> \
  --adapters <adapters.json> \
  --realizations <realizations.json> \
  --json
```

Only `READY` or explicitly permitted `READY_DEGRADED` may proceed to a read-only
InvocationPlan.

The InvocationPlan still has every authority bit set to false. The applicable
runtime owner separately authorizes and executes the fixed Adapter operation.

### 9. Validate the result and return it to the original system

The runtime owner records an InvocationReceipt with:

- exact plan digest;
- input lineage;
- output artifact digests and sizes;
- observed network, data-egress, credential, and project-mutation facts;
- issues and evidence;
- `result-unknown` when outcome cannot be established.

A successful receipt does not adopt its output. Product, content, research, or
trading owners make the final use decision.

## Example: image to 3D

For a request to turn an image into a 3D asset, the system asks for:

```text
Capability: media.asset.image-to-3d@1
Input: image/png
Output: model/glb + preview image
Scenario: approved product asset production
Constraints: offline-only, no secrets, workspace-only write, fixed size/time budget
Evidence: parseable GLB, mesh/material checks, deterministic preview, lineage
Fallback: manual asset production
```

The resolver may return:

- Provider A: `READY`;
- Provider B: `BLOCKED` because it uploads the image;
- Provider C: `NEEDS_REVIEW` because source or license is not pinned;
- internal fallback: available but lower quality.

This document does not select a concrete image-to-3D Provider. Provider research,
source review, license review, Adapter implementation, and device realization are
separate onboarding work.

## Mandatory stop conditions

Stop the affected candidate when any of the following is true:

- source revision or digest drifted;
- project adoption is missing, proposed, rejected, retired, or superseded;
- domain binding or Adapter evidence expired;
- permissions or budget exceed the request or domain ceiling;
- device realization is absent, disabled, unavailable, unhealthy, or stale;
- source instructions request hidden network, secret, account, publication, or
  financial authority;
- a domain policy classification reaches that domain's hard-stop level
  (for example F4, F5, or X);
- output cannot be independently verified;
- invocation result is unknown and the domain lacks authoritative recovery.

Do not weaken the validator or silently choose another Provider.

## Delivery and compatibility

Land the common protocol before a domain repository starts depending on a new
protocol version. Every dependent change must pin and test the exact common
version, source digest, offer digest, domain policy, Adapter contract, and local
realization evidence it consumed. A cloud implementation may remain Draft while
required local validation is pending; Draft status must not be described as
accepted or merge-ready.

The common layer is complete only when its schemas, executable validators,
project-adoption hard gate, read-only resolver, InvocationPlan/Receipt contracts,
tests, and this handoff agree. A domain layer is complete only when its own
default-deny binding and acceptance evidence are current. No layer automatically
installs, activates, or executes a Provider.

Onboarding a concrete Provider remains a separate, narrow change owned by that
Provider and Adapter. It must use this sequence rather than weakening or
special-casing the common protocol.
