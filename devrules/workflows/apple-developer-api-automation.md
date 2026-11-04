---
description: API-first automation contract for Apple Developer and App Store Connect account, provisioning, metadata, TestFlight, upload, review, reporting, and browser-only gaps.
ownership: shared
governs: external_service
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
---

# Apple Developer API Automation Workflow

Use this workflow whenever an Agent reads or changes Apple Developer, App Store
Connect, TestFlight, provisioning, notarization, store metadata, in-app
purchase, subscription, review, or reporting state.

This workflow owns Apple authentication, account/project identity, execution
channel selection, secret handling, and fallback classification.
`apple-app-store-launch.md` remains the product and release coordinator.
This workflow is the Apple provider coordinator.

> **Freshness**: Apple API endpoints, token lifetimes, key generation rules,
> and App Store Connect field contracts are time-sensitive claims: revalidate
> them against current Apple Developer documentation before applying.

When a selected Apple
credential value must be captured, stored, or activated, invoke
`developer-service-api-credential-automation.md` as a leaf, receive its
non-secret result, then continue Apple key/identity validation here. Apple key
types, capabilities, consumer migration, and revocation remain here.

When another workflow selected this one as its Apple execution lane, return
results to that caller; do not re-enter or restart the caller. When reached
directly, promote `apple-app-store-launch.md` to the parent coordinator only if
the task actually expands into product/release decisions, then continue here as
its execution lane. Load each workflow at most once per task.

## Core Contract

Apple automation is API-first:

1. Use an existing verified App Store Connect API profile for supported reads
   and writes.
2. Use local Apple tools with API-key authentication where Apple does not
   expose the transfer itself as a REST operation, including Transporter for
   build upload and `notarytool` when applicable.
3. Use a controlled signed-in browser only for an operation that is:
   - one-time account/API bootstrap;
   - explicitly interactive, legal, financial, identity-verification, or 2FA;
   - documented by Apple as website-only, such as creating an App Store Connect
     app record; or
   - absent from the current official API/OpenAPI surface after a fresh
     capability check.

Do not choose browser automation merely because a browser is already signed in,
an API adapter is not yet wired, or an API request returns an error. If Apple
supports the operation through API or an authenticated CLI, implement or repair
that path instead of using the portal as the routine path.

Browser use preserves all normal external-write, credential, legal, financial,
release, destructive, and submission gates. It is an execution channel, not a
source of extra authority.

## Authority And Record Placement

Apple uses one account-level record per Apple account and one project-level
binding per exact Apple app/team/environment target. A project may have
multiple Apple bindings only when it intentionally operates multiple targets;
each must follow the normal selection-group and target-readback rules.

### Account-level record

`devrules/registry/developer-account-records/<apple-account>.json` owns only
non-secret account facts and automation-profile references:

- `accountRef`;
- Apple Team ID and Provider ID when applicable;
- App Store Connect Issuer ID;
- API Key ID, key type, assigned role, and intended capabilities;
- logical `.p8` `credentialRef`;
- browser-profile reference for bootstrap/manual lanes;
- non-sensitive readiness status for API access, agreements, tax, banking,
  Apple compliance review, and DSA trader-contact verification;
- credential consumers, rotation owner, and last verified date.

The account record is shared by every explicitly bound project. Do not create
one API key or duplicate account metadata per app by default. Split keys by
role, trust boundary, automation consumer, or blast radius when justified.

### Project-level binding

Every project that performs Apple remote work must select the
`managed-registry` profile for provider `apple` and maintain
`devrules/memory/developer-services-inventory.json`.

The Apple binding records the project-specific non-secret identities needed to
prevent cross-app writes:

- Apple account reference and Team ID;
- Bundle ID string and Bundle ID resource ID;
- App Store Connect app ID when the app record exists;
- platform and environment;
- App Group, iCloud container, Merchant ID, Pass Type ID, and other capability
  identifiers actually used by the project;
- TestFlight group, subscription group, IAP/subscription product, and other
  stable resource IDs when they are automation targets;
- ordered API/CLI and browser automation-profile references;
- last provider readback and unresolved drift.

Project files reference the account credential profile; they never copy the
account `.p8`, JWT, or secret-store value.

### Local Signing Boundary

