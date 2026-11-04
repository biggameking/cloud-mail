---
title: TestFlight Packaging And Upload
description: Conditional operating template for versioning, signing, archive/export/upload, processing, compliance, tester groups, and TestFlight iteration.
ownership: shared
governs: release
activation: conditional
enforcement: example
decision_owner: user
side_effects: external
applies_to:
  - Apple platform TestFlight builds
  - internal and external beta distribution
use_when:
  - A real-device TestFlight package must be built, uploaded, or distributed.
  - A processed build, export compliance, tester group, or beta review must be diagnosed.
do_not_use_when:
  - The task stops at simulator/local build verification.
  - The release does not use TestFlight.
outputs:
  - signed archive and upload evidence
  - processed build and compliance status
  - tester distribution status
  - TestFlight iteration record
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/apple-app-store-launch.md
  - devrules/workflows/apple-developer-api-automation.md
  - devrules/workflows/macos-credential-prompts.md
  - devrules/workflows/browser-automation-fix.md
  - devrules/workflows/codex-browser-automation-fix.md
last_reviewed: 2026-07-23
---

# TestFlight Packaging And Upload

Use only as an execution leaf of `apple-testflight-release-control.md` after
the Beta Entry Gate or an already-managed replacement-Build gate passes. Apple
Launch does not approve or coordinate ordinary TestFlight iteration. This
template does not authorize upload, tester invitations, Beta Review, App
Review, App Store materials, or source-control/release operations.

For a product's first Internal Build, require current Beta Entry evidence. For
an adopted historical Build, record the adoption without inventing entry
proof, then require the missing gate before the next replacement upload. A
successful archive, valid signature, available credential, App Store Connect
app record, or prior Build upload is not a substitute for core-module and
primary-journey completion.

All Apple account, upload, TestFlight, and compliance operations follow
`../../workflows/apple-developer-api-automation.md`: API/CLI/Transporter is the
normal lane, while browser automation is a classified exception.

Physical-device verification is intentionally downstream of internal
distribution. Build, simulator, archive, upload, processing, and internal group
assignment may complete on a development computer without a connected device.
After the exact build is available to internal testers, work through the
real-device checklist on that TestFlight build. Pending device items do not
retroactively make development incomplete, but they remain required before
public review/release unless explicitly accepted as residual risk.

## Non-Negotiable Gates

- Bind Apple account/team, app record, bundle ID, platform, marketing version,
  build number, scheme, archive path, credential scope, and tester lane.
- Treat each proposed TestFlight build as a separate release mutation. Before
  changing its build number or uploading it, state why the previous build is
  insufficient, what changed, which local gates passed, and obtain explicit
  user approval for that specific build/upload. Prior upload approval is not a
  standing authorization for later build numbers.
- Show an archive/upload/distribution dry run and obtain explicit approval for
  each external mutation not already authorized.
- Never print/commit API private keys, passwords, sessions, or signing material.
- Resolve the project Apple binding and account-level API profile before
  archive/upload. Do not rediscover stable IDs or credentials through the
  browser for each build.
- Run one archive/upload mutation at a time and preserve readback checkpoints.
- Stop after the first Keychain prompt/auth failure; follow
  `macos-credential-prompts.md`.
- Stop after the first archive, export, validation, signing, authentication, or
  upload failure. Diagnose the root cause and batch the smallest coherent fix;
  do not use repeated uploads or sequential speculative patches as discovery.
- Distribution evidence must come from the exact final signed artifact that
  will be uploaded. An unsigned archive, an ad-hoc signature, source
  entitlements, an `.xcent` file, or a provisioning/profile prediction cannot
  satisfy this gate.
- Never weaken the distribution validator to let an unsigned archive pass.
  Flags such as `CODE_SIGNING_ALLOWED=NO`, `CODE_SIGNING_REQUIRED=NO`,
  `allowUnsigned`, or a channel-specific skip make that archive ineligible for
  upload until a final signed IPA is exported and independently validated.
- Do not use an export-and-upload operation as the only export when it prevents
  inspection of the final bytes. Export the signed IPA locally, validate it,
  hash it, and upload that exact artifact with an approved credential path.
- Upload success is not distribution success. Verify processing, compliance,
  group/build state, tester eligibility, and installability.
- After an exact build upload is authorized and processed, treat assignment to
  an existing verified default internal group, reuse of its recorded accepted
  tester, verification of the current distribution state, and readback as
  routine TestFlight automation. Do not ask for separate approval for those
  internal steps.
- First-time internal-group creation, invitation of a tester who is not already
  accepted, and any notification-setting change require separate explicit
  approval. When the current task explicitly requests internal invitation,
  that approval is already bounded to the current project and Build: perform
  the group/member/invitation mutation and one provider-supported repair for a
  canceled or expired invitation, then read it back. Do not send the user to
  the portal for a routine API-supported step.
- Beta Review and App Review are separate explicit approvals.
- Do not commit, tag, push, create a release branch, or change release metadata
  merely because a build was uploaded.

