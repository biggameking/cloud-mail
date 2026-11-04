---
description: Apple-app RevenueCat suitability decisions, modular SDK integration, subscriptions, store credentials, paywalls, and purchase QA.
ownership: shared
governs: external_service
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
---

# RevenueCat Integration Workflow

Use this workflow for RevenueCat projects, apps, SDKs, subscriptions, in-app
purchases, premium gates, paywalls, store credentials, MCP/REST automation, web
billing, or purchase QA. For a new Apple app, load this workflow only after
product intake identifies a relevant subscription, IAP, digital-goods,
cross-platform-entitlement, or RevenueCat decision. A generic new-app request
does not preload a provider-specific workflow.

Before creating or changing any external resource, apply
`developer-service-configuration-governance.md` as the shared safety/registry
prerequisite. Keep the project's non-secret developer-services inventory
current when its managed-registry profile is selected; the Apple remote lane
below always requires the provider `apple` binding. This workflow owns
RevenueCat implementation and verification, not a second configuration ledger
or a second parent orchestration loop.
This workflow is the RevenueCat coordinator. When a selected RevenueCat
API/OAuth or store credential value must be captured, stored, or activated,
invoke `developer-service-api-credential-automation.md` as a leaf, receive its
non-secret result, then continue RevenueCat project/app and entitlement
verification here.

Use `apple-developer-api-automation.md` as the execution owner for every Apple
account/store read or write. Load `apple-app-store-launch.md` once as the Apple
product/release lane when Apple identifiers, Universal Purchase, StoreKit,
TestFlight, App Store metadata, or review readiness are in scope. If this
workflow was entered from the Apple launch coordinator, return RevenueCat
results to it instead of invoking it again.

## Contract Card

- **Trigger**: RevenueCat projects, apps, SDKs, subscriptions, in-app
  purchases, paywalls, store credentials, MCP/REST automation, web billing,
  purchase QA, or an evidenced Apple commercial/entitlement boundary that
  needs a RevenueCat suitability decision.
- **Inputs**: `developer-service-configuration-governance.md` as prerequisite;
  provider `apple` binding for the Apple remote lane; recorded suitability lane
  and non-secret decisions.
- **Hard gates**: The default lane is `deferred-no-sdk` (no package, import,
  key, initialization, or Dashboard/store resource); never promote status using
  evidence from a weaker environment lane; secrets are never printed or
  committed.
- **Key commands**: None; configuration uses the project-local official MCP or
  REST surface.
- **Done when**: A suitability-only pass records lane, evidence, rationale, and
  reopen triggers; `modular-disabled`/`active` also satisfy the full done
  criteria with readback and QA.
- **Escalate/stop when**: Credential, production, pricing, submission, or
  scope-expansion actions lack explicit authority; report
  `BLOCKED_BY_MANUAL_SETUP` with the exact missing input.

## Apple App Default And Suitability Gate

The default for an Apple app is `deferred-no-sdk`: do not add, link, import,
configure, or initialize RevenueCat merely to preserve a possible future
option. Swift Package Manager makes a later dependency addition bounded, while
an unused dependency creates present-day resolution, update, build,
supply-chain, privacy-review, and maintenance obligations.

When product intake identifies a relevant commercial or entitlement boundary,
inspect the product model, approved roadmap, StoreKit/IAP needs, platform
sharing, identity model, backend entitlement needs, and release horizon. Record
exactly one lane:

| Lane | Select when | Required action |
| --- | --- | --- |
| `not-applicable` | The app has no digital goods/subscriptions, is paid-up-front only, is internal/enterprise, has a deliberately sufficient native StoreKit solution, or has a product/policy/platform constraint that makes RevenueCat unsuitable. | Do not add a RevenueCat dependency, abstraction, key, resource, or placeholder. Record the reason and the event that would reopen the decision, if any. |
| `deferred-no-sdk` (default) | RevenueCat might become useful, but there is no approved near-term monetization milestone or concrete cross-platform/subscription need. | Keep the RevenueCat package, product link, imports, initialization, keys, Dashboard resources, and store configuration absent. Add an app-owned commerce/entitlement interface with a free/disabled implementation only when current domain boundaries already need it; do not create speculative scaffolding. |
| `modular-disabled` | An approved near-term subscription/IAP milestone exists, or concrete identity, cross-platform entitlement, webhook, analytics, or migration work makes early integration cheaper than deferral. | Put all RevenueCat imports and types in one adapter target/package behind an app-owned interface. Keep both build/link inclusion and runtime activation off by default. Provide an explicit opt-in integration scheme/configuration for adapter tests. Do not create external resources merely because this lane was selected. |
| `active` | The current authorized milestone requires RevenueCat-backed purchase or entitlement behavior. | Follow the full workflow, enable only the intended build/environment lane, and complete the applicable configuration and QA gates. |