The account-level API profile above is not the local code-signing identity.
When a project signs an archive, export, or distributable artifact, load
`../templates/ops/apple-local-signing.md` and the Team's
`registry/apple-signing-records/` authority. Projects own Bundle IDs, profiles,
entitlements, archive lineage, and explicit signer selection. Certificates are
Team quota objects: Apple Development identities default to one per approved
primary Mac, cloud-managed distribution is preferred when compatible, and a
manual distribution identity may serve several enumerated project profiles
through one approved device/key trust boundary. Do not create one certificate
or App Store Connect API `.p8` per project by default. Store every manual
keychain password as a separate credential reference in the approved encrypted
authority; never put it in the account record, Team registry, project inventory,
source, or logs.

### Certificate And Profile Change Gate

Before creating, replacing, migrating, or revoking a signing certificate or
provisioning profile:

1. Refresh provider readback and run `devrules apple signing-registry validate
   --team <TEAM_ID> --json` from the mutable devrules authority.
2. Run `devrules apple signing-registry allocate --team <TEAM_ID> --project
   <project-ref> --device <device-ref> --json`. Existing projects must match
   their registered assignment; new projects receive the eligible account,
   per-device development, and distribution lanes without creating a new
   certificate by default.
3. Inspect the exact project and certificate. Enumerate all project/profile,
   CI, archive/export, local-device, and review-submission consumers.
   Treat the provider device name, CoreDevice pairing identifier, and
   provisioning hardware UDID as separate namespaces. Device eligibility
   requires the exact Xcode-selected hardware UDID in the signed profile's
   `ProvisionedDevices`; when provider profile relationships are available,
   their complete UDID set must equal the signed set. A matching display name
   or CoreDevice identifier is never sufficient proof.
4. For creation, prove an observed free or reserved quota slot, no matching
   usable identity, no duplicate pending request, and an eligible receiving
   device. A temporary device cannot receive a persistent certificate.
5. Freeze every certificate/profile lineage used by an app currently in App
   Review. Do not rotate a shared certificate merely to unblock another app.
6. For revocation, migrate every consumer and prove zero consumers through
   provider readback and a signed-artifact check. Revocation remains a
   destructive remote action and retains its explicit authorization gate.
7. Update the Team registry in the same bounded change, rerun validation, and
   publish the private devrules release so other enrolled Macs receive the same
   global assignment record. Project template sync must never copy the personal
   registry into an application repository.

An inaccessible or forgotten signing-keychain password is not a retry loop.
Record the credential as unavailable, preserve the old keychain, and plan a
new identity only after the registry proves capacity and consumer migration.

### Downloaded Apple artifact placement

Treat `Downloads` and browser download directories as transfer surfaces, never
as durable Apple credential or signing storage. When a bounded task identifies
exact downloaded `.p8`, `.p12`/`.pfx`, `.cer`/`.crt`/`.der`, or provisioning
profile files, classify every
artifact before moving it and keep the three ownership scopes separate:

- An App Store Connect `AuthKey_<KEY_ID>.p8` is an account-level secret. Its
  durable authority remains the structured encrypted `credentialRef`. When a
  canonical Keychain credential already reports `present`, never overwrite it
  from a same-named download or claim equality by reading, hashing, or deriving
  from the candidate in an Agent-visible lane. Preserve the candidate as an
  unverified recovery artifact under the approved protected Apple-signing root
  with mode `0600`, or leave it untouched until a secret-safe adapter can prove
  identity. A protected plaintext copy is not an independent encrypted recovery
  copy and does not advance `recoveryState`.
- A `.cer` contains the public certificate, not proof that the matching private
  key exists. Match its serial number or public certificate fingerprint to the
  Team signing registry, store an intentionally retained copy at Team scope,
  and verify usable private-key custody separately with the bounded codesigning
  identity check. Do not place a shared Team certificate under one project merely
  because that project's profile embeds it. `archive-certificate` reads the
  current Team registry and uses the verified lane only when exactly one valid
  Team record has an active certificate entry whose ID, serial number, and
  public fingerprint all match. Otherwise it retains the public certificate
  under `certificates/unresolved/`; `--unverified` explicitly selects that same
  safe lane. A registry match is not provider readback and does not prove
  possession of the matching private key.
- A `.p12` or `.pfx` contains signing private-key material. Prefer an already
  verified dedicated signing Keychain and never use the bundle filename, a
  public certificate match, or a byte hash as proof that the Keychain holds the
  same private key. Until a secret-safe import/readback or separately authorized
  deletion completes, move the exact transfer file into the Team-level
  `private-key-recovery/unverified/` quarantine with mode `0600`. Quarantine is
  recoverable containment, not verified custody and not permission to inspect,
  print, or commit the private key.
