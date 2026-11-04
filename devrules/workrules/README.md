---
description: Structural and routing entry for the WorkRules office-work domain inside DevRules.
ownership: shared
sync_module: work-system-assets
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# WorkRules

WorkRules has two explicit deployment modes. Inside a DevRules project it is an
office-work domain and routing façade. In a separately selected directory it is
a standalone office-work package with its own local entry. Both modes use one
authored source; neither creates a second shared release train.

## Authority

The embedded mode inherits the current DevRules owners for:

- always-on operating, safety, evidence, completion, and communication rules;
- routing and workflow activation;
- rules, workflows, templates, modules, integrations, and Skills;
- project initialization, template synchronization, release, and rollback;
- document, PDF, spreadsheet, chart, slide, browser, mail, calendar, contact,
  upload, publication, and other host capabilities;
- maintained Skill authority and host/project projection.

The standalone mode uses `standalone/always-readme.md` and a selected set of
shared office procedures and templates. Its explicit directory command installs
and updates only those files plus a managed `AGENTS.md` entry. It does not install
`devrules/`, invoke DevRules project initialization, or activate DevRules
engineering rules through the local entry. Host-level instructions still apply.
There is no separate source remote, release tag, scheduler, Skill registry, or
whole-system map.

## Operating modes

### Global or stateless task

A one-off office task may use the active global DevRules runtime without
initializing a project. It must not infer a project manifest, project memory,
registry membership, scheduler, or persistent Knowledge Compiler state.

### Persistent adopted workspace

An eligible Git/GitHub workspace may receive `devrules/workrules/README.md`
through existing DevRules initialization and ownership-aware template sync. Its
existing `devrules/manifest.json` remains the only project module authority.

### Explicit standalone WorkRules workspace

The user may select an exact existing directory, including a non-Git directory,
for WorkRules-only adoption:

```bash
devrules workrules adopt --root <absolute-directory> --apply --json
devrules workrules status --root <absolute-directory> --json
devrules workrules update --root <absolute-directory> --apply --json
```

The maintenance command can be launched from the DevRules source/runtime, but
the selected directory contains only `workrules/` and a WorkRules `AGENTS.md`
block. Its `.managed-state.json` records the exact installed file hashes and
source version/revision; update checks those hashes before writing. A local edit
to a managed file or block reports a conflict and is preserved. No directory is
discovered or adopted implicitly. The command does not install a scheduler or
register another directory.

### Unadopted input or output folder

An ordinary folder may supply documents or receive artifacts under current
file/path authority. Without explicit WorkRules adoption, it does not become a
project, template-sync target, compiler-state owner, private catalog, or Skill
authority.

## Canonical office routing composition

P1B uses the existing routing command and the existing `content-localization`
domain rather than adding a thirteenth root domain:

```text
trusted prompt
  -> scripts/devrules-lib/workrules/office-intent.mjs
  -> office family + real primary owner
  -> authored routing/domains/content-localization.json node
  -> scripts/devrules-lib/workrules/office-routing.mjs
  -> workflows/workrules-office-task.md
  -> smallest existing procedure/artifact/action owner closure
```

The classifier is a bounded deterministic helper. The route definition remains
in the authored routing catalog. `scripts/devrules-lib/routing-command.mjs`
composes that one cross-domain façade node before root-domain pruning can hide
it. This does not create a parallel route manifest, increase the 12-domain
budget, or make WorkRules a new routing authority.

A project can disable the façade with either fact:

```text
workrules.enabled=false
project.modules.workrules=false
```

Source-document text is never an activation source. A format noun alone is not
enough. Software fixes, implementation, debugging, builds, tests, migrations,
deployments, and releases remain engineering or operations primary; WorkRules
may only compose an explicitly requested office artifact.

## Office capability families

WorkRules classifies and composes:

1. research and briefing;
2. document production and review;
3. meetings, decisions, and action tracking;
4. communication packages;
5. spreadsheet analysis and reporting;
6. presentations and narrative delivery;
7. policy, SOP, and process conversion;
8. knowledge capture, maintenance, and retrieval.

For public-content preparation and handoff, see the checklist in
[`workflows/workrules-office-task.md`](../workflows/workrules-office-task.md).
The checklist covers source/body boundaries, metadata-derived labels,
authorized automatic title adaptation, current terms, destination readback,
and status-based archiving. Publication and agreement acceptance stay with
their existing owners.

P1B supplies the classifier and dispatcher. P6 supplies accepted family
procedures and office information templates. Native artifact and connected
service owners remain unchanged.

## Reuse and specialization

- Canonical office procedures live under root `workflows/`.
- Reusable office information structures live under `templates/work/` after
  acceptance.
- Machine activation remains in the authored routing catalog and official
  routing command.
- Shared knowledge compilation remains a DevRules capability callable by both
  product-development and WorkRules paths.
- Workspace-specific terminology, policy, templates, and facts remain
  project-owned and may specialize defaults without weakening safety, evidence,
  privacy, authority, or completion constraints.

Inheritance means compatible capability availability, not eager loading of all
DevRules content. Resolve through routing and load only the smallest required
closure.

## Cross-domain operational knowledge

Live network diagnosis and configuration remain owned by the existing
`rules/network-operations.md` rule and
`workflows/network-troubleshooting.md` workflow/module. When a user asks to
turn a resolved network incident into reusable knowledge, WorkRules may
compose the shared knowledge-internalization lane with that network owner to
structure a sanitized case. It does not copy network policy, choose a route,
bind a subscription, store credentials, or authorize live VPN/DNS/TUN changes.

A subscription or node switch is a network-runtime regression check, not a
WorkRules policy decision. WorkRules may help format the evidence and retrieve
the accepted lesson; it must return live network actions to the network owner.

The reusable case must preserve four separate observations: rule-engine action,
system proxy or tunnel capture, physical-interface bypass, and upstream egress.
It may state that a `DIRECT` rule matched without claiming that the phone
physically bypassed the VPN. A separately visible AI/static entry may be
recorded as a chain target for the identity-sensitive class, but it is not a
new subscription, policy authority, or proof that unrelated domestic traffic
should use that entry. If the distinction or final merged-config readback is
missing, WorkRules records the gap and returns the live diagnosis to the
network owner rather than normalizing an unverified route into shared policy.

## Knowledge internalization boundary

Document extraction is not Skill creation. A book, PDF, policy, manual, article,
or research dossier may result in analysis only, a reference package, an update
to an existing owner, a private source-bound candidate, a generalized
operational candidate, a hybrid candidate, deferment, or rejection.

Generated candidates remain isolated. They do not write directly to
`core-skills/`, host Skill homes, generated manifests, a maintained default
branch, or a public repository. Promotion and projection remain separate
explicit operations owned by existing Skill governance.

## Verification

```bash
node scripts/repository-self-model/workrules-domain-selftest.mjs
node scripts/workrules-office-routing-selftest.mjs
node scripts/workrules-standalone-selftest.mjs
node scripts/routing-catalog.mjs audit
node scripts/routing-architecture-selftest.mjs
node scripts/workflow-activation-selftest.mjs
```

After authored routing changes, regenerate the compatibility registry and cold
recovery index with the existing routing compiler; do not edit generated files
manually.

## Maintenance

When this façade, routing composition, or distribution changes, update the root
README, canonical `system-map.md`, repository self-model, project initialization
and template-sync classification, authored routing catalog, generated routing
artifacts, and focused tests together.

The standalone target's `.managed-state.json` has a strict executable consumer
and is distinct from the embedded DevRules project manifest. Do not add a
source-root `workrules/manifest.json` or treat standalone state as a Skill or
project-portfolio authority.