The app-owned interface must use product language such as commerce,
subscription, or entitlement; domain/UI modules must not expose RevenueCat
types. Prefer adding even that interface later when no current caller or domain
boundary needs it. Reopen the decision when an approved paywall or IAP milestone
appears, platform sharing changes, a native StoreKit implementation becomes
costly to operate, backend entitlement reconciliation is required, or the
commercial model materially changes.

The suitability decision is local and non-mutating. Do not invoke developer
service governance, create a RevenueCat account/project/app, add a package, or
touch App Store Connect while selecting `not-applicable` or
`deferred-no-sdk`.

## Conditional References

Open only the references needed for the task:

- `../templates/commerce/revenuecat-topology.md` for project/platform/Web
  billing/backend topology, identity, entitlement authority, client
  architecture, trials, plan changes, and data retention.
- `../templates/commerce/revenuecat-credentials.md` for project-local
  MCP/Management API access, REST fallback, Apple credential handling, secure
  upload, and credential-upload troubleshooting.
- `developer-service-api-credential-automation.md` only after this coordinator
  has selected the account/project/scope, for controlled-browser secret
  ingestion, bounded activation, materialization cleanup, and non-secret return.
- `../templates/commerce/revenuecat-store-qa.md` for store product setup,
  notification gates, environment lanes, purchase scenarios, and QA evidence.
- `apple-developer-api-automation.md` for Apple account/project identity,
  account-level `.p8` references, API-first store operations, and classified
  browser exceptions.
- `browser-automation-fix.md` for generic browser-control discipline.
- `codex-browser-automation-fix.md` for Codex browser route/session failures.

The main workflow remains authoritative for routing, authorization resolution,
sequencing, status, safety, verification, documentation, and completion. Apply
`../rules/agent-access-mode-authorization.md` instead of introducing a second
confirmation convention.

## Operating Contract

RevenueCat work has four ownership lanes. Completion requires every applicable
lane, not merely app code or Dashboard setup.

| Lane | Owns | Required evidence |
| --- | --- | --- |
| Product/architecture | Entitlement meaning, packages, identity, platform sharing | Approved decision and entitlement contract |
| App code | SDK, central service, paywall, purchase/restore, safe missing config | Tests, builds, smoke evidence |
| RevenueCat | Project, Apps, Products, Entitlements, Offerings, Packages, public keys | Project-local MCP/REST readback or screenshot |
| Store | Credentials, real products, pricing, availability, notifications, purchase lane | Boolean credential status and sandbox/TestFlight QA |

Default sequence:

1. Run the Apple suitability gate only when product evidence makes it
   applicable. Stop after recording
   `not-applicable` or `deferred-no-sdk`.
2. For `modular-disabled` or `active`, decide topology, billing authority,
   identity, and platform sharing.
3. Approve entitlement, offering, package, and product identifiers only for the
   selected commercial milestone.
4. Implement the app-owned interface and isolated RevenueCat adapter. Keep the
   default composition disabled; activate it only in an explicit integration or
   active environment lane.
5. Dry-run intended Dashboard/store mutations and show target account, project,
   app, environment, identifiers, and consequences.
6. Resolve mutation authority through
   `../rules/agent-access-mode-authorization.md`. An in-scope bounded Test Store,
   Development, or sandbox write under unrestricted mode needs no duplicate
   question. Credential, production, pricing/billing, contact, submission,
   destructive, and scope-expansion gates remain explicit unless the exact
   action is already authorized in the current request.
7. Configure RevenueCat through project-local official MCP or REST.
8. Configure store credentials through an approved secret-backed path.
9. Configure real store products, metadata, pricing, availability, and
   notification routing.
10. Run local verification, then Test Store, sandbox/TestFlight, and production
    lanes as applicable.
11. Read back every external mutation and update non-secret project records.

When the selected monetization model is the pure-local lifetime-first preset,
run the project-owned `pricing-policy.template.json` derivative through
`devrules commerce pricing audit` before step 9, then use
`templates/commerce/apple-pricing-operations.md`. RevenueCat package names and
offerings map the products; they do not change Apple's distinction between
monthly/yearly subscriptions and the lifetime non-consumable.
Reference prices never authorize catalog creation. Require the project-specific
competitor/function assessment, recommendation rationale, and user approval of
the exact numeric prices before store configuration.

