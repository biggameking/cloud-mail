---
description: Workflow for activating a synced devrules workspace on another device without losing registry or project state.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Multi-Device Registry Handoff

Use this workflow when the shared `devrules/` template or a product repository
is handed to another device through Git or file synchronization, or when an
Agent on a different machine needs to prove what is safe before editing.

## Purpose

GitHub (or the configured Git remote) carries committed template and product
history. Product repositories normally use separate clones. A deliberately
file-synchronized mutable devrules source may contain unpublished work from any
device, so it is classified and checkpointed before Git integration. The
device then registers its concrete workspace path and reviews template plans
without overwriting dirty, ahead, divergent, or conflicted state.

## Service Endpoint Handoff Composes With This Source Handoff

The devrules source handoff and a local DevSpace/Cloudflare service handoff
retain separate owners, but the endpoint workflow is part of the same device
handoff whenever a cloud task depends on the local service. A second device may
use the same setup steps while owning a different service profile:

```text
deviceId + deviceCode + Codex account alias + ChatGPT account alias
        -> profileId
        -> local DevSpace root/port + Owner authority
        -> Cloudflare hostname/tunnel identity
        -> that account's connector authorization
```

Use these defaults when the service is part of the handoff:

- Read `personal-records/devspace-chatgpt-profiles.json` before allocating a
  profile. It is the private, reviewed mapping from physical device code to
  Codex identity, ChatGPT web identity, exact Chrome profile, shared Cloudflare
  account, numbered endpoint, and non-secret status. A later device should
  update or extend that record rather than guessing from the last browser tab.
- Allocate one stable two-digit `deviceCode` per physical device. This device
  uses `01`; the next device uses `02`, then `03`, and so on. Keep the code
  stable across account changes, never reuse a retired code while its endpoint
  or credentials could still be reachable, and treat the code as public
  routing metadata rather than a secret.
- Derive the endpoint name from the code: `devspace-mcp-01.<domain>` for this
  device, `devspace-mcp-02.<domain>` for the next. Store the code alongside
  the non-secret device record and profile record; do not encode a raw email
  or credential in the hostname.
- Give each device/account pairing a new opaque `profileId`. The setup method
  can be identical, but do not assume the public URL, tunnel, local root, or
  credential is reusable.
- Reusing a Cloudflare account or zone is acceptable when the user owns it.
  Reuse a hostname only for a deliberately shared backend with one trust/data
  boundary; multiple tunnel replicas do not provide account isolation.
- Complete OAuth/connector authorization separately in each ChatGPT web
  account. The Codex client account and ChatGPT web account are two visible
  identity facts that must be recorded as a pair; their emails may intentionally
  differ and equality is not a gate. They are never inferred from the device
  name or an existing browser tab.
- Route an explicitly requested deep-research task through the ChatGPT web
  Deep Research lane in `chatgpt-web-pro-delegation.md`, using the exact Chrome
  profile from the private record. This lane is browser-only and has
  `apiAllowed: false`: no API key, Responses/Deep Research API call, or API
  billing fallback is permitted.
- Keep DevSpace Owner auth, tunnel credential files, browser profiles,
  cookies, OAuth tokens, clipboard values, and private local roots on the
  owning device. Never put them in the synced source, registry, Git, or a
  handoff packet.
- If the user intentionally chooses a shared backend, record every consumer,
  the common root, the common blast radius, and the absence of tenant
  isolation. A shared endpoint is a data-access decision, not merely a URL
  convenience.

For the complete endpoint setup, health matrix, trust-boundary statement,
LaunchAgent/service lifecycle, and per-profile cleanup, compose
`workflows/devspace-chatgpt-mcp-setup.md`. This workflow only protects the
cross-device source and registry state; it must consume the endpoint workflow's
non-secret readiness result before claiming that a remote connector can reach
the receiving device.

## DevSpace Bootstrap On A New Device

Run the endpoint workflow as a resumable profile rather than as a copy of the
first machine. The following order is deliberately split so local checks can
continue without waiting for a browser or credential action:

1. Resolve `deviceId`, the next unused two-digit `deviceCode`, `profileId`, the
   Codex/ChatGPT account aliases, the Cloudflare account/zone, the local root,
   and the endpoint topology. Read the private profile registry and the shared
   registry before allocating a hostname.
2. Run `devspace doctor` and `devspace config get`. If DevSpace is already
   initialized, set only the origin with `devspace config set publicBaseUrl
   https://devspace-mcp-<deviceCode>.<domain>`; do not run `init --force` just
   to add a URL.
3. Create or reuse the exact Cloudflare Named Tunnel and numbered hostname,
   then read back the tunnel identity, route, DNS target, and loopback service.
4. Start the selected session/service owner and run the local/public health,
   MCP 401, OAuth metadata, DNS, and tunnel-status matrix.
5. Open the current ChatGPT Apps/MCP surface with the exact account. Keep the
   Cloudflare and OAuth handoff pages alive until the user finishes any login,
   Owner-password, or approval step. The Agent never reads or transports those
   secrets.
6. Re-read the connector detail after OAuth. A connection time plus the
   expected endpoint and OAuth mode is the positive connector signal; the
   temporary authorization tab may close automatically after the callback.
7. If a user-requested Deep Research task follows, keep the same exact Chrome
   profile and conversation page, submit once, wait within a finite turn/time
   budget, write the completed answer to a local task artifact, and read it
   back locally. Stop on a missing mode, allowance, login, or billing blocker;
   do not switch to an API.
8. Record the non-secret profile and connector/research status, then stop.
   Resume from the first unverified state if a later turn or device continues
   the work.

The profile automation has three hard stop classes:

- **identity stop:** the visible account, zone, device code, or hostname is
  ambiguous; no provider write is allowed;
- **credential stop:** the Owner password, tunnel credential, or OAuth approval
  requires the user; keep the handoff page and wait for visible user action;
- **billing/destructive stop:** a paid feature, credential rotation, route
  deletion, or tunnel deletion needs a separate explicit decision.

An `init --force` run that ends after selecting only Coding Agents is not a
failed password recovery. It skipped the ChatGPT branch by design. Re-run with
ChatGPT selected (or both surfaces) if the user needs the Owner-password
output, and keep the current roots and endpoint. Never place the password in a
registry record, handoff prompt, clipboard read, screenshot, or log.

For an optional logo, generate or choose a secret-free PNG that meets the
current ChatGPT UI size requirement, upload it through the visible connector
control, and verify the image in the connector detail. Treat this as
presentation metadata; it does not change the endpoint's security or
authorization.

## Cloud Audit Or Development Returned To A Local Agent

When a cloud audit or development phase leaves a local-only action, carry a
small `cloud-local-project-handoff` JSON object with the exact `owner/name`
repository and either a sanitized Git URL or a local Git source path. On the
receiving device, resolve before running the deferred work:

```bash
devrules cloud-local-project resolve --input <cloud-local-project-handoff.json> --json
devrules cloud-local-project plan --input <cloud-local-project-handoff.json> --json
devrules cloud-local-project apply --input <cloud-local-project-handoff.json> --apply --json
```

The resolver searches only the receiving device's registered workspace roots,
prefers an exact Git origin, then an exact registered project identity, and
allows a directory-name fallback only when the handoff explicitly permits it
and the name is unique. An existing match is reused in place. If no match
exists, the plan selects the registered repository workspace with the strongest
current project coverage (this device's default is
`/Volumes/17333023680/GithubDev`) and clones into a new child directory. Apply
never overwrites an existing path or follows a symlink, and rejects ambiguous
identity, unavailable roots, credential-bearing URLs, and source/destination
overlap. The local Agent then runs project inspection, Git preflight, and the
deferred audit/development commands; a clone proves only local materialization,
not Cloudflare, provider, or cloud-task health. If the local Agent must use
DevSpace/MCP, it also records the endpoint workflow's `endpointStatus` and
verification time. `ready` permits the dependent step, `degraded` requires
explicit fallback acceptance, and `down`, `unverified`, or `blocked` stops only
the endpoint-dependent step while unrelated repository work may continue.

