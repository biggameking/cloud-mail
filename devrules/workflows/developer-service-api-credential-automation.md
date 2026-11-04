---
description: Securely ingest and activate one already-authorized developer-service credential without exposing its value.
ownership: shared
governs: external_service
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# Developer Service API Credential Automation

Use this workflow only when a selected provider operation needs one exact
automation profile to move through secure capture, encrypted storage, or
bounded activation.

This is a leaf workflow. The caller has already resolved cross-provider safety,
the provider account and target, credential scope, consumers, and lifecycle
authority. This workflow never selects a provider, account, project,
permission, credential-sharing boundary, rotation plan, or remote mutation. It
does not invoke a prerequisite or provider workflow. It returns one
non-secret result to its caller, which then performs provider identity readback
and the requested API/CLI operation.

When the credential is a project Apple signing-keychain password, the caller
must also load `../templates/ops/apple-local-signing.md` for the project-scoped
keychain, identity, and non-interactive activation contract. This leaf
activates one credential but does not select the signing trust boundary or
keychain isolation policy.

## Owned State Machine

This workflow owns only:

`capture-ready → stored → activated → returned`

It may return `blocked` from any state. The caller owns every transition before
`capture-ready` and every provider operation after `returned`. A `blocked`
return ends only this bounded leaf attempt; the caller must classify the
evidence, resolve any safe in-scope prerequisite, and retry the leaf only with a
changed hypothesis or state. Credential, prompt, identity, and replacement
authority gates remain explicit.

| State | Required evidence |
| --- | --- |
| `capture-ready` | Exact profile, account, target/scope, authorized capture source, structured `credentialRef`, and intended activation mode are resolved. |
| `stored` | The approved backend reports the logical credential present; no value appears in output or maintained files. |
| `activated` | One selected child process, protected temporary file, or tool profile receives only the intended credential interface. |
| `returned` | Caller receives profile ID, account reference, backend status, activation mode, and cleanup result—never the value. |
| `blocked` | One named missing adapter, authorization prompt, invalid reference, unavailable backend, unsafe materialization path, or failed bounded attempt. |

Credential creation, scope choice, consumer enumeration, replacement rollout,
and revocation remain with the parent governance/provider lane. A rotation
should normally capture a replacement under a new `credentialId`; overwriting
an existing item requires separately resolved replacement authority and
`--replace`.

## Required Inputs

The caller must supply:

- exact non-secret `accountRef` and automation `profileId`;
- expected provider identity and exact resource/environment boundary;
- approved credential purpose, permission summary, consumers, and lifecycle
  owner;
- one structured `credentialRef`;
- authorized capture source: existing secure profile, provider one-time reveal,
  provider download, or deliberate account-holder transfer;
- one allowed activation mode and the bounded consumer command;
- for environment-file compatibility, exact repository and ignored output
  path.

Missing or ambiguous input returns `blocked`; this leaf does not rediscover or
guess it.

## Structured `credentialRef`

New executable profiles use this non-secret shape:

```json
{
  "schemaVersion": 1,
  "credentialId": "cloudflare:owner-01:project-a-deploy",
  "storage": {
    "backend": "system-keychain",
    "encoding": "utf8"
  },
  "activation": {
    "defaultMode": "process-env",
    "allowedModes": [
      "process-env",
      "materialized-env-file"
    ],
    "environmentVariable": "CLOUDFLARE_API_TOKEN"
  }
}
```

`credentialId` must begin with the profile account's `accountRef`, so two login
accounts cannot resolve to the same device item accidentally. It is a logical
identity, not a secret. Keep provider key/token IDs, roles, scopes, target IDs,
consumers, expiry, and verification dates in their existing non-secret owners.

Supported storage backends:

| Backend | Behavior |
| --- | --- |
| `system-keychain` | Native encrypted device store. The current adapter uses macOS Keychain with one bounded prompt and one-attempt stop behavior. A proven legacy item may be resolved through a read-only `keychain-account:<physical-account>` locator while the logical `credentialId` remains canonical; alias locators cannot store or overwrite. Other platforms report unsupported until a native adapter exists; they do not fall back to plaintext. |
| `tool-profile` | Provider/CLI/MCP/OAuth profile owns the secret. A verified adapter may derive it in memory for one bounded declared activation interface; otherwise the tool profile is used directly and devrules does not retrieve its value. |
| `external-secret-manager` | An approved manager owns the value. Its verified native adapter performs storage/activation; devrules records only its non-secret locator. |
| `runtime-environment` | A protected host/CI secret authority injects a named runtime variable. devrules can narrow it into the selected child but does not make the process environment a durable store. |

`storage.encoding` defaults to `utf8`. Native hidden Keychain input is
single-line. A multiline file credential such as Apple `.p8` therefore uses
`base64`: a verified adapter or the one deliberate human transfer encodes the
entire file as one unwrapped base64 line before storage; devrules decodes it in
memory only when creating the bounded protected file. Encoded secret material
is still a secret and never belongs in arguments, logs, or maintained files.

Legacy string `credentialRef` values remain valid registry metadata for
compatibility, but executable secret activation reports `migration-required`
until the selected profile adopts the structured form.

## Secret-Safe Browser Capture

Read `../rules/browser-execution-lane.md` and
`../rules/browser-automation-page-ownership.md` before touching the controlled
browser. In Codex or ChatGPT Desktop, use account-paired Chrome directly for
ChatGPT web. Other sites use the in-app browser first and an exact recorded
Chrome profile only when the hard fallback gate passes.
Preserve user/unknown pages and prove the visible account/organization/target
landmarks supplied by the caller.

Preferred capture:

1. The caller reaches the already-authorized one-time reveal/download surface.
2. A verified local secret-aware adapter connects that surface directly to:

   ```bash
   devrules services credential store --profile <profile-id> --apply
   ```

3. The adapter or native hidden prompt transfers the value without returning it
   through Agent-visible DOM text, tool output, clipboard reads, screenshots,
   terminal output, command arguments, logs, or the task transcript.
4. This workflow runs `status`, closes the task-owned reveal surface, removes
   only task-owned transfer artifacts, and returns non-secret evidence.

If no verified direct adapter exists, pause for one deliberate account-holder
transfer into the native secure prompt. This is the retained safety boundary:
do not work around it by reading the token into the Agent. Login, MFA/passkey,
CAPTCHA, organization approval, legal/financial action, and secret-store unlock
remain deliberate human gates.

The `store` command is dry-run by default. Applied storage states whether the
hidden prompt expects a single-line UTF-8 value or one unwrapped base64 payload;
it never accepts a secret as a CLI argument and never prints it. An existing
logical item is not overwritten unless the already-authorized caller
deliberately passes `--replace`; a failure, denial, or timeout stops after one
attempt.

## Activation Interfaces

Inspect without retrieving the value:

```bash
devrules services credential status \
  --profile <profile-id> \
  --accounts <developer-account-records-dir>
```

Run one bounded API/CLI command:

```bash
devrules services credential exec \
  --profile <profile-id> \
  --accounts <developer-account-records-dir> \
  --apply -- <command> <arguments...>
```

For a project-selected GitHub runtime credential, use one account-level source
name such as `GITHUB_TOKEN_EXAMPLE_OWNER`; never append a repository name. The
project inventory selects the matching profile, and the child receives only
`GH_TOKEN`.

An ignored local file may supply that one source variable without bulk-sourcing
the file:

```bash
devrules services credential exec \
  --profile github:example-owner:gh-write \
  --repo <repository> \
  --credential-env-file .env.local \
  --apply -- gh api user --jq .login
```

The loader accepts only the configured runtime source variable, requires the
file to be inside the selected repository and Git-ignored, requires mode
`0600` on POSIX, and never prints the value. Windows relies on the user's
private file ACL because POSIX mode bits are unavailable.

`process-env` copies only a small safe system environment allowlist plus the
selected credential variable into the child. `protected-file` writes one
task-owned `0600` temporary file, injects only its path, and removes it in a
`finally` cleanup. Do not run environment dumps, verbose auth diagnostics, or
commands that echo their input inside the credential-bearing child.

