---
description: Declarative registry contract for devrules-authored skills that must be enabled automatically on supported Agent hosts.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: devrules
side_effects: local
---

# Default-Enabled Global Skills

`manifest.json` is the only activation registry for devrules-authored skills
that should be present by default. Do not add another skill-specific branch to
the global installer.

Each entry declares:

- `id`: safe directory name under `templates/global-skills/` and the target
  Agent home's `skills/` directory;
- `defaultEnabled`: whether released activation should materialize it;
- `enabledSince`: the first devrules SemVer that enables it;
- `surfaces`: any of `codex`, `cursor`, and `claude-code`;
- `files`: bounded relative files owned by the skill;
- `legacyFileDigests`: optional exact file hashes that may be adopted before a
  devrules ownership marker exists.

When the active immutable runtime version is at or above `enabledSince`, global
installation and audit enumerate the manifest automatically. New devices and
upgraded devices therefore receive every applicable default-enabled skill
without another code change.

The installer rejects invalid SemVer, duplicate ids, unsafe paths, unknown
surfaces, missing assets, symbolic links, invalid ownership markers, and
unrecognized differing content. It preserves extra user files and never uses a
legacy hash as permission to adopt any content other than that exact file.

Rules and workflows do not belong in this manifest. They are enabled from the
released routing catalog according to their `activation` and
`invocation_policy`. Global hook adapters are refreshed by the released
`global-devrules` installer. Those two runtime lanes and this manifest are the
three canonical default-enable mechanisms.

The default UI skill deliberately separates original visual direction, reference
study, and exact reproduction. Its taste diagnostics remain contextual guidance;
fresh rendered evidence owns visual-quality claims.

`ui-visual-quality/references/existing-ui-refinement.md` connects dissatisfaction
feedback to separate consistency and aesthetics diagnosis, actual project
standards, shared implementation owners and fresh renders. The existing UI
workflow offers an optional real-product surface rehearsal; it does not create
a mandatory prototype or a separate acceptance path. Maintained Skill edits
remain owned by the unified jax-skills bundle, not its installed projections.

Last updated: 2026-08-21

`computer-use/` projects the shared Computer Use CLI capability to hosts without a stronger native lane. It is template-owned registration-only content outside the bundle core-content manifest; installation does not promote it into the bundle core tier.