## Safety Rules

- Treat the runtime locator's `templateRoot` as the active immutable execution
  release, not as a product or editable source repository. Use its `sourceRoot`
  (shown by `devrules location source`) for shared-template maintenance. Both
  may live outside every product workspace.
- Treat `<workspace>` as a workspace parent, not as a project instance, unless
  it is explicitly its own repository. Do not create a parent-level `AGENTS.md`
  merely because the runtime locator selects it.
- Do not store tokens, API keys, account credentials, browser data, cookies, or raw private transcripts in `devrules/registry`.
- Run dry-runs before applying changes.
- Do not file-synchronize active product-repository `.git` directories. When
  the locator-selected mutable devrules source is deliberately synchronized by
  Nutstore or another service, follow `shared-source-safety.md`: preserve local
  and shared checkpoints and never use destructive Git reconciliation.
- Run `repo preflight --fetch` before ordinary repository editing after a
  device handoff. For the mutable devrules source, run `source status --fetch`
  and `source reconcile --apply` only when its state plan permits integration.
- Finish ordinary work on the clean, pushed configured default branch and use
  `repo handoff --fetch`; do not create a branch for handoff convenience or use
  stash as cross-device state. Preserve an existing justified concurrent branch
  only under `rules/git-topology-minimization.md`.
- Do not use `git reset`, automatic merge/rebase, `push --force`, or branch deletion as a synchronization shortcut.
- Do not initialize or sync `needsReview` repositories unless the user asks for a separate review.
- Do not overwrite project-local `devrules/memory/`, `devrules/manifest.json`, or `devrules/config.json`.
- If the automatic device ID is not stable, set `DEVRULES_DEVICE_ID` before running refresh.
- Keep one stable, unique device ID per physical device. Never reuse an ID on a different device because that would make both clones own the same device shard.
- Keep `workspaceId` and `workspacePath` in registry output. The same device may have multiple synced workspace folders, and project records must not collapse across those paths.
- Treat `registry/device-records/` and `registry/workspace-records/` as the only versioned registry authority. `registry inspect` builds aggregate views in memory; do not reintroduce shared generated aggregate JSON files.
- A service profile record may contain only non-secret aliases, immutable
  provider IDs, hostnames, allowed-root classifications, status enums, and
  logical credential references. It must never contain tunnel tokens, Owner
  passwords, OAuth material, cookies, auth files, or raw endpoint payloads.
- A device refresh may modify only its own device shard and current workspace shard. If another registry path changes, stop and review before committing.
- Any malformed or identity-mismatched authority record blocks registry apply before the first write. Recover it from reviewed Git history; do not regenerate over unknown bytes.

## Activation Steps

1. Confirm the workspace root.
   - The root is a parent directory that contains product Git repositories; it
     does not need a `devrules` clone or symlink.
   - The root path is part of registry identity. Do not substitute another local path unless you are intentionally registering another workspace.
2. Read `devrules/scripts/runtime-location.md` and
   `devrules/registry/README.md`. Configure one device-local locator and audit it
   before using registered workspace commands.
   On Windows/macOS, the first Agent session after pulling inspects the
   idle-resource scheduler without changing it:

```bash
node <template-root>/scripts/idle-resource-maintenance.mjs agent-status --json
```

   Missing, disabled, or stale scheduling is a finding, not permission to write
   device state. If the user or project explicitly selects global hooks or
   scheduled maintenance, review the dry-run and perform that separate
   maintenance operation:

```bash
node <template-root>/scripts/global-devrules.mjs install --json
node <template-root>/scripts/idle-resource-maintenance.mjs install-agent --json
# after explicit review/authorization:
node <template-root>/scripts/global-devrules.mjs install --apply --json
node <template-root>/scripts/idle-resource-maintenance.mjs ensure-agent --apply --json
```

   SessionStart remains status-only. A device owner who wants repair runs the
   explicit `ensure-agent --apply` command above in a deliberate maintenance
   window; an ambient environment value does not authorize hook-time scheduler
   replacement. If inspection or an explicitly requested install fails, report
   it and use task-local maintenance only when relevant.