- A `.mobileprovision` is project/profile material. Decode it offline without
  printing embedded certificates or device identifiers, then match Team ID,
  application identifier, UUID, expiry, environment, and embedded certificate
  identity to the exact project targets. Install the UUID-named copy in Xcode's
  current user provisioning-profile directory and keep any retained archive at
  project scope outside Git.

Use the approved protected hierarchy consistently:

```text
<apple-signing-root>/AuthKey_<KEY_ID>.p8
<apple-signing-root>/api-key-recovery/unverified/AuthKey_<KEY_ID>.p8
<apple-signing-root>/teams/<TEAM_ID>/certificates/<CERTIFICATE_ID>.<cer|crt|der>
<apple-signing-root>/teams/<TEAM_ID>/certificates/unresolved/<CERTIFICATE_ID>.<cer|crt|der>
<apple-signing-root>/teams/<TEAM_ID>/private-key-recovery/unverified/*.<p12|pfx>
<apple-signing-root>/projects/<project-ref>/provisioning-profiles/*.mobileprovision
<apple-signing-root>/projects/<project-ref>/provisioning-profiles/duplicates/*
```

The Apple-signing root and every created subdirectory use mode `0700`; retained
artifacts use mode `0600`. Before removing a transfer copy, prove that the
installed or protected destination is byte-identical for non-secret artifacts.
Keep exact duplicates recoverable in the `duplicates/` lane unless the user
explicitly authorizes deletion. Record only non-secret credential/profile
references in the account registry, Team registry, and project inventory; never
copy these binaries into an application repository.

For a downloaded provisioning profile, use the governed command instead of a
standalone copy. It decodes the UUID locally, refuses conflicting installed or
archived bytes, installs the UUID-named Xcode copy, writes the protected
project archive or duplicate lane with the required modes, verifies both
destinations, and only then removes the exact transfer copy:

```bash
devrules apple signing-artifact install \
  --source "/absolute/path/to/profile.mobileprovision" \
  --project <project-ref> --apply --json
devrules apple signing-artifact archive-certificate \
  --source "/absolute/path/to/certificate.cer" \
  --team <TEAM_ID> --certificate-id <CERTIFICATE_ID> --apply --json
devrules apple signing-artifact quarantine-private-key \
  --source "/absolute/path/to/signing.p12" \
  --team <TEAM_ID> --apply --json
devrules apple signing-artifact quarantine-api-key \
  --source "/absolute/path/to/AuthKey_<KEY_ID>.p8" \
  --key-id <KEY_ID> --apply --json
devrules apple signing-artifact audit --downloads "$HOME/Downloads" --json
```

The final audit is a completion gate for any task that downloaded an Apple
signing artifact. It checks `.p8`, `.p12`, `.pfx`, `.cer`, `.crt`, `.der`,
`.mobileprovision`, and `.provisionprofile` residues. A remaining transfer file keeps
the transfer cleanup incomplete; do not substitute a successful Xcode install,
build, test, or source commit for this postcondition.
Use `--archive-only` only when reconciling historical lineage that must not be
reinstalled into Xcode; it retains the same protected placement, collision,
verification, permissions, and transfer-removal guarantees.

## API Key And `.p8` Lifecycle

An App Store Connect API credential consists of the Key ID, Issuer ID when
required, and the matching `.p8` private key. The Key ID, Issuer ID, Team ID,
roles, and resource IDs are non-secret identifiers. The `.p8` bytes and every
derived JWT are secrets.

- Treat `.p8` as a private-key file format, not as one universal Apple
  credential. Record the key type explicitly. App Store Connect team/individual
  API keys, In-App Purchase keys, APNs keys, and Sign in with Apple keys have
  different consumers and capabilities and must use separate profiles when
  required.
- Prefer a least-privilege team key for durable cross-project automation that
  needs provisioning, Transporter, `notarytool`, or account-wide resources.
  Team keys can reach all apps in the account, so record every consumer and do
  not assign Admin merely for convenience.
- Use an individual key only when its user/app access and Apple endpoint
  limitations fit the exact workflow. Do not assume an individual key supports
  provisioning, Sales and Finance, or `notarytool`.
- Store the `.p8` once in the approved encrypted secret manager or protected
  credential store. The shared registry stores only its logical
  `credentialRef`. When the macOS system-keychain adapter is selected, store
  the complete file as one unwrapped base64 payload and declare
  `storage.encoding: base64`; base64 is transport encoding, not encryption.
