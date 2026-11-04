---
description: Consider a reviewed external component or motion source for browser, Electron-web, or Tauri-web UI only after the project inventory proves a real gap.
ownership: shared
governs: product
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: owner-mandate:automatic-project-ui-convergence-2026-08-21
review_after: 2027-02-21
escape_condition: the surface is not browser, Electron-web, or Tauri-web UI, or the project inventory already covers the needed component or motion
escape_scope: rule-applicability
decision_owner: project
side_effects: local
---

# UI Contract Detail: Project-First External Component And Motion Sourcing

On-demand section of `../ui-execution-contract.md`, read when browser, Electron-web, or Tauri-web UI work needs a component or motion pattern the project inventory does not already provide.
The contract is unchanged by the split.

## Project-First External Component And Motion Sourcing

For browser, Electron-web, or Tauri-web UI work, consider a reviewed external
component or motion source automatically only after the project inventory proves
a real gap. The user does not need to name Beautiful UI, BeUI, Rare UI,
Transitions.dev, or shadcn/ui. Existing project components remain first choice;
exact-reference reproduction stays with its fidelity owner; native-platform and
incompatible-stack work stays project-native.

Use the read-only source planner with a task-specific brief:

```bash
node devrules/scripts/ui-component-sourcing.mjs plan \
  --repo . --brief <project-ui-sourcing-brief.json> --json
```

Catalog registration is candidate metadata, not permission. `source-review-required`
means acquire and bind a current, rights-reviewed snapshot through the existing
external-capability adoption owner. Before proposing any project write, inspect
the exact requested item and all transitive registry inputs with `inspect`; reject
unmapped targets, global styles, new dependencies, executable/network behavior,
rights ambiguity, protected-file writes, and source drift. Never install a whole
gallery, start Transitions.dev Refine, authenticate to Pro content, add a package,
or run an upstream command merely because the source was considered.

After explicit project adoption, copy or adapt only the bounded reviewed item
through the project's real component and style owners. Replace demo content and
styling with the current design authority, preserve existing behavior and stack,
and verify the integrated page with authentic states, focus/accessibility,
responsive behavior, reduced motion, performance, and fresh rendered pixels.
Planner or inspector success never establishes product acceptance.
