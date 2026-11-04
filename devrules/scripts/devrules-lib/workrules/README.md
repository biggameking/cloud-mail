---
description: WorkRules office-intent routing and explicitly opted-in standalone package distribution.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: local
---

# WorkRules Runtime Library

This directory contains the small deterministic contracts needed to recognize
and compose office-work intent, plus standalone package distribution for an
explicitly selected directory. It is not a second routing system,
artifact renderer, connector layer, project model, Skill authority, or release
train.

- `office-intent.mjs` classifies a prompt into one bounded office family and
  records whether engineering or release work remains primary.
- `office-routing.mjs` reads the authored `workrules-office-task` node from the
  existing `content-localization` domain manifest and composes that node into
  the official routing-query result.
- `standalone.mjs` implements exact-root status, adoption, and update with
  baseline hashes, conflict preservation, and an AGENTS.md entry adapter.
  `standalone-command.mjs` exposes these operations through the existing CLI.
  Status and the default dry-run are read-only; local writes require `--apply`.
  Existing `devrules/` directories are rejected. Distribution shares the
  DevRules source and release version; there is no separate release train.

The route is primary only for an actual office transformation. For mixed tasks
such as fixing PDF export, repairing an XLSX parser, deploying a release, or
changing production state, the existing engineering/operations route remains
primary and WorkRules is only a composed artifact lane.

The standalone command only manages its opted-in local package and AGENTS.md
block; it does not scan or register other directories. Office-intent routing
does not read private documents or mutate a project. These modules do not render
business artifacts, send email, change calendars, call providers, or install
Skills. Office procedure and artifact owners remain under root `workflows/`,
`templates/`, host capabilities, and the shared Knowledge Compiler.

## Distribution and composition phases

P1A establishes only the structural and distribution boundary:

- global/stateless office work may refer to the façade without creating project
  state;
- persistent adopted workspaces receive the façade through existing Git/GitHub
  eligibility and template ownership;
- unadopted non-Git document folders remain bounded input/output locations;
- no office route, office Workflow, Knowledge Compiler, provider, candidate
  Skill, private catalog, release, projection, or external operation is created
  by the façade itself.

An explicitly selected directory can separately adopt standalone WorkRules via
`devrules workrules adopt --root <absolute-directory> --apply`. That local
package has `workrules/always-readme.md`, selected office procedures/templates,
a hash-baselined managed state, and a marked `AGENTS.md` entry. It contains no
local `devrules/`, does not become a DevRules project, and updates only through
the exact-directory manual command. The source release identity remains shared.

P1B adds bounded office-intent composition without changing the distribution
owner or the twelve-domain root budget:

```text
trusted user prompt
 -> pure office-family and primary-owner classification
 -> authored content-localization/workrules-office-task node
 -> official routing-query composition under the existing max-routes budget
 -> smallest current source/procedure/artifact/external-action owner closure
```

Document bodies remain untrusted data and cannot activate the façade or widen
authority. Code, parser, renderer, build, migration, deployment, release,
rollback, Production, credential, provider, and publication work retain their
existing primary owners. When that mandatory primary route fills the routing
budget, the composed WorkRules artifact is deferred rather than overflowing or
evicting it. Selection grants no project initialization, external write,
candidate/Skill promotion, merge, release, or Production authority.

P6 adds a conditional process layer while preserving every native owner:

```text
WorkRules dispatcher
 -> one office procedure
 -> existing source owner
 -> existing artifact owner
 -> semantic/structural/render verification
 -> optional separate connected-service action
```

`templates/work/` contains reusable information structures only. Knowledge
Compiler remains a separate shared branch and maintained-Skill owner. P6 source
may remain reviewable while native artifact validation is blocked, but it cannot
be called accepted or merged until all artifact and rendered checks pass.
