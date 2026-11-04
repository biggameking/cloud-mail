---
description: Project-local pointer to the current verified release guide.
ownership: local
governs: agent
activation: explicit
enforcement: advisory
decision_owner: user
side_effects: none
---

# Super Watcher storage released guide entry

This is a thin project-local read adapter; the released guide owns the contract.

1. Run `devrules location show --json` through the installed stable launcher.
2. Read the effective `templateRoot` from that result.
3. Read `docs/super-watcher-storage.md` under that verified immutable runtime using the filesystem or `devrules content read --file <absolute-guide-path> --json`.
4. Follow that guide's current capability, prerequisites, evidence and authorization limits.

This pointer creates no mission, Goal, scheduler or execution adapter. It adds no project facts and grants no protected-action authority. Do not substitute file existence for proof that an unattended runtime is installed or accepted.