- When a tool requires a file, materialize only a task-owned temporary `0600`
  copy outside the repository, pass its path without printing contents, and
  remove that copy immediately after the bounded operation.
- Generate a short-lived ES256 JWT on demand. Keep it in memory or a protected
  process boundary, never in source, shell history, command output, reports,
  screenshots, environment examples, or devrules memory.
- Validate the key through a bounded read-only identity/resource request before
  the first mutation. Match Issuer ID, Key ID, Team ID, account, and project
  target to registry expectations.
- Rotate only after enumerating consumers, validating the replacement, moving
  every consumer, and reading back successful use. Revoke a lost or compromised
  key immediately.

Never search broadly for `.p8` files, decrypt browser cookies, or print a secret
to prove that a credential exists.

### Device custody receipts and storage migration

A logical `credentialRef` is not proof that the current device can resolve the
credential. Every verified Apple API profile must also have a device-local,
non-secret custody receipt that records the credential ID, Key ID, selected
backend, exact resolver handle (for example a Keychain service/account pair,
CLI profile name, or protected directory selector), last successful read-only
identity check, and the consumer profiles that depend on it. Keep this receipt
outside Git and never include private-key bytes, JWTs, passwords, or recovery
data.

When a recorded credential cannot be resolved, use this bounded order before
claiming it is missing:

1. inspect the declared backend and its device-local custody receipt;
2. inspect registered CLI profiles with metadata-only commands such as
   `asc auth status --verbose` or the equivalent approved tool command;
3. inspect only the exact recorded Keychain service/account aliases;
4. inspect only the exact documented protected directories and Key ID filename
   selector; and
5. report `unresolved` with the checked handles and evidence date.

Do not enumerate secret values, broadly scan for `.p8`, or convert historical
`verified` metadata into current execution proof. An
`external-secret-manager` reference is `present` only when its configured
adapter resolves exactly one protected artifact and a bounded read-only Apple
request matches the expected Issuer ID, Key ID, Team ID, account, and target.
Otherwise report `unresolved` or `misconfigured`, never `externally-managed` as
if that were availability proof.

Treat a credential-backend change as a migration transaction:

1. prove the source resolves without exposing the secret;
2. import into the destination through the approved secret-safe channel;
3. prove the destination with the same bounded read-only Apple identity check;
4. switch the logical reference and immediately repeat resolution from the
   normal consumer path; and
5. remove the source only under separate explicit authority after every
   consumer has been reconciled.

If any step fails, preserve the source reference, mark the migration incomplete,
and do not update `lastVerified` for credential availability.

### One-time download capture gate

An Apple `.p8` download is a one-time secret handoff, not an ordinary browser
download. Before clicking the provider's final Download control, prove that the
selected browser lane has a verified download adapter that returns an exact
persistent local artifact path. A generic click followed by an assumed
`~/Downloads` location, a download event without a returned path, or a browser
surface that consumes the provider download while retaining the file only in
an opaque session is not an approved capture lane.

Use this order:

1. pre-create or select the FileVault/encrypted-secret destination and record
   the expected Key ID and filename without creating a plaintext project copy;
2. use a browser download capability that returns the persisted artifact path,
   or an exact controlled Chrome profile whose stable download destination was
   read back before the final click;
3. after the provider click, require exactly one regular, non-symlinked file
   with the expected Key ID, non-zero size, owner-only permissions, and valid
   private-key framing checked without printing its contents;
4. move it immediately into the approved encrypted/protected authority, prove
   the normal resolver and bounded Apple readback, then create the device-local
   custody receipt and encrypted recovery evidence; and
5. only after those checks may the key become `verified`, receive consumers,
   or replace another key.

If Apple marks the key downloaded but no persistent artifact can be resolved,
classify the new key as `capture-lost`, assign it zero consumers, record the
failed lane, and revoke it under the normal destructive credential gate. Do
not retry the same download lane, update the canonical credential reference,
or count provider `Active` state as storage evidence.

Creation is not durable completion until the encrypted primary authority,
current-device resolver, bounded provider readback, enumerated consumers, and
an independent encrypted recovery copy or explicitly pending recovery owner
are recorded. A key whose recovery copy is still pending may support bounded
verification, but it must not be used to justify revoking the last recoverable
predecessor.

## Execution Channel Matrix

The current Apple documentation and OpenAPI specification are authoritative.
This table establishes the default lane; re-check current coverage before an
operation because Apple adds endpoints over time.