3. Identify this device.
   - Default order: `DEVRULES_DEVICE_ID`, `COMPUTERNAME`, hostname.
   - Keep IDs short and stable, for example `jax`, `laptop`, or `office-pc`.
4. Verify the template authority and Git state before inspecting the registry.

```bash
devrules location audit
devrules template status
devrules source status --fetch --json
devrules source checkpoint --apply --json
devrules source reconcile --apply --json
devrules workspace git-status --root <workspace>
devrules registry inspect --root <workspace> --json
devrules registry refresh --root <workspace>
devrules workspace sync-template --registered
devrules evolution collect --root <workspace>
devrules batch readiness --root <workspace>
```

5. Review the complete dry-run. Any template conflict or version/authority
   error blocks all writes for that repository. For ordinary repositories,
   dirty/ahead/behind/diverged state requires normal handoff resolution. For
   the shared source, follow its reported state plan: equal or behind may
   reconcile safely, ahead is checkpointed without pulling, clean divergence
   may use a calculated merge, and dirty divergence remains preserved and
   blocked.

   For registry refresh, confirm that the write plan contains exactly the current device record and current workspace record. Other devices' records and shared aggregate files must not be write targets.

6. Apply only after the user has reviewed the affected repositories. Use the
   clean primary worktree and configured default branch, keeping the upgrade in
   a separate commit. Use a template-upgrade branch/PR only when repository
   policy requires it or a documented concurrent related-feature exception is
   active; do not add a linked worktree unless simultaneous checkout is needed:

```bash
devrules registry refresh --root <workspace> --apply
devrules workspace sync-template --registered --apply
devrules evolution collect --root <workspace> --apply
```

7. Report:
   - current device ID;
   - current workspace ID and path;
   - project counts by status;
   - skills count;
   - skipped `needsReview` repositories;
   - when a DevSpace service is in scope, the opaque `profileId`, topology,
     endpoint hostname/tunnel identity, connector status, and trust-boundary
     statement without any secret value;
   - any command failures or unresolved risks.

## Activation Prompt

Use this prompt when handing the synced workspace to an Agent on another device:

```text
You are on a multi-device devrules workspace. Read
devrules/registry/README.md, shared-source-safety.md, and
multi-device-registry-handoff.md first. Treat GitHub/the configured remote as
committed-history authority, but treat any device's unpublished shared-source
bytes as unique work that must be preserved. Run template status and source
status --fetch; checkpoint dirty/ahead source, and use only source reconcile
when its plan permits. Then run workspace git-status, registry inspect,
registry refresh dry-run, workspace sync-template dry-run, evolution collect
dry-run, and batch readiness. Do not force or overwrite any state. After
approved work is complete, run source publish-readiness, push the branch before
the annotated release tag, pass release audit, and converge projects. If this
device also needs a DevSpace/Cloudflare endpoint, read
`personal-records/devspace-chatgpt-profiles.json`, create or resume the matching
profile, and repeat `devspace-chatgpt-mcp-setup.md` from its profile gate.
Allocate a new numeric device code and hostname, run the local/public/auth/
metadata matrix, and preserve the user-facing Cloudflare/ChatGPT handoff page
through the credential boundary. If `init --force` is used for password
recovery, select ChatGPT (or both), never only Coding Agents; use `config set
publicBaseUrl` for ordinary endpoint changes. For Deep Research, use the exact
recorded Chrome profile and the browser-only no-API lane. Never copy the prior
device's browser or credential state, and record only non-secret connector and
research status plus icon-verification result.
```

## When Not To Use

Do not use this workflow for ordinary product work inside a child repository. For child repository work, read that repository's official entry file and its `devrules/always-readme.md` first.
