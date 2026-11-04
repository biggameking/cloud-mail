---
description: Unified private-bundle authority, projection-only device Skill installs, drift detection, and multi-device Skill maintenance.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: local
---

# Maintained Skill Bundle Authority

## Authority contract

Every Skill declared by the maintained bundle is owned by the private GitHub
repository `biggameking/jax-skills`. The bundle manifest is the authority for
Skill membership, domain grouping, and repository-relative Skill paths. The
Skill ID remains the `SKILL.md` name and never includes the domain or bundle
name.

The live directories under `.claude`, `.agents`, `.codex`, `.cursor`, Gemini,
Grok, and other host surfaces are projections. They are runtime surfaces, not
independent sources. The old `core-skills/` directory is a mirror for backup
and review only; it cannot replace the maintained bundle or satisfy a live
Skill requirement.

An individual `skills-manifest.json` entry may declare a non-empty `surfaces`
array when a newly maintained Skill must be created on named global host
surfaces even though no projection exists yet. Supported values are `claude`,
`agents`, `codex`, `cursor`, `gemini`, `antigravity`, and `grok`. Omission keeps
the compatibility behavior for Claude authority plus already discovered or
previously managed projections, and also applies `defaultProjectionSurfaces`
from `registry/skills-bundle-authority.json` (currently `grok`). Project and
host-plugin roots are never valid manifest projection targets. `skills bundle
sync` remains the only writer for every declared or default surface.

When a bundle-owned Skill is also embedded under `templates/global-skills/` as
portable module or review material, `registry/skills-bundle-authority.json`
must list it in `templateDelegatedSkillIds` and its generated managed-Skill
entry must keep `defaultEnabled=false`. The template installer must never claim
or overwrite that directory; activation delegates the live projection to the
bundle synchronization lane. A default-enabled template copy and a bundle
projection for the same Skill ID are a conflicting dual authority and block
release convergence.

A device may still hold the copy the template installed before delegation. When
that copy carries the template marker and otherwise matches the template asset
byte for byte, bundle synchronization treats it as a safe update and adopts it;
an edited or unmarked copy stays local drift and needs `--replace-local-drift`.

Device Skill directories may also be carried between devices by a file-sync tool
(for example Nutstore for the full Skill set), while Git backs up versions and
this bundle stays the authority for maintained Skills. The two coexist because
every device projects the same bytes: projections are written from committed
Git blobs, never from a working copy that an old checkout left with CRLF
endings, and text files (SVG included) that differ only by line endings count
as the same projection. A file-synced copy of a newer bundle version reads as
local drift until the device fast-forwards its authority clone; sync never
overwrites it before then.

## Upstream adoption gate

A device adopts a fetched authority commit only after it passes the
`upstreamVerification` checks declared in `registry/skills-bundle-authority.json`
(currently the bundle's own `package_skills.py --check` and
`skill_registry.py check`). The checks run on the exact upstream commit in a
disposable detached worktree. A commit that fails is not fast-forwarded:
`skills bundle sync` returns `blocked` with `reject-upstream-authority`, and
projections keep the verified local authority. A check whose tool is missing on
the device reports `unavailable` and does not block adoption, so the result
records that this device could not verify. The policy lives in devrules, so a
bundle commit cannot switch off its own checks.

## Write boundary

Normal Skill maintenance edits the mutable local clone of the bundle source.
Before editing, run:

```bash
devrules skills bundle status --fetch --json
```

The source clone must point to the declared GitHub repository and must not be
dirty, behind, or diverged. The default branch or an explicitly reviewed
maintenance branch is the only write authority. A released runtime is never a
mutable Skill source.

Direct edits in a projection are not silently promoted. The next bundle status
marks the projection `local-drift`; synchronization refuses to overwrite it.
Use the explicit adoption path only after reviewing the local change:

```bash
devrules skills bundle adopt --skill <id> --surface <surface> --apply --json
```

Adoption changes the bundle source clone locally. It does not commit, push, or
make the change authoritative until the source is validated and published by
the normal Git workflow.

When a historical projection is confirmed to be an obsolete copy rather than
a local change to preserve, use the separately explicit replacement gate:

```bash
devrules skills bundle sync --fetch --replace-local-drift --dry-run --json
devrules skills bundle sync --fetch --replace-local-drift --apply --json
```

This replaces only the selected bundle-maintained projections from the
verified authority source and records their new base digest. It never imports
the old projection into the authority bundle.

## Synchronization states

| State | Meaning | Allowed action |
| --- | --- | --- |
| `current` | Source and projection match | Continue |
| `remote-ahead` | The cloud repository has newer commits | Fast-forward only after fetch |
| `local-source-ahead` | This device has unpublished source commits | Review and publish; never overwrite |
| `local-drift` | A runtime projection was edited locally | Preserve, review, and explicitly adopt or discard |
| `diverged` | Local and remote source histories both changed | Resolve through reviewed Git reconciliation |
| `remote-unverified` | The remote could not be fetched | Block convergence and retry with fresh evidence |
| `missing` | The source clone or projection is absent | Bootstrap from the authority or report the missing surface |

Never use reset, force-push, silent stash, or blind directory replacement to
resolve these states. A projection update is safe only when the projection is
unchanged since its last recorded bundle digest or is being created for the
first time.

## Multi-device rule

Every device keeps a device-private projection state containing the last
bundle commit and per-Skill digest. The state is evidence, not authority. A
device may edit only its mutable bundle source clone; other devices fetch the
same GitHub repository and re-project the exact committed source. `global`,
`non-global`, and `host` scope labels describe where a projection runs and do
not create alternate Skill authorities.

The read-only consistency check must include this bundle audit. A failing
bundle audit blocks managed Skill publication and reports the exact Skill,
surface, path, digest, and source state that needs reconciliation.

To add a user-designated Skill that is not yet in the maintained scope, use
the registration command. It copies the reviewed local source into the
authority bundle and leaves the source clone dirty for review; it never
commits or pushes implicitly:

```bash
devrules skills bundle register --skill <id> --domain <domain> --fetch --apply --json
```

Project-only sources can be selected with `--project-root <dir>` and, when
needed, `--surface agents-project` (or the corresponding project surface).
