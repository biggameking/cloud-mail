---
description: Account, project, resource, environment, automation, and multi-binding rules for the explicitly selected managed developer-services registry.
ownership: shared
governs: external_service
activation: explicit
enforcement: gate
decision_owner: user
side_effects: none
applies_to: projects-using-managed-developer-services-registry
---

# Managed Developer Service Registry Governance

Use this rule after a project selects the `managed-registry` profile or a
provider-specific workflow requires a managed binding. The universal
authorization, target-identity, secret-containment, and readback gates for all
external services remain in
`../workflows/developer-service-configuration-governance.md`; a
`safety-only` project does not acquire this detailed resource registry merely
because it uses an external SDK or service. Every registered project still
uses the lightweight `project.serviceAccounts` login ledger defined by the
cross-provider workflow.

Apple remote automation always activates the provider-scoped managed binding
because account-level credentials can span apps while every operation must
resolve the exact project Bundle ID and App Store Connect resources. Other
providers activate this rule only through their own workflow, existing project
authority, or an explicit project/user choice.

## Authority model

- The provider API or Dashboard is authoritative for current remote state.
- An approved encrypted secret manager, protected runtime secret store, or
  verified secure CLI/MCP/OAuth credential profile is authoritative for
  long-lived credential values. An ignored plaintext environment file is an
  activation compatibility surface, not the preferred durable authority for a
  privileged management credential.
- `devrules/memory/developer-services-inventory.json` is authoritative for the project's intended account, target, environment, resources, variable contract, and automation profile references.
- `devrules/memory/developer-services-inventory.md` owns human rationale, lifecycle decisions, verification evidence, drift, cleanup, and change history.
- `devrules/registry/developer-account-records/*.json` owns global non-secret account aliases and access-profile metadata.
- `registry/project-records/*.json` owns the per-project, per-device
  non-secret `serviceAccounts` login mapping; it may link to `accountRef` but
  never duplicates credential values.
- Generated workspace catalogs are derived views. Never edit them as a second source of truth.

## Required identity chain

Every active binding must resolve this complete chain:

`project → bindingId → provider → accountRef → environment → target identifiers → resources → variable contract → automation profile`

Names alone are not identity proof. Prefer immutable provider IDs or a non-secret `sourceRef` that resolves the expected ID without copying credentials into devrules.

Before a remote write, read back the active provider identity and compare all applicable account, organization, project, zone, deployable, environment, and resource IDs. A CLI's last-linked target, a browser's current tab, or an already-authenticated global MCP connection is only a discovery hint. Any mismatch or ambiguity blocks the write.

When that chain is absent or unresolved, the project inventory owns a resumable
`bootstrap` record. Follow the fixed order in
`../workflows/developer-service-configuration-governance.md`: project-local
evidence, recorded API/CLI readback, in-app browser, exact-profile Chrome, then
manual account-holder handoff. Do not skip directly to an ambient authenticated
browser or leave the last attempted lane only in the task transcript.

## Multiple accounts and multiple bindings

The relationship is intentionally many-to-many:

- one account may own several projects or deployables;
- one project may use several providers or accounts;
- one project may have several bindings to the same provider and environment;
- one resource may have several documented consumers.

Do not label multiple same-provider bindings as duplicates merely because their provider and environment match. They are valid when each has a unique `bindingId`, a distinct target identity, and an explicit role.

When bindings are alternatives, failover targets, migration peers, or runtime/build/operator-selectable backends, each binding must also declare:

- one shared `selection.group`;
- the selection mode and unique selector value;
- at most one default;
- whether data is independent, mirrored, migrating, shared, or a read replica;
- which target is authoritative and under what condition;
- the switch procedure and compatibility requirements;
- migration/readback checks required before and after switching.

For example, a project may intentionally map `ACTIVE_SUPABASE_PROFILE=A|B` to two independent Supabase projects. Both bindings are first-class. Each is `authoritative-when-selected`; profile-specific variables remain separate; canonical runtime variables are generated from the selected profile; and release automation must prove the canonical URL/project reference matches the chosen profile.

Never silently switch to another account or backend because authentication fails, quota is low, a tool is unavailable, or a similarly named project exists. Account allocation and switching must comply with provider terms and explicit product/data policy; automatic rotation to evade quotas is prohibited.

## Secret boundary

Registry records contain names and references, never credential values. Forbidden material includes passwords, tokens, API keys, cookies, OAuth sessions, private keys, recovery codes, authorization headers, database passwords, and credential-bearing connection strings.

Allowed examples include:

- `Encrypted secret manager: Cloudflare / owner-free-01 / deploy`;
- variable name `CLOUDFLARE_API_TOKEN` as a bounded process-injection
  interface, never its value;
- `1Password: Cloud Accounts / Cloudflare Free 01`;
- `1Password: Apple Developer / App Store Connect Team Key` as a
  `credentialRef`, never the `.p8` bytes;
- `Codex OAuth: supabase-project-a`;
- variable names such as `PROFILE_A_SUPABASE_SECRET_KEY`;
- non-secret account IDs, Apple Team/Issuer/Key IDs, Bundle IDs, App Store
  Connect app/resource IDs, project references, zone IDs, D1 IDs, deployable
  names, and public API URLs.

Files containing secret values must be ignored by Git. Load only the allowlisted variables needed by the selected consumer and never bulk-copy an environment file into a remote runtime.
Prefer resolving privileged values from their encrypted `credentialRef`
directly into one task-owned child process or protected temporary file. Never
persist them in shell startup files, device-wide environment variables, command
arguments, logs, screenshots, or task transcripts.