Do not make product-facing, account-authority, credential-scope, pricing,
availability, submission, or production choices on the user's behalf.

## Status Model

- `not-applicable`: RevenueCat was evaluated and rejected with a recorded reason.
- `deferred-no-sdk`: RevenueCat was evaluated and intentionally remains absent;
  the decision includes concrete reopen triggers.
- `modular-disabled`: an isolated adapter is available to an explicit
  integration build, while the normal app build/link path and runtime
  composition remain RevenueCat-free.
- `app-code-ready`: central service, safe missing config, testable entitlement
  state, and local tests/builds pass.
- `test-store-ready`: Test Store drives app-flow checks; no real-store evidence
  is implied.
- `configured`: intended RevenueCat resources exist, public key storage is safe,
  credential boolean readback succeeds, and secret checks pass.
- `product-ready`: real products match identifiers and metadata, store warnings
  are cleared, and products attach to the intended entitlement/offering/package.
- `purchase-qa-ready`: sandbox/TestFlight purchase, restore, renewal, and
  entitlement refresh pass on target platforms.
- `release-ready`: build and first product submission gates are ready; required
  metadata, screenshots, notifications, and remaining blockers are explicit.

Never promote status using evidence from a weaker environment lane.

## Safety And Authority Gates

- Never commit or print RevenueCat management secrets, webhook tokens, Apple
  `.p8` contents, service-account JSON, bearer tokens, cookies, or signing keys.
- Never place raw secrets in source, docs, reports, terminal arguments,
  `devrules/memory/`, Info.plist source, Xcode project files, or package metadata.
- RevenueCat Dashboard automation must resolve the current project's encrypted
  logical credential and inject `REVENUECAT_MCP_API` only into its bounded
  MCP/REST process; never silently reuse a global key.
- If a tool requires `.env.local` or a key file, materialize a task-owned
  ignored `600` copy from the encrypted source and remove it after use.
- Public SDK keys may reach their intended client, but production values still
  follow the project's secure build-injection path.
- Web clients receive only the intended Web App public key. Management,
  webhook, and backend credentials stay in a trusted runtime.
- Bind account, project, app, store, bundle/package ID, environment, credential
  scope, and requested mutation before any write. Fail closed on mismatch.
- Prefer team/account credentials for durable integrations when available;
  preserve least privilege and explicit consumer/trust-boundary records.
- Use bounded commands for Keychain, signing, browser, and store operations.
  Stop after the first prompt, authorization failure, or unexplained stall.
- Do not create, rotate, revoke, upload, submit, price, publish, or change
  availability without explicit authority for that side effect.
- Serialize mutations against one store account. Poll one operation to a
  terminal state before starting the next.
- On rate limiting, record the operation, wait a bounded cooldown, retry once
  serially, then read state. Never fan out equivalent writes.
- Name exact blockers; do not imply production or purchase readiness.

## RevenueCat Credential Lanes

| Credential | Provider scope | Rule |
| --- | --- | --- |
| Public SDK key | One RevenueCat App/client | Intended client only. It is not a Dashboard, MCP, or management credential. |
| V2 secret API key | RevenueCat project, with selected V2 permissions | Prefer for direct project automation. Create it in the exact project's API-key settings, capture it through the credential leaf, and keep it server-side. |
| OAuth access/refresh token | Developer identity and granted scopes; may span projects | Prefer for an approved third-party integration. Record consent scopes, developer identity, accessible projects, and refresh/revocation ownership. Do not describe it as project-isolated. |

After bootstrap, MCP/REST owns routine configuration and readback. Dashboard is
valid for the initial key creation/one-time reveal, OAuth consent, interactive
account action, or a verified API gap. `401`, `403`, rate limits, wrong project,
or a broken MCP/REST adapter is not a browser fallback.

## Required Decisions

Before implementation, record non-secret answers:

- Product boundary and RevenueCat Project/App topology.
- Platforms, Universal Purchase or separate records, and Web billing lane.
- Stable App User ID, anonymous/login/merge/restore behavior, and account owner.
- RevenueCat billing truth and the single application entitlement projection.
- Entitlement, offering, package, and byte-identical store product IDs.
- Trial, subscription group, upgrade/downgrade/crossgrade, lifetime, and data
  retention behavior.
- Store credential trust boundary and consumers.
- Active environment lane and evidence required to advance it.
- Web checkout, tax/refund owner, webhook receiver, deduplication, retry, and
  reconciliation path when Web is in scope.
