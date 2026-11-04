---
description: Manage rapid TestFlight build iteration, device QA, release-candidate selection, and explicit formal-release approvals.
ownership: shared
governs: release
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# Apple TestFlight Release Control

Use this workflow when an Apple app is iterating through multiple TestFlight
Builds before one exact Build is selected for a formal App Store version.

Read-only planning that merely mentions TestFlight does not activate this
execution coordinator. Follow `docs/apple-verification-stages.md` for selecting
current verification evidence; explicitly requested existing-state inspection
remains read-only. During beta, small changes still use focused host/Simulator
or development-device checks. Batch meaningful accepted changes into Builds
under the existing upload authority rather than uploading every local edit.
Exact distributed-Build QA remains mandatory for its own candidate claim.

## Authority Boundary

- The shared devrules template owns this workflow, CLI, state schema, rendering,
  and approval rules.
- This workflow is the sole coordinator from an accepted Beta Entry Gate
  through Build 1..N iteration, exact-Build device QA, and formal candidate
  selection. `apple-app-store-launch.md` does not approve or coordinate the
  ordinary beta loop; it consumes the promoted candidate later.
- Each application repository owns only its instance state under
  `docs/testflight/`, generated test views, defects, evidence, and release
  candidate records.
- A project-specific pilot never becomes the authority for the shared
  capability. Promote reusable behavior to the mutable devrules source first,
  release it, and then apply it to projects through template convergence.
- TestFlight Build numbers and public marketing versions are separate
  identities. Many increasing Build numbers may test one marketing version.
- Selecting Build 19 for `1.0.0` binds that exact marketing version, Build,
  commit, Apple Build ID, IPA hash, QA evidence, and reviewed materials.

## Beta Entry Gate

Do not initialize a new product's first TestFlight delivery merely because it
builds, archives, has signing material, or has a demo. Before the first upload,
consume the project-native Beta Entry acceptance defined by
`product-development-lifecycle.md`. It must prove the approved beta scope's
core module matrix and primary journeys are complete, required local and
Development/Sandbox behavior passes, no P0/P1 defect remains, and the exact
first Build upload is explicitly authorized.

Adopting an already-uploaded historical Build through `init-current` records
provider reality; it does not retroactively prove the Beta Entry Gate. Mark the
adopted baseline as historical and close any missing entry evidence before the
next replacement upload. Missing Beta Entry evidence blocks packaging/upload,
not safe local fixes or TestFlight registry reconciliation.

Beta Entry explicitly excludes store posters, listing metadata, Production
deployment, full-repository audit, App Review submission, and public release.
The first internal Build is a `Beta Entry Candidate`, never a formal release
candidate by implication.

## Initialization From An Existing TestFlight Build

When the project already has submitted Builds, initialize with
`init-current`. Treat the current known Build as the first managed record:

1. Record known app identity, marketing version, Build number, TestFlight
   distribution status, QA status, Apple Build ID, IPA hash, and source commit.
   Record one stable lowercase `candidateIdPrefix` such as `product-ios`; it
   binds device receipts, assurance artifacts, and later promotion to the same
   candidate namespace. Existing schema-v1 state without this field retains
   the historical platform-only prefix for compatibility.
2. If the historical source commit is unknown, keep it `null`; never invent
   provenance. Record the current repository commit separately as the
   comparison baseline for the next managed Build.
3. Do not reconstruct or guess older Build history. The state records that
   history before the first managed Build is intentionally outside scope.
4. Never overwrite an existing state file. Correct it through a reviewed
   migration or explicit state edit with audit evidence.

Example:

```bash
devrules apple testflight init-current \
  --repo <repo> \
  --input devrules/templates/ops/apple-testflight-release-control/init-current.example.json
devrules apple testflight init-current \
  --repo <repo> \
  --input <reviewed-project-input.json> \
  --apply
```

The template example contains placeholders and is not directly project truth.

## High-Speed Build Loop

For each replacement Build:

1. Commit the exact product source. Keep generated TestFlight views outside the
   source delta.
2. Prepare the next globally increasing Build with a concise reviewed summary,
   structured changes, focused device tests, steps, and expected results.
   Failed/blocked tests and open defects automatically carry into the next
   Build as regression checks.
3. Render and review the current device-testing panel before packaging.
4. Follow `templates/ops/testflight-packaging.md` for archive, exact-IPA
   validation, upload-specific approval, processing, compliance, and
   distribution readback.
5. Record the exact Apple Build ID, IPA SHA-256, distribution state, and
   readback time.
6. Run `ios-physical-device-testing.md` for the exact distributed Build. Prefer
   its repository receipt over a parallel hand-written QA input:

   ```bash
   devrules apple testflight record-qa \
     --repo <repo> \
     --receipt docs/testflight/device-sessions/<receipt>.json
   ```

   The import validates candidate ID, platform, version, Build, commit, Apple
   Build ID, IPA hash, distribution, bundle ID, and team ID before reusing the
   existing QA state machine. The reviewed legacy `--input` form remains
   available for migrations. QA is `passed` only when every applicable test
   passed.
