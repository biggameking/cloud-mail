---
description: Canonical contract for locating the mutable devrules source, immutable active runtime, and workspace roots on one device.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
---

# devrules Runtime Location

This document is the canonical contract for locating the mutable shared source,
the immutable active runtime, and product workspaces on one device. Product
repositories continue to use repository-relative paths such as
`devrules/always-readme.md`; only shared-template control-plane commands use this
device-local location profile.

## One Device-Local Setting

The durable locator is intentionally outside Git and outside the synced
template:

- macOS and Linux: `~/.config/devrules/runtime.json`
- Windows: `%LOCALAPPDATA%\devrules\runtime.json`

Example:

```json
{
  "schemaVersion": 1,
  "sourceRoot": "/path/to/the/mutable/devrules-source",
  "templateRoot": "/path/to/devrules/releases/v4.2.0",
  "workspaceRoots": [
    "/path/to/a/workspace-parent"
  ]
}
```

`sourceRoot` identifies the mutable default-branch Git clone used only for
shared-template maintenance and publication. `templateRoot` identifies the
active installed release whose scripts and managed bytes execute on this
device; normal releases live at detached exact-tag `releases/v<version>` paths
and are immutable. `workspaceRoots` identifies parent directories containing
product repositories. None of these paths needs to be a child of another, and a
workspace root does not need a `devrules` symlink or clone.

Keeping source and runtime distinct prevents an updater-selected release from
becoming an accidental editing worktree. Never edit, commit, or switch a branch
inside `releases/v<version>`; resolve the source clone explicitly instead.

Do not place device-specific absolute paths in the tracked template
`config.json`. Different devices may mount disks at different paths, and Git or
file synchronization must not make one device overwrite another device's
locator.

## Configure And Inspect

Before the stable launcher is installed, invoke the CLI from a known template
clone:

```bash
node scripts/devrules.mjs location configure \
  --source-root <mutable-devrules-source> \
  --template-root <active-devrules-runtime> \
  --workspace-root <workspace-parent>

node scripts/devrules.mjs location configure \
  --source-root <mutable-devrules-source> \
  --template-root <active-devrules-runtime> \
  --workspace-root <workspace-parent> \
  --apply

node scripts/devrules.mjs location show --json
node scripts/devrules.mjs location source --json
node scripts/devrules.mjs location audit --json
node scripts/devrules.mjs location install-launcher
node scripts/devrules.mjs location install-launcher --apply
```

Writes are dry-run by default. `--apply` is required to write the profile or
launcher. Repeating the same command is idempotent.

After installation, use the stable command from any directory:

```bash
devrules location show
devrules location source
devrules location configure \
  --source-root <new-mutable-devrules-source> \
  --template-root <new-active-devrules-runtime> \
  --workspace-root <workspace-parent> \
  --apply
devrules template status
devrules workspace scan
devrules workspace sync-template --registered
```

On macOS/Linux the default command is `~/.local/bin/devrules`. On Windows the
installer writes `devrules.mjs` plus a `devrules.cmd` shim under
`%LOCALAPPDATA%\devrules\bin`; ensure that directory is on `PATH` before using
the short command name.

The launcher reads the same profile and executes
`<templateRoot>/scripts/devrules.mjs`; ordinary commands therefore always run
from the selected immutable release. Its `location configure` bootstrap is
self-contained, so it can repair both source and runtime paths even after the
old runtime has moved or become unavailable. `location source` validates and
returns the mutable clone without changing which release executes.

## Resolution Precedence

The resolver uses this order:

1. Temporary environment override for the requested field.
2. Device-local `runtime.json`.
3. Script-relative compatibility fallback when no explicit locator exists. A
   legacy mutable `templateRoot` also serves as `sourceRoot`; an immutable
   release never does.

Supported temporary overrides are:

- `DEVRULES_RUNTIME_CONFIG`: use another locator file, primarily for tests or a
  deliberate temporary profile.
- `DEVRULES_TEMPLATE_ROOT`: override only the active execution runtime.
- `DEVRULES_SOURCE_ROOT`: override only the mutable maintenance source clone.
- `DEVRULES_WORKSPACE_ROOTS`: override workspace roots using the platform path
  delimiter (`:` on macOS/Linux, `;` on Windows).

The stable launcher also accepts `--config-path <file>` or
`--config-path=<file>` on every command. It uses that profile to locate the
canonical CLI and forwards the normalized profile path to the child process, so
`location show`, `location audit`, and ordinary control-plane commands all use
the same explicit selection.

Environment variables are escape hatches, not a second durable configuration
system. Normal device setup should have exactly one `runtime.json`.

An explicitly selected locator or runtime override is fail-closed. If the file
is malformed or the runtime is missing or invalid, commands stop instead of
silently executing another clone. Source availability is observed separately so
consumer devices can keep executing a release without a local source clone;
maintenance and `template release-audit` fail clearly until a valid mutable
source is configured. Workspace roots may be temporarily offline; location
audit reports that state, and workspace commands must skip or fail visibly
without creating the missing mount path, while runtime-only commands remain
available.

## Template And Project Boundary

There are three different path contracts:

| Path | Owner | Contract |
| --- | --- | --- |
| Mutable source root | Device-local `sourceRoot` | Default-branch Git clone used for edits, commits, tags, and release audit. It must not resolve under `releases/v<version>`. |
| Immutable runtime root | Device-local `templateRoot` | Detached exact-tag release used for command execution and propagation bytes; automation switches it atomically. |
| Product `devrules/` instance | Product repository | Repository-relative, versioned with the product, and owns project memory/config/hooks. |

Do not replace product instances with symlinks to the shared template. Template
propagation stays baseline-protected and copies only managed template files;
project identity and local learning remain in each repository.

The runtime profile separates `sourceRoot`, `templateRoot`, and
`workspaceRoots`. This supports a source clone, versioned runtime store, and
external-volume products without sharing Git metadata or requiring symlinks.

## Git And File-Sync Safety

Git remains the authority for source history and cross-device handoff. A
file-sync product may synchronize ordinary source working files for rapid
availability, but it must not synchronize an active `.git` directory. Keep each
device's Git metadata local, verify `template release-audit`, and use exact
pushed SHAs and annotated tags for handoff. Other opted-in devices poll that
remote for newer releases and install their own immutable runtimes.

When changing `sourceRoot`:

1. Fetch and inspect the candidate clone.
2. Confirm its expected remote, clean state, branch/upstream, and exact commit.
3. Confirm it is not an installed `releases/v<version>` path.
4. Change the one device-local profile and run `devrules location source` plus
   `devrules location audit`.

Normal `templateRoot` switches are owned by verified release activation: the
updater installs a detached exact-tag release, atomically updates the locator,
and refreshes device surfaces. A deliberate manual runtime repair must verify
the exact tag/commit first, change only the runtime field while preserving
`sourceRoot`, then run `devrules location audit`, `devrules template status`,
and registered workspace dry-runs before apply.

If an external workspace is offline, template-only commands may continue, but
workspace commands must report the missing root and must not create a
replacement directory at that mount path.
