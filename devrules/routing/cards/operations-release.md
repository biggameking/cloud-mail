---
description: Generated leaf card for the operations-release routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# operations-release leaf card (generated)

Generated from `routing/domains/operations-release.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Narrow destructive, financial, and device safety gates plus Production mutation, release readiness, backups, and resource maintenance.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- idle-resource-maintenance: Simulator boot, memory pressure, macOS process-slot exhaustion/EAGAIN, idle… → workflows/idle-resource-maintenance.md
- production-change-governance [protected]: A released product change affects persistent data, schema/file format, API/event/import-export… → workflows/production-change.md
- release-readiness [protected]: The user asks for release, packaging, publishing, deployment, or changelog work → workflows/release.md
- safety-bottom-line [protected]: A proposed action may irreversibly destroy authoritative data or recovery authority, move real… → rules/safety-bottom-line.md
- device-maintenance-window [protected]: The user explicitly opens a device upkeep window: storage cleanup, application-state or… → workflows/device-maintenance-window.md
