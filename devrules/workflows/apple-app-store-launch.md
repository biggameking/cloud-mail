---
description: Apple App Store launch workflow for a formal release candidate's positioning, materials, provider assembly, review, promotion, and live verification.
ownership: shared
governs: external_service
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
---

# Apple App Store Launch Workflow

Use this workflow after a formal release candidate exists, or for an explicitly
requested local-only preparation pass, to coordinate product positioning,
first-run/onboarding launch acceptance, screenshots, Bundle ID registration,
App Store Connect, App Review, ASO/AEO, capabilities, pricing, regions,
signing, submission, promotion, and live verification.

Do not use this workflow for early product implementation, a demo, the first
Internal TestFlight Build, or ordinary Build 1..N beta iteration. Those stages
remain under `product-development-lifecycle.md` and
`apple-testflight-release-control.md`. Apple Launch consumes the promoted exact
Build and current specialist receipts; it does not approve the beta loop.

Read the project entry, `always-readme.md`, and workflow-management rules first.
Run against the concrete repository, not a workspace parent selected only by a
runtime locator. Initialize/sync local devrules first when absent.

Before creating, reusing, rotating, or removing Apple identifiers, credentials,
products, or integrations, run
`developer-service-configuration-governance.md`. Apple remote work activates
the provider-scoped managed registry; maintain its non-secret
developer-services inventory as the canonical cross-provider map.

For every Apple Developer or App Store Connect read/write, run
`apple-developer-api-automation.md`. It owns account/project identity, `.p8`
references, API/CLI-first execution, and bounded browser fallback.

For every Apple product naming, listing-material, localization, pre-submission
metadata, or post-launch discovery pass, run `apple-app-store-aso.md`. It owns
the ASO intent map, field roles, locale keyword portfolio, conversion
experiments, and measurement discipline. This launch workflow remains the
coordinator and the release launch plan remains the only approved field source.

For screenshot-poster composition, custom product-page visual campaigns, or an
App Preview, run `apple-app-store-product-page-creative.md`. It owns the local
creative brief, feature-evidence story, asset capture/generation ledger,
first-three conversion contract, visual-system and thumbnail/full/contact-sheet
acceptance. Return accepted assets here for candidate binding; do not duplicate
its creative rules inside the launch coordinator.

Before the `submission` transition, the coordinator runs a completeness
preflight over candidate-bound product-acceptance, full-repository-audit, and
ASO assurance receipts; the App Review risk receipt; canonical
`docs/testflight/state.json` at candidate stage; and at least one passing
exact-build physical-device receipt imported into TestFlight QA. Reuse every
current passing receipt. Treat each missing, stale, or failed receipt as active
blocking work owned by its specialist workflow. The launch run must stop that
transition and emit a receipt-bound handoff; it must not perform full-repository
audit, product acceptance, App Review risk audit, TestFlight iteration, or
physical-device QA inside the launch workflow. A parent Agent may automatically
dispatch a safe specialist handoff under the already-authorized scope, but the
specialist retains its own goal, evidence, done gate, and receipt. Rerun Apple
Launch only after that receipt is current. Do not duplicate verdicts as
hand-maintained launch-plan flags.

When this workflow is the parent coordinator, G9 and the release-action
approval are the only final owner prompts. Consume TestFlight candidate/QA
evidence without additionally requiring its standalone `review-submission` or
`store-release` approvals.

Rendering the candidate produces `submission-readiness-receipt.json` and the
Chinese owner-facing `submission-review.zh-CN.md`. A ready aggregate is still
local evidence: it never performs or authorizes upload, App Store Connect
changes, Add for Review, Submit for Review, or public release.

## Stage-Aware Coordination

### Plain-Language End-To-End Intake

A request such as "the product is ready; run the store submission process"
selects this coordinator when current repository evidence establishes an Apple
target. Resolve the platform, app identity and existing release plan from the
project before routing; carry those observed facts into a context-qualified
query without rewriting the user's scope. A bare platform-neutral request is
not evidence of an Apple target. Resolve genuinely ambiguous platforms once;
non-Apple stores remain with their own release owner.

Treat a product being "ready" as an intake assertion to verify, not proof that
a formal candidate or all receipts already exist. Enter preparation, reuse
current acceptance, and hand only missing work to its owner. Use one release
plan parameterized by platforms, locales, regions, account/data model,
monetization and applicable capabilities. Another app supplies new facts to
this same workflow; it does not require an app-specific workflow copy.

A full launch request owns this prerequisite order: code assurance, then
product acceptance, then App Review checks and the launch deliverables below.
For code assurance, use `full-repository-audit.md`: no completed full baseline
means the first comprehensive audit; an existing accepted baseline means
unchanged reuse or delta/impact review, never automatic full re-audit. Its
pre-audit committed/pushed Git checkpoint and accepted-delta history are part
of this request. Product acceptance uses the same reuse principle through
`product-acceptance.md`. These handoffs stay inside the authorized parent task;
the user need not separately request or restart either workflow.

Resolve scope before choosing the starting point:

| Existing evidence | Next work |
| --- | --- |
| No completed full code audit | Checkpoint source remotely, full code audit, product acceptance, then review checks |
| Full audit exists; code changes remain | Audit changes and their impact, then only affected/missing product acceptance |
| Code assurance current; product acceptance missing | Product acceptance, then review checks |
| Both accepted; no affected change | Reuse both and continue at review checks |
| Both accepted; a bounded change remains | Incremental code review and affected journeys, then resume the existing launch plan |

Local code/product acceptance precedes App Review evaluation. Account identity
and build-environment preflights may support those checks, but missing final
store metadata or distributed-build evidence must not create a circular
prerequisite. Candidate-bound receipts still require truthful revalidation when
the final build becomes available. A request limited to materials, one defect,
or rejection response does not inherit this first-full-audit scope.

The coordinator carries the request through these deliverables:

1. Identify the app/account and requested endpoint; retain existing decisions,
   credentials references and authorizations.
2. Complete or reuse code assurance and product acceptance in the order above,
   then review applicable App Review policy; repair actual gaps in scope while
   preserving accepted UI and behavior.
3. Prepare listing/localizations, screenshot story, privacy/legal declarations,
   commerce configuration and reviewer instructions from verified product facts.
4. Reconcile accepted fixes, source and build identity; obtain the correct
   signed candidate through the TestFlight owner.
5. Verify installation and applicable real-device, cloud and purchase flows;
   collect final screenshots and required reviewer recording against that build.
6. Reconcile provider fields and delivered materials, then present one concrete
   final review package and only the decisions that remain genuinely unresolved.
7. Perform the authorized submission, read back its real state, and handle any
   information request or rejection through the existing remediation branch.
   Public release remains a distinct authorized endpoint.

These are dependencies inside the existing stage model, not seven additional
gates or sequential full audits. Independent preparation can overlap. Continue
automatable work under current authority; combine unavailable device/UI work
into one precise handoff with installed identity, steps and expected evidence.
"Run the workflow" never promises host capabilities that are absent or grants
unrequested public release. Report the missing deliverable and next action,
not internal command lists or recurring unchanged check counts.

