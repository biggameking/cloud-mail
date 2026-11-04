---
description: Provision and operate Google Cloud Vertex AI and Gemini projects with ADC, Pi, trial tracking, and secret-safe devrules bindings.
ownership: shared
governs: external_service
activation: explicit
enforcement: advisory
decision_owner: user
side_effects: external
maturity: experimental
escape_condition: The task uses no Google Cloud or Vertex AI account, project, billing, API, credential, Pi, or usage state.
escape_scope: rule-applicability
---

# Google Cloud Vertex AI Operations

Use this workflow for Google Cloud Vertex AI/Gemini onboarding and routine
development configuration, including Agent Platform API enablement, project
and billing binding, Application Default Credentials (ADC), Pi integration,
service-account permission setup, trial-credit tracking, and usage audits.

This is a portable shared workflow. Concrete account, project, billing,
expiration, and usage facts belong in the non-secret account record and the
consuming project's managed-services inventory, never in this workflow body.
The provider dashboard is authoritative for live billing and API state. An
approved native credential profile is authoritative for credential values.

Natural-language requests such as “配置 Gemini Vertex AI 服务”, “接入 Vertex
AI 的 Gemini 模型”, “开通 Gemini Vertex API”, “把 Gemini 配到 Pi/OpenCode”,
and “configure the Gemini Vertex AI service” are all configuration intents for
this workflow. The user does not need to name Google Cloud, ADC, or a JSON
credential for the Agent to select this workflow; the Agent resolves the exact
account and credential boundary after routing.

## Required identity chain

Before any provider mutation, resolve and read back:

`accountRef → Google account → project ID → billing account → environment/region → API/service account → consumers`

Do not select a project from a browser tab, gcloud default, display name, or
similarly named project alone. A project inventory should reference one exact
account record and one binding when the consuming repository uses the managed
registry profile. A standalone account record may track account-level trial
state when no consuming repository exists yet.

## Existing-runtime failure: verify the target before repairing IAM

Use this branch when a user reports available trial credit but Vertex fails,
or when an existing consumer returns project, billing, or permission errors.
Keep the user's confirmed account fixed while investigating; a stale consumer
binding is a hypothesis, not proof that the account lost its project.

1. Read the **traffic-serving deployment's** project, location, model, auth
   mode, credential principal, and configuration precedence. Compare them with
   the repository config, ignored local overrides, and account record. Inspect
   only allowlisted identity fields; never dump environment or credential
   files. A latest uploaded version or settings response alone does not prove
   which version is serving traffic.
2. Separately read the confirmed user's visible projects and the intended
   project's ID/number, billing association, `billingEnabled`, linked billing
   account state, enabled API, and relevant IAM. Trial credit belongs to a
   billing account; an enabled API or a credit card on another page does not
   prove the consumer's target is linked to that account. Record inaccessible
   fields as unknown, not as disabled or absent.
   An active Free Trial does not require the console's **Activate** action for
   linked projects to consume trial credit. In this surface, Activate upgrades
   the billing account to Paid and ends the Free Trial; it is not a repair for
   a consumer pointed at an unlinked project. Never recommend or perform that
   upgrade merely to clear a Vertex billing-disabled error. Recheck current
   provider terms, and treat project reassociation and paid-account activation
   as separate billing mutations with separate authorization.
3. Classify the observed failure before proposing a write:

   | Observation | What it proves / next check |
   | --- | --- |
   | OAuth token issuance succeeds | Authentication only; test target-project authorization and billing separately. |
   | Missing `resourcemanager.projects.get` | This principal cannot read this target; check for a stale/wrong target before requesting access or claiming ownership corruption. |
   | `SERVICE_DISABLED` | Inspect the named service and consumer project/number; it does not prove that enabling management APIs will fix the intended runtime. |
   | Vertex billing-disabled error | Read the request target's billing association; do not rotate a working key or infer the user's trial is unusable. |
   | TLS reset/timeout before an HTTP response | Transport failure, not IAM or billing evidence. Follow the network workflow with a bounded process-scoped route; do not relogin or change system networking to mask it. |

