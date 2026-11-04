---
description: Keep semantic README anchors and project documentation synchronized with code changes.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Documentation Update Workflow

Use this workflow when code structure, module responsibilities, dependencies, exports, routes, commands, schemas, or public interfaces change.

## Triggers

- New, moved, renamed, or deleted files/directories.
- Public API, command, route, schema, type, or export changes.
- Module responsibility changes.
- Dependency direction changes.
- A future Agent would need new context to understand the affected area.

## Steps

1. Read `devrules/rules/context-fractal.md`.
2. Identify the canonical owner of each changed fact before editing prose. A
   command registry, schema, manifest, generated reference, or provider
   readback outranks a copied example or narrative summary.
3. Identify the nearest source root or semantic module README and every
   user-visible surface that repeats the changed contract: `--help`, examples,
   error text, migration notes, release notes, and generated catalogs.
4. Update the canonical owner first. Regenerate derived surfaces through their
   owner when one exists; do not hand-maintain a second truth source.
5. Update the README only where the change affects responsibility, key files,
   architecture notes, workflows, or update log. Update higher-level anchors
   only if their overview changed.
6. Sweep for the previous command, path, option, default, example, or promise.
   Classify every remaining occurrence as current, historical, generated, or
   stale; remove or correct stale copies.
7. Describe the final observable state, not the editing sequence. Examples must
   be runnable and must not claim success, compatibility, availability, or
   publication beyond current evidence.
8. Update `devrules/memory/project-profile.md` if source roots, commands, stack,
   or architecture anchors changed.
9. Avoid mechanical README churn for trivial leaf implementation changes.

## User-Visible Command And Diagnostic Contract

When a command or script changes, documentation should make the operator-facing
contract independently usable:

- exact invocation, target, mode, defaults, mutation boundary, and effective
  value/source precedence;
- success output, machine-readable shape, partial-success behavior, and stable
  exit status;
- the most important failure modes, what remained unchanged, and the next safe
  action; and
- platform-specific forms only when shell or host behavior actually differs.

For `--json`, examples must be valid standalone JSON without progress prose on
stdout. Human diagnostics belong on stderr or in non-JSON mode. Keep examples
small, secret-free, and based on real supported fields.

## README Anchor Template

```markdown
# Directory Name

> Maintenance: update this file when responsibilities, files, dependencies, exports, or workflows in this directory change.

## Responsibility

Short description of what this directory owns.

## Key Files

| Path | Purpose | Main dependencies | Public surface |
| --- | --- | --- | --- |
| example.ts | Example responsibility | package/module | exportedName |

## Architecture Notes

Important data flow, boundaries, or constraints.

## Workflows

Relevant workflows or checks for changes in this area.

## Update Log

- YYYY-MM-DD: Created.
```

## Verification

- Confirm README statements match the actual file tree.
- Confirm command names, paths, defaults, outputs, error guidance, exit status,
  and exports are accurate.
- Search for stale copies of every changed public fact and inspect the
  negative/partial-failure example when that behavior changed.
- When docs are generated from a registry or schema, run its freshness check
  and fail rather than accepting hand-edited drift.
- Run the closest relevant check for the code change.
- If the repository has the CLI installed, run:

  ```bash
  devrules audit --repo .
  ```

## When Not To Update

Do not update README anchors for tiny implementation-only edits that do not change responsibilities, interfaces, dependencies, or workflows.

Last updated: 2026-06-11