- Notification scope and any deliberate milestone deferral.

Use `revenuecat-topology.md` to resolve these decisions. Stop for user choice
when evidence conflicts or the decision changes product behavior.

## Activated App Implementation Gate

Apply this gate only to `modular-disabled` and `active`. The app must:

- Own a commerce/subscription interface outside the RevenueCat adapter; views
  and domain modules depend on that interface and never import RevenueCat.
- Keep RevenueCat package products, imports, concrete types, and mapping code in
  one adapter target/package. Keep `RevenueCatUI` separate and absent unless an
  approved paywall implementation requires it.
- Use a free/disabled implementation in the default composition. The default
  build or scheme must not link the adapter, and the default runtime flag must
  be false.
- Configure RevenueCat once through the adapter only after both the explicit
  build lane and runtime flag are enabled and the intended public key is
  present.
- Map one stable signed-in user consistently across platforms when sharing is
  intended.
- Treat anonymous identity, login, logout, aliasing, restore, and merge as
  explicit flows that never re-key or delete user content.
- Handle a missing public key or disabled flag as free/disabled behavior without
  calling `Purchases.configure`, starting RevenueCat networking, or crashing.
- Load offerings, packages, localized prices, and trial metadata dynamically.
- Keep Restore Purchases visible.
- Gate premium commands without deleting or destructively converting user data
  after cancellation, expiry, refund, billing retry, or revocation.
- Preserve previously verified access through transient network/read failures
  according to the approved policy.

Tests must prove the default build/composition is disabled and RevenueCat-free.
The explicit integration lane must cover adapter mapping, identity stability,
missing config, purchase state transitions, restore, and applicable
retention/plan-change paths.

## RevenueCat Configuration Gate

Use `revenuecat-credentials.md` before MCP/REST or Apple credential work.

Required pre-write smoke:

1. Resolve the project-bound encrypted credential and activate it in the
   bounded MCP/REST process without printing it.
2. Read the intended RevenueCat project and app.
3. Match project name, app bundle/package ID, environment, entitlement,
   offering, and product IDs to repository facts.
4. Present the intended create/update operations as a dry run.
5. Resolve external-mutation authority through the access-mode rule; do not ask
   again when the current task and unrestricted mode already authorize the
   bounded non-production write.

Required configuration/readback:

- Project and store-specific App match the approved boundary.
- Entitlement exists.
- Real products exist and attach to the entitlement.
- Current offering exists and packages attach to it.
- Public SDK key is stored through the approved local/build path.
- Real-store credential state is verified through non-secret boolean/status
  fields.

Use REST when first-class MCP cannot consume the project-local key or targets a
different account/project. REST is not permission to bypass retained authority
gates, secret handling, schema validation, or readback.

## Store And Release Lanes

Use `revenuecat-store-qa.md` for setup and checklists.

Keep these lanes separate:

| Lane | Valid evidence | Cannot prove |
| --- | --- | --- |
| RevenueCat Test Store | SDK wiring, offering/paywall UI, entitlement mapping, restore UI | Apple receipts, real products, sandbox renewal, TestFlight, production |
| Sandbox/TestFlight | Real-store purchase, receipt validation, restore, renewal/refund, install/upgrade | Production review approval or live billing |
| Production | Approved-product live purchase/restore and production entitlement behavior | Missing earlier gates |

TestFlight uses sandbox transactions with the real store App public SDK key and
real products, never Test Store products or keys.

For a first App Store subscription, independently prove:

1. The subscription is ready to submit.
2. The new app version has its build and required metadata.
3. The ready product is attached only after explicit submission authority.

Do not mark `purchase-qa-ready` from unit tests, local StoreKit, or Test Store
alone. Do not mark `release-ready` until sandbox/TestFlight evidence and store
metadata readiness are both addressed or exact blockers are named.

## RevenueCat-Specific Browser Deltas

Apply the generic browser workflows linked above, then:

- Prove the selected Dashboard account, project, App, and bundle/package ID from
  visible landmarks before a RevenueCat write.
- Treat a connected MCP/global credential that targets another RevenueCat
  project as an account-boundary failure; switch to project-local MCP/REST.
- Prefer MCP/REST for non-visual resource configuration and readback.
- Use Dashboard UI only when the needed RevenueCat action is unavailable through
  approved API tooling.
- For Apple-side products, metadata, TestFlight, provisioning, upload, and
  review state, follow `apple-developer-api-automation.md`; do not use App Store
  Connect browser automation merely because the RevenueCat task already opened
  a browser.
