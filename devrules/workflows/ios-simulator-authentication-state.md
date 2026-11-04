---
description: Unified policy and lifecycle for Xcode host identity, app test sessions, Simulator Apple Accounts, and specialized sandbox accounts.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# iOS Simulator Authentication State

Use this workflow when an iOS Simulator task signs in, preserves, refreshes,
restores, migrates, or diagnoses an account or application session. Read
`../rules/ios-simulator-ownership.md` first and validate the project device
profile before mutating a persistent Simulator.

## Goal, Constraints, And Done Criteria

- **Goal:** make routine app testing reusable and automatable without turning a
  privileged developer identity or copied system token into shared test state.
- **Constraints:** keep credentials out of repositories, profiles, logs, task
  artifacts, screenshots, and transcripts; preserve exact-UDID ownership; do
  not bypass two-factor authentication, account recovery, consent, or user
  presence.
- **Done:** every identity has one declared role, persistent state remains on
  its exact owner, expired app sessions have a bounded recovery path, and no
  Apple Account or application token was exported or cloned between devices.

## Three Authentication Layers

### 1. Host Developer Account

The Apple Account enrolled in the Developer Program belongs to the Mac/Xcode
and provider-administration boundary. Use it for Xcode team selection, signing,
Certificates/Identifiers/Profiles, App Store Connect, TestFlight, and other
explicitly authorized developer-service work.

- Do not use this privileged account as the routine Apple Account signed into
  Simulator Settings.
- Signing into Xcode does not require signing the same account into a simulated
  device.
- Never place its password, session, cookies, two-factor code, recovery data,
  or trusted-device material in a project profile or automation fixture.
- If a persistent Simulator already uses the developer account, preserve the
  device and record migration as pending. Signing out, changing trusted
  devices, or replacing the account is an account mutation and requires the
  user's explicit authorization for the exact device.

### 2. App Test Session

An application's own authenticated session belongs to one exact canonical App
identity and data container. Manual acceptance and UI automation use that same
Bundle ID on the persistent device, so the installation replacement preserves
the session container; automation must still use only the bounded app-container
mutation permitted by the profile.

- Preserve the canonical App session on the project's persistent Simulator.
- At app launch, use the sequence: inspect session state, refresh through the
  product's supported flow, then authenticate again only when refresh cannot
  recover it.
- Prefer a Development/test authentication adapter that creates a short-lived
  session through the real test backend contract. Otherwise use one bounded UI
  login with a dedicated project test user.
- Retrieve credentials only from an approved secure store or credential
  adapter. The profile records a non-secret role or locator, never credential
  material.
- Do not copy refresh tokens, cookies, Keychain items, or authenticated app
  containers between projects or bundle identities.
- `.xcappdata` may seed sanitized, non-secret application fixtures. It is not a
  system-Keychain or Apple Account migration mechanism.
- Disposable devices establish a fresh test session and destroy it with the
  task-owned device. They do not inherit an authenticated persistent-device
  snapshot.

### Local Paid-Capability Test Persona

A project may expose a deterministic local Pro or paid-capability test persona
before StoreKit or provider entitlements are available. This is an application
runtime fixture, not an Apple Account, StoreKit Sandbox identity, purchase
receipt, or commerce truth.

- Key the fixture only to the Simulator runtime boundary; do not couple it to
  `DEBUG`, a debuggable flag, a build flavor, or a launch-only code path.
- Reapply it whenever the native host is created, including after process
  restart, UI-fidelity reset, rebuild, reinstall, and Debug/Release/Profile
  configuration changes.
- Keep the fixture ephemeral and provider-neutral. Never put it in persisted
  entitlement ledgers, StoreKit credentials, account state, or production
  configuration.
- Keep Production and public/external distribution fail-closed. Development
  physical devices and internal-only test builds may expose the same test
  persona through an internal-testing channel: an explicit internal build
  setting plus a device or tester allowlist, never a production entitlement,
  purchase record, or release configuration. When the user needs paid features
  testable on a real device or internal build, provide this channel (for iOS, TestFlight internal testers or a development-signed device build) instead of
  leaving the device without access.
  A local fixture is not evidence that real commerce or provider entitlement
  behavior works.
- When accepting a result, verify the exact installed bundle/build and current
  foreground process/container. A successful install command or a stale app
  process is not sufficient evidence.

### 3. Simulator Apple Account

The Apple Account signed into simulated Settings belongs to one exact
Simulator UDID. Use a dedicated ordinary test Apple Account for iCloud,
CloudKit, and Sign in with Apple testing.

- The ordinary test account does not need Developer Program or App Store
  Connect membership.
- Use a stable non-secret role such as `qa-primary`; add `qa-secondary` only
  when collaboration, sharing, invitation, account-switching, or distinct-user
  evidence requires it.
