---
description: Dynamically search, install, configure, audit, and maintain pi plugins per project on the pi surface, keeping all agent-decided changes project-local.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# pi Plugin Management Workflow

Use this workflow when a task on the pi surface needs a capability that a pi
plugin could provide (custom tools, skills, prompt templates, or themes), or
when the user asks to install, search, update, or remove pi plugins for the
current project.

## Principle

This is the Pi installation adapter for
`workflows/external-capability-adoption.md`. Host settings/package mechanics
stay here; capability identity, adoption authority, privacy-safe observation,
and evolution disposition stay in the shared workflow.

Pi plugins package extensions (custom tools, commands, events, UI), skills,
prompt templates, and themes. They are distributed as pi packages (`npm:`,
`git:`, or local paths) and are discoverable on the official gallery at
https://pi.dev/packages.

**Everything the Agent decides is project-local.** When the Agent judges that
a plugin is needed, installation and configuration apply to the current
project only:

- `pi install -l <source>` writes project settings (`.pi/settings.json`).
- Project extensions live under `.pi/extensions/`, skills under `.pi/skills/`,
  prompt templates under `.pi/prompts/`, and themes under `.pi/themes/`.
- Packages installed project-locally are stored under `.pi/npm/` and are
  re-installed automatically whenever the project is trusted.

Global (`~/.pi/agent/`) installs require an explicit user request. Never
decide globally on the Agent's own judgment.

## Steps

1. **Identify the capability gap.** Name the concrete tool, skill, prompt, or
   theme the current task needs but the active runtime lacks. A plugin is
   justified only when it closes a real capability gap; do not install for
   novelty or by habit.

2. **Search for candidates.** Query the official gallery at
   https://pi.dev/packages, or use the machine-readable catalog search:

   ```bash
   devrules pi-plugin search --query "<keywords>" --json
   ```

   The gallery is built from npm packages tagged `pi-package`; prefer the
   official gallery for the human-readable catalog, and use the CLI search for
   scriptable filtering by name, description, keywords, downloads, and recency.

3. **Evaluate candidates.** Packages run with full system access. Review the
   source before installing third-party packages:

   - provenance and publisher trust;
   - maintenance signals (recency, downloads, dependents);
   - license and documentation;
   - the concrete resources it registers (tools, skills, prompts, themes);
   - whether enabling only a subset of resources (package filtering) is enough.

4. **Plan before mutating.** The CLI plans the exact project-settings change
   without applying it. `--source` is the canonical source argument for every
   operation; `--add` and `--remove` are compatibility aliases only and must
   not appear in new automation:

   ```bash
   devrules pi-plugin plan --repo <repo> --operation install --source <source> --capability <capability-id> --reason "<dependency-rationale>" --json
   ```

   The plan must expose the source identity and pin, provenance, integrity,
   license, registered resources, full-system execution boundary, exact
   settings delta, exact generic adoption-record delta/digest, and host command.
   The versioned `--capability` and `--reason` fields are required for a first
   install; a managed reinstall may reuse the reviewed mapping. An unresolved
   field stays `unknown`; it is never guessed.

5. **Install project-locally.** Apply only after the plan is reviewed:

   ```bash
   devrules pi-plugin install --repo <repo> --source <source> --capability <capability-id> --reason "<dependency-rationale>" --apply
   ```

   This runs `pi install -l <source>` in the project, then applies the exact
   generic registry delta. Success requires settings, package/resource state,
   and adoption digest readback:

   ```bash
   devrules pi-plugin list --repo <repo> --json
   ```

6. **Configure resources.** Enable or disable individual resources through the
   pi resource-configuration surface for the project:

   ```bash
   pi config -l
   ```

   or filter resources declaratively in `.pi/settings.json` package entries.
   Keep the enabled surface minimal: load only the tools, skills, prompts, and
   themes the project actually uses.

7. **Verify.** Reload or restart the pi session and smoke-test the new
   capability in the task context. Confirm the tool/skill/prompt/theme is
   callable before relying on it.

8. **Maintain.** Keep the project plugin set healthy over time:

   - review `devrules pi-plugin list --repo <repo>` periodically;
   - do not run an Agent-decided `pi update --extensions`: Pi 0.84.x resolves
     both user and project package settings, so it is not a project-only
     operation. Ask devrules for the fail-closed boundary plan instead:

     ```bash
     devrules pi-plugin update --repo <repo> --json
     ```
   - upgrade by reviewing the desired exact npm version or immutable git
     commit, then plan the pinned replacement:

     ```bash
     devrules pi-plugin plan --repo <repo> --operation install --source <new-pinned-source> --capability <capability-id> --reason "<dependency-rationale>" --json
     ```

     Apply that install plan only after review; Pi replaces the matching
     project package identity and the CLI verifies both settings and adoption
     readback while preserving reviewed evidence;
   - remove plugins that no longer serve the project:

     ```bash
     devrules pi-plugin remove --repo <repo> --source <source> --apply
     ```

   - audit settings, packages, resources, scope overlap, pins, and records:

     ```bash
     devrules pi-plugin audit --repo <repo> --json
     ```

