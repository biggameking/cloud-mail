---
description: Shared identity, inventory, environment-file, preflight, deployment, and verification contract for provider project-operations workflows.
ownership: shared
governs: external_service
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
applies_to: service-projects
---

# Service Project Operations Core

This is the shared skeleton for provider project-operations workflows such as
`supabase-project-operations.md` and `cloudflare-project-operations.md`. Read
this core first, then the provider workflow for provider-specific credential
lanes, resources, gates, and sequences. Run
`developer-service-configuration-governance.md` first for account, project,
credential, environment, consumer, reuse, and lifecycle decisions.
The provider coordinator may invoke
`developer-service-api-credential-automation.md` as a leaf when a selected
credential value must be securely captured, stored, or activated; the leaf
returns here and never dispatches provider work.

## Goal

Make the selected provider account/organization, project or deployable,
environment, credential lane, stateful-resource set, and deployment target
unambiguous before any mutation. A CLI's last login or link state, a browser's
current account, a default account, or a generic/globally exported environment
variable is never sufficient target evidence in a multi-account workspace.

## Required Project Record

Every registered project that uses a provider keeps a lightweight
`project.serviceAccounts` mapping for the exact device. It records the
non-secret login email/username/label and optional logical browser references;
it does not replace the detailed resource inventory below and never contains
token or key values. A missing mapping is a review blocker and must not be
guessed from ambient browser or CLI state. During development, the current
project prompt Hook asks the user for this mapping on demand; it does not
require a portfolio-wide batch answer. After confirmation, write the mapping
to the global project portfolio before provider login, Dashboard/CLI
automation, or remote mutation.

Authenticated Supabase or Cloudflare project automation selects a
provider-scoped `managed-registry` binding even when the repository otherwise
uses the `safety-only` default. If the inventory or binding is absent, run the
missing-binding bootstrap in
`developer-service-configuration-governance.md`; preserve its resumable state
and do not mutate the provider until the exact identity chain is verified.

Maintain non-secret provider fields in
`devrules/memory/developer-services-inventory.md`, and the same operational
identities in the structured companion
`devrules/memory/developer-services-inventory.json`:

- account/organization identity and non-secret IDs;
- each project/deployable, environment, region/route, and lifecycle status;
- stateful resources, integrations, and secret logical names;
- canonical environment-variable names, credential consumers, and secret-store
  references;
- the latest CLI/API/Dashboard readback and any drift or cleanup action.

Use one binding per account/environment/target. When the application can
select more than one same-provider target, declare one binding per target
rather than overwriting a single row. The provider workflow lists the exact
provider-specific fields.

Never record token, key, password, connection-string, JWT, authorization
header, cookie, or private customer data values in devrules.

## Local Environment File Contract

Provider tools may keep a canonical environment-variable interface, but
long-lived privileged management credentials should resolve from an encrypted
secret store or verified secure tool profile directly into the bounded
consumer process. Non-secret IDs, public URLs, and client-safe configuration
may live in a repository-local `.env.local` or `.env` file. Use `.env` only
when it is the repository's explicit convention or tool entry point. Any file
containing a secret must be ignored by Git.

- Record only the logical `credentialRef`, optional repository-relative
  materialization path, variable names, consumer, environment, account/purpose,
  and `git check-ignore` evidence in the inventory. Never record values, full
  connection strings, or decoded token metadata.
- If both files exist, state the repository's precedence. Unless project
  tooling defines otherwise, treat `.env.local` as the local override and
  `.env` as the lower-priority/default layer.
- Load only the allowlisted variables needed for the current command. Do not
  source an entire file into unrelated tools, print its contents, or pass all
  process variables to a child deployment.
- Do not persist privileged tokens in shell profiles, device-wide environment
  variables, or a plaintext ignored file merely for convenience. When a tool
  requires a file, materialize a task-owned `0600` file from the encrypted
  source and remove it after use.
- Multi-account profiles may keep profile-specific variable names in the same
  ignored file or materialize one selected profile into canonical names.
  Verify the active target identity after resolution.