4. If the runtime points to an unrelated project while the intended project is
   verified, present an explicit migration of the consumer's project and
   credential together. Obtain the required project/Production/credential
   authorization; do not silently switch accounts, transfer billing, grant an
   unrelated principal cross-project access, or upgrade the trial. Only pursue
   IAM/API restoration or provider support after confirming the failing target
   is actually the required project and the evidence supports that repair.

Prefer a dedicated same-project runtime identity. Cross-project service
accounts are valid only when the selected contract explicitly requires them
and target permissions are verified; credential `project_id` is not itself the
request's billing target. Never silently source credentials from a sibling
repository or ambient profile. For a same-project contract, reject a mismatched
credential before secret upload and cover that rejection with a regression
test. CLI project and ADC quota-project settings do not rewrite an explicit
project in an application's request URL.

## Agent invocation contract

Use this workflow as a resumable new-device bootstrap, not as a recipe for
copying credentials. A request can invoke it with a bounded selector such as:

```text
accountRef=<exact Google Cloud accountRef>; mode=new-device; consumers=pi[,opencode]
```

The Agent must perform these steps in order and return a secret-free receipt:

1. Call `devrules location source --json` and bind `SOURCE_ROOT` to its exact
   `sourceRoot`; never guess the devrules location from the current project or
   browser tab.
2. Read and validate the selected account record:

   ```bash
   devrules services validate \
     --root "$SOURCE_ROOT" \
     --accounts "$SOURCE_ROOT/registry/developer-account-records" \
     --json
   devrules services inspect \
     --root "$SOURCE_ROOT" \
     --accounts "$SOURCE_ROOT/registry/developer-account-records" \
     --account "<accountRef>" \
     --json
   ```

   The returned non-secret data is the account/project/billing binding, trial
   snapshot, enabled API, region, and logical credential profile. A registry
   snapshot is not proof of current billing or usage; live provider readback
   remains required for an audit.
3. Compare the record with a bounded `gcloud projects describe` and enabled
   service readback. A missing record, identity mismatch, policy drift, or
   ambiguous project blocks provider mutation; continue the read-only target
   diagnosis above rather than searching the ambient browser for a replacement
   account or treating a stale record as immutable truth.
4. Start `gcloud auth application-default login` on the new device. The user
   completes Google sign-in in that device's browser; the Agent never asks for,
   reads, copies, uploads, or prints the resulting ADC file or token. After the
   user gate returns, set the exact quota and CLI project:

   ```bash
   gcloud auth application-default set-quota-project "<projectId>"
   gcloud config set project "<projectId>"
   ```

5. Configure Pi through the versioned helper shipped with this workflow. It
   stores only the two non-secret Vertex settings in Pi's own `auth.json`,
   preserves unrelated providers, writes atomically with owner-only
   permissions, and fails closed if an existing `google-vertex` entry contains
   a key or token:

   ```bash
   node "$SOURCE_ROOT/scripts/google-cloud-vertex-pi-configure.mjs" \
     --project "<projectId>" \
     --location "<location>" \
     --dry-run --json
   node "$SOURCE_ROOT/scripts/google-cloud-vertex-pi-configure.mjs" \
     --project "<projectId>" \
     --location "<location>" \
     --apply --json
   ```

   The helper targets `PI_CODING_AGENT_DIR/auth.json` when that variable is
   set, otherwise `~/.pi/agent/auth.json`. It never stores or transports
   `application_default_credentials.json`, OAuth refresh tokens, or service
   account private keys.
6. Run the selected consumer's non-secret readiness checks. Return the exact
   `accountRef`, project ID, billing ID, consumer, auth authority (`gcloud
   ADC`), configuration path, readiness result, and verification timestamp—no
   credential value and no raw provider response that could contain one.

If the user invokes the workflow without an `accountRef`, the Agent may list
available account record references only; it must not choose one silently.

## Credential boundary

1. Prefer the native gcloud ADC profile for local development. Each device
   authenticates independently with `gcloud auth application-default login`.
   Never copy `application_default_credentials.json`, refresh tokens, browser
   cookies, or a Google service-account key between devices.