| Operation | Primary lane | Controlled exception |
| --- | --- | --- |
| API access request, team/individual key creation, one-time `.p8` download | Controlled browser with retained credential gate | Required bootstrap |
| Account/team/app identity and existing-resource discovery | App Store Connect API | Only if the API cannot expose the required account-level state |
| Bundle IDs, capabilities exposed by API, certificates, devices, profiles, Merchant IDs, Pass Type IDs | App Store Connect provisioning API | Only for a current API gap, never for a routine permission error |
| Local signing, archive, export, entitlement/profile inspection | Xcode and local signing tools with dedicated keychain | Not applicable |
| Build upload | Transporter or approved local upload tool with App Store Connect API key | Only for a verified current provider/API/CLI capability gap; a missing local adapter is not enough |
| Existing app metadata, versions, localizations, screenshots/previews, age rating, pricing, availability | App Store Connect API/asset upload API | Only for a verified current API gap |
| IAPs, subscriptions, price schedules, offers, subscription groups | App Store Connect API | Only for a verified current API gap |
| TestFlight builds, compliance state exposed by API, groups, testers, beta metadata, build assignment | App Store Connect API | Only for a verified unsupported field or interactive Beta Review exception |
| Review submissions and review state exposed by API | App Store Connect API | Only where the current API lacks the required action; final submission authority remains explicit |
| App Review rejection rationale, guideline citations, and Resolution Center conversation | Controlled browser only after a fresh API-capability check confirms the message body is absent | Keep API readback for the submission/items/state; bound the browser to visible message reading or an explicitly authorized reply |
| Customer reviews, responses, sales/finance/analytics reports | App Store Connect API | Only for unavailable report/account state |
| Notarization | `notarytool` with an approved API key | Do not use browser as routine notarization transport |
| Create a new App Store Connect app record | Controlled browser | Website-only according to current Apple documentation |
| Agreements, legal entity, tax, banking, membership, account recovery, 2FA | Controlled browser and deliberate human gate | Account-level interactive lane |

If an operation spans several rows, split it into API/CLI and manual
checkpoints. One website-only field does not move the rest of the workflow into
the browser.

## TestFlight Distribution Defaults

The default TestFlight distribution lane is internal. Once the exact build
upload is authorized and processed:

- reuse the project-bound stable internal group and accepted tester identity,
  or the sole accepted tester returned by that group's provider readback;
- when exactly one valid internal tester email is resolved, bind and reuse it
  instead of asking the user to repeat or reconfirm it;
- assign the build to that existing verified internal group, verify its current
  distribution state, and read the result back without another approval prompt.

If the internal binding is missing, ambiguous, or no longer accepted by App
Store Connect, stop only that assignment and request the missing identity
decision.

### Coordinator handoff and invitation repair

When this workflow is loaded as the provider leaf of
`apple-testflight-release-control`, it must return exact provider readback to
that coordinator; a successful upload or a portal page is not a terminal
result. The handoff must include the Apple account/team, App Store Connect app
ID, Bundle ID/platform, exact Build and processing/compliance state, selected
internal group and Build assignment, tester resource/membership state, and
the final invitation state. Emails remain runtime inputs and are masked from
receipts and durable records.

The parent TestFlight task owns the authorization boundary. An explicit
request to send the current Build to the internal group authorizes the
project-scoped group/member/invitation repair needed for that Build, including
one bounded resend when App Store Connect reads the invitation as canceled,
expired, revoked, or otherwise failed. It does not authorize account-wide
roster synchronization, external testing, public links, Beta App Review, or
App Review. Do not return a routine “please add the tester/reinvite them”
follow-up when the provider API supports the already-authorized action.

If the invitation still cannot reach `invited` or `accepted` after the bounded
repair, return the exact provider state/reason, target identity, and next
required authority. Do not retry indefinitely, silently switch accounts, or
claim success from group membership alone. `awaiting-build` is a distinct
non-error result and must be resumed after a processed Build is available.

Creating the first internal group, inviting a tester who is not already
accepted, or changing any tester/build notification setting remains a separate
explicitly approved action. Build-upload authorization does not imply those
account/contact mutations.

External TestFlight is never implied by a TestFlight, upload, QA, or “continue
release preparation” request. Adding a build to an external group, inviting or
notifying external testers, creating or enabling a public link, and submitting
Beta App Review each require an explicit request for external TestFlight
testing. Without that request, stop after verified internal distribution.

### Provider readback and bounded writes

`devrules services credential exec` discards all child output by design, so it
can run an upload or a write but can never return the readback this workflow
requires. Use the App Store Connect adapter for reads and bounded writes:

```bash
devrules apple asc request --profile <asc-api-profile> \
  --method GET-ALL --path '/v1/apps/<app-id>/inAppPurchasesV2?limit=200' \
  --output <evidence-dir>/iaps.json --json

devrules apple asc request --profile <asc-api-profile> \
  --method PATCH --path /v1/<resource>/<id> --body <body.json> --json    # planned
devrules apple asc request --profile <asc-api-profile> \
  --method PATCH --path /v1/<resource>/<id> --body <body.json> --apply --json
```

For screenshots, previews and review screenshots add `--upload-file <asset>`
to a `POST` reservation: the adapter reserves, uploads to Apple's pre-signed
operations, commits with the MD5 checksum and returns only IDs and delivery
state, because the reservation's signed URLs must not be released.

The key is read in process from the profile's credential backend; the bearer
token never leaves the process. Requests are pinned to the Apple API origin and
`/v<N>/` resources. `POST`, `PATCH` and `DELETE` are plans until `--apply`.
The provider response is released only after the Safeguard output inspector
passes and an exact check proves neither the bearer nor the key appears in it;
otherwise the command returns `response-quarantined` with a content-free
receipt. The adapter does not choose the target: resolve the exact app,
product and version IDs from the project binding and a prior readback, and keep
review submission, release, external TestFlight and pricing behind their own
authority gates.

### Account-wide internal tester roster

An explicit request to add one team user email to the Apple account's internal
TestFlight roster authorizes the bounded App Store Connect mutations needed to
cover every current app under that exact account: app access when required, one
internal-group membership per app, creation of a missing internal group, and
the provider-triggered invitation associated with a new membership. It does not
authorize external TestFlight, public links, build upload, Beta App Review, or
release submission.

Use the repeatable API command:

```bash
DEVRULES_APPLE_INTERNAL_TESTER_EMAIL='<tester-email>' \
  devrules apple internal-testers sync \
  --account <apple-account-ref> \
  --email-env DEVRULES_APPLE_INTERNAL_TESTER_EMAIL \
  --json

DEVRULES_APPLE_INTERNAL_TESTER_EMAIL='<tester-email>' \
  devrules apple internal-testers sync \
  --account <apple-account-ref> \
  --email-env DEVRULES_APPLE_INTERNAL_TESTER_EMAIL \
  --apply \
  --json
```

The first command is a read-only plan. Review its exact account, provider user,
app count, selected groups, missing groups, build availability, and blocked
ambiguities before running the second command. The email may be supplied
directly with `--email`, but a protected runtime variable avoids retaining it
in shell history. Command results mask the email.

The command enforces these rules:

1. resolve exactly one existing App Store Connect team user and verify an
   internal-tester-eligible role;
2. enumerate apps from current provider state rather than a stale local list;
3. prefer the sole internal group with automatic access to all builds, then the
   sole internal group; block an app when more than one candidate remains;
4. create `Internal Testers` with internal and automatic-all-build settings
   only when the app has no internal group;
5. treat beta tester resources as app-scoped for enrollment: create at most one
   missing tester resource per selected app group because Apple accepts only
   one `betaGroups` relationship in each tester-create request, and reuse
   provider-read-back membership on reruns;
6. treat a new membership on an app with an available build as the invitation
   trigger; use `--resend` only for an explicit resend request;
7. when an app has no available build, finish group and membership setup,
   report `awaiting-build`, and let automatic distribution trigger access when
   the first build becomes available;
8. read every group membership back from App Store Connect after mutation and
   preserve per-app partial failures so the same command can resume safely.

Shared account records may retain only the roster policy, provider user/tester
IDs, coverage, status, and verification date. Do not persist tester email
addresses in Git, project memory, reports, or device logs. App Store Connect is
the authority for current email and per-app membership; device-local secure
artifact storage remains the authority for the `.p8`.

## Account Bootstrap And Readiness

API access and financial/legal readiness are account-level prerequisites, not
per-project setup.

For a new account automation profile:

1. Prove the controlled browser account, Team ID, role, and intended secret
   destination.
2. Read current API-access status. If access is not active and the task
   explicitly authorizes it, request access through App Store Connect.
3. Select key type, least-privilege role, consumers, and rotation owner before
   key creation.
4. Generate and download the key once through the controlled browser.
5. Move the `.p8` into the approved encrypted store, create only a logical
   registry reference, remove the task-owned download copy, and prove it is not
   tracked by Git.
6. Validate a read-only API request and record only non-secret identity/status
   evidence.

