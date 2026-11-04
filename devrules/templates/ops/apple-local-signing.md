---
title: Apple Local Signing And Key Custody
description: Quota-aware pattern for Team certificates, per-device development identities, project profiles, keychains, and non-interactive signing credentials.
ownership: seed
governs: device
activation: conditional
enforcement: example
decision_owner: project
side_effects: local
applies_to:
  - iOS and iPadOS projects
  - macOS and Catalyst projects
  - Xcode archive and export lanes
  - local or CI Apple signing
use_when:
  - A project signs code locally or in CI.
  - A project imports or rotates an Apple signing certificate and private key.
  - A project needs repeatable signing without recurring GUI prompts.
do_not_use_when:
  - The task only uses the simulator and never signs a device or distributable artifact.
  - The task only manages an App Store Connect API `.p8` and does not touch local code signing.
outputs:
  - project signing identity decision
  - non-secret keychain and credential references
  - bounded non-interactive activation contract
  - signing preflight and rotation checklist
related_workflows:
  - devrules/workflows/macos-credential-prompts.md
  - devrules/workflows/ios-build-error-triage.md
  - devrules/workflows/apple-developer-api-automation.md
  - devrules/workflows/developer-service-api-credential-automation.md
last_reviewed: 2026-08-11
---

# Apple Local Signing And Key Custody

This template distinguishes two different Apple private-key classes:

| Material | Purpose | Default scope |
| --- | --- | --- |
| App Store Connect API `.p8` | API/JWT authentication for Apple services | Account-level profile, reused only by approved role/trust boundary |
| Signing certificate + private key | `codesign`, Xcode archive/export, provisioning | Team quota object + eligible signing device/key custody + enumerated project-profile consumers |

The two materials may be managed by the same approved encrypted credential
authority, but they are different credentials with different consumers and
must have separate logical references. A `.p8` file is not a code-signing
identity, and a code-signing private key is not an Apple API credential.

## Account Registry And Allocation Model

Apple signing certificates are Team-scoped quota objects. A project normally
needs its own Bundle IDs, entitlements, targets, provisioning profiles, archive
lineage, and explicit signer selection; it does not normally need a separate
certificate merely because it is a different app.

Before any certificate create, profile migration, or revocation, validate the
Team record in `devrules/registry/apple-signing-records/`:

```bash
devrules apple signing-registry validate --team <TEAM_ID> --json
devrules apple signing-registry inspect --team <TEAM_ID> --project <project-ref> --json
devrules apple signing-registry plan --team <TEAM_ID> --json
devrules apple signing-registry allocate --team <TEAM_ID> --project <project-ref> --device <device-ref> --json
```

### Default account for new Apple projects

When the private developer-account registry explicitly designates one Apple
account with `assignment.defaultForProvider: true`, new Apple-project bootstrap
resolves that account and takes the initial Team ID from its non-secret
`identity.teamId`. This is an owner preference for selection, not provider
verification: keep the project's Team binding unverified until Apple/Xcode
readback proves the exact Team ID, Bundle ID, and target. Validation rejects
more than one default account for a provider. Generic project templates must
not hard-code a personal Team ID or copy any credential material.

`allocationLanes` records the reusable account, per-primary-Mac development,
cloud distribution, manual publisher, frozen review, migration-only, and
retiring lanes. `projectAssignments` records the desired lane set separately
from historical profiles, so migration does not rewrite what signed an existing
artifact. For a new project, run `allocate` before creating any certificate or
profile. The command is read-only and fails its recommendation closed when the
selected Mac has no verified development lane. Add `--manual-distribution` only
when the release workflow has proven cloud-managed distribution incompatible.

- Allocate at most one Apple Development identity to each approved primary Mac
  by default. The device identity may sign several explicitly registered
  development profiles; projects do not create development certificates for
  themselves.
- A temporary Mac reuses an approved cloud-managed or bounded existing lane.
  It does not create or retain a persistent development or distribution
  certificate.
- Prefer Apple's cloud-managed distribution lane when it fits the release
  workflow. A cloud-managed identity has no project-local private key.
- Centralize distribution on the registered publishing Mac. A second primary
  Mac owns its development identity but does not receive another distribution
  certificate merely because source code lives there.
- A manual distribution certificate may serve several explicitly enumerated
  project profiles when Team quota and release topology require it. Its private
  key stays on the approved release device/keychain, and every consumer is
  recorded before use.