After a rejection, use the
[rejection-remediation contract](apple-app-review-risk-audit.md#rejection-remediation)
to scope the existing plan before coordinating these stages. Carry forward
current upstream acceptance; group shared missing deliverables and complete
independent preparation instead of reopening the full launch on every resume.
The final submission gate remains unchanged.

Scale the work to the requested transition without weakening the final launch:

- **Preparation or materials:** Produce the requested positioning, listing,
  localization, screenshots, legal inventory, or other stable launch assets.
  Load only the specialist owners needed by that deliverable. A materials run
  may identify later missing evidence, but it must not claim submission
  readiness or force unrelated code, TestFlight, device, or provider work.
- **Candidate:** Enter only after TestFlight control has selected the exact
  tested Build and the candidate-bound product acceptance, full repository
  audit, App Review risk, TestFlight, and exact-Build physical-device receipts
  are current. Freeze that binding and complete launch-owned material/ASO work;
  missing upstream receipts cause a handoff, not in-workflow remediation.
- **Submission:** Run the complete G0-G9 preflight. Every open item must name
  its owning workflow and either expose a safe automatic handoff or remain an
  explicit blocker because it needs hardware, external state, a user decision,
  or separately authorized provider action. The submission transition remains
  blocked until the owning workflow returns a current receipt.
- **Live:** After approved submission and release actions, verify only the
  affected provider/readback boundary plus G10. Preserve current local
  specialist receipts unless one of their bound inputs changed.

The coordinator may execute safe launch-owned machine checks and rendering
within the user's requested launch/readiness scope. Safe substantive work owned
by another workflow is a `specialist-handoff`, not a shell command disguised as
completion. It must stop at retained external-write, credential,
legal/financial, destructive, physical-device, or owner-decision gates. A
changed dependency reopens only the smallest affected owner and then the
aggregate gate; it does not restart the entire launch workflow by default.

For any replacement Build, packaging, upload, processing, tester-group, or
TestFlight work, leave Apple Launch and hand back to
`apple-testflight-release-control.md`. That coordinator alone may load
`../templates/ops/testflight-packaging.md`; its returned exact-Build receipt is
then consumed here.
During product intake, identify whether subscriptions, IAP, digital goods,
cross-platform entitlements, paywalls, or an existing RevenueCat integration
are in scope. Only then route once to `revenuecat-integration.md` for the Apple
suitability or implementation lane. A generic new-app request keeps provider
selection deferred without loading a RevenueCat-specific workflow. If
RevenueCat is already the parent coordinator, do not invoke it again; return
Apple launch/readiness results to it.

This workflow owns product/release decisions, metadata truth, launch readiness,
and submission sequencing. It does not own Apple authentication/execution,
cross-provider registry policy, RevenueCat implementation, local build
diagnosis, or macOS prompt handling. Load each applicable owner once and return
to the selected parent instead of recursively re-entering workflows.

## Contract Card

- **Trigger**: A formal release candidate plus product positioning,
  first-run/onboarding, screenshots, Bundle ID registration, App Store Connect,
  App Review, ASO/AEO,
  capabilities, pricing, regions, signing, or launch promotion.
- **Inputs**: Project entry guidance, a concrete repository, the project Apple
  binding via `apple-developer-api-automation.md`, and the product/account/data
  facts applicable to the requested launch transition.
- **Hard gates**: G0-G10 derived evidence gates; App ID registration, first
  build upload, first internal-group creation, tester invitation, notification
  changes, pricing/region save, Beta Review, and App Review submission each
  require the exact action explicit or separately approved; never
  commit/tag/push unless explicitly asked.
- **Key commands**: `devrules apple launch init|scan|render|audit`.
- **Done when**: Completion criteria pass: explicit decisions, readback after
  every external mutation, current launch plan fingerprint, TestFlight
  evidence, submission separately approved.
- **Escalate/stop when**: Product/compliance/irreversible decisions, unproven
  browser context, or the first credential prompt/auth failure.

## Operating Contract

Apple launch work combines product, marketing, compliance, identity, signing,
and irreversible external effects.

- Require a current approved iOS account/data decision before capability
  choices only when persistence, iCloud, login, ownership, recovery, deletion,
  migration, or another persistent user-data boundary is in scope. Run
  `ios-account-data-architecture.md` when that affected decision is
  missing/stale; do not block an unrelated launch task on a ceremonial artifact.
- Settle brand/search positioning before registering identifiers or finalizing
  store metadata.
- Treat App Store screenshots, first-run/onboarding, and the first useful
  product state as one evidence-backed narrative. Keep claims, benefit order,
  vocabulary, visual language, and production behavior continuous across them.
- Assess the current brand before proposing renames.
- Derive capabilities and platform scope from code, entitlements, requirements,
  and approved product decisions.
- Do not invent form values, descriptions, phone numbers, reviewer credentials,
  cloud/privacy claims, or unsupported platform promises.
- Present options and obtain user decisions at product/compliance gates.
- Do not edit identifiers, names, project files, metadata, or external forms
  until the relevant proposal is approved.
- Dry-run external writes with account, team, app, identifier, environment,
  field values, consequences, and rollback/recovery limits.
- Resolve only provider-proven Development provisioning-profile changes
  through `../rules/agent-access-mode-authorization.md`; unrestricted mode and
  an in-scope task satisfy their execution authorization without a second
  question. App ID registration and team-level capability changes require the
  exact action to be explicit in the current request or separately approved.
  Treat a capability as Development-only only when authoritative provider
  readback proves that environment boundary.
- Credential changes, first build upload, first internal-group creation, tester
  invitation, notification changes, pricing/region save, Beta Review, and App
  Review submission require the exact action to be explicit in the current
  request or separately approved.
  Unrestricted mode alone does not satisfy these retained credential, release,
  contact, financial, and submission gates.
- Preserve a readback checkpoint after every external side effect.
- Use App Store Connect API, provisioning APIs, Transporter, and authenticated
  Apple CLI tools for every supported operation. A controlled browser is only
  the bounded bootstrap, interactive/legal/financial/2FA, website-only, or
  current-API-gap lane defined by `apple-developer-api-automation.md`.
- TestFlight is a required product loop, not proof of App Review readiness.
- Real-device acceptance follows successful internal TestFlight distribution
  by default. Missing physical hardware on the development computer does not
  block implementation, the single project Simulator lane, archive/upload, or
  internal tester distribution; it leaves only G8 device evidence pending.
- Never commit, tag, push, or create release branches unless explicitly asked.

## Automation, Portal, Credential, And Signing Gates

Treat these as independent evidence chains:

1. **API automation:** resolve the project Apple binding and account-level
   automation profile, then prove Team ID, app/Bundle ID, environment, Key ID,
   Issuer ID when applicable, and supported capability through a bounded
   read-only API request.
2. **Controlled browser fallback:** only after the API automation workflow
   classifies an interactive or unsupported operation, prove the selected
   current-session profile/window matches the same visible account/app.
   Enumerate candidates and select an explicit browser ID; never let a generic
   alias choose silently.
3. **Portal rendering:** distinguish authenticated blank/partial route failures
   from an authentication boundary. Use bounded checks and known parent pages.
4. **Signing assets:** prove a local signing identity with private key and
   intermediate chain, matching provisioning profile, entitlements, team, and
   App ID.
5. **Credential lifecycle:** keep `.p8` bytes and JWTs in the approved secret
   boundary; registry/project files contain only non-secret IDs and logical
   references. Browser failure is not credential failure and does not
   authorize key creation.

After thread resume, reconnect, or process restart, re-run the bounded API
identity/target readback before the next provider operation. A continuation
with no provider operation does not trigger a readback merely to refresh a
receipt or repeat an unchanged blocker. Re-prove browser context only when an
approved browser fallback is still required. If it cannot match the visible
logged-in page, report `controlled Chrome profile unproven`, not session expiry.

Before archive/upload, record non-secret proof of signing identity, decoded
profile/application identifier, and a signed archive whose embedded profile and
signature use the same team. Run one archive per project/archive path at a time.

Apply `browser-automation-fix.md` and `codex-browser-automation-fix.md` only
inside an approved browser lane. Apply `macos-credential-prompts.md` for local
credential/signing prompts. Stop after the first credential prompt/auth
failure; use bounded operations and never expose private keys or tokens.

## Release-Scoped Launch Kit

Use `../templates/ops/apple-app-store-launch/README.md` when the task asks for
a reusable launch plan, material generation, evidence package, or readiness
audit. It extends this workflow with a project-owned machine-readable plan and
local generator; it is not another coordinator and owns no Apple write.

Keep every candidate under:

```text
docs/app-store/releases/<candidate-id>/
```

Use:

```bash
devrules apple launch init --repo <repo> --candidate <candidate-id>
devrules apple launch scan --repo <repo> --candidate <candidate-id>
devrules apple launch render --repo <repo> --candidate <candidate-id>
devrules apple launch audit --repo <repo> --candidate <candidate-id> --stage preparation
devrules apple launch audit --repo <repo> --candidate <candidate-id> --stage materials
```

Before `candidate`, `submission`, or `live`, require the independent App Review
risk receipt from `apple-app-review-risk-audit.md`. Apple Launch automatically
loads the rendered receipt from:

```text
docs/app-store/releases/<candidate-id>/review-risk/generated/review-risk-receipt.json
```

It validates provenance, candidate/source binding, stage, freshness, status,
and maps unresolved controls back to G1/G3/G5/G6/G7/G8/G9. Preparation,
intake, and materials remain available before the receipt passes.

Writes default to dry-run and are limited to the selected candidate's plan or
generated directory. Generated files carry provenance and must fail closed if
hand-edited. The commands never call Apple APIs, select a browser session,
upload a build, save metadata/privacy/pricing/regions, invite testers, add an
item for review, submit review, or release an app.

### Agent Execution Contract

Every `devrules apple launch` command result includes an `execution` object
using the shared capability/action/result contract. Submission closure items
also expose the same machine-readable action under
`blockingWorkItems[].action`, including:

- the owning workflow and capability;
- whether a machine command may run automatically (`canAutoRun`);
- whether the parent Agent may automatically hand control to the named
  specialist (`canAutoContinue`);
- the execution mode: `machine-command`, `specialist-handoff`, or retained
  `authority-handoff`;
- the exact authority boundary;
- an optional argv-safe local command;
- the expected candidate-bound receipt; and
- the original gate command to rerun.

Only an explicit argv-safe machine command may be marked `canAutoRun: true`.
Repository-local specialist work may use `canAutoContinue: true`, which moves
control to that workflow without claiming that a validator command performed
the audit or repair. Human decisions, device interaction, provider writes,
financial/legal actions, and public release are `authority-handoff` boundaries
for this local validator. The parent resolves existing authority and hands the
concrete action to its owner; this label alone does not mean the user must
approve again or perform an already-authorized automatable action.
Apple Launch never exposes provider-write execution and always
reports `externalWriteAttempted: false`.

The launch plan binds:

- exact devrules release identity and project convergence;
- current official Apple policy sources and freshness;
- one repository, Team, Apple binding, App Store Connect app, Bundle ID,
  platform, version/build, source commit, toolchain, and release candidate;
- product claims, decisions, metadata, screenshot story, compliance,
  monetization, binary, TestFlight, runtime, review, and storefront evidence;
- binary and asset hashes, screenshot capture provenance, and a canonical
  release fingerprint used by approvals.

### Change-Aware Fast Path Across All Deliverables

Apply this dispatch to code assurance, product acceptance, store creative,
metadata/legal/reviewer materials, archives, uploads and submission. Reuse is
an evidenced dependency decision, not permanent approval or automatic replay.
Keep it in the existing launch plan and evidence ledger; do not add another
workflow, full repository index or mandatory report per status check.

For each accepted deliverable retain its original source/artifact identity,
relevant dependency scope, evidence and user-decision reference where applicable.
Dependencies include the represented screens/claims/locales, shared product
behavior, build inputs, external configuration and exact provider target as
appropriate. Record enough at acceptance to avoid rediscovering the whole
product on every resume. Recover missing dependencies only for the item whose
reuse is being decided; absence of a map cannot prove absence of impact.

Dispatch in this order:

1. **One cheap change observation per work batch.** Read the existing ledger and
   Git delta, including staged, unstaged, untracked, deletion and rename state.
   Use the existing product-input manifest and content fingerprints; do not
   rescan every source file, rerun every specialist or query every provider for
   each deliverable. A status-only request reports known state and its age;
   it does not start remediation or rebuild. Observe external dependencies at
   their relevant action boundary or when changed evidence requires it.
2. **Unchanged fast path.** If relevant content/configuration and observations
   still match, reuse the accepted result and prior dependency decision. Cache
   that comparison for this observed input state; a new task, aggregate commit
   hash or report timestamp alone does not invalidate every item. Git metadata
   or a watcher is a discovery hint, not proof of unchanged content when dirty
   inputs exist. Never omit new/untracked inputs from the comparison.
3. **Dependency intersection before semantic work.** Map the batch delta to
   affected deliverables once. For non-intersecting, substantiated dependencies,
   retain acceptance. For intersections or unknown impact, inspect only the
   changed content and connected behavior, then choose `reuse`, `revalidate`,
   or `rework`. Path matching alone cannot dismiss shared-state, dependency,
   navigation, security or claim changes. Size and file count are not the
   escalation rule: widen only as actual impact or unresolved coverage demands.
4. **Coalesce affected work.** Gather pending edits into one coherent candidate
   and run each necessary check/material update once for that candidate. Share
   one impact observation across its consumers; do not multiply it into eight
   audits. Keep accepted unaffected work and original evidence intact. If inputs
   change during execution, leave affected results pending and compare the new
   delta; never publish a mixed-state pass or restart unaffected work.
5. **Reconcile immediately before an external action.** Check the intended
   artifact and exact provider target/state; apply only the authorized missing
   difference. Existing matching uploads/submissions are retained, not repeated.
   After ambiguous write completion, read back before any retry. Time-sensitive
   provider eligibility, expiring credentials and required exact-build checks
   retain their owner gates; a cache cannot authorize or certify those actions.

| Observed change | Smallest sufficient next work |
| --- | --- |
| Internal change with no effect on approved store visuals/claims | Retain creative and user decision after the dependency comparison |
| Represented screen, feature claim or locale changes | Revalidate affected assets; update inaccurate content and obtain required approval for changed effects |
| Authentication, data flow or shared dependency changes | Audit the changed security boundary and its affected consumers; retain unrelated coverage |
| Build inputs unchanged and archive available | Reuse the archive subject to signing/eligibility checks at use; metadata edits alone do not rebuild it |
| Provider already contains the intended asset/build/submission | Read back the relevant state and resume at the next missing transition |
| Relevant dependency cannot be established | Mark that item's current applicability unverified and recover/validate that scope |

A user-approved creative direction persists; changed depicted content still
requires truthful current material. Preserve original approvals and captures;
use the existing supported revalidation/rebind path for unchanged effects, not
another human confirmation caused solely by a candidate hash. This dispatch
never relaxes screenshot provenance, exact-candidate validation or final action
authority. Historical completion and current applicability remain distinct.
Record only the comparison identity, affected items, disposition and new proof
in the existing ledger. Measure avoided work and remaining concrete deliverables,
not repeated checklist passes; runtime efficiency remains unproven until observed.

### Parallel Preparation Before Candidate Freeze

Early preparation during ordinary development, TestFlight, or audit remains
opt-in. An explicit request to prepare a submission or remediate a rejection
already scopes independent local material preparation; do not ask for a second
parallel-mode permission. For a genuinely near-final product with bounded final
fixes, coordinate preparation and frozen-candidate evidence inside the same
release plan without weakening the release gates:

1. **Moving-baseline preparation track:** snapshot the current commit,
   version/build, active audit, permitted late-change classes, and known
   changes. Produce stable work immediately and baseline-sensitive drafts with
   explicit revalidation ownership.
2. **Frozen-candidate evidence track:** promote one exact source/build only
   after the audit and final corrections settle. Reconcile candidate-bound
   screenshots, binary/compliance evidence, runtime/TestFlight proof,
   provider readbacks, and approvals against that exact candidate. Reuse only
   evidence whose declared dependencies and reuse policy still match; regenerate
   affected evidence, not every artifact because the phase changed.

Parallel mode is valid only for `near-final` products whose remaining change
envelope is bounded to bug fixes, visual polish, copy adjustments, performance,
localization corrections, or accessibility fixes. Feature scope, brand system,
account/data model, privacy flow, capabilities/entitlements, monetization,
device support, or legal-position changes are release-shaping. They require
affected-scope reconfirmation and cannot be declared routine late work.

Classify preparation output by dependency:

- `stable`: positioning research, locale/terminology system, screenshot
  production system, and legal/rights inventory;
- `baseline-sensitive`: metadata/localization drafts, claim matrix, screenshot
  copy/shot list, and privacy/review/commerce drafts;
- `candidate-bound`: exact-build screenshots, binary/compliance reconciliation,
  TestFlight/device proof, submission, and live storefront readback.

Run `--stage preparation` to see work that can proceed now. A baseline mismatch
marks baseline-sensitive work `refresh_required` without discarding stable
work. This stage reports preparation availability only; G4 exact-build
screenshots and G7-G10 candidate, runtime, submission, and release evidence
remain unchanged.

Resolve dependencies before choosing an audit stage. Draft reviewer answers,
translations, legal applicability, shot lists, and the provider mutation plan
from current product facts while bounded fixes settle. Check account readiness,
product identifiers and field editability early through the provider owner;
execute settled writes only under their existing authority. Development QA
does not wait for final screenshots, reviewer delivery or TestFlight; final
distribution-environment proof does require the exact distributed candidate.
Do not require completed distribution proof as a prerequisite for the upload
that makes that proof possible. Keep any remaining purchase/Sandbox obligation
open when a local StoreKit test is skipped. A specialist returns only the
missing receipt to this plan and never recursively restarts the parent launch.

Never put passwords, JWTs, API keys, `.p8` bytes, reviewer credentials, or
private signing material in the plan or generated package. Use logical
`credentialRef` and artifact references only.

### Regional Distribution And China Mainland Gate

Treat global availability as a set of explicit storefront decisions, not one
`worldwide` checkbox. For every release candidate, copy
`../templates/ops/apple-app-store-launch/regional-compliance.template.md` into
the candidate evidence directory as `regional-compliance.md`, add an evidence
record with purpose `regional-compliance-matrix`, and bind its ID through
`compliance.regionalComplianceRef`.

The matrix must separate:

- distribution method (`public`, `private`, or `unlisted`) from country or
  region availability;
- intended, excluded, and deferred storefronts, including whether future App
  Store regions are included automatically;
- stable product facts from volatile Apple, tax, rating, permit, filing, and
  regional-law requirements;
- local decision evidence from App Store Connect per-country status readback.

Use current official sources for every targeted region. Apple availability
status is country/region-specific, but do not generalize that fact to
account-wide agreements, distribution-method transitions, tax, or other
provider state. Adding or removing a storefront is a separately approved
availability mutation and needs readback. Do not assume that it needs a new
binary or version submission; require current provider evidence or a
substantive product/compliance change before making that claim.

For the European Union, record the account declaration and app-specific DSA
trader status separately. Trader status is a legal self-assessment using the
current factors, not an automatic result of one revenue fact. If trader status
applies, verify the public address, phone, email, and current app display state.
Account contact/document verification is reused across releases while valid;
each candidate targeting the EU reads back the app-specific trader selection
and display state without re-uploading the account evidence. Re-open the
account verification lane only for changed contact/trader/account facts, an
Apple blocker or re-verification request, or an explicit audit.

Use the lifecycle boundary from `apple-developer-api-automation.md`: account
bootstrap is not a per-app checklist, app setup is not a per-build checklist,
and a prior build's binary/TestFlight/review evidence never proves a new build.
Release plans should reference still-valid account/app evidence and regenerate
only candidate-, build-, submission-, or storefront-bound evidence.

For China mainland, require an explicit `include`, `exclude`, or `defer`
decision. If included, assess the app's actual internet-information-service
scope against current MIIT rules and Apple requirements; verify the filing
number and app-name/localization metadata match when applicable, the filing
number is displayed/linked as required, and any content-specific game,
publishing, religion, news, education, film/television, or other permit is
resolved. An Apple `ICP Filing Number Missing` or `Invalid` status is
storefront-blocking evidence, not proof about unrelated regions.

Do not promote provider-specific processing estimates, domain-real-name wait
times, server/domain reuse assumptions, or a universal "public-security filing
within 30 days of app launch" statement into the workflow. Scope public
security, cybersecurity classification, algorithm, generative-AI, data-export,
and other regimes separately from MIIT APP filing when product facts trigger
them. When official scope is unclear, keep China mainland deferred or escalate
the legal decision; never invent an offline/free exemption or a universal
filing requirement from a secondary research note.

Derive these gates rather than hand-maintaining a completion checkbox:

| Gate | Required evidence |
| --- | --- |
| G0 Validation authority and policy | Observed authoritative executing validator with the declared template owner identity, a fresh official Apple policy snapshot, and—when full Guideline coverage is claimed—a passing live-DOM clause-index/matrix coverage receipt with cross-reader omissions recorded |
| G1 Product truth | Approved positioning/decisions and shipped claim-to-evidence mapping |
| G2 Identity/capabilities | Exact Apple binding, Team/app/Bundle/platform match and approved account/data/capability decisions |
| G3 Metadata/localization | Current character/byte limits, every release locale, and approved field values |
| G4 Screenshots/assets | Required device/locale sets; when owner policy is enabled, every release locale × required device class; positive native review; exact-build provenance or approved historical reuse; dimensions/alpha/rights/visual QA; terminal provider readback after upload |
| G5 Privacy/compliance/legal | Binary/SDK facts reconciled with manifest/labels/policy/current age-questionnaire schema and derived OS/region ratings/encryption/content rights, native/legal review, semantic public legal publication readback, regional matrix and intended regions |
| G6 Monetization | Provider mode, product mapping, price/offer/region decisions, same-entitlement subscription-level alignment, and provider readback |
| G7 Release candidate | Frozen source plus signed binary hash, profile, entitlements, Team, Bundle ID, version/build, privacy manifests, and symbols |
| G8 TestFlight/runtime | Exact build distributed internally and then exercised on applicable real devices with owned residual-risk decisions; this gates public review/release, not preceding development or internal distribution |
| G9 Submission readiness | Selected build/IAP/metadata/assets/privacy/review/release settings read back and separate fingerprint-bound approval |
| G10 Live storefront | Intended storefronts show the correct version and download/purchase/core-flow checks pass |

Project template convergence, pending synchronization, conflicts and historical
version declarations remain visible in `audit.controlPlane` as maintenance state;
they do not independently block the product transition. An unavailable or
untrusted executing validator, wrong validator owner, invalid candidate or
missing required evidence still blocks its applicable gate. The current audit
must run; historical acceptance cannot override a newly observed defect.

Submission/release approval binds the candidate, deliverables and external action,
not template synchronization bookkeeping. A source-equivalent descendant commit
may retain that binding only after the repository inspector proves equivalence;
dirty inputs and unproven changes remain fingerprinted. Generated audit reports
may need a local rerender to reflect maintenance state; that is not a request to
repeat product verification or obtain the same user decision again. Schema-v1
approvals from the deployed earlier validator remain valid when their original
exact input fingerprint still matches. They cannot prove a changed input: preserve
the original decision and obtain a current binding through its authority owner
when necessary; never fabricate or silently migrate an approval.

For a pure-local application that selects lifetime-first penetration pricing,
G6 must consume a passing project-owned policy based on
`templates/commerce/pricing-policy.template.json` and the operation checklist
in `templates/commerce/apple-pricing-operations.md`. Run `devrules commerce
pricing audit` against that policy. The local policy audit is
preparation evidence only: it does not authorize or prove an App Store Connect
price save, product readiness, sandbox purchase, TestFlight, submission, or live
availability. Read back the exact Apple price point, customer price, proceeds,
territories, and offer dates after any separately authorized mutation.
The reference preset never selects the price on the user's behalf. G6 remains
blocked until current competitor/function research supports a concrete
volume-first proposal and the user approves its exact numeric prices.

When the release declares commerce localization, prepare one candidate-bound
bundle from `templates/commerce/apple-commerce-localization.template.json` and
run `devrules commerce localization audit --repo <repo> --bundle <path>
--stage draft` before provider entry. The draft gate requires every release
locale exactly once for the subscription group and every subscription/IAP,
enforces the current 2–30 character display-name and 45-character description
limits, rejects control characters/markup and static price or offer claims, and
checks that subscriptions granting the same entitlement target the same level.
Draft validity is not release readiness: rerun with `--stage submission` only
after per-locale native review, owner approval, separately authorized provider
application, and terminal readback all exist. App-version metadata, primary-
language fallback, or a populated English product never satisfies this gate.

Prepare App Accessibility through a separate candidate-bound plan copied from
`templates/ops/apple-app-store-launch/accessibility-label-plan.template.json`.
Run `devrules apple accessibility audit --repo <repo> --plan <path> --stage
draft` while evaluating the product. The plan must inventory every provider-
observed device scope, all nine Apple feature responses, the release's common
tasks, current official criteria, existing evidence, specialist/owner review,
and the exact remaining proof. A passing draft proves only that the decision
surface is complete; it does not mean any feature is claimable. Before provider
publication, rerun `--stage submission`. That stage rejects pending device or
feature decisions, Simulator-only support claims, incomplete common-task
coverage, unfrozen/unsigned candidates, missing physical-device evidence,
unapproved responses, unauthorized provider mutation, and absent terminal
readback. Compatibility destinations whose labels Apple inherits remain
explicit device-scope decisions and must not duplicate direct responses.

Historical screenshots may be reused only when their original capture identity
remains intact and each reused asset names `reuseApprovalRef`. The referenced
evidence must be a passed `approval` with purpose
`store-creative-owner-decision` bound to the current release candidate. This
records an explicit visual-scope decision without relabeling an older capture as
the current build; a missing, failed, or different-candidate approval remains a
`SCREENSHOT_PROVENANCE` failure.

Local screenshot evidence, an allocated provider asset record, or
`AWAITING_UPLOAD` never proves provider completion. When G4 or G9 claims that
store assets are assembled, consume the provider asset lifecycle receipt from
`apple-developer-api-automation.md` and verify the exact version, locale,
device class, count, order, and terminal accepted state.

Apple may fall back to a primary-language screenshot set when a localization
has no images. Do not silently convert that provider behavior into either a
universal requirement or a waiver. Record the owner policy. When complete
localization is required, the coverage policy makes the full locale × device
matrix fail closed.

Generated legal text is not deployed truth. Before handoff, run the project's
deterministic legal-site source check and require every declared locale/route
to match the current legal resources with no missing/extra route or filesystem
metadata debris. G5 still needs a bound native/legal review and public semantic
readback of current privacy, terms, and support routes. Deployment remains a
separately authorized Production action.

For subscriptions, compare entitlement content before interpreting levels.
Same-content products with different durations belong at the same level;
higher/lower levels require a real upgrade/downgrade hierarchy and provider
readback rather than a local StoreKit catalog inference.

G7 keeps the full working tree clean requirement even when the candidate's
committed product source still matches. If repository inspection reports only
declared source-insensitive parallel dirtiness, do not weaken the gate, absorb
that work, or clean another owner's files. Re-run the gate from an exact
task-owned clean snapshot of the candidate and its evidence. Source-sensitive
dirtiness instead requires rebuilding or re-binding the candidate after the
owned source change is resolved.

Changing source, entitlements, version/build, product configuration, metadata,
policy snapshot, or an asset invalidates dependent evidence and approvals.
`ready` means only that the next separately authorized action has local
prerequisites; it never means submitted or live.

### Recovering A Candidate After Resume

Before rebuilding a missing archive or resuming an old frozen snapshot, compare
its product-input manifest with the current accepted fixes and task-owned delta.
Every later accepted product fix must be included or explicitly disposed of.
A prior freeze approval, matching Build number or clean checkout alone does not
prove that the snapshot includes later repairs. Preserve other-task bytes and
reconstruct the intended source through the existing task-delta/snapshot owner;
never silently package the older source merely because it is easier to build.

Settle that comparison before upload or final evidence capture, not after
collecting another candidate's device proof. Compare file contents and build
inputs, including generated configuration; a path-count or timestamp is not a
semantic diff. Reconcile the accepted-fix ledger, installed app identity and
uploaded provider build. If a required fix is absent, select one superseding
candidate through the packaging owner. Do not repeatedly verify the obsolete
candidate or silently discard newer fixes to recover a clean-tree claim.

Missing archive bytes require artifact recovery, not a reset of user decisions.
Distinguish a reproducible rebuild of unchanged source from a superseding
candidate with changed product inputs. Record the actual source and binary
hashes; rebuilds are not assumed byte-identical. Re-run affected checks and any
required final smoke test, while retaining valid independent evidence. Use the
project's declared generator and build preparation before archive. An untracked
generated Xcode project or wrong script mode is a build-preparation defect, not
evidence that signing credentials or user approval are missing.

### Authorization And Evidence Dependency Repair

Separate user authorization from executable approval bindings. Resolve the
original authority, exact account/target/action/values, current scope and any
revocation before interpreting a stale packet as a missing user decision.
An unchanged answer/request fingerprint with a changed aggregate assembly hash
requires a dependency comparison, not an automatic new human approval request.
Use the owning supported revalidation/rebind path only if it proves unchanged
authorized effects; changed effects retain their own approval boundary.
Never hand-edit an approval status or bypass a rejecting executor. If the owner
cannot represent valid retained authority, diagnose that bounded tool defect
and continue independent work; do not replace it with repeated user prompts.

Ordinary semantic review may use an agent under the review-risk workflow's
Automation Boundary. Record the actual reviewer/method, without claiming human
native-speaker or legal certification. Reconcile inherited checklist specialist
labels with the user's actual requirement; preserve explicit final material
review and genuine legal attestations. Neither a new document hash nor an
unavailable fictional reviewer creates an additional approval requirement.

## Twelve-Stage Release State Model

The eight product phases below remain the working sequence. Track the external
release lifecycle with this more granular state model so intermediate Apple
states cannot be promoted into completion:

0. **Current rules and account preflight:** snapshot official upcoming
   requirements, review rules, editable/required fields, screenshot/preview
   specifications, API capability, roles, agreements, DSA, and regional gates.
1. **Product/code fact map:** inspect code, dependencies, entitlements,
   privacy manifests, data/SDK behavior, IAP, cloud, review path, and hardware.
2. **Commercial and irreversible decisions:** settle distribution method,
   name, Bundle ID, SKU, categories, price/offer, regions, release method,
   Kids/age/privacy/legal responsibility, and mainland China.
3. **Identifiers and app record:** prove or separately authorize App ID,
   capabilities, profiles, and App Store Connect app record.
4. **Local release candidate:** freeze source/toolchain/version/build, run
   builds/tests/real-device checks, archive, sign, hash, and inspect the binary.
5. **Positioning and materials:** approve localized metadata, truthful
   claim-to-evidence mapping, screenshots/previews, URLs, support, and rights.
6. **Privacy, age, export, and regions:** reconcile final binary and third-party
   SDK behavior with manifests, public policy, Apple answers, and regional law.
7. **Upload and processing:** after build-specific approval, upload the exact
   archive and distinguish upload acceptance, processing, validation, export
   compliance, and build eligibility.
8. **TestFlight:** default to the verified internal lane; after build upload
   authorization, automatically reuse the recorded accepted internal tester and
   existing verified stable internal group, assign the processed build, verify
   current internal distribution, and read it back. Separately and explicitly
   approve first-time internal-group creation, tester invitation, notification
   changes, any external-group assignment, external invite, public link, or
   Beta Review. Queue physical-device checks behind successful internal
   distribution and execute them on that exact TestFlight build through
   `ios-physical-device-testing.md`. G8 consumes only the receipt's
   `consumers.appleLaunch` device check and `device-runtime` evidence adapter;
   do not maintain a second project-specific device-session state machine. Do not request
   a connected device or hold earlier development open merely to pre-run the
   checklist.
9. **App Store Connect assembly:** diff approved local values against current
   state; classify each field effect; apply only approved groups and read every
   field/build/IAP/region/release setting back.
10. **Review:** treat Add for Review and Submit for Review as two distinct
    retained approvals; archive messages and never change product promises in a
    response without user ownership.
11. **Release and live verification:** run the pre-release check in
    `apple-app-review-risk-audit.md` (Proven Resubmission Sequence, step 5),
    separately authorize manual release or availability changes, then verify
    intended storefront visibility, download, purchase/restore, and core
    behavior. Approval is not live.

For each planned external field, classify effect as `remote-draft`,
`next-version-visible`, `immediately-public`, `financial-or-legal`,
`submission`, or `release`. Do not call all App Store Connect saves "draft";
privacy, accessibility, product-page, price, region, and other fields can have
different or immediate consequences.

## Phase 1: Project Intake

Read:

- PRD, README, roadmap, release docs, website, and marketing sources.
- Xcode project/generator source of truth, targets, schemes, platforms, signing.
- Bundle IDs, entitlements, Info.plist, localization, and privacy manifests.
- StoreKit products, subscriptions, paywall logic, and RevenueCat integration.
- The recorded RevenueCat suitability lane and its reopen triggers when a
  commercial or entitlement boundary made that decision applicable.
- Existing app-store docs and any iOS account/data decision applicable to the
  current product boundary.

Produce a fact map:

- Brand, localized display names, user, job, and product promise.
- Intended platforms based on targets and explicit scope, not portal capability.
- Bundle ID, App Groups, iCloud containers, StoreKit IDs, APNs topic, Keychain
  groups, URL schemes, and associated domains.
- Engineering project/target/scheme/module/archive/test names.
- Login, iCloud, push, AI, payments, UGC, encryption, children,
  finance/health, signing, and regional compliance surfaces.
- Identity lane, data authority/owner, immutable keys, external mappings,
  sign-out/account-switch behavior, migration status, and decision artifact.

For a first Apple app, explain the normal order: Identifiers/App ID, required
signing/profile assets, App Store Connect record/materials, then
archive/upload/TestFlight. Start elsewhere only for an evidenced blocker.

Phase guardrail: start from product truth and intended platform promises, not
Apple form fields or every platform the portal can display.

## Phase 2: Interactive Decisions

For product-facing choices, present 5-10 options where meaningful, with a
recommendation, pros/cons, downstream impact, and exact proposed values:

- Keep/change brand, positioning, app name, and subtitle.
- Bundle ID namespace and platform/app-record strategy.
- Capabilities now versus deferred.
- Categories, locale keyword bank, and screenshot story.
- Pricing/IAP/subscription approach and regions.
- When commercial or entitlement evidence makes it applicable, RevenueCat
  suitability: `not-applicable`, default `deferred-no-sdk`,
  `modular-disabled`, or `active`, with evidence and reopen triggers.
- Review-note positioning and public promotion copy.

Stop for user decision before:

- Brand change, App ID registration, or broad release-identifier change.
- First build upload.
- Final store name, subtitle, category, SKU, price, or regions.
- Compliance/provisioning-impacting capability changes.
- Mainland China availability or external marketing publication.
- Beta Review or App Review submission.

Check current policy for encryption, login, payments, children, health,
finance, UGC, and mainland China instead of relying on memory.

For mainland China, separately assess APP filing; website ICP filing/applicable
license; every domain, IP, hosting provider, or access resource including third
parties; and category documents. Local-first/iCloud, no custom backend/domain,
or Sign in with Apple alone does not prove exemption.

Phase guardrail: product, compliance, account-authority, and irreversible
choices are explicit user decisions, never inferred from form defaults.

## Phase 3: Brand And Search Positioning

Run `apple-app-store-aso.md` from its design-time phase rather than waiting for
App Store Connect data entry. Its ASO-0 through ASO-2 gates own the intent map,
keyword evidence, locale field architecture, and copy-role review.

Assess current brand for:

- Product/use-case fit and high-intent search clarity.
- Memorability, pronunciation, ownership, and recommendation.
- Differentiation from generic utilities, plugins, or clones.
- Expansion across platforms, pricing, website, docs, and related products.
- Conflict, spelling, abbreviation, and misleading-promise risk.

If strong, recommend keeping it and continue; do not create rename options
unless requested. If materially weak, present candidate directions and wait for
choice before changing anything.

Create/update `docs/app-store/` drafts:

- Positioning and canonical AEO entity sentence.
- Persona, jobs, high-intent scenarios.
- Project-owned `aso/strategy.md` with locale intent maps, candidate evidence,
  policy/IP risks, field allocation, omitted terms, and experiment backlog.
- Name/subtitle candidates with current character counts and a durable identity
  rationale.
- Locale keyword portfolios with current UTF-8 byte usage, native review, and
  no unnecessary repetition of stronger identity/category coverage.
- Description, promotional text, screenshot story, review notes, and launch
  copy tied to implemented behavior.
- Website metadata/schema targets when relevant.

Phase guardrail: freeze approved product language before identifiers; search
copy must describe real users and workflows, not generic keyword stuffing.
Popularity never rescues an irrelevant or unsupported term.

Reviewer-facing completion fields are fail-closed. G9 rejects unresolved
square/angle-bracket tokens, template expressions, and bare markers such as
`TODO`, `TBD`, `PLACEHOLDER`, `REPLACE ME`, or `FILL IN` across Review Notes,
the review path, offline behavior, contact value, exact device/OS/build facts,
and every new-app/Information Needed answer. Non-empty text and a passing byte
limit never prove that reviewer instructions are complete; exact-build facts
must remain blocked until candidate-bound evidence exists.

The new-app review-information and recording baseline below is a devrules
preventive quality standard, not a claim that Apple requires the same eight
answers or a latest-OS video from every new app. Apple's actual request governs
case-specific obligations; preserve explicitly required physical-device proof.
Prepare the reusable answers before first submission so a later information
request fills only the case-specific gaps. The App Review risk workflow owns
this applicability distinction; do not create a second checklist here.

For every new-app submission or prior Guideline 2.1 Information Needed case,
the physical-device recording is a structured candidate artifact, not a free-
form checkbox. Declare its required flows explicitly. The baseline always
includes a cold launch and the typical core-feature path; paid products also
require the in-app-purchase path and visible subscription information. Add
every applicable account/login/deletion, UGC/report/block, and sensitive-
permission prompt path. The bound recording evidence must identify a physical
iPhone or iPad, exact model and OS, latest-stable-OS status at capture time,
exact version/build/bundle, capture date, original-file SHA-256, duration,
pixel resolution, launch-first status, and every covered flow. A filename,
upload attachment, `passed` status, Simulator capture, or unverified Boolean
cannot satisfy this contract.

Local recording readiness and reviewer delivery are separate states. Before
submission, bind a fresh provider/readback receipt to the exact original
recording evidence and SHA-256. It must show an available App Review attachment
or reviewer-accessible Review Notes URL and prove the reviewer-facing package
identifies that recording. Reserved, processing, previously uploaded, locally
reachable, or unreferenced video is not delivery completion.

### Phase 3.1: First-Run Experience And Screenshot Continuity

Treat the store listing, first-run experience, and first useful product state as
different stages of one product promise:

| Surface | Primary job | Evidence contract |
| --- | --- | --- |
| App Store screenshots | Win qualified interest with a clear promise and differentiated proof. | Every material claim maps to behavior available in the reviewed build. |
| First-run/onboarding | Convert the promise into understanding, trust, and the first intentional action. | Continue the same benefit order and visual/product language without repeating store copy verbatim. |
| First useful product state | Deliver the promised outcome with production UI and data paths. | The final onboarding action enters the real feature, never a fake demo or dead-end setup checklist. |

#### Decide Whether Onboarding Exists

Onboarding is optional. Add it only when differentiation, trust/privacy,
migration, a non-obvious mental model, a required consequential choice, or a
short guided first success materially improves qualified activation. Prefer
direct entry when the first production screen already communicates the core
value and action. Never add onboarding only for a logo, feature inventory,
release notes, or decorative carousel.

The system launch screen is not onboarding. Keep it inert and visually
continuous with the first rendered state. Put education, choices, permissions,
and marketing proof only in app-owned UI after launch.

Choose the smallest structure that fits:

- **Action-first:** a safe core action teaches the product; disclose complexity
  progressively.
- **Promise -> proof -> trust -> action:** use a short narrative when users must
  understand differentiation or privacy before acting.
- **Value posters -> necessary choices -> real guided demo:** use this longer
  structure only when configuration or migration changes the
  result. Keep choices contextual and finish inside production UI.

#### Build The Narrative From Shipped Evidence

Before designing screens, create a claim-to-evidence matrix with the target
user/job, screenshot promise, supporting shipped feature, production proof
state, corresponding first-run stage, release status, and verification path.
Only shipped claims may become unqualified headlines. Disclose gated conditions;
do not present partial or planned capabilities as generally available. Review
screenshot copy and onboarding together whenever evidence changes.

Sequence around user value rather than internal setup:

1. **Promise:** state the outcome in the user's language.
2. **Differentiated proof:** show the strongest real capability with a
   functional visual derived from the product interaction model.
3. **Trust/retrieval proof:** explain privacy, ownership, recovery, search, or
   continuity only where it resolves a real adoption concern.
4. **Intentional first action:** enter the production flow that delivers the
   promise.

Do not front-load microphone, notification, tracking, contacts, health, photo,
or location prompts. Ask when the user intentionally starts the dependent
feature. Explain the benefit before the system prompt; after denial, provide a
truthful recovery route and a usable escape. Delay optional downloads, modes,
accounts, and preferences until their consequences are understandable.

#### Visual, State, And Interaction Contract

- Use the production design system: typography, color, spacing, materials,
  iconography, motion character, corner language, and appearance modes.
- Prefer functional product visuals over generic illustration or device
  mockups. Generated/editorial imagery may provide atmosphere, but must not
  carry essential instructions, fake app UI, or independently stale text.
- Give each page one dominant idea and one primary action. Keep skip/recovery
  visible without turning setup items into equal-weight checklist rows.
- Make onboarding skippable unless skipping creates data loss, legal risk, or
  an unusable product; explain an unavoidable gate precisely.
- Support Dynamic Type, VoiceOver order, Reduce Motion, contrast, localization
  expansion, safe areas, supported widths, and supported orientations.
- Use motion to clarify transformation, hierarchy, or continuity, never as the
  only carrier of information or a delay before action.

First-run state is versioned and deterministic:

- Show the full marketing-oriented flow only on a genuine first open.
- Existing user data outranks a missing preference; suppress the flow rather
  than misclassifying a returning user.
- Persist completion/current stage so interruption recovers safely.
- Later education requires a separately versioned justification; never replay
  the original flow after an ordinary update.
- Defer deep links, shortcuts, widgets, Spotlight, and other external entry
  actions until completion, then apply the original intent exactly once. Hidden
  production screens must not execute side effects behind onboarding.

#### Acceptance Gate

Do not approve first-run or screenshot work without:

- a page map connecting store promise -> first-run proof -> production
  destination;
- exact-release verification for every headline claim;
- deterministic fresh-install, returning-user, existing-data, skip,
  interruption, permission not-determined/granted/denied, and deferred-entry
  behavior;
- proof that the final action reaches the real core workflow and produces an
  observable result;
- runtime evidence for supported device classes/appearance modes and at least
  one accessibility-large-text configuration, plus automated state-routing and
  permission-recovery coverage;
- a design/marketing/product/engineering audit recording failures, residual
  risk, and the ship/revise/remove decision.

Optimize for first core action, first successful result, permission acceptance
after intent, skip, denial recovery, time-to-value, and early retention where
telemetry and privacy policy allow. A shorter or absent onboarding is correct
when it improves qualified activation without reducing comprehension or trust.

Phase guardrail: onboarding must earn its interruption cost, visually belong to
the shipped product, and continue truthful store marketing into real use.

## Phase 4: Identifier And Capability Strategy

Prefer explicit App IDs and an operationally justified reverse-domain namespace.
For one ecosystem product across Apple platforms, prefer a platform-neutral
Bundle ID and shared record only when targets and entitlement model support it.
Do not force multi-platform scope or preserve `.ios`/`.mac` suffixes without an
intentional separate-record/migration reason.

| Capability | Enable only with evidence |
| --- | --- |
| iCloud/CloudKit | iCloud data/documents are implemented and approved |
| App Groups | Targets/extensions share approved containers |
| Push | Remote or CloudKit subscription/silent push exists |
| Background Modes | Implemented audio/location/Bluetooth/processing/remote notification |
| In-App Purchase | Digital goods/subscriptions and store setup exist |
| Sign in with Apple | App account or third-party login requires it |
| Associated Domains | Universal links, passkeys, web credentials, or App Clips exist |
| Keychain Sharing | Approved targets share credentials |
| Apple Pay/Wallet/Health/Home/NFC | Product requirement and compliance path exist |

iCloud does not require Sign in with Apple. Optional login must not re-key local
or iCloud content. If login is account-principal evidence, prove linking,
migration, merge, recovery, unlinking, and deletion behavior.

Capability changes require matching App ID, entitlements, profiles, builds, and
review notes. Missing code/config alignment is a signing/build blocker, not just
a portal checkbox.

Phase guardrail: enable implemented capabilities, document deferred migration
cost, and keep iCloud, app accounts, and third-party login distinct.

## Phase 5: Local Alignment And Rename

Separate release identifiers from engineering names. For pre-launch apps, align
release identity and then perform only the approved scoped rename:

- Update XcodeGen/Tuist/Bazel/etc. source of truth first.
- Align projects, targets, schemes, product names, app structs, tests,
  directories, scripts, archive paths, and UI-test flags.
- Leave historical docs separate unless they feed current store materials.
- Record intentionally deferred old names.

Verify project/scheme list, build settings, Bundle ID, entitlements, Info.plist,
signing identity, selected-platform builds, and active-source old-name scans.
Treat duplicate scheme output as blocking only after inspecting real scheme
files and target selection.

Keep release identifiers stable after upload unless migration cost is explicitly
accepted. Document temporary engineering-name debt and follow-up checks.

Phase guardrail: pre-launch alignment is cheapest before testers, subscriptions,
screenshots, support docs, and public search signals exist.

## Phase 6: App Store Connect Materials

Run ASO-3 through ASO-5 in `apple-app-store-aso.md` while drafting and again
after any material field, locale, category, claim, screenshot, preview, or
supported-scope change.

Draft before portal entry:

- Name, subtitle, SKU, categories, age-rating assumptions.
- Description, promotional text, what's new, privacy summary, locale keywords.
- Screenshot/preview story by supported device class.
- Review path, login/test account, paywall, iCloud/offline behavior, hardware,
  test data, and known reviewer constraints.
- Pricing/IAP/subscription mapping, regions, and compliance notes.
- A provider-surface inventory covering version metadata and Review Contact,
  every locale/device screenshot source or fallback, App Privacy, App
  Accessibility, current age-rating answers and derived outputs, public/region
  availability, Mac/Vision compatibility, and each IAP/subscription/group
  localization, price, offer, availability, level, review image and state.

Verify every claim. Name/subtitle establish identity and positioning; keywords
fill relevant locale intent gaps; description explains the concrete workflow
and supports conversion/external web context; promotional text is timely
conversion copy and is never counted as a ranking input. Review notes reduce
reviewer uncertainty.

Render `positioning-and-aso.md` from the release launch plan and inspect its
per-locale fields, character/UTF-8 byte budgets, description opening, category,
and authority notes. It is a generated audit view, never a second metadata
source.

Phase guardrail: each platform is a separate promise even under one App ID;
metadata, assets, behavior, and review paths must match actual target support.

## Phase 7: Authorized Apple Execution

Only fill approved values after reading current state.

Before the first provider write, capture a no-write baseline for every surface
in the materials inventory. Fail closed when Review Contact phone/email is
empty, a locale/device silently falls back outside the approved coverage
policy, a commerce item is English-only under a full-release-locale policy, a
product is visible but not proven associated with the candidate version, or a
default Mac/Vision destination is enabled outside the tested scope. App
Accessibility is an explicit product decision: leaving it unconfigured may be
acceptable only when the owner records that choice; publishing it requires
exact-candidate evidence for every claimed feature. `In Review`, `Ready for
Review`, a populated URL, or provider-page presence is never substituted for
terminal association, saved-value, reachability, or release-candidate
readback.

1. Read the project Apple binding and account record; prove API account, team,
   app/Bundle ID, environment, and selected automation profile.
2. Search existing App IDs, records, profiles, keys, products, and testers to
   avoid duplicates, using API readback wherever supported.
3. Present exact field/capability mutations and dry-run consequences.
4. Resolve approval for the specific external action. Under unrestricted/full/
   dangerous mode, continue without another confirmation when the current task
   already requires a bounded Development/test/sandbox mutation. Keep the
   separate App ID registration, team-level capability, Production, release,
   destructive, financial, credential/privacy, and scope-expansion gates.
5. Apply one bounded mutation through API/CLI/Transporter when supported.
6. Read back and checkpoint resulting identifiers/state through API whenever
   possible.
7. Stop before final Register, upload, price/region save, Beta Review, or App
   Review submission unless specifically authorized.

Creating a provider-proven Development provisioning profile or a CloudKit
Development Schema is a bounded Development-environment mutation. When that
Development setup is already in scope, unrestricted mode is active, and the
exact Apple account/team, target, and Development environment have been read
back, perform it without asking the user to reply `确认创建`. Verify the resulting
Development state. Never infer permission to register an App ID, change a
team-level capability, or deploy a CloudKit schema to Production.

For TestFlight, authorization is build-specific: before changing a build number
or uploading a replacement, explain why the currently processed/local candidate
is insufficient and present the completed local release evidence. A previous
upload request does not authorize additional build numbers or upload attempts.

Use App Store Connect API keys and dedicated signing keychains for supported
automation. A `401` is a credential/JWT diagnosis; a `403` is a role/scope
boundary and must not silently switch to a broader signed-in browser identity.
Use the browser only for the exact bootstrap, interactive, website-only, or
current-API-gap action classified by `apple-developer-api-automation.md`.

Creating a new App Store Connect app record currently remains a website-only
operation. API access requests, key creation, and one-time `.p8` download are
account bootstrap operations. Agreements, tax, banking, compliance review, and
DSA trader-contact verification are account-level readiness, not per-project
forms; revisit them only when Apple reports a blocker or re-verification
request, relevant account/legal/contact/payment/trader facts changed, or the
user requests an audit.

For TestFlight packaging/upload, follow
`../templates/ops/testflight-packaging.md`. Upload success alone is not
TestFlight success: processing, export compliance, groups/testers, and
installability must be verified.

Phase guardrail: API/CLI executes settled strategy. Browser automation performs
only a classified bounded exception; API and browser failures remain
independent, and every external write has a readback checkpoint.

## Phase 8: Validation And Release Decision

Run applicable checks:

- Current Apple documentation/policy and field limits.
- For a full Guideline audit, a dated live-DOM clause snapshot and passing
  `apple-app-review-guideline-coverage.mjs check`; one normalized reader alone
  cannot prove clause completeness.
- Xcode project list, build settings, and selected-platform builds.
- `plutil` for Info.plist/entitlements and StoreKit config validation.
- Signing/profile/archive validation without repeated prompts.
- Static release audit, localization/visible strings, and old identifier scan.
- Screenshot/icon dimensions, format, color mode, and upload acceptance.
- Screenshot alpha, capture/composition provenance, exact-build binding,
  localization, rights, visual cropping/truncation, and required iPad/device
  sets. Dimension success alone is insufficient.
- TestFlight processing, export compliance, intended tester availability, and
  real-device install/run.
- Privacy, pricing/IAP, regions, review notes, and residual compliance blockers.
- Current age-rating capability answers plus provider-derived ratings for the
  supported OS presentations and relevant regional systems; an expired label
  or unanswered new provider question is not completion evidence.

Record commands, evidence, external readbacks, approvals, and residual risk in
`docs/app-store/`.

When evidence is produced on a filesystem that materializes AppleDouble
sidecars, `.gitignore` is not a hygiene proof. Before binding checksums or
handing off an exact evidence packet, inventory that task-owned packet and
reject `._*`, `.DS_Store`, and `Thumbs.db`. Cleanup, when needed, is limited to
those known metadata files inside the exact task-owned packet; never perform a
repository-wide or ambiguous recursive deletion, and never relabel Simulator
evidence as physical-device proof.

Do not submit for App Review because one build processed. Continue real-device
feedback, meaningful fixes, new build numbers, metadata/assets/privacy,
pricing/IAP, region, and review preparation until the user accepts a release
candidate and explicitly approves submission.

Phase guardrail: first TestFlight success starts the release loop; it does not
finish launch preparation or authorize source-control/review actions.

## Completion Criteria

- Product/platform/account-data facts are current and approved.
- When RevenueCat suitability is applicable, its lane is current; deferred apps
  have no SDK dependency/import/configuration, while any prepared adapter is
  isolated and disabled in the default build and runtime composition.
- Brand, identifiers, capabilities, store fields, pricing, and regions have
  explicit decisions where required.
- No external mutation occurred without target binding, dry run, authority,
  serialized execution, and readback.
- API/CLI/Transporter performed every operation supported by the current Apple
  surface; each browser action records its bootstrap, interactive,
  website-only, or verified API-gap reason.
- Secrets/private keys were neither printed nor committed.
- Signing identity, profile, entitlements, archive signature, and team match.
- Store metadata/assets accurately reflect implemented supported behavior.
- ASO-0 through ASO-5 pass for every release locale; ASO-6 has a baseline,
  attribution limitation, and bounded post-launch experiment owner.
- The release-scoped launch plan and generated readiness package are current;
  dependent evidence and approvals match its exact fingerprint.
- TestFlight packaging checklist passes or exact blockers are named.
- Real-device TestFlight feedback was resolved or accepted as residual risk.
- Relevant builds, plist/config/static/localization/asset checks pass.
- App Review/Beta Review submission remains separately approved and evidenced.
- Add for Review, Submit for Review, release, and availability changes remain
  separate actions; only storefront readback may be called live.
- Documentation and non-secret developer-services inventory are current.
- No commit, tag, push, release branch, or release metadata change was made
  without explicit user instruction.

## When Not To Use This Workflow

- Non-Apple release with no Apple dependency: use `release.md`.
- Generic SEO unrelated to App Store metadata: use `seo-optimization.md`.
- Pure implementation before launch decisions: use normal architecture and
  verification workflows first.

Last updated: 2026-08-15