7. Fix findings and repeat with the next Build. Do not change the marketing
   version merely to retry TestFlight.

All mutating commands default to dry-run and require `--apply`.

## Internal Distribution Completion Contract

TestFlight delivery is not complete when a Build is merely uploaded or shown as
`Testing` in a portal. The coordinator must close the provider loop for the
exact project and Build before reporting success. A request such as “submit
this TestFlight Build to the internal testing group and send the invitation”
is one bounded project-scoped authorization: it covers the existing internal
group, the recorded/sole accepted tester, and a required invitation repair for
that Build. Do not make the user repeat those routine steps in the portal.
It does not authorize account-wide roster changes, external testing, public
links, Beta App Review, or App Review.

For every internal Build, the provider execution leaf returns a structured
readback containing:

1. the exact Apple account/team, App Store Connect app ID, Bundle ID, platform,
   and project binding;
2. the exact Build number/Apple Build ID, processing/compliance state, and
   source/artifact identity;
3. the selected internal group ID/name, `isInternalGroup`,
   `hasAccessToAllBuilds`, and the Build's current group assignment;
4. the selected tester's provider resource ID and current membership state,
   without persisting or printing the email address; and
5. the invitation state (`accepted`, `invited`, `resent`, `awaiting-build`, or
   a concrete blocked state) after a final provider readback.

The required order is:

1. Read the project Apple binding and account automation profile before any
   provider write. A missing or ambiguous target blocks only provider
   mutation; it must not be silently guessed from a browser tab or CLI default.
2. After the Build is processed, read the stable internal group and tester. If
   the current task explicitly requested internal invitation, create the
   missing project-scoped group/member through the approved provider lane;
   otherwise stop and report the missing approval. The account-wide
   `apple internal-testers sync` command is reserved for an explicit request to
   update the roster across every current app and must not be used as a hidden
   substitute for project binding.
3. Reuse the existing verified group and assign the exact processed Build. If
   the group is automatic, verify automatic distribution; otherwise verify the
   explicit Build-to-group relationship. Do not claim distribution from group
   existence alone.
4. Read the tester/invitation state back. If the provider reports a canceled,
   expired, revoked, or otherwise failed invitation and the current task
   already authorized internal invitation, perform one bounded provider resend
   and read it back again. Never loop, remove/re-add a member, or ask the user
   to repair an API-supported invitation manually. If the state remains
   blocked, return the exact provider reason and stop.
5. Record the readback in the project TestFlight evidence. Completion requires
   the target, Build, group assignment, tester membership, and invitation
   evidence together. `upload accepted`, `Build Testing`, or a browser screen
   by itself is an incomplete result.

Reruns are idempotent: reuse the exact target/group/tester, leave accepted
members alone, and repair only a provider-reported failed invitation. A Build
that is not yet available for testing is `awaiting-build`, not an invitation
failure; resume the same contract once processing completes.

## Formal Release Gates

`promote` prepares an exact release candidate; it does not submit or release
anything. Promotion happens only after the beta is declared complete, the
local full-repository audit and candidate-stage App Review risk audit have
closed against the audit-clean source, and any audit correction that changed
product inputs has returned through a new exact TestFlight Build/device-QA
cycle. Promotion requires:

- the optional input `candidateId`, when supplied, exactly equals
  `<app.candidateIdPrefix>-<releaseVersion>-<buildNumber>`;
- the Build marketing version exactly equals the intended public version;
- TestFlight distribution and passed device QA;
- exact commit, Apple Build ID, and IPA hash;
- no open S0/S1 defects;
- every remaining S2/S3 defect referenced in known limitations;
- hashed release material references;
- explicit user confirmation of candidate selection.

Formal release has four independent user-owned gates:

1. `candidate-selection`
2. `materials`
3. `review-submission`
4. `store-release`

Each approval records `confirmedBy: "user"`, confirmation time, and an evidence
reference. Approval is bound to the candidate material fingerprint. Changing
the Build, notes, limitations, or material bytes invalidates downstream
approval. `store-release` additionally requires current App Store provider
readback for the exact Build.

No Agent statement, passing test, TestFlight upload, or prior approval
authorizes App Review submission or public release. The user must explicitly
say to perform the formal release, review the generated package, and confirm
the applicable gate before any external mutation.

## Project Artifacts

The default project instance is:

```text
docs/testflight/state.json
docs/testflight/INDEX.zh-CN.md
docs/testflight/builds/<build>.md
docs/app-store/releases/<candidate>/release-review.zh-CN.md
```

`state.json` is authoritative. Markdown files are deterministic review views
and must not be hand-edited.

## Verification

```bash
devrules apple testflight status --repo <repo>
devrules apple testflight audit --repo <repo> --stage registry
node devrules/scripts/apple-testflight-control-selftest.mjs
```

Before App Review submission, audit `submission`. Before public release, audit
`release` and continue through `apple-app-store-launch.md` plus
`apple-developer-api-automation.md`.
