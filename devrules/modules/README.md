---
description: Authored static catalog for Agent-neutral DevRules capability modules and bounded host projections.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# DevRules Capability Modules

This directory is the authored catalog for the DevRules Capability Module
Engine (DCME). Each child directory contains one strict `module.json` that maps
reviewed repository resources to Agent-neutral capabilities and host-specific
projections.

The executable schema authority is
`scripts/devrules-lib/modules/contract.mjs`. Unknown fields and values fail
closed. A manifest is static data: it cannot contain commands, functions,
callbacks, credential values, remote code, or arbitrary install behavior.

## What a module owns

A module owns implementation topology only:

- stable module identity and revision;
- bounded human-language discovery terms, separate from machine compatibility aliases;
- canonical capability references and dependency edges;
- repository-relative resources;
- bounded host projection declarations;
- maximum policy requirements;
- conformance fixtures, origin, compatibility, and lifecycle links;
- optional Skill, MCP, workflow, or connector interface metadata.

Static rule resources may be bundled with a workflow module when the rule is
part of the same reusable capability. The routing catalog remains the
activation authority; a module does not make a rule always-on by itself.

Capability semantics, project adoption, routing activation, Skill trust,
lifecycle state, credentials, and host mutation remain with their existing
authorities. See `workflows/capability-module-engine.md` before changing a
manifest or projector.

## Archetypes

- `foundation`: dependency-only runtime support.
- `capability`: canonical observable capability implementation.
- `skill`: governed Skill resources.
- `mcp`: explicitly registered MCP resources; never automatic startup.
- `workflow`: routing-owned workflow resources.
- `connector`: provider wrapper with explicit egress and credential refs.

Modules may combine archetypes where one implementation genuinely owns both
roles. Do not model a package name as a capability or combine unrelated plugin
features merely because they shipped together.

## Commands

Related design and delivery capabilities have separate implementation owners:

| Manifest | Boundary |
| --- | --- |
| [design-critique-pairwise](design-critique-pairwise/module.json) | Evidence-bound design review and comparison. |
| [design-project-compilation](design-project-compilation/module.json) | Project-native adapter plans; no automatic product writes. |
| [design-preference-learning](design-preference-learning/module.json) | Attributed preferences with explicit scope and persistence gates. |
| [delivery-validation-lanes](delivery-validation-lanes/module.json) | Source acceptance and later outcome-observation lanes. |
| [devrules-intelligence-kernel](devrules-intelligence-kernel/module.json) | DevRules change decisions, activation, and bounded outcome learning. |
| [super-watcher](super-watcher/module.json) | Device-private mission supervision and recoverable dispatch intent without authority expansion. |
| [workflow-liveness-runtime](workflow-liveness-runtime/module.json) | Host-neutral progress receipts and no-progress protection, with bounded Claude Code, Cursor, and Pi projections. |

Use the catalog below for the complete current set and dependency graph; this
index does not add activation or execution authority.

```bash
devrules module catalog --json
devrules module resolve --host <host> --module <id> --json
devrules module resolve --host <host> --capability <id@version> --json
devrules module projection --host <host> --channel <channel> --json
devrules module audit --json
devrules module compile --json
```

`catalog`, `resolve`, `projection`, and `audit` are read-only. `compile --apply`
updates only the repository-owned compatibility artifacts declared by the
engine; it never installs a module or writes an Agent home.

## Adding or changing a module

1. Reconcile the existing capability/module owner and external-adoption record.
2. Add or update the canonical Kernel/adapter and its focused conformance test.
3. Add one strict manifest with the smallest resource and dependency closure.
4. Add only the host projections whose evidence and policy are truthful.
5. Dry-run `devrules module compile`, inspect the exact generated delta, then
   apply it when the repository change is authorized.
6. Run `devrules module audit` and the engine, archetype, affected-authority,
   and host-projection tests.

A normal new module must not require editing a central Pi or global-resource
list. A new host should add host facts/projector conformance rather than change
Agent-neutral Kernels.

## Generated compatibility artifacts

- `hooks/pi-global-extension-index.ts`: deterministic Pi registration
  compositor derived from module dependency order.
- `templates/global-skills/manifest.json`: compatibility view of module-owned
  managed Skill declarations.

Do not edit those files directly. Existing installers consume projection plans
and continue to own dry-run, markers, readback, idempotency, and recovery.

`computer-use/module.json` declares the shared browser, macOS desktop and bounded Jev goal kernel. Pi receives its native extension and other hosts receive the template Skill; the latter follows the existing registration-only tier, leaving the bundle core-content manifest authoritative for its selected Skills.