- A local environment file is only a compatibility/materialization interface,
  not the preferred durable authority for a privileged credential. Remote
  runtime secrets are written through the provider's secret mechanism and
  verified by name; never upload the local file wholesale.
- Committed `.env.example` files contain names and safe placeholders only.
  CI and hosted runtimes use their protected secret stores but expose the same
  canonical variable-name contract as local development.

## Selectable Same-Provider Targets

An application may intentionally support two or more targets from one
provider, such as operator-selected profiles, independent data planes,
failover targets, or a controlled migration pair. This is not a duplicate when
each target identity is distinct and each binding declares its own account and
credential boundary.

All alternatives must share an explicit selection group and define unique
selector values, data relationship, authority mode, compatibility, switch
procedure, and post-switch readback. Never assume independently hosted targets
contain the same users or data. Never auto-switch because one account reaches
a quota, authentication fails, or the selected automation lane is unavailable.

## Hard Target Preflight

Before any remote write:

1. Read the project inventory and select one explicit account, environment,
   and target operation.
2. Resolve the intended account/organization and target identity from
   non-secret configuration and provider readback.
3. Select the credential's encrypted source or verified secure tool profile,
   plus any repository `.env.local`/`.env` interface. Verify that any
   secret-bearing materialization is ignored, resolve only the required
   credential names without printing values, and prove they belong to the
   selected account, target, environment, consumer, and purpose.
4. Compare the selected target identity with the application's canonical
   configuration. A mismatch blocks the operation.
5. Inspect the repository's provider configuration, migration/resource
   declarations, and deployment commands.
6. State the smallest mutation, data impact, verification proof, and
   rollback/forward-repair plan.

Pass an explicit target flag on mutation commands whenever the tool supports
it. For a selectable group, additionally resolve the current selector,
identify exactly one binding, compare its profile-specific identity with the
materialized canonical identity, and confirm the binding's declared data
relationship and compatibility. Zero or multiple matches, or unprovable
identity, blocks the operation: fail closed.

## Deployment And Verification

For every change:

1. Build/test locally and capture a non-secret source or migration fingerprint
   when the project supports it.
2. Apply required stateful migrations serially, one target/environment at a
   time, and read them back before dependent code takes traffic.
3. Apply the smallest remote change to one environment; do not deploy every
   service merely because several live in one repository.
4. Read back target identity and the changed provider resource.
5. Run the health, auth, integration, and application smoke checks relevant to
   the change.
6. Inspect bounded logs without printing secrets or private customer data.
7. Update the inventory, change history, drift status, and next rotation or
   cleanup action.

Code or configuration rollback does not reverse a database migration,
stateful-resource change, or customer-data change. Prefer backward-compatible
migrations and forward repair; restore only through an approved, tested
data-recovery decision.

## RevenueCat Web Lane

When RevenueCat powers a web project, it owns the billing lane. Load
`revenuecat-integration.md` once when it is not already the active coordinator;
when this core was reached from RevenueCat, return backend evidence to that
caller instead of re-entering it:

- Use one stable application user ID contract across the web client, the
  backend, and RevenueCat.
- Keep the RevenueCat public Web SDK key in the intended client build only;
  keep secret/management credentials server-side.
- Authenticate the webhook, deduplicate by event identity, acknowledge fast,
  and defer longer processing.
- Choose one authoritative entitlement projection with RevenueCat as billing
  authority; do not let a second store become a competing authority.

## Core Done Criteria

- Account, target, environment, and credential lane were explicitly matched
  before mutation.
- Privileged credentials have an encrypted durable source and enter only the
  allowlisted consumer process, secure tool profile, or protected temporary
  file.
- The inventory maps account → target → environment → resource →
  credential/consumer without secrets, with the latest readback.
- Stateful changes are versioned, applied serially, and read back.
- Only the smallest required target changed.
- Runtime and provider verification passed, or the exact blocker and unchanged
  state are reported.
- RevenueCat web entitlement state has one documented authority when
  applicable.
- Every selectable same-provider target remains a distinct binding with a
  unique selector, explicit data relationship, conditional authority,
  compatibility contract, and verified identity.

The provider workflow adds its provider-specific done criteria on top of this
core.

Last updated: 2026-07-28