- Keep recovery email/phone and two-factor authentication under the user's
  control. Do not use a disposable identity that cannot be recovered.
- Persist the signed-in state by reusing and shutting down the exact project
  device. Do not erase or recreate that device as routine recovery.
- Never export, read, inject, or copy Apple Account passwords, tokens, system
  Keychain state, or trusted-device state from another Simulator.
- `simctl clone` is not an authentication propagation contract. Do not use a
  developer-account or personal-account device as a golden logged-in template.
- A first sign-in, two-factor challenge, new consent, account recovery, or
  security revalidation remains a user-presence boundary. Automation may
  prepare and resume around that boundary but must not bypass it.

## Specialized Account Types

Keep these identities distinct even when one app uses several of them:

| Account type | Intended use | Must not be used for |
| --- | --- | --- |
| Developer Program Apple Account | Xcode signing and authorized provider administration. | Routine Simulator iCloud or app-user testing. |
| Dedicated ordinary test Apple Account | Simulator iCloud, CloudKit, and Sign in with Apple. | Developer administration or StoreKit sandbox purchases. |
| StoreKit Sandbox Apple Account | In-app purchase, subscription, refund, failure, storefront, and sandbox-family scenarios. | Device-level iCloud, CloudKit, or developer administration. |
| Project backend test user | Development/staging application authentication and role scenarios. | Apple provider administration or production customer data. |

StoreKit local testing should precede provider sandbox testing when it covers
the scenario. A Sandbox Apple Account is created and managed in App Store
Connect, uses an email address not already registered as an ordinary Apple
Account, and is not interchangeable with the device's iCloud identity.

## Project Device Profile

`devrules/memory/ios-simulator-device-profile.json` records policy and role
names only:

- host developer identity is administration-only and prohibited from routine
  Simulator sign-in;
- the canonical App session is preserved on the persistent device; manual and
  automation phases refresh or log in through their bounded flows, keep secrets
  out of the profile, and refresh before reauthentication;
- the Simulator system identity is a dedicated ordinary test Apple Account,
  persisted on the exact device and never propagated;
- StoreKit sandbox identity is separate and used only when applicable.

Schema v2 carries this managed authentication contract. A schema-v1 profile is
legacy-readable so ordinary builds do not fail abruptly, but it is
`authenticationMigrationRequired` and cannot authorize credential automation,
account migration, token propagation, or a claim that authentication state is
managed.

## Provision, Reuse, And Recover

1. Resolve and claim the exact project UDID under
   `ios-simulator-ownership.md`.
2. Validate the profile and confirm that authentication policy is managed
   before any authentication-sensitive mutation.
3. Inspect only coarse state needed for the task, such as signed-in/signed-out
   or app-session healthy/expired. Do not extract account identifiers, tokens,
   Keychain values, or unrelated personal data.
4. Reuse a healthy session on the exact device.
5. For an expired app session, refresh once through the supported app flow,
   then perform a bounded secure login when needed.
6. For an Apple Account challenge, pause only the protected sign-in step for
   user presence. Continue independent build or diagnostic work.
7. After success, shut down rather than erase the persistent Simulator and
   retain its device profile. Record only role, state classification, check
   time, and recovery requirement; never record secrets or raw account data.

## Migration From A Privileged Or Personal Account

Migration is deliberate and device-scoped:

1. Identify the exact persistent Simulator and the role currently needed.
2. Prepare a dedicated ordinary test Apple Account with recoverable contact
   information and two-factor authentication.
3. Preserve or export only project data through a supported product path when
   that data matters; do not copy account tokens or system Keychain state.
4. With explicit authorization, sign out the old account and sign in the
   dedicated test account on that exact Simulator.
5. Re-establish the app test session separately and verify the intended iCloud,
   CloudKit, or Sign in with Apple landmark.
6. Review trusted-device/account state separately. Do not remove devices,
   change passwords, or revoke sessions unless the user authorizes those exact
   account actions.

## Verification And Reporting

Report:

- project, exact device, and authentication layer involved;
- non-secret account role and account class;
- whether the state was reused, refreshed, newly established, or left pending;
- whether user presence was required;
- whether the profile is managed or needs schema-v2 migration;
- any remaining expiry, recovery, provider, or multi-user limitation.

Do not report an email address, phone number, password, token, verification
code, Keychain content, or personal iCloud data.

Apple recommends a separate Apple Account for Simulator iCloud testing:
<https://developer.apple.com/documentation/xcode/testing-complex-hardware-device-scenarios-in-simulator>.
StoreKit Sandbox Apple Accounts have a separate App Store Connect lifecycle:
<https://developer.apple.com/help/app-store-connect/test-in-app-purchases/create-a-sandbox-apple-account/>.