## Agent operation gate

Before any provider task, resolve the project's lightweight `serviceAccounts`
entry for the provider and exact device. If it is missing or marked
`needs-review`, do not guess from an ambient browser/CLI login and do not ask
the user immediately. First run the bounded automatic reconciliation sequence:

1. read `devrules projects inspect --repo . --json` to bind the logical project,
   logical device, checkout role and exact target;
2. read `devrules projects service-account --json`, the global non-secret account
   catalog and `devrules services inspect --provider <provider> --json` when the
   provider has a registered catalog;
3. run the provider's read-only identity/target readback and compare its result
   with every candidate account and the project target;
4. when exactly one candidate matches, write the mapping with
   `devrules projects service-account set --apply` and a readback source, then
   continue the provider task without a user question.

A global account record alone is not enough to bind a project, and a missing
project row alone is not proof that the account identity is missing. If no
unique candidate exists, the readback is unavailable, or the ledger conflicts
with fresh provider evidence, record a deduplicated `needs-review`/`unobserved`
maintenance decision and pause only the affected provider operation. Ask the
user once only for the genuinely missing non-sensitive identity or protected
decision; never ask for information already present in a verified ledger or
provider readback, and never inject that question into an ordinary product task.
Do not make the user pre-fill unrelated projects.

For a child task or task worktree, re-read `devrules projects inspect --repo .
--json` and `devrules projects service-account --json` before applying this
gate. Reconcile by logical project, provider, and logical device; a different
checkout path is not a different project and an existing usable mapping is not
missing evidence. Do not ask again when the current ledger confirms the
mapping. If the child packet and ledger disagree, report the bounded conflict
and pause only that provider operation. Ordinary child work must not run
`projects claim` or `projects add` to repair a worktree-shaped identity; those
mutations belong to the dedicated project-maintenance owner.

Then, for a detailed managed-registry task:

1. Read the project JSON inventory and human ledger. If the inventory or
   provider binding is missing, run the missing-binding bootstrap, update its
   status/next action, and return here only after the complete identity chain is
   recorded.
2. Select one explicit binding and environment; if a selection group exists, resolve its selector.
3. Resolve the referenced account and automation profile, including its
   structured `credentialRef`. Return that identity result to the selected
   provider coordinator; when value capture/storage/activation is required,
   that coordinator invokes
   `../workflows/developer-service-api-credential-automation.md` as a leaf.
4. Start with a bounded read-only identity call.
5. Compare provider readback with every expected non-secret identifier.
6. State the smallest intended mutation, data impact, verification, and recovery path.
7. Resolve write authorization through
   `agent-access-mode-authorization.md`. Under unrestricted/full/dangerous
   access, do not request duplicate approval for a bounded non-production
   Development/test/sandbox write already required by the current task. Keep
   the separate Production, destructive, financial, credential/privacy,
   ambiguous-target, and scope-expansion gates.
8. Read back the exact changed resource and update verification/change records.

Do not silently fall back between accounts, projects, environments, or
unrecorded credentials. A project may declare an ordered set of automation
profiles for the same proven target. Moving from API/CLI to browser still
requires a recorded capability reason and the same identity/authority gate; for
Apple, only bootstrap, interactive/legal/financial/2FA, website-only, or a
verified current API gap qualifies. Authentication, permission, or missing
adapter failures do not qualify by themselves.

Browser profiles record the in-app or Chrome lane, a non-secret logical session
reference, expected human gates, resume policy, and—only for Chrome—the exact
profile reference. A biometric/passkey/MFA prompt pauses and resumes the same
profile; it is never automated, bypassed, or treated as permission to guess
another account or browser profile.

For Apple remote work, keep account-wide facts and credentials in the account
record and app/resource facts in the project binding. Projects reference one
account automation profile instead of copying `.p8` material. Agreements, tax,
banking, compliance review, and DSA trader-contact verification are
account-readiness statuses; never duplicate form values, contact information,
or document contents in project records. App-specific trader status belongs to
the exact Apple app binding or its regional-compliance evidence.

## Lifecycle and aggregation

- Create or update the project inventory when an external resource or credential relationship is created, reused, switched, migrated, rotated, deprecated, or retired.
- Shared resources must list every known consumer and blast radius.
- Deletion or revocation requires provider readback and proof of zero remaining consumers or a verified replacement.
- Retired account aliases and binding IDs are tombstones; do not reuse them for unrelated identities.
- Generate the workspace catalog through the registry script. Validation errors block catalog writes and remote automation readiness.

## Done criteria

- One command can answer which accounts, targets, environments, resources, variables, and automation profiles a project uses.
- One account can be traced to every consuming project and binding.
- Intentional same-provider alternatives remain distinct and show their selector, relationship, authority, and switch contract.
- Active bindings resolve to account records and identity evidence.
- Ordered automation profiles make the preferred API/CLI lane and every bounded
  browser exception explicit.
- An unresolved project records the current bootstrap lane and next action; a
  configured project has no pending provider and resolves every active binding
  through provider readback.
- Every long-lived privileged credential has an encrypted logical authority and
  a process-scoped activation contract; shared credentials enumerate every
  consumer and blast radius.
- Secret scanning finds no raw credential values or forbidden secret-bearing fields.
- Provider identity mismatch blocks mutation.
- The generated catalog is reproducible from project and account authority records and is never hand-maintained.
