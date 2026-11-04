---
description: Govern project-level adoption, structural reconciliation, privacy-safe observation, and candidate-only evolution of external Agent capabilities across hosts.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# External Capability Adoption Workflow

Use this workflow whenever a project introduces, updates, observes, supersedes,
or removes an external Agent plugin, package, Skill, MCP server, or connector.
Host-specific installers remain adapters; this workflow owns the portable
decision and observation contract.

## Invariants

- Capability identity describes an observable outcome, never a package, tool,
  command, UI label, provider, or model ID.
- `devrules/memory/external-capability-adoptions.json` is the sole project
  authority. A legacy `pi-plugin-manifest.json` is compatibility input and may
  not coexist with it.
- A direct host install is `unmanaged-observed`; discovery never turns it into
  an accepted record.
- Project records contain only reviewed structure, bounded paraphrases, and
  opaque evidence references. Raw prompt, arguments, tool output, transcript,
  URL query, credential, cookie, or private absolute path is prohibited.
- Behavioral events collapse immediately into owner-private daily aggregates.
  Raw events are not retained and counts never authorize promotion.
- Adoption resolution does not grant install, provider, Production, financial,
  credential, privacy, destructive, or global-scope authority.

## Procedure

1. Establish source-native operational fit before asking whether devrules should
   change. Apply
   [`integrations/external-capability-protocol/OPERATIONAL-FIT.md`](../integrations/external-capability-protocol/OPERATIONAL-FIT.md)
   and keep the source-use disposition independent from the system-evolution
   disposition. `reference-only` or `reject` requires negative evidence from
   representative scenarios; `no-system-change` never means the source has no
   operational value.

2. Resolve the requested outcome and current host support:

   ```bash
   devrules capability resolve --host <host> --capability <id@version> --json
   devrules capability adoption inventory --repo <repo> --json
   devrules capability adoption audit --repo <repo> --json
   ```

   Prefer a proven native or existing devrules adapter. A `degraded` profile is
   a discovery signal, not proof that the dependency is unnecessary.

3. Review provenance, exact version/ref, integrity/content digest, publisher,
   repository, license, resources, execution permission, data egress,
   credential/cookie behavior, cache/log policy, and recovery/removal path.
   Unknown facts stay unknown. Remote sources must be pinned.

4. Plan the portable adoption delta:

   ```bash
   devrules capability adoption plan --repo <repo> --host <host> --kind <kind> --source <source> --capability <id@version> --reason "<dependency-rationale>" --json
   ```

   The plan must name existing/native alternatives and explain why the
   external dependency remains useful. It is read-only and does not install.

5. Use the matching host adapter for mutation. The adapter must include the
   exact host delta and the same generic registry mutation in one plan, then
   read back both. If host mutation succeeds but registry write fails, stop and
   audit; the resulting direct install remains visibly unmanaged rather than
   silently accepted.

6. Run structural reconciliation after install, update, and removal. Compare
   settings, package/plugin/resource identity, version/digest, scope leakage,
   pins, permissions, and lifecycle state. Never auto-remove an unattributed
   resource.

7. When a content-free behavior observation is useful, fill
   `templates/devrules/external-capability-behavior-event.template.json` and
   apply it through:

   ```bash
   devrules capability adoption observe --repo <repo> --id <adoption-id> --input <observation.json> --apply --json
   ```

   This stores only daily counts, outcome buckets, bounded duration bands,
   retries, and a declared resource ID (or `unknown`) under the device-local
   owner-private data root. Dry-run creates nothing.

8. A material success, failure, or boundary case enters the project registry
   only as `kind: reviewed-case` with explicit `acceptedAt`, `acceptedBy`, one
   bounded redacted summary, and an opaque governed evidence reference. A
   `reviewed-aggregate` snapshots the already-local aggregate only after the
   same explicit acceptance.