- Manual certificate creation fails closed unless the refreshed registry proves
  a free or reserved bucket slot, no usable existing identity, no duplicate
  pending request, and an eligible receiving device.
- Revocation requires zero active consumers and provider plus signed-artifact
  readback. A project under App Review freezes its submitted certificate/profile
  lineage until review completes.

## Isolation Contract

Project isolation applies to profiles and to every manually held key trust
boundary. When a project truly owns a manual signing key, or a shared Team
certificate needs an isolated release keychain, use this contract:

- Use one dedicated keychain per project, environment, and materially different
  signing trust boundary. A deterministic name such as
  `<project-slug>-<environment>-signing` is non-secret metadata; existing names
  such as `WhenDieSigning` may be retained when their ownership is verified.
- Use a unique, high-entropy password for every dedicated signing keychain.
  Never use the Mac login password, Apple Account password, an API token, or a
  password reused by another project.
- Keep the certificate and matching private key together in the approved
  keychain. Record the certificate ID/label, Team ID, device, bundle targets,
  profiles, environments, keychain name/path, and every allowed project
  consumer in the Team registry; never record the private key or password value.
- Keep `codesign`, `xcodebuild`, `productbuild`, or the selected signing runner
  in the private key's access-control/partition policy. Do not grant all
  applications unless the project explicitly accepts that broader trust
  boundary.
- Pass the intended keychain explicitly to archive/export/signing commands when
  the command supports it. Do not rely on a machine-wide default search list
  when multiple projects have signing identities.

## User Search-List Containment

A dedicated signing keychain is not a reason to persistently prepend it to the
user's global Keychain search list. That list is shared by browsers and other
applications; a missing, malformed, duplicated, or displaced login keychain
can make an existing application secret appear unavailable.

- Prefer explicit keychain arguments for every operation that supports them:

  ```bash
  security find-identity -v -p codesigning "$KEYCHAIN"
  codesign --keychain "$KEYCHAIN" <other-arguments>
  xcodebuild <other-arguments> OTHER_CODE_SIGN_FLAGS="--keychain $KEYCHAIN"
  ```

- Do not use `security list-keychains -d user -s` as persistent project setup.
  Creating, unlocking, importing into, or setting the partition list on a
  dedicated keychain does not require changing the user's durable search
  order.
- If an evidenced tool cannot accept an explicit keychain and temporarily
  requires search-list membership, capture the original entries as an argv-safe
  array, install the temporary list for that one bounded process, and restore
  the exact original array from a `finally`/exit handler. Do not serialize the
  list through `sed`, `tr`, command substitution, or whitespace splitting;
  paths may contain spaces and quoting must survive round-trip.
- Treat restoration as part of the signing transaction. Verify the fresh list
  equals the captured list before reporting success. A failed restoration
  fails the signing task and routes to `macos-credential-prompts.md`; it must
  not be left as a warning for a later session.
- Use `node devrules/scripts/macos-keychain-search-list.mjs --json` as the
  bounded health check when a prior process may already have changed device
  state. Its `--apply` repair preserves unrelated keychains, places the
  canonical login keychain first, and restores it as the user default; it does
  not unlock keychains or read credential values.

## Encrypted Credential Management

Store the keychain password as a separate structured credential in the same
approved encrypted authority or vault grouping used for the project's related
Apple `.p8` credential when that grouping is useful. “Same place” means the
same encrypted authority and access policy, not a plaintext folder containing
`AuthKey.p8`, a password file, or a checked-in bundle.

Use two logical references, for example:

```json
{
  "localSigningKeychain": {
    "name": "<project-slug>-<environment>-signing",
    "credentialRef": "apple:<account-ref>:<project-ref>:<environment>:signing-keychain-password"
  },
  "appStoreConnectApi": {
    "credentialRef": "apple:<account-ref>:asc-api-private-key"
  }
}
```

The project inventory may record these references, keychain metadata, identity
labels, consumers, rotation owner, and last verification. It must not record
either secret value, private-key bytes, `.p8` contents, recovery codes, or a
password hint.

## Download And Archive Hygiene

`Downloads` is a transfer boundary, not a signing archive. After exact artifact
identity is established, retain Apple signing material only in the scope that
owns it:

- account API `.p8` files resolve through the account-level encrypted
  `credentialRef`; a same-named download never replaces a present canonical
  credential and remains an unverified recovery artifact until a secret-safe
  identity check succeeds; use `quarantine-api-key` only for protected
  containment, which does not verify identity or advance recovery state;
