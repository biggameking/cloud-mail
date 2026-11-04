---
description: Abstract durable Agent plugin, MCP, Skill, workflow, connector, and Kernel behavior into static devrules modules, then resolve and project the smallest safe host-specific capability slice.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Capability Module Engine Workflow

Use this workflow when a durable external or devrules-native capability should
be represented as a reusable module, when `modules/*/module.json` changes, or
when a host projection, module dependency, generated compatibility artifact,
or `devrules module` command is reviewed.

The engine is a static control plane. It describes, resolves, and projects
reviewed repository resources; it does not download or execute code from a
manifest, install an external dependency, start an MCP server, write a
credential, mutate a provider, or grant a side effect.

## Authority boundaries

Keep these facts separate:

| Fact | Canonical owner |
| --- | --- |
| Observable versioned capability and operations | host capability definitions/registry |
| Module topology, resources, dependencies, policies, and host projections | `modules/*/module.json` |
| Project adoption, provenance, structural reconciliation, and reviewed external evidence | external-capability adoption workflow/registry |
| Task activation and context injection | routing, workflow, and Skill authorities |
| Implementation maturity | capability lifecycle catalog and evolution review |
| Host mutation, ownership marker, and readback | existing host installer/adapter |
| Credential value and provider authorization | existing credential/provider authority |

A manifest may reference these owners, but it may not duplicate or advance
their state. There is no second project module database.

## Admission procedure

1. Name the observable outcome before naming a package or host surface. Inspect
   the existing module and capability owners:

   ```bash
   devrules module catalog --json
   devrules module resolve --host <host> --capability <id@version> --json
   devrules capability resolve --host <host> --capability <id@version> --json
   ```

   Strengthen an existing owner when it already covers the outcome. A host
   with current minimum conformance evidence is a `native-map`; do not project
   a duplicate adapter merely for cross-host symmetry.

2. If the source is an external project dependency, enter through
   `workflows/external-capability-adoption.md`. Pin and review the exact source,
   reconcile the installed structure, and use:

   ```bash
   devrules capability adoption review --repo <repo> --id <adoption-id> --json
   ```

   `moduleBridge` reports an exact shared-module match, a source-revision
   mismatch, an existing capability owner, or no shared owner. Every result is
   candidate-only: `promotionAuthorized` and replacement-runtime attribution
   remain false.

3. Admit a shared module only when the behavior is demonstrably general and
   long-lived, or the user explicitly requests a clearly cross-project shared
   capability. Recurrence supports the decision but never promotes by count.
   Keep one-project glue in the project adoption record. Use
   `workflows/devrules-evolution-review.md` to reconcile the smallest existing
   owner before adding a module.

4. Select only the archetypes needed by the implementation:

   - `foundation`: dependency-only runtime support;
   - `capability`: implementation of canonical observable outcomes;
   - `skill`: governed Skill resources, with seal/profile/dispatch unchanged;
   - `mcp`: explicit MCP registration resources; never automatic startup;
   - `workflow`: assets selected by the routing authority;
   - `connector`: a provider wrapper with explicit egress and credential refs.

   An external package is not itself the abstraction. Split unrelated outcomes
   into modules; merge host-specific adapters behind one Agent-neutral Kernel.

## Manifest and implementation procedure

1. Put the authored manifest at `modules/<module-id>/module.json`. Keep
   implementation code in its normal canonical owner. Declare only repository-
   relative `file`, explicit `set`, or extension-bounded `tree` resources.

2. Reuse canonical capability identities. Declare module/capability
   dependencies, optional capabilities, conflicts, aliases, source revision,
   conformance fixtures, and—when promoted—one lifecycle implementation ID.
   Unknown capability, owner duplication, alias collision, dependency cycle,
   missing import closure, target collision, path escape, and any symbolic link
   fail closed.

3. Treat module policy as a maximum requirement declaration, never authority.
   Effects, data egress, credential references, background work, and global
   mutation must be bounded enums. Credential values, prompts, transcripts,
   tool output, URL queries, private absolute paths, commands, callbacks,
   executable snippets, or remote unsealed code are prohibited.

4. For each host, choose exactly one projection strategy:

   - `auto`: resolve native, devrules adapter, degraded, or blocked from current
     host evidence and the declared minimum level;
   - `resource`: distribute a non-capability asset without claiming conformance;
   - `unsupported`: make the absence explicit.

   Distribution (`default`, `on-demand`, `explicit`) and activation (`always`,
   `on-demand`, `explicit`) are separate. A distributed resource receives no
   additional execution or side-effect authority.

5. Resolve a bounded slice before relying on a module:

   ```bash
   devrules module resolve --host <host> --module <id> --json
   devrules module resolve --host <host> --capability <id@version> --json
   devrules module projection --host <host> --channel <channel> --json
   ```

   Expand the policy ceiling only for an already-authorized task. The ceiling
   cannot bypass Production, financial, credential/privacy, destructive,
   global-scope, or ambiguous-target gates.

6. Existing installers consume a projection plan and retain ownership,
   dry-run, marker, readback, idempotency, and recovery semantics. Do not add a
   `module install` path. Removal or repair may touch only resources whose
   current projection/marker/readback proves module ownership.

7. Generate only engine-owned compatibility artifacts:

   ```bash
   devrules module compile --json
   devrules module compile --apply --json
   ```

   `compile` never writes an Agent home. Review the dry-run first; apply is
   authorized only when the current task includes the corresponding repository
   change. Do not hand-edit generated artifacts.

## Adoption and lifecycle bridge

After a reviewed external behavior is implemented in shared devrules:

1. bind the manifest origin to the exact reviewed source/revision and capability
   coverage;
2. add the lifecycle implementation link and start it `monitored` through the
   existing lifecycle/evolution authority;
3. run module, adoption, host-capability, and lifecycle audits together;
4. stop attributing new runtime outcomes to the old package—the old identity is
   rollback/supersession evidence only;
5. remove a project dependency only through its host adapter after current E3
   ownership, source/readback, rollback, and project authority all pass.

Later field observations remain content-free and candidate-only. A native host
implementation may move to `native-map` only after current conformance and
duplicate-runtime removal are both proven.

## Verification and acceptance

For every engine or manifest change, run at minimum:

```bash
devrules module audit --json
node scripts/capability-module-engine-selftest.mjs
node scripts/capability-module-archetypes-selftest.mjs
node scripts/capability-module-adoption-lifecycle-selftest.mjs
```

For Pi projection changes also run the Pi parity, installer, clean-profile, and
affected runtime-smoke suites. For Skill, routing, adoption, lifecycle, or a
host installer change, run that authority's focused suite too. A shared release
candidate additionally requires the repository's full selftest suite, strict
audit, strict code-health audit, routing audit, and `git diff --check`.

Acceptance requires:

- deterministic catalog/projection digests and stale-receipt rejection;
- one active owner per host/capability and native suppression at the declared
  evidence floor;
- a bounded dependency/capability slice rather than the full catalog in task
  context;
- no undeclared code execution, secret value, private content, or unowned
  mutation path;
- exact adoption/source/lifecycle links for absorbed implementations;
- generated artifacts, host readback, and conformance fixtures all current.

Last updated: 2026-08-20