2. In a devrules account record, represent ADC with a structured
   `credentialRef` whose backend is `tool-profile`, for example a logical
   `gcloud:adc:<account-alias>` locator. The record contains the reference,
   consumers, scope, and verification date only; it never contains a value.
3. Pi's `~/.pi/agent/auth.json` is a consumer configuration surface, not a
   secret store. For ADC it may contain only `GOOGLE_CLOUD_PROJECT` and
   `GOOGLE_CLOUD_LOCATION`. Do not put an API key, OAuth token, refresh token,
   or service-account JSON in it.
4. If a consumer genuinely requires a JSON credential file, first resolve the
   exact account, scope, consumers, and replacement authority. Use the
   `developer-service-api-credential-automation.md` leaf with a structured
   `credentialRef` and a protected-file activation. Never pass the JSON as a
   command argument, print it, commit it, or leave it in a repository.
5. Static service-account keys are a last resort. If organization policy blocks
   key creation, prefer user ADC for local development, short-lived service-
   account impersonation, or Workload Identity Federation. An unattended
   external runtime must have a supported durable identity; a manually pasted
   short-lived token is not a durable repair. Do not weaken policy by default.
   The explicitly authorized exception below is not an automatic fallback.

### Authorized one-time key exception

When the runtime requires a key and no supported approved keyless route is
available, ask once for the exact exception: project and service account,
temporary policy privilege if needed, one key, destination secret store,
restoration, and task-created-key cleanup. A generic request to fix Vertex is
not authority to grant organization privileges or relax policy. Project Owner
does not by itself establish permission to edit organization policy.

1. Capture local and effective policy, inheritance, etags, existing IAM
   bindings, and user-managed key IDs. Persist a non-secret recovery receipt
   before mutation. Grant only the approved missing privilege, preferably with
   an expiry; exempt only the target project, never the whole organization.
2. Confirm effective policy with the selected API's semantics. In the v1
   BooleanPolicy JSON representation, `booleanPolicy: {}` represents the
   default `enforced=false`; a missing policy object is not proof of that
   state. Do not wait forever for an explicitly serialized `false`, or apply
   this default to unrelated/unknown response shapes.
3. Create one key and transfer it through stdin or an owner-only temporary
   file/directory to the approved runtime secret store. Keep only key ID,
   principal, destination, and timestamps in receipts. If a write's outcome is
   unknown, reconcile remote key IDs before retrying; key creation is not
   idempotent. Never print the response containing private key material.
4. Restore policy in an unconditional cleanup path and read back the effective
   result. If the original project inherited its policy, remove the temporary
   override instead of leaving a new explicit policy. Remove only this task's
   temporary IAM grant, preserving existing members and conditions and using
   current etags.
   Verify both restorations; an expiry is a safety net, not cleanup evidence.
5. Delete transfer files after verified secret storage. If rollout fails,
   reconcile whether the new key is in use before authorized key cleanup; do
   not revoke unrelated or still-required credentials. An interrupted restore
   remains an explicit security recovery item, not a completed migration.

### Runtime cutover and acceptance

Keep project configuration and its credential in one deployable version when
the platform supports it; preserve unrelated secrets and the rollback version.
For Cloudflare Workers, check installed Wrangler help for `versions upload`
with `--secrets-file`/`--keep-vars`, read the uploaded version's bindings, then
deploy that exact version and read back traffic allocation. Inspect the
application's auth precedence so an old access token cannot shadow the new
service-account secret. Never assume a secret-update command targets an
arbitrary version without checking its supported flags.

A secret already stored in one runtime is not a transferable credential
authority. Cloudflare and similar secret stores intentionally do not reveal the
value for copying into another Worker. For each additional consumer, resolve a
reviewed secure source that can materialize the credential, or create a
dedicated runtime identity/key through the authorized exception above. Prefer
one runtime service account per independently deployed consumer; when an
explicit design shares a principal, use separately revocable credentials where
supported and record every consumer and the combined blast radius. Never point
a second repository at a sibling repository's ignored credential file, claim
that one Worker's secret can be reused without materialization, or revoke the
first consumer's key until replacement and readback cover all consumers.