Agreements, tax, banking, Apple compliance review, and DSA trader-contact
verification are not re-entered for every project or release. Record only
`unknown`, `not-required`, `active`, `complete`, `attention-required`, or
`blocked` plus the last verification date. Never record form values, bank
details, tax identifiers, contact details, legal/identity documents, document
contents, or 2FA data.

Re-open the account-level browser readiness lane only when:

- the Apple account is first onboarded into the registry;
- Apple reports an agreement, tax, banking, DSA, compliance-review, membership,
  or legal-entity blocker;
- a relevant agreement is renewed or changed;
- the account holder, legal entity, membership address, payment account, tax
  situation, trader contact information, or intended EU distribution changes;
- Apple requests periodic or event-driven re-verification;
- the account record is unverified after a known account change; or
- the user explicitly requests a fresh audit.

Do not repeatedly inspect Business pages merely because a new app project
started.

## Apple State Lifecycle Matrix

Classify Apple work by the narrowest lifecycle that owns it. A prerequisite
may be read back cheaply at a later gate without repeating its original setup.

| Lifecycle | Typical state | Normal repetition |
| --- | --- | --- |
| Account bootstrap / change-triggered | Program membership and legal entity, latest agreements, API access/key bootstrap, tax forms, banking, compliance review, DSA account declaration and trader-contact verification | Establish once; re-open only for an account change, expiry/renewal, provider blocker/request, changed EU/trader facts, or explicit audit |
| App lifetime / change-triggered | Bundle ID and stable capabilities, App Store Connect app record, app-specific DSA trader status, privacy answers/policy URLs, age/content classification, stable IAP/subscription identities | Establish per app; update when app behavior, SDK/data use, monetization, regions, legal status, capabilities, or provider requirements change |
| Version / release candidate | Version metadata and What's New, candidate screenshots, selected regions/prices, review notes, privacy/compliance reconciliation against the final binary | Rebuild or read back for each candidate, while reusing still-valid account/app evidence by reference |
| Build | Build number, signed binary hash, certificate/profile/entitlements readback, symbols, export compliance, processing, TestFlight assignment and runtime evidence | Prove for every uploaded build selected for testing or review; do not recreate stable account/app resources |
| Submission / storefront | Exact build and version assembly, submission approval/state, phased/manual release choice, live storefront result | Read back for each submitted/released version |

### Provider Asset Completion Boundary

Treat provider-hosted screenshots, previews, and similar uploaded assets as a
state machine, not a boolean. Keep these facts separate:

1. the local asset passed format, content, rights, and provenance review;
2. a provider asset record or upload reservation was allocated;
3. all bytes were transferred;
4. provider processing reached a documented terminal accepted state;
5. the accepted asset is attached to the exact version, locale, and device
   class; and
6. the resulting provider-visible set still matches the approved semantic
   content and expected counts.

`AWAITING_UPLOAD`, allocated, reserved, processing, or a successful local
record write is not completion. After upload, read back the exact asset IDs,
terminal states, version relationship, locale/device coverage, and ordering.
Only that receipt may satisfy a parent workflow's provider-backed asset or
submission gate; local creative readiness remains useful but separate.

### DSA Evidence Boundary

Apple's DSA account declaration and trader contact verification are
account-level; the trader/non-trader selection is also app-specific. Even an
account not distributing apps in the EU must make the account declaration
when Apple requires it, but an existing verified contact package is not
re-uploaded for every app version.

When trader verification is first established or re-opened:

- use contact information the account holder controls and accepts for public
  App Store display;
- provide a current document accepted by the current Apple form that
  supports the submitted name/address or association with an alternate
  address;
- preserve every material address element shown by the evidence without
  inventing unsupported components; field splitting and transliteration may
  follow the current form as long as the same address remains verifiable;
- prefer English document content when it is already available, but do not
  hard-code a language/locale choice from one mixed-language statement;
- treat phone/email verification and document verification as separate
  evidence checks; do not invent a requirement that the public phone must
  equal a bank-account phone unless current Apple instructions say so; and
- retain only status, trigger, last verification date, and a non-secret
  evidence reference. Do not retain the address, phone, email, bank statement,
  account number, balance, identity document, or document image in devrules.

For each app, record the app-specific trader status and intended EU
availability once, then revisit it only when those facts change or Apple
reports a blocker. For each release candidate targeting the EU, perform a
lightweight provider readback that the app-specific status and public display
state remain accepted; reference the account/app evidence instead of replaying
the account verification flow.

