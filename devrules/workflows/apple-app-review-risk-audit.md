---
description: Standalone and composable App Store review-rejection risk gate.
ownership: shared
governs: agent
activation: explicit
enforcement: gate
decision_owner: user
side_effects: local
---

# Apple App Review Risk Audit

Use this workflow when the user asks for an App Store rejection-risk review,
pre-submission risk gate, or a repeatable audit after another full audit has
already completed. For an end-to-end launch, keep
`apple-app-store-launch.md` as coordinator and consume this gate's receipt.
For a repository-wide code and architecture audit, use
`full-repository-audit.md` as coordinator and consume this workflow's receipt
without copying its controls.

In the default Apple delivery sequence, candidate-stage review risk starts only
after the full-repository audit has closed on the current source binding. It
returns its own receipt to the lifecycle and never starts Apple Launch. A
missing or stale receipt discovered by Launch is a handoff back here, not
permission for Launch to absorb this audit.

## Contract

One normalized catalog, one project plan, one fact scan, and one audit engine
produce one narrow receipt. Never duplicate all 96 controls into a project
checklist or parent workflow.

```mermaid
flowchart LR
  C["Stable 96-control catalog"] --> A["Review-risk audit engine"]
  P["Project applicability and decisions"] --> A
  S["Static and heuristic scan facts"] --> A
  A --> R["Signed-by-content review-risk receipt"]
  R --> I["Standalone decision"]
  R --> L["Apple Launch Kit G1/G3/G5/G6/G7/G8/G9"]
  R --> F["Project full-audit adapter"]
```

## Stages

- `baseline`: run during development. Deterministic or heuristic controls that
  are required at baseline must be resolved; later runtime/provider decisions
  may remain explicit drafts.
- `candidate`: bind the audit to the frozen source candidate. All high-risk
  controls required by this stage need current evidence or an evidenced N/A.
- `submission`: require every applicable control, provider readback, metadata,
  review reproducibility, policy freshness, and evidence freshness to pass.

Allowed statuses are `passed`, `blocked`, `awaiting_decision`, `stale`,
`draft`, and `not_applicable`. N/A without rationale and evidence is invalid.
Unknown state blocks only the protected transition whose stage includes the
control.

## Rejection Remediation

Anchor the work to Apple's actual message and the user's current scope.
Separate requested information and confirmed findings from prevention
reminders, independent policy risks, user-requested quality work and tooling
failures. A rejection does not reopen a completed repository audit or authorize
unrelated UI changes; bind every production change to the rejected clause, an
applicable defect or an explicit user correction, and compare visible UI and
interaction against the accepted baseline.

### Binding Rules

These rules are binding because their earlier advisory form did not stop a
43-day, 1e8-token loop on a 2.1 information request that was later closed in
about one working day by the sequence below.