Verify in layers: identity/billing readback, a deliberately bounded model
request, and the selected consumer's actual operation. A local network failure
may leave the direct probe unverified; an authorized runtime operation can
provide the missing proof without declaring the local probe successful.
Check run status, generated/persisted output, artifact HTTP readability, and
actual provider selection; upload success or an unintended provider fallback
is insufficient.
Website deployment, search-index notification, and storage-management-token
permissions are separate boundaries: report their failures separately when
runtime model generation and storage bindings succeed. Do not retry a costly
operation after a timeout until its run/output state is reconciled.

Close the repair by aligning local config and active account/consumer records,
retiring stale credential references, superseding incorrect blocker guidance,
and recording residual issues without turning them into Vertex failures.

## Provisioning sequence

1. Resolve the exact account and project identity; record the non-secret
   binding before remote writes.
2. Keep identity verification, tax/address declarations, payment-card entry,
   prepayment, and commercial agreement acceptance behind the account-holder
   billing/financial gate. Do not automate or infer those decisions.
3. Confirm the trial or billing status and record original credit, remaining
   credit, start date, expiry date, prepayment, and usage timestamp separately.
4. Enable only the API required by the request. For Vertex AI/Gemini this is
   normally `aiplatform.googleapis.com` (the console may label it Agent
   Platform API). Read back the enabled service from the project.
5. If a runtime identity is needed, create one purpose-specific service
   account and grant the narrowest project role required, commonly
   `roles/aiplatform.user`. Read back the exact email, role, project, and
   status. Do not create a static key merely because a service account exists.
6. Configure ADC on each device and set the quota project. Keep the active
   gcloud CLI project aligned, but remember that gcloud CLI authentication and
   client-library ADC are separate stores.
7. Configure the selected consumer (Pi or a client library) with the project
   ID and regional location. Run a non-secret readiness check before the first
   billable model request.

## Per-device ADC setup

```bash
PROJECT_ID="<exact-project-id>"
LOCATION="us-central1"

# Complete Google sign-in on this device; do not copy ADC from another device.
gcloud auth application-default login
gcloud auth application-default set-quota-project "$PROJECT_ID"
gcloud config set project "$PROJECT_ID"

export GOOGLE_CLOUD_PROJECT="$PROJECT_ID"
export GOOGLE_CLOUD_LOCATION="$LOCATION"
```

For a local user ADC flow, the process principal is the signed-in Google user,
not automatically a dedicated service account. If least-privilege service
account permissions are required, use explicitly approved short-lived
impersonation or federation and record that profile change; do not silently
switch principals.

## Pi configuration

Pi's built-in provider is `google-vertex`. In the interactive login menu:

1. Run `/login google-vertex`.
2. Select `Application Default Credentials`.
3. Enter the exact project ID and a supported Vertex regional location.
4. Do not choose `Google Cloud API key` for the ADC flow or `Service account
   credentials file` unless an approved secure file profile exists.

Start Pi with an explicit provider and model:

```bash
pi --provider google-vertex --model gemini-2.5-flash
```

Readiness checks must not print credentials:

```bash
pi auth check --provider google-vertex --json --no-refresh
pi --list-models vertex
```

The first check should report `status: ready`. A model prompt is a billable
provider operation; use it deliberately and record its resulting usage through
the billing audit rather than treating a local readiness check as usage proof.

## Consumer compatibility matrix

This matrix describes the safe ADC lane. Vendor support is version-sensitive;
the Agent must recheck the consumer's current provider documentation when a
version changes.