9. **Record and observe.** The generic authority is
   `devrules/memory/external-capability-adoptions.json`; install/remove apply
   updates it and verifies the same planned digest. A legacy
   `pi-plugin-manifest.json` is migration input only:

   ```bash
   devrules capability adoption migrate --repo <repo> --apply --json
   devrules capability adoption inventory --repo <repo> --json
   devrules capability adoption audit --repo <repo> --json
   devrules capability adoption compare --repo <repo> --json
   ```

   `compare` is always read-only. For each of the five source-reviewed Pi
   packages it emits a digest-bound capability-by-capability E3 receipt,
   legacy and namespaced DevRules surface ownership, disabled compatibility
   aliases, declared exclusions, exact rollback source, global-scope overlap,
   and cutover blockers. A package remains installed whenever any mapped
   capability is below E3, the managed adapter is stale, its reviewed adoption
   record is missing, or surface ownership is ambiguous.

   A project cutover is also dry-run by default and accepts exactly one
   package. Review the comparison receipt first, then bind apply to its exact
   current digest:

   ```bash
   devrules capability adoption cutover --repo <repo> --package <studied-package> --json
   devrules capability adoption cutover --repo <repo> --package <studied-package> --expected-comparison-digest <sha256> --apply --json
   ```

   Apply stores only the removed package entry and digests in owner-private
   state, removes one project package, verifies exact settings/package/global
   readback, starts a fresh Pi reload probe, runs that capability's isolated
   real-Pi E3 smoke, and only then marks the adoption `superseded`. Any failure
   before the final registry commit reinstalls the exact pinned source and
   restores the original package entry/order. A stale digest, global overlap,
   unsafe backup entry, missing E3 evidence, or stale managed adapter mutates
   nothing.

   Structural comparison is read-only by default. Content-free behavioral
   observations aggregate only in owner-private device state. Only a case or
   aggregate containing explicit `acceptedAt` and `acceptedBy` review fields
   may enter the project registry through `capability adoption observe`.

   Periodically inspect a reviewed adoption's candidate-only module bridge:

   ```bash
   devrules capability adoption review --repo <repo> --id <adoption-id> --json
   ```

   A long-lived cross-project behavior may be reconciled through
   `workflows/capability-module-engine.md`; neither observation frequency nor a
   module match authorizes promotion, package removal, or replacement-runtime
   attribution. Pi remains only the host installation adapter.

## Security And Privacy

- Pi packages execute with full system access. Treat every source as untrusted
  until reviewed; pin versions/refs and re-review on update.
- Only project-scoped installs result from Agent judgment. Global changes
  require explicit user authority and a stated reason.
- Never put credentials, tokens, or private URLs in `.pi/settings.json`
  package entries or in the adoption registry.
- Behavior aggregation is device-local and content-free. Never retain prompt,
  arguments, tool output, transcript, URL query, credential/cookie value, or
  private absolute path. Unknown package/resource attribution remains
  `unknown`.

## Verification

- The plan command is read-only and must pass before any install/remove.
- Apply commands require `--apply`; each run is idempotent.
- Remote install apply is blocked unless npm uses an exact version or git uses
  an explicit ref. A named git ref remains visibly weaker than an immutable
  commit.
- After install, `list` must show the package under project scope, the relevant
  resource must be discoverable, and the generic adoption record must match
  the planned digest.
- After removal, `list` must no longer show the package under project scope.
- `audit` reconciles settings, package paths and metadata, project resource
  directories, user/project overlap, pin state, and the adoption record. An
  `extraneous-resource` is only an unattributed observation and is never an
  instruction to delete it.
- A direct Pi install is reported as `unmanaged-observed`; audit never creates
  or accepts a record on its behalf. Removal retires a managed record rather
  than erasing its reviewed evidence.
- The five studied packages are cut over one at a time in the receipt's fixed
  order. A ready receipt does not itself authorize removal. Never remove a
  user/global package, never enable a compatibility alias before exact
  post-removal unclaimed ownership readback, and stop after the first failed
  reload/resource/smoke check so the one pinned source can be restored.

## When Not To Use

- Non-pi surfaces (Codex, Cursor, Claude Code) have their own extension lanes;
  route those through their own surface guidance.
- The user explicitly requests a user-level/global plugin change; that is an
  explicit user decision, not an Agent judgment.
- The task is about devrules' own templates/rules/workflows; those follow the
  devrules-system workflow, not pi plugin management.

Last updated: 2026-08-20