- **Source every blocker.** Record `source: apple` (quote the message or
  clause), `source: user` (the user's words) or `source: internal`. Only
  `apple` and `user` blockers may hold the resubmission transition; `internal`
  ones are risk notes the user may promote. Exact-candidate hash binding,
  hash-bound provider approval and owner or native-speaker sign-off are
  internal unless Apple or the user asked for them.
- **Information Needed fast path.** For 2.1 Information Needed the deliverable
  is one answer per numbered question, the requested attachments, and
  resubmission of the same build unless a confirmed defect requires a new one.
  The review-risk catalog runs advisory on this path. Choose the remedy before
  creating another build; Apple accepts the same build after the information
  is supplied ([Reply to App Review messages](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/reply-to-app-review-messages/)).
- **Human shortcut first.** When a step needs the owner for about ten minutes
  or less (a device passcode prompt, unlocking, choosing a file in a native
  dialog, signing in, tapping Install in TestFlight), ask for it on the first
  blocked attempt with exact steps. Automation for that step is never the
  critical path.
- **Budget checkpoint.** At intake estimate active work separately from Apple
  processing and owner availability. For an already-tested app with an
  information-only rejection use hours to one working day as a planning target.
  When active work reaches twice the estimate while an `apple` or `user`
  deliverable is open, stop and give the user one screen: what closed, what
  remains by source, the cheapest path and a cut-scope option.
- **Progress is a closed deliverable.** Another scan, hash refresh, cached
  readback, receipt or identical blocker count is not progress. Name the next
  missing deliverable and the acceptance fact the next action can change; when
  nothing can change it, report the missing input once and wait. A stale
  observation is revalidation work, not a new defect. Several controls waiting
  on one recording are one work item. A partial local pass must not close the
  whole batch: report local checks, provider changes and distributed-build
  proof separately.
- **Retry the diagnosed cause.** A device becoming unlocked does not repair a
  failed XCTest reverse channel, and a new task ID or timestamp is not a new
  attempt. Driver bootstrap failures are evidence gaps, not app failures.
- **Commit checkpoints.** Commit accepted source at each milestone and map every
  uploaded build number to a commit or tag.
- **Reuse authorization.** An explicit approval for the same action and target
  carries across resumptions; reply, submission, release, availability and
  pricing changes still need the user's explicit confirmation each time.

### Proven Resubmission Sequence

1. List Apple's numbered requests as `apple` deliverables; confirm which build
   is selected on the version page.
2. **Recording.** Record the selected build on a physical device in one
   continuous take that starts at app launch (no Home Screen, other apps,
   notifications or personal data). Cover the core flow, the purchase screen
   with terms and links, the App Store purchase sheet (cancel it) and any
   permission prompt, in the same UI language as the reply. Trim only;
   captions, title cards and edited-in UI are not required. Blur the tester's
   Apple Account line. Mechanics: drive the installed build with XCTest and
   record over USB with QuickTime (`ios-physical-device-testing.md`).
3. **Reply and Notes.** Answer each numbered question in the Resolution Center
   reply with the recording attached, and put the same answers, shortened, in
   App Review Information Notes, which Apple's message asks for. Use
   reviewer-facing language only; no internal control IDs, receipts or tool
   states. Attach the recording to App Review Information too.
4. **Provider steps in the browser.** Save Notes, attach files, send the reply
   and press Update Review / Resubmit to App Review only after the user
   confirms each outward action. The native file dialog needs the owner; App
   Store Connect blocks page-script uploads. Sizes marked `Using 6.9" Display`
   are edited in Media Manager. Subscription levels are locked while the
   subscriptions sit in an unresolved submission, and stay locked until the
   version is released; change them afterwards. Read back that every submitted
   item shows Waiting for Review.
5. **Before release (Pending Developer Release).** Check platform availability
   against the decided scope (turn off Apple silicon Mac and Apple Vision Pro
   distribution when the product is iPhone/iPad only), territories and any
   China mainland ICP decision, active Free and Paid Apps agreements, approved
   IAPs and subscriptions, reachable privacy/terms/support URLs, and the
   release option. Release only after the user confirms.
6. **After release.** Apply deferred provider changes (for example subscription
   levels), localized media, and the follow-up list recorded at resubmission.

### Persistent Provider States

For a state such as `IN_REVIEW` or Pending Developer Release, identify the
affected resource, field-specific editability and the supported exit transition
through the provider owner; distinguish a local executor restriction from an
observed remote one, and do not wait for an unidentified automatic transition.
Withdrawal, external contact and resubmission keep their own authority.

## Execution

1. Initialize or reuse the release-scoped plan.
2. Scan repository and Apple project facts.
3. Review inferred applicability; never silently accept it as a legal or
   product conclusion.
4. Record manual, runtime, provider, and legal decisions with evidence.
5. Render the full matrix and remediation queue.
6. Audit at the requested stage and consume the receipt.

Use the commands and paths in
`../templates/ops/apple-app-review-risk/README.md`.

When a project or audit claims full Guideline coverage, first capture the
numbered clause IDs from Apple's live public DOM and compare that dated
snapshot with a normalized text surface. Run
`apple-app-review-guideline-coverage.mjs check` against only the matrix Clause
column; a content-reader success, prose mention, or child-clause range does not
implicitly cover a missing parent clause. Preserve every cross-reader omission
in the snapshot and refresh it whenever Apple's page or stated update date
changes.

### Applicability Before Obligation

A catalog entry, platform recommendation, or useful QA technique is not by
itself a release obligation. Before a manual or runtime control may block a
stage, name all three of these inputs in the project plan:

- the shipped capability, claimed behavior, entitlement, dependency, region,
  or reviewer path that triggers the control;
- the current policy, provider requirement, or product-specific risk that
  makes the control material; and
- the exact protected transition and the evidence proportionate to that risk.

Network laboratories, fixed-duration energy runs, expanded device matrices,
native-speaker review, and similar checks remain guidance when those inputs do
not make them applicable. Do not promote them into universal candidate or
submission blockers merely because they appear in a broad platform checklist.
When the trigger is real, the normal fail-closed rule still applies: provide
current evidence or record `not_applicable` with rationale and evidence.

Treat every `not_applicable` result as a claim that must survive a trigger
search. Inspect shipping source, entitlements, Info.plist capabilities,
registered document and URL types, dependencies, binary contents, and provider
metadata before accepting N/A. If any trigger is present, remove N/A and bind
the clause to proportionate source, candidate, runtime, or provider proof. In
particular, a registered document type or file-open path activates Guideline
2.5.15 even when the app has no custom general-purpose file browser.

### Required, Risk, and Advisory Findings

Classify every review finding before it can affect a protected transition:

- **required:** a current Apple policy, required provider field, entitlement,
  legal obligation, or deterministic contradiction in the submitted candidate
  makes the item mandatory;
- **risk:** the candidate is truthful and functional but a reachable reviewer
  path, declaration gap, sensitive-data use, or policy ambiguity creates a
  plausible rejection risk that needs an explicit disposition; or
- **advisory:** the material improves reviewer context or general QA but is not
  universally required for the app being submitted.

Only `required` findings block by default. A `risk` finding blocks only when
the project plan names the applicable trigger, protected transition, and
proportionate evidence. An `advisory` finding is never silently promoted to a
gate; record it as a recommendation or an evidenced N/A.

For protected-resource purpose strings, reconcile every shipped trigger of the
API with the resolved string in the archived candidate. The string must clearly
and completely explain why access is requested, but it need not advertise or
enumerate every minor feature. A concise umbrella explanation may cover several
related uses. If a secondary, optional use is omitted while the current string
still truthfully describes the primary use, rate the gap from reachability,
data sensitivity, and reviewer impact instead of automatically calling it high
risk. Source guidance:

- [App Review Guidelines, section 5.1.1](https://developer.apple.com/app-store/review/guidelines/)
- [NSCameraUsageDescription](https://developer.apple.com/documentation/bundleresources/information-property-list/nscamerausagedescription)

Review notes and a demo account are required when App Store Connect or the
shipped login path requires them. For a new-app submission, or after Apple has
requested information under Guideline 2.1, the complete review-information
package is also required: a recording captured on a physical device running
the latest stable OS, exact tested device/OS/build coverage, product purpose
and audience, setup and access instructions, external-service dependencies,
regional differences, regulated or protected-material authorization, and IAP
value plus navigation. Every not-applicable answer must be explicit. Preserve
the recording and device evidence against the exact candidate; a Simulator
recording cannot satisfy a physical-device request.

For new apps, this complete package is the devrules preventive quality
baseline, not a universal Apple requirement for a latest-OS video or this exact
questionnaire. Apple's actual request and applicable policy remain distinct
from that baseline. Prepare reusable purpose/access/services/regions/rights/IAP
answers early; attach candidate facts and the recording at their evidence stage.
Do not copy another app's answers, N/A conclusions, or legal attestations.

For an ordinary update without either trigger, those additional materials are
advisory unless the app has a corresponding dependency or regional difference,
the flow is difficult to reproduce, special hardware or setup is required,
App Store Connect marks the field as required, or Apple asks for it.

Age-rating closure expires when the shipped content/capabilities, questionnaire
schema, supported OS presentation, targeted regions, or Apple's rating system
changes. Reconcile the exact candidate against every current capability
question, including UGC, social-media discovery/amplification, under-13 social
restrictions, messaging/chat and advertising when those questions are present.
Then read back both the saved answers and every provider-derived rating needed
for the current and earlier supported OS presentations and relevant regional
systems. Source absence can support a truthful answer; it cannot prove the form
was saved or the derived ratings are current. An expired rating label, an
unanswered new question, `Unrated`, or a derived-rating mismatch blocks M09.

App Store Connect version localizations do not prove that the subscription
group, subscriptions, or IAP products are localized. When the release declares
a commerce-localization policy, read back every product and group locale
independently; English fallback is evidence of fallback, not coverage. An
explicitly narrower owner policy may make B13 not applicable, but silence may
not. Treat App Accessibility the same way: an unconfigured surface must be
recorded as an explicit release decision. When current Apple policy permits
non-publication and the owner explicitly omits the labels for this release,
record an evidenced N/A for publication-only M12 obligations and reconcile
dependent checklists. Do not keep label-publication or specialist-approval
tasks as blockers for that omitted action. This does not waive shipped
accessibility requirements or existing public claims; unknown applicability
is not N/A. A configured nutrition label
must claim only features proven on the exact candidate. Provider presence,
`Get Started`, or a Simulator-only accessibility check cannot close M12.
When publication is selected or required, use the candidate's
`devrules apple accessibility audit --stage submission`
receipt to separate a structurally complete draft from a publishable response;
neither source inspection nor an automated accessibility audit may self-promote
to exact-candidate physical or provider evidence.

Treat paid gating or marketing of built-in capabilities and Apple services,
including iCloud storage or sync itself, as a Guideline 4.10 business-model
risk. A paid app may add original product value around an Apple service, but
the service or built-in capability must not itself be what the user purchases.

If a binary is already submitted and a newly found item is neither a confirmed
policy violation nor a critical product/privacy defect, do not infer authority
to withdraw it. Record a conditional next-version follow-up and monitor the
current review. Withdrawal and resubmission remain separate provider mutations
that require explicit authorization.

## Automation Boundary

Static checks may inspect source, plist files, entitlements, privacy manifests,
package manifests, embedded frameworks, and an explicitly supplied app/archive
artifact. Heuristics must say `needs review`, not `violation`, unless the
evidence is deterministic.

Runtime claims require device/OS/network evidence. Provider claims require
App Store Connect or other authoritative readback captured by an approved
provider workflow. Preserve the original observation time and provenance:
rewriting a cached registry into a new report does not make its provider facts
fresh. Distinguish report generation from external observation. If a current
remote fact is needed but cannot be read, mark it unknown and name the missing
query; do not assert either remote readiness or a current remote blocker from
the local cache alone.

Legal, medical, gambling, rights, age-rating, Kids, reader,
enterprise, and business-model decisions require their named human owner.
Ordinary translation, metadata consistency, and document-completeness reviews
may be performed by an agent unless the user or an applicable requirement
explicitly requires a human. Do not turn a quality-review role into a dependency
on an unavailable human specialist. Agents may check consistency and draft
answers, but may not invent rights, credentials, regulated facts, or attestations.

## Parent Integration

Apple Launch Kit consumes a current candidate/submission receipt and maps
findings back to existing gates:

- product utility and review discoverability: G1/G8/G9;
- metadata: G3;
- privacy, legal, SDK, security: G5;
- payments: G6;
- binary and source: G7.

Do not add G11. A project full audit may consume the same receipt through a
local adapter, but must not invoke `devrules audit --strict` as a substitute:
that command validates devrules template/adoption content, not the product.

## Full-Audit Handoff

A completed local full audit and an App Review risk audit protect different
transitions. Keep their ledgers and verdicts separate.

- Reuse current local build, test, runtime, security, and privacy receipts when
  their dependency digests are unchanged. Do not rerun them merely because the
  review-risk stage advanced.
- Treat `baseline`, `candidate`, and `submission` as this workflow's policy
  stages, not additional numbered phases of the full code audit.
- Bind candidate controls to product inputs and the exact release candidate.
  Audit documents, devrules, ledgers, and generated evidence may refresh the
  control-plane receipt, but do not create a new product candidate unless they
  can enter or change the product artifact.
- A changed product input invalidates the dependent local and review-risk
  receipts. A changed provider fact invalidates only controls that depend on
  that provider readback.
- Pending legal, metadata, provider, device, or submission evidence blocks its
  protected Apple transition, not the already accepted local code audit.

Last updated: 2026-09-05