| Consumer | Direct Vertex ADC | Safe configuration | Boundary |
| --- | --- | --- | --- |
| Pi `google-vertex` | Yes | `gcloud` ADC plus `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_LOCATION`; use the helper above | Do not use an API key or static JSON key for this lane |
| OpenCode Vertex provider | Yes | `gcloud` ADC plus `GOOGLE_CLOUD_PROJECT` and `VERTEX_LOCATION` for the OpenCode process | Do not import Pi's `auth.json`; do not set `GOOGLE_APPLICATION_CREDENTIALS` unless an independently approved protected-file profile exists |
| CC Switch | Not a verified first-class ADC lane | It may manage generic Gemini/API/custom-endpoint profiles, but that is a different credential authority; use only an explicitly approved gateway/profile | Do not paste ADC JSON, refresh tokens, or service-account keys into CC Switch, and do not assume its proxy URL handling proves Vertex ADC support |

For OpenCode, the bounded process-level configuration is:

```bash
GOOGLE_CLOUD_PROJECT="<projectId>" \
VERTEX_LOCATION="<location>" \
opencode
```

The Google ADC login is shared by the local process through the native gcloud
credential store; no credential file is copied to OpenCode. If a CC Switch
adapter is added later, it must first document its exact auth mode, secret
authority, and consumer scope in a new non-secret profile before this workflow
can call it.

## Trial and usage audit

On each scheduled or requested audit, read the provider's current state and
update the non-secret account record:

- account/project/billing identity and environment;
- enabled Vertex API and service-account role/status;
- original trial credit, remaining credit, percentage, start date, and expiry;
- one-time prepayment separately from trial credit;
- billed usage and outstanding balance separately from promotional credit;
- audit timestamp, source surface, and next audit date.

For a "trial credit only, no card charges" constraint, verify that the linked
billing account is still an **unupgraded Free Trial**; do not infer this from a
credit balance alone. Recheck current Google terms before making a no-charge
claim. Ordinary budget alerts are not a hard spending cap, and any separate
spend-cap product needs its own verified coverage and limitations. Paid-account
activation, billing reassociation, or a spending-control change requires its
own authorization. Keep rounded credit displays, gross cost, credit offsets, net
cost, timestamps, and reporting delay distinct; do not claim an old snapshot
is the current exact balance.

At expiry, set the trial status to `expired`, capture the final remaining
credit and billed usage, and calculate `used = original - remaining`. Never
rewrite historical usage, merge the prepayment into promotional credit, or
switch accounts automatically to avoid a quota or expiration.

## Verification contract

The workflow is complete for a selected account only when:

- the exact account/project/billing chain is recorded and read back;
- no secret value appears in devrules, project files, logs, screenshots, or
  handoffs;
- the credential reference resolves to a native secure profile without
  exposing its value;
- enabled API and service-account state match provider readback;
- the selected consumer's approved auth readiness passes without token output;
- a new-device receipt identifies the exact consumer configuration surface,
  or a runtime-repair receipt proves deployment and actual output;
- any temporary policy/IAM exception is restored and transfer files removed; and
- trial/usage fields have a current source and freshness date.

Unresolved identity, credential, billing, policy, or provider drift remains
visible as `blocked` or `drifted`; do not silently select another account,
project, region, or credential. An explicitly authorized migration follows the
target-diagnosis and cutover branches above.

## Provider references

Recheck version-sensitive behavior at execution time:

- [Project billing verification](https://docs.cloud.google.com/billing/docs/how-to/verify-billing-enabled)
- [Service-account keys and organization-policy exceptions](https://docs.cloud.google.com/iam/docs/keys-create-delete)
- [v1 BooleanPolicy](https://docs.cloud.google.com/resource-manager/reference/rest/v1/Policy#BooleanPolicy)
  and [ProtoJSON default-value omission](https://protobuf.dev/programming-guides/json/#presence-and-default-values)
- [Free Trial terms](https://docs.cloud.google.com/free/docs/free-cloud-features#free-trial)
- [Cloudflare Worker versions and deployments](https://developers.cloudflare.com/workers/versions-and-deployments/)

## When not to use

- Public unauthenticated Gemini documentation or SDK explanation only.
- A project that has no Google Cloud/Vertex state and only needs generic AI
  architecture guidance.
- Credential value capture or rotation without the parent provider/account
  binding; use the credential leaf only after that boundary is resolved.