9. When routing, ownership, handoff, or negative-boundary behavior is material,
   create a project-local evaluation packet from
   `templates/devrules/external-capability-evaluation.template.json` and
   validate it against
   `templates/devrules/external-capability-evaluation.schema.json`.

   The packet names the expected primary owner, required handoffs, forbidden
   owners, forbidden claims, forbidden effects, weighted observable criteria,
   criterion-level results, limitations, and opaque governed evidence
   references. Use representative, boundary, negative, and recovery cases in
   proportion to the capability's risk.

   The packet is reviewed evidence, not executable instruction. It may not
   contain raw prompts, transcripts, arguments, tool output, source bodies,
   credentials, URL queries, personal data, or private absolute paths. A pass
   shows only that the exact pinned source behaved as observed in the bounded
   case; it does not authorize installation, promotion, provider access,
   Production use, external effects, or a change of owner.

10. Inspect evolution without promoting it:

   ```bash
   devrules capability adoption review --repo <repo> --id <adoption-id> --json
   ```

   The review also returns a `moduleBridge` classified as
   `matched-shared-module`, `source-revision-mismatch`,
   `existing-capability-owner`, or `no-shared-module`. It compares exact
   reviewed source identity and capability coverage with the compiled module
   catalog, but always reports `promotionAuthorized: false` and
   `replacementRuntimeAttributionAllowed: false`.

   Choose one disposition: `retain-project`, `native-map`,
   `strengthen-existing`, `add-shared`, `experiment`, `defer`, `reject-risk`,
   or `retire-supersede`. The result is candidate-only. Shared changes still
   require `devrules evolution collect`, this repository's evolution review,
   existing-owner reconciliation, and the normal promotion authority.

10. After an accepted capability is actually implemented in shared devrules,
    represent its implementation topology through
    `modules/<module-id>/module.json`; do not create another project registry.
    Follow `workflows/capability-module-engine.md`, then prove the exact source,
    capability, projection, and lifecycle links:

    ```bash
    devrules module catalog --json
    devrules module audit --json
    ```

    Stop attributing replacement-runtime results to the old adoption. Register
    the promoted implementation as `monitored` in the shared capability
    lifecycle and use the exact runtime identity for later content-free field
    observations:

    ```bash
    devrules capability lifecycle inventory --repo <repo> --json
    devrules capability lifecycle observe --repo <repo> --implementation <id> --input <capability-runtime-event.json> --apply --json
    devrules capability lifecycle review --repo <repo> --implementation <id> --json
    ```

    Read `references/capability-evolution.md`. A legacy package/revision event is
    ignored rather than counted against the new adapter. The lifecycle review is
    candidate-only and has no transition command; shared state changes still use
    `devrules-evolution-review.md`.

## Legacy Pi Migration

Run a dry plan first, then apply only when every legacy source has a reviewed
capability mapping:

```bash
devrules capability adoption migrate --repo <repo> --json
devrules capability adoption migrate --repo <repo> --apply --json
```

The transaction moves the old manifest to the managed compatibility archive
before publishing the generic authority and verifies that no dual authority
remains. Unknown legacy packages fail closed and require an explicit mapping;
the migration never invents a capability from prose.
For any other legacy package, fill
`templates/devrules/external-capability-migration.template.json` and pass it
with `--input`; unmatched, unknown, duplicated, or malformed mappings block
without changing either authority.

## Acceptance

- Plan, apply, and readback share exact source, record, and digest identities.
- Direct installs, missing packages/resources, extraneous resources, global
  leakage, unpinned sources, permission drift, and dual authority are visible.
- Local aggregate directories/files are owner-only and reject symlink roots.
- Project records, evaluation packets, and private aggregates reject unknown
  raw-content fields and known secret/private-path patterns.
- Semantic evaluation binds the exact source revision, capability outcome,
  expected owner/handoffs, forbidden boundaries, weighted criteria, result, and
  governed evidence without granting promotion or effect authority.
- Reviewed evidence is explicit; local counts and candidate generation cannot
  write evolution suggestions or promote shared behavior.
- Adoption review may identify a current module/source/capability owner, but
  cannot create or mutate a module, generated projection, or lifecycle state.
- Promoted implementations begin monitored; runtime/revision identity prevents
  old dependency failures from becoming new-adapter evidence, and no lifecycle
  CLI may mark an implementation proven, native-mapped, or retired.
- Removal retains a reviewed tombstone and evidence while marking lifecycle and
  structural state `retired`.

Last updated: 2026-08-23