- public `.cer` files belong to the Team certificate lineage, while usable
  private-key custody is proved separately by the selected keychain identity;
  `archive-certificate` uses the Team lane only after the current registry's
  single valid Team record has an active certificate entry matching the
  certificate ID, serial, and public fingerprint. Missing, invalid, ambiguous,
  or mismatched registry evidence routes it automatically to
  `certificates/unresolved/`; `--unverified` can select that lane explicitly.
  A registry match is not provider readback or proof of private-key possession;
- `.p12` and `.pfx` bundles contain private keys and must not remain in a
  transfer directory; when verified Keychain custody or authorized deletion is
  not yet available, retain them only in the Team-level unverified recovery
  quarantine without treating the filename, certificate, or hash as identity
  proof;
- `.mobileprovision` files belong to the exact project targets, are installed
  by UUID in Xcode's current user provisioning-profile directory, and may be
  archived only in the protected project profile lane outside Git; and
- byte-identical transfer duplicates remain in an explicit recoverable
  `duplicates/` lane until deletion is separately authorized.

Run `devrules apple signing-artifact install --source <path> --project
<project-ref> --apply --json` for each downloaded profile. Use `devrules apple
signing-artifact archive-certificate --source <path> --team <TEAM_ID>
--certificate-id <CERTIFICATE_ID> --apply --json` for public certificate
lineage, and `devrules apple signing-artifact quarantine-private-key --source
<path> --team <TEAM_ID> --apply --json` for an unresolved `.p12`/`.pfx`
transfer bundle. Use `devrules apple signing-artifact quarantine-api-key
--source <path> --key-id <KEY_ID> --apply --json` for an unresolved `.p8`
handoff without replacing a present canonical credential. Then require
`devrules apple signing-artifact audit --downloads "$HOME/Downloads" --json`
to pass before closing the signing task. A direct file copy or successful build
does not satisfy archive placement or transfer cleanup.

The canonical protected layout is defined by
`workflows/apple-developer-api-automation.md`: the Apple-signing root and its
subdirectories use `0700`, retained files use `0600`, and account, Team, and
project scopes are never flattened into one folder. A `.cer` or provisioning
profile is important lineage evidence, but neither proves possession of the
matching private key.

## Non-Interactive Activation

Signing automation must resolve the project-specific keychain password through
the selected encrypted credential authority and inject it only into one
bounded, allowlisted signing runner or verified native/CI keychain adapter.

- Prefer a native or CI adapter that receives the secret in memory and unlocks
  the exact keychain without exposing it through process arguments.
- macOS `security unlock-keychain -p` explicitly marks its password argument as
  insecure. Do not hide that command behind a generic script and call it safe;
  if it is the only available adapter, declare the limitation, bound the
  process, suppress logs/process inspection, and treat the setup as a reviewed
  exception rather than a default.
- Never put the password in source, `.xcconfig`, `.env` committed or durable
  files, shell history, command output, screenshots, devrules memory, or
  project handoff text.
- Do not fall back to the login keychain, Apple Account password, guessed
  passwords, or a broader signing identity when the project credential is
  missing or rejected. Stop after the first prompt, denial, timeout, or auth
  failure and report the exact blocked profile.
- Verify the exact Team ID, bundle identifier, environment, certificate/private
  key pairing, keychain path, and signer before starting a long archive/export.

## Rotation And Recovery

Before replacing a project signing key:

1. Enumerate local, CI, archive/export, and release consumers.
2. Create the replacement keychain/identity under a new logical reference.
3. Store its password in the approved encrypted authority and validate one
   bounded signed build.
4. Switch every consumer and read back the signer and embedded provisioning
   profile.
5. Retire or revoke the old identity only after successful readback and an
   explicit authorization for that destructive step.

If a dedicated keychain password is lost, do not reset or delete the login
keychain and do not repeatedly guess. Preserve the old keychain, recover the
password from the approved authority or another unlocked machine, or create a
new project signing identity. A new keychain cannot decrypt an inaccessible
old private key.

## Verification

- `security find-identity -v -p codesigning` exposes the intended usable
  identity without printing private material.
- The selected archive/export command names the project keychain explicitly
  when supported.
- One bounded signing preflight succeeds without a recurring GUI prompt.
- The signed artifact's Team ID, bundle identifier, signer, and provisioning
  profile match the project binding.
- Secret scanning finds no keychain password, `.p8` bytes, private-key bytes,
  or derived JWT in source, logs, artifacts, or devrules records.