For a GitHub CLI profile locator `gh:<hostname>:<login>`, devrules may call
`gh auth token --hostname <hostname> --user <login>` through its verified
adapter, discard ambient `GH_TOKEN`/`GITHUB_TOKEN` overrides, and inject the
result only through the declared child-process interface. The token remains
durably owned by the GitHub CLI secure credential store; this adapter never
changes the globally active `gh` account. Other `tool-profile` kinds remain
inside their native tool and are not value-exported.
`external-secret-manager` remains unavailable to `exec` until its verified
adapter can inject without returning a secret through stdout.

## Optional `.env.local` Compatibility

The encrypted backend remains the durable authority. A user or project may
choose an ignored `.env.local` compatibility surface when existing tooling
cannot consume process injection:

```bash
devrules services credential materialize-env \
  --profile <profile-id> \
  --repo <repository> \
  --output .env.local \
  --apply

devrules services credential clear-env \
  --profile <profile-id> \
  --repo <repository> \
  --output .env.local \
  --apply
```

Materialization is allowed only when the structured reference lists
`materialized-env-file`. New materialization is currently limited to POSIX
hosts where owner-only mode `0600` is verifiable; Windows fails closed until a
verified user-only ACL adapter exists. `clear-env` remains available on Windows
to remove an existing devrules-managed block. The command:

- proves the target is a regular file inside the exact repository;
- requires `git check-ignore` to pass before retrieving the secret;
- refuses a conflicting human-owned variable;
- writes only one credential-ID-managed block with mode `0600`;
- supports single-line values only; multiline/private-key content must use
  `protected-file`;
- never prints file contents or the value;
- removes only its own managed block on `clear-env`, deleting the file only
  when no other content remains.

This gives the user `.env.local` convenience without treating plaintext as an
encrypted secret store. An environment variable is process memory; a
persisted `.env.local` assignment is ordinary readable file content protected
only by filesystem permissions. Do not commit, upload, bulk-source, or retain
the materialization longer than its consumer requires.

## Failure Contract

- Wrong account, target, scope, environment, or consumer: return `blocked` to
  the caller; do not switch credentials.
- Missing/legacy/invalid `credentialRef`: return `migration-required` or
  `blocked`; do not infer a device location.
- Unsupported platform backend: report it explicitly; do not create a
  plaintext fallback.
- Windows protected-file or environment-file activation without a verified
  user-only ACL adapter: refuse before secret retrieval; cleanup of an existing
  managed environment block remains allowed.
- Keychain prompt, denial, auth failure, or timeout: stop after the first
  attempt.
- Existing credential without replacement authority: preserve it and require a
  new logical ID or explicit `--replace`.
- Git-visible, escaping, symlinked, special-file, multiline, or conflicting
  environment materialization: refuse before secret retrieval or write.
- Child command failure: clean protected files, preserve the durable source,
  and return the exact exit status; do not retry with a broader profile.

## Verification And Return

Before returning:

- `status` reports `present` or the external/tool profile reports its explicit
  managed state;
- secret scanning finds no credential value in source, registry, logs,
  screenshots, task artifacts, or transcript;
- activation used only a declared allowed mode;
- a protected temporary file is gone after the child exits;
- an environment materialization, if selected, is `0600`, ignored, and
  removable through its managed block;
- output contains only account/profile/credential IDs, backend state,
  activation mode, child exit status, path names, and cleanup status.

The caller must still perform the provider's bounded identity/target readback.
This leaf does not claim that successful storage proves a credential belongs to
the intended provider account.

## Done Criteria

- One exact structured profile moved through the owned state machine.
- The value never crossed an Agent-visible or maintained plaintext channel.
- Durable storage and optional compatibility materialization remain distinct.
- The bounded activation cleaned its temporary surfaces.
- The caller received enough non-secret evidence to continue API-first
  automation or one precise blocker.

## When Not To Use

- Public unauthenticated API/documentation access.
- Provider account/resource/scope decisions or routine API operations.
- Rotation consumer migration or credential revocation.
- Application end-user sessions or product runtime BYOK design.
- Local signing/Keychain prompt diagnosis unrelated to a developer-service
  automation profile.

Last updated: 2026-07-23