## Versioning

- Keep the marketing version stable during one TestFlight release cycle unless
  the user approves a new release version.
- A build number identifies an Apple build; it is not a count of user-requested
  releases or local archive attempts.
- Before allocating the next number, read back whether Apple accepted or
  consumed the current number. Reuse the current number when Apple allows it
  and no upload was accepted; otherwise explain the required increment and get
  approval before changing it.
- Increment the build number for each Apple-accepted replacement upload: for
  example `1.0 (1)`, `1.0 (2)`.
- Do not create `1.0.1`/`1.1` only to retry TestFlight.
- The selected public build may remain under the same marketing version.
- Before App Review, select the intended processed build; submission still
  requires explicit approval.

## Tester Lanes

- Internal testing is for accepted App Store Connect users and is the default
  active-development lane for the developer/account holder.
- Reuse the project-bound accepted internal tester identity or the sole
  accepted tester returned by the stable internal-group readback. When exactly
  one valid tester email is resolved, do not ask the user to repeat or
  reconfirm it.
- External testing is for user-like beta testers. Never add them to Users and
  Access or internal groups as a workaround.
- Prefer stable internal and external groups over ad hoc assignments.
- Verify internal auto-distribution before claiming internal delivery.
- Do not claim external automatic distribution unless current API/UI supports
  it; record Beta Review/manual assignment requirements.
- External beta information may require description, feedback email, review
  contact name/email/phone, and login details. Fill only known facts; never
  invent phone numbers, accounts, or credentials.
- Disable "requires login" when accurate instead of fabricating reviewer access.
- Keep the external lane inactive by default. Do not assign a build to an
  external group, invite or notify external testers, create/enable a public
  link, or submit Beta Review without an explicit request for external
  TestFlight testing.

Project-specific tester emails and roles belong in the project's approved
non-secret launch records or developer-service binding, not this shared
template. Reuse that authoritative record automatically; ask only when it is
missing, ambiguous, rejected, or no longer matches an accepted App Store
Connect user.

## Packaging And Upload Checklist

1. Confirm intended platforms, destination, approved scheme/configuration, and
   whether repository release docs allow that configuration to leave the local
   QA lane. A local-only or simulator-only configuration must never be uploaded.
2. Reconcile release docs, scripts, scheme/configuration policy, and upload
   command. Any contradiction blocks the archive/upload path.
3. Verify App ID, capabilities, entitlements, provisioning profile, signing
   identity/private key, Apple intermediate chain, and release settings.
4. Verify decoded profile application identifier/team matches the target.
5. Verify all locally detectable release blockers before upload, including the
   final IPA's effective entitlements/signature, export-compliance declaration,
   privacy manifest, onboarding/seed-data behavior, user-data preservation,
   production feature flags, and absence of local QA overrides.
   Read effective entitlements from the final signed app inside the IPA with a
   platform signing tool; never infer them from project settings or the archive.
6. Require an approved App Store Connect API key for routine upload automation.
   When Xcode has no signed-in account but matching distribution profiles,
   private keys, and an approved API key are already available, use
   target-scoped manual signing, export the IPA locally, and upload it with the
   API key. Do not force a distribution identity globally because that also
   reaches Swift Package targets and creates conflicting signing settings.
7. Archive with the repository's official scheme/configuration and unique path.
8. Verify archive signature, embedded profile, Bundle ID, version/build, icons,
   privacy manifest, extension rules, and entitlements.
9. Export with an explicit options file or documented project command, then
   repeat validation against the final upload artifact rather than source files
   or the archive alone.
10. Record the validated IPA's SHA-256. Bind the upload command to that exact
    path and hash; if export or signing runs again, invalidate the evidence and
    repeat the final-artifact gate.
11. Present the build-specific evidence and upload reason; upload only after
    explicit authority for that build.
12. Upload the exact validated IPA through Transporter or the approved
    API-key-authenticated upload adapter. Record delivery UUID and poll
    App Store Connect API boundedly until processed or a concrete error.
13. Never re-upload blindly. After one rejection/failure, return to root-cause
    diagnosis and the full local gate, then request approval again for any next
    upload.

## Export Compliance

Before claiming deliverability:

- Resolve `Missing Compliance`.
- Inspect the current binary for non-exempt encryption.
- Answer App Store Connect deliberately using current evidence.
- Persist `ITSAppUsesNonExemptEncryption` only when accurate.
- Revisit the decision whenever encryption behavior changes.
- Read back that processed build no longer has unresolved compliance.

## Distribution Checklist

1. Wait until the build is available for testing.
2. Read the project-bound internal group and tester identity. If the identity
   is not recorded but the stable group contains exactly one accepted tester,
   bind and reuse that tester instead of asking the user. Confirm through App
   Store Connect that the resolved tester remains accepted.