## Per-Operation Sequence

1. Read the project Apple binding and referenced account record.
2. Resolve the exact account, Team ID, app/Bundle ID, environment, resource IDs,
   intended operation, and retained authority gate.
3. Discover the current Apple API/OpenAPI capability and an existing
   project-native adapter before writing new automation.
4. Select the first verified automation profile that declares the needed
   capability. API/CLI profiles precede browser profiles.
5. Check the selected profile's current-device credential/backend status, then
   run a bounded read-only identity/target request without exposing the JWT.
   A registry profile marked `verified` records historical identity and scope;
   it does not prove that this device can currently activate the credential.
   `absent`, `unsupported`, or `blocked` remains visible and must not be
   reclassified as a general browser fallback.
6. Present the exact mutation and consequences when required by the parent
   workflow.
7. Execute one bounded mutation, then read back the exact resource through API
   whenever possible.
8. Update project/account non-secret verification state and continue from the
   checkpoint.

For idempotent create operations, search by immutable ID and canonical name
before creation. A browser or API timeout means read current state before any
retry; it does not authorize a duplicate.

## Error And Fallback Classification

| Signal | Response |
| --- | --- |
| `401` or JWT/signature rejection | Validate clock, Key ID, Issuer ID, key type, JWT claims/lifetime, and key pairing without printing values; do not switch to browser |
| `403` | Treat as role/scope/authority mismatch; select an already approved matching API profile or report `BLOCKED_BY_API_PERMISSION`; do not silently use a broader browser identity |
| `404` or missing resource | Re-check team/app/resource identity and endpoint version before considering creation |
| `409`/duplicate/conflict | Read back existing state and reconcile; never create another resource blindly |
| `422`/validation | Correct the exact field/schema based on the current API contract |
| `429` | Serialize, respect provider cooldown headers, retry once when safe, then read state |
| API/adapter unavailable locally | Wire or repair the supported API/CLI adapter; browser is not the default substitute |
| Operation absent from current official API | Record the checked documentation/version and use the exact controlled-browser fallback if authorized |
| Interactive legal/financial/2FA step | Pause for the required human/account-holder action; continue from readback without restarting completed API work |

Browser fallback must retain the same account/team/app target and write
checkpoint. Before entering it, record:

- the exact unsupported or interactive operation;
- the official capability evidence or interactive requirement;
- the controlled browser profile/window and visible identity landmarks;
- the fields/actions allowed in that fallback; and
- the API or provider readback that will verify completion.

Do not keep a browser session alive as a substitute for durable API
authentication.

## Official References

- `https://developer.apple.com/documentation/appstoreconnectapi/`
- `https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api`
- `https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests`
- `https://developer.apple.com/documentation/appstoreconnectapi/apps`
- `https://developer.apple.com/documentation/appstoreconnectapi/profiles`
- `https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/`
- `https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/`
- `https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/`
- `https://developer.apple.com/help/app-store-connect/manage-agreements/view-agreements-status/`

## Verification

- Project and account registry records resolve and contain no secret values.
- The selected API profile reports a currently executable credential/backend
  state on this device; historical `verified` metadata is not activation proof.
- A read-only API call proves the expected account/team/app before mutation.
- The current official API capability was checked for every browser fallback.
- API/CLI performed every supported operation; browser evidence exists only for
  the bounded unsupported or interactive step.
- `.p8` and JWT values were never printed, committed, copied into project
  inventories, or left in task-owned temporary files.
- Every external mutation has exact provider readback and a project checkpoint.
- Provider asset completion proves terminal accepted state plus exact
  version/locale/device attachment; an upload placeholder never counts as a
  completed asset.
- Agreement/tax/banking/DSA/compliance-review readiness is treated as
  account-level state and is not repeatedly collected per project or release.

## Done Criteria

- Apple remote work has a project binding and referenced account automation
  profile.
- Stable IDs are readable without browser discovery.
- API/CLI/Transporter is the normal execution path.
- Browser use is classified, bounded, authorized, and independently verified.
- Permission failures remain visible instead of being bypassed by a broader
  browser session.
- Remaining manual work is named precisely as bootstrap, legal/financial/2FA,
  website-only, or a verified current API gap.

## When Not To Use

- Pure local Apple-platform code or simulator work with no developer-service
  read/write: use normal implementation and iOS verification workflows.
- Product positioning, screenshots, release decisions, or App Review readiness:
  select `apple-app-store-launch.md` once as the coordinator and use this
  workflow only as its Apple execution lane.