- For Apple credential upload, verify accepted file/type requirements and local
  file-access permission before retrying; use the credential template's
  root-cause checklist rather than repeated uploads.
- Keep important user tabs open and preserve the latest readback/checkpoint.

A browser route/profile failure does not prove RevenueCat authentication or
Apple credentials are invalid. Diagnose each evidence chain independently.

## Verification

Local:

- For `not-applicable` and `deferred-no-sdk`, repository inspection proves no
  RevenueCat package/product dependency, imports, initialization, key, or
  generated placeholder was added by the decision.
- For `modular-disabled`, target/dependency inspection and a normal app build
  prove the default scheme does not link the adapter; imports exist only in the
  adapter; a dedicated opt-in scheme builds/tests it; and a default-launch smoke
  proves no RevenueCat initialization or network activity.
- Relevant unit/integration tests and platform builds pass.
- Secret scan covers touched files, key blocks, API/bearer tokens, and known
  prefixes.
- `git check-ignore` proves local credential files/directories are ignored.
- `git ls-files` proves `.p8`, `.env.local`, and local credential inventories
  are untracked.
- `git diff --check` passes.

External:

- Project-local MCP/REST readback targets the intended project/app.
- Store app and bundle/package ID match.
- Products attach to intended entitlement, offering, and packages.
- Public key exists in secure storage without being printed.
- Apple credential status reads configured without exposing credential values.
- Product price/duration/availability/localization/review metadata match.
- Notifications are configured or explicitly deferred with a reason.
- Sandbox/TestFlight purchase and restore activate expected entitlement.
- Cross-platform identity shares access only as approved.
- Web billing, webhook authentication/filtering/idempotency/retry/reconciliation,
  and the single entitlement projection pass end to end when applicable.

If external setup blocks a check, report `BLOCKED_BY_MANUAL_SETUP` and the exact
missing field, account permission, approval, or credential.

## Documentation

Maintain only non-secret records:

- Apple suitability lane, evidence, rationale, decision date, and explicit
  reopen triggers when commercial or entitlement evidence made the gate
  applicable. Do not create a RevenueCat-specific record for an otherwise
  generic app intake.
- Integration/launch report with project/app/product identifiers, lane status,
  evidence, blockers, and dates.
- Canonical developer-services inventory with provider/account/app mappings,
  credential names/scopes/consumers/status, and lifecycle.
- Local ignored credential inventory with key names, IDs, paths, secret-store
  names, purpose, status, and last verification date; never raw values.
- Project decision and lesson records when required by local devrules policy.

Do not write raw secrets to any documentation or memory file.

## Done Criteria

A suitability-only pass is complete when the selected lane, evidence, rationale,
and reopen triggers are recorded and its branch-specific absence or modularity
checks pass. It does not require RevenueCat or store resources.

For `modular-disabled` or `active`, RevenueCat work is complete only when:

- Current official docs were checked for each used SDK/API/store surface.
- Required topology, authority, identity, product, and lifecycle decisions are
  approved and recorded.
- App code owns the interface, RevenueCat is confined to one adapter, and
  default build/runtime composition stays disabled unless the active milestone
  explicitly enables it.
- Public client keys are injected safely; secrets are neither printed nor
  tracked.
- Every external mutation was authorized, serialized, and read back.
- Dashboard/store resources are configured or exact blockers are named.
- Product metadata and entitlement/offering/package wiring are complete or an
  exact `product-ready` blocker is named.
- Test Store, sandbox/TestFlight, and production statuses are reported
  separately.
- Applicable purchase, restore, renewal, cancellation, refund/revoke,
  plan-change, retention, identity, and Web reconciliation QA passes, or is
  `BLOCKED_BY_MANUAL_SETUP` with specific missing inputs.
- Tests, builds, secret checks, ignore/tracking checks, and project reports pass
  and are current.

## Official References

- [RevenueCat iOS and Apple-platform installation](https://www.revenuecat.com/docs/getting-started/installation/ios)
- [RevenueCat SDK configuration](https://www.revenuecat.com/docs/getting-started/configuring-sdk)
- [Apple: adding package dependencies to an app](https://developer.apple.com/documentation/xcode/adding-package-dependencies-to-your-app)
- [RevenueCat API keys and OAuth](https://www.revenuecat.com/docs/projects/authentication)
- [RevenueCat API v2 and permissions](https://www.revenuecat.com/docs/api-v2)
