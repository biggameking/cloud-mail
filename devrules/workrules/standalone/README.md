---
description: Index for an explicitly adopted standalone WorkRules workspace.
ownership: shared
sync_module: work-system-assets
governs: agent
activation: explicit
enforcement: advisory
decision_owner: project
side_effects: none
---

# WorkRules workspace

This directory was installed only after its exact parent directory was selected.
Read `workrules/always-readme.md` for the office-work entry and load only the
procedure and template needed for the current request.

`workrules/.managed-state.json` records the installed shared files. Local
project instructions and content remain outside that managed inventory. The
presence of this directory does not make the workspace a DevRules project and
does not authorize sending, publishing, or changing external services.