3. For an already authorized and processed build, reuse the existing verified
   stable internal group, assign the build, verify the current distribution
   state, and read the result back without requesting another approval.
   Separately approve first-time group creation, a new tester invitation, or
   any notification-setting change.
4. For the default internal lane, stop without starting external Beta Review.
5. Only when the user explicitly requests external TestFlight testing, use
   External Testing and validate required beta information.
6. Review final button labels; never press `Submit for Beta App Review` or an
   equivalent final action without explicit approval.
7. Verify from API state first: processed build, compliance, selected groups,
   tester invite/acceptance state, and Beta Review state. Use UI only for a
   field/action classified as unsupported or interactive; target-device/account
   install/download remains runtime evidence.
8. Record app ID, bundle ID, build, delivery UUID, group, tester state,
   compliance answer, approvals, and residual risks in `docs/app-store/`.

An internal distribution result is incomplete until the readback covers the
exact Apple target, Build assignment, group membership, and invitation state.
`Build Testing` or a successful upload message is not equivalent to an
invitation readback. If the provider reports a canceled/expired invitation and
the current task authorized the internal invite, perform one bounded resend;
if it remains blocked, preserve the concrete provider reason instead of
looping or asking the user to repeat the same portal operation.

## Iteration Loop

1. Install/run on real target devices.
2. Capture onboarding, first launch, permissions, import, sync, paywall,
   reading/editing, crashes, performance, and visual friction.
   When TestFlight feedback reports a crash, retrieve the submitted crash log
   from App Store Connect, match it to the exact build UUID/dSYM, and diagnose
   the first failing product frame before changing code or packaging.
3. Convert findings to product/code tasks.
4. Fix meaningfully and pass the full local release gate. Explain why a new
   Apple build is required, then obtain build-specific authority before
   incrementing, re-archiving, or uploading.
5. Repeat until the user accepts a release candidate.

Maintain a concise build ledger that distinguishes `planned`, `local archive`,
`upload accepted`, `processed`, and `distributed`. Never infer upload count or
release authority from the highest configured build number.

Do not submit for App Review merely because processing or installation passed.

## Blocker Map

| Blocker | Response |
| --- | --- |
| Browser appears logged out despite visible session | Continue API/CLI work; prove explicit profile/window only if a classified browser-only action remains |
| Portal `/apps` is blank | Use API state; diagnose the portal only if a classified browser-only action remains |
| Capability/profile mismatch | Align App ID, entitlements, profile, settings; rebuild |
| Unsigned archive passed a preflight skip | Quarantine the build. Remove the skip, export a signed IPA locally, read effective entitlements from that IPA, hash it, and upload only those validated bytes. |
| Direct export/upload leaves no inspectable IPA | Stop before upload; split local export/validation from upload so the exact final artifact is auditable. |
| TestFlight launch traps while creating a capability service | Treat missing/mismatched effective entitlements as the primary hypothesis; compare the submitted crash stack with the final IPA and profile rather than trusting source settings. |
| Xcode reports `No Accounts` during archive/upload | If automatic archive truly requires account-managed development profiles, switch to target-scoped manual App Store profiles; export locally and upload with an approved API key. Do not register a device or globally override package signing as a workaround. |
| Keychain prompt loop | Stop and use dedicated keychain/one authorization window |
| Processing delay | Poll boundedly; do not duplicate upload |
| Build number used | Increment, rebuild, and upload with approval |
| Missing Compliance | Inspect binary, answer accurately, persist matching declaration |
| Validation rejection | Fix concrete icon/plist/extension/privacy/entitlement error |
| API 401/JWT rejection | Validate key pairing, Issuer/Key IDs, clock, claims, and token lifetime without exposing values; do not switch to browser |
| API 403 | Treat as role/scope boundary; select an already approved matching API profile or report `BLOCKED_BY_API_PERMISSION`; do not silently use a broader browser identity |
| Internal tester absent or ambiguous | Check the project binding and existing accepted App Store Connect users; ask only when no single valid recorded identity can be resolved |
| Tester sees developer registration | Remove wrong internal/user invite; use External Testing |
| External setup requires beta information | Fill known facts; request missing required data |
| Final Beta Review button reached | Stop unless that submission is explicitly approved |
| Screenshot disappears | Check Apple format/dimensions and asset-upload API state; inspect browser file access only for a classified UI fallback |

## Completion Evidence

- Signed archive, profile, entitlements, Bundle ID, team, version/build match.
- The locally validated final IPA hash matches the artifact passed to the upload
  command; no unsigned-preflight or direct-upload-only bypass was used.
- Upload result and processed build readback are recorded.
- Upload, build polling, compliance, groups, and tester state used API/CLI for
  every currently supported operation; any UI step records its exact exception.
- Export compliance is resolved accurately.
- Intended group/build mapping and tester eligibility are proven.
- At least one intended target device/account can install when usable delivery
  is the goal, or the exact pending acceptance/review blocker is named.
- Every external mutation has approval and post-write verification.
- No secret or unauthorized source-control/release mutation occurred.
