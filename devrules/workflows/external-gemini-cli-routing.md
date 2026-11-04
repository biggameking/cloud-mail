---
description: Route explicitly requested external Gemini, Claude, frontend, or other selected-model work through a device-local, fail-closed Antigravity CLI route without changing Codex native model selection.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# External Gemini / Antigravity CLI Routing

Use this workflow when a task explicitly requests an external Gemini model,
Claude Opus 4.6 Thinking through the approved Antigravity CLI, a managed
frontend-development or novel-creation instance, or a persistent Gemini
frontend executor. It is a device-local capability overlay, not a replacement
for the Codex model or the shared orchestration contract.

## Non-negotiable order: task first, network last

An external model call is a bounded substep of the caller's task. A model or
network symptom must never replace the caller with network repair, route
migration, workflow rewriting, or unrelated cleanup.
This is the caller continuity gate: the parent task remains the owner of the
goal, output, and resume point throughout the diagnosis.

1. Freeze the parent task's inputs, current stage, output location, and resume
   point before diagnosing a preflight or model failure. A failed preflight
   pauses only the model-dependent stage; it does not authorize content writes,
   title/selection changes, or a new task shape.
2. Treat network as the last hypothesis. First make a bounded retry of the
   same call and inspect the task, CLI/session, auth, account/model/runner,
   lease/artifact, provider, and transient-state causes. One timeout or one
   `location` response is not permission to change the device network.
3. Keep diagnosis read-only or inside the exact CLI process selected for this
   device. The active Codex/ChatGPT Desktop conversation must stay alive. A
   network test that can disconnect it is invalid; a network test without an
   independent control channel is invalid. If the selected CLI call could
   disrupt the active control channel, stop and report the model stage as
   blocked.
4. After a task-owned repair or changed upstream evidence, rerun the original
   preflight with the same caller inputs and return to the exact caller stage
   (the exact blocked stage).
   If the gate remains blocked, preserve parent artifacts and report the
   blocker; do not continue exploring adjacent infrastructure.

The active Codex/ChatGPT Desktop conversation and other user sessions are the
control plane. The default route is therefore protected:

- Never reload Mihomo/Clash, toggle TUN or the system proxy, change DNS,
  rewrite a subscription/override, or switch a live group/dialer as an
  incidental response to a creative or frontend model failure.
- Prefer a process-scoped proxy or an isolated child CLI/profile for a route
  experiment. Keep the current known-good control-plane route unchanged.
- A standalone network task may mutate an explicitly owned configuration only
  after recording the final merged baseline, one reversible hypothesis,
  expected pass/fail evidence, and an independent control/restore path. Do not
  combine that maintenance window with an active creative/model call.
- If an authorized change causes reconnects or loss of the control plane,
  stop exploration, restore the exact pre-change state, verify connectivity
  read-only, and only then decide whether the caller can resume.

## Construction activation gate

The construction policy is `explicit-user-request-only`. Status inspection is
always read-only. The instance pool itself is per-device: a bound device
profile may set `agentCapabilities.antigravityInstancePool` to `unused`. That
is a valid device mark, not a missing coverage item; `ensure` must block on
that device rather than build an instance pool. It does not prohibit a
separately authorized call through that device's already logged-in ambient
CLI as defined below. Creating, adopting, refreshing, or repairing an
Antigravity instance overlay is authorized only when the user explicitly
mentions Antigravity/`agy`, identifies instance setup or management, and
selects the device and purpose. An ordinary frontend or novel task does not
authorize construction, account enrollment, login, persistent routing, or
model calls.

No SessionStart hook, dashboard refresh, template activation, released-template
convergence, project initialization, Skill dispatch, or detected local account
may run the construction path. The unified entry points are:

```text
devrules antigravity status --json
devrules antigravity ensure --purpose frontend --purpose novel --dry-run --json
devrules antigravity ensure --purpose frontend --purpose novel --apply --json
```

`status` never writes. `ensure` requires at least one explicit purpose, defaults
to dry-run, derives metadata only from already-authorized device routes, and
requires `--apply` before writing. It never discovers accounts, logs in, copies
credentials, enables the resident frontend lane, or performs a model call.

The purpose layer keeps intent separate from the currently selected model:

| Purpose | Private selection slot | Default | Execution contract |
| --- | --- | --- | --- |
| `frontend` | `external-agents/opus/model-selection.json` | Claude Opus 4.6 / high | One explicit account route per interactive launch; live preflight at launch; no persistent executor by default. |
| `novel` | `external-agents/gemini/model-selection.json` | Gemini 3.8 Flash / high | Serialized creative pool with bounded quota-only failover on devices that use the instance pool; a device marked `unused` uses its authorized ambient route with no account rotation. |

Both selections remain allowlisted and independently lockable. A model change
does not rename the purpose, enable automation, or alter the other purpose.

## Route and selectable target

The route boundary is fixed, while the device-local model target is selected
from a reviewed allowlist:

- provider: `antigravity`;
- authentication policy: `existing_device_login_only`;
- binary: the exact absolute `agy` path recorded in the private device config;
- invocation: the exact absolute wrapper recorded in the private device config.

The selected model must be one of the device-local, de-duplicated base model
allowlist entries (`gemini-3.8-flash`, `gemini-3.7-flash`, `gemini-3.6-flash`,
`gemini-3.5-flash`, `gemini-3.1-pro`, `claude-sonnet-4-6`,
`claude-opus-4-6`, or `gpt-oss-120b`) and effort must be one of `low`,
`medium`, or `high`. The dashboard stores these as two independent fields;
the adapter resolves them to the concrete CLI catalog id immediately before a
call (for example, `gemini-3.8-flash` + `high` becomes
`gemini-3.8-flash-high`. The default dashboard selection is
`gemini-3.8-flash` / `high`. Gemini 3.7 remains allowlisted for tasks that
already carry a persistent 3.7 model lock.
Never invoke an IDE/Desktop/Cockpit process, `q`, a copied global Gemini
profile, or a different provider. Never silently substitute an account or
fallback route. Codex's native model selection is unchanged.

## Per-device ambient current-user route

When the bound device profile sets
`agentCapabilities.antigravityInstancePool` to `unused`, an explicitly
authorized creative call may use that device's existing Antigravity CLI login
under the current operating-system user's real home. The shared device profile
contains only the capability mark; it never stores the user's identity or
credential state. The local wrapper must pin the official CLI binary and locked
model, derive HOME from the operating-system account rather than caller input,
set `XDG_CONFIG_HOME` under that home, enable headless mode, disable automatic
updates, remove alternate API-key variables, and serialize creative calls.

This mode has one route and no account pool: no isolated HOME, independent
instance, account enrollment, account switching, or failover. The official CLI
owns access to its existing device login. The project must not inspect token
contents, read Keychain values, unlock Keychains, open OAuth, launch a browser,
or fall back to another account/provider. Local path checks only establish
that the fixed CLI route is configured; a fresh nonce-bearing response from
the exact locked model is required to prove a live call. If the CLI reports
that authentication is needed, stop before creative generation and leave the
login recovery to the user.

Do not route this mode through a dispatcher that selects isolated account
homes. Use the existing project or device guard that pins the official CLI,
locked model, and real current-user home. A Google location-eligibility error
is an upstream rejection, not proof that the local TUN missed its rule. Check
the exact request host's configured rule and the current US egress separately;
do not repeat an unchanged model request or switch account, endpoint, or model
to get around the rejection. Google account-country eligibility remains a
separate provider-side condition.

All other device profiles retain the isolated route and provisioning rules in
the sections below. A device marked `unused` must not run instance-pool
construction or independent-model-instance launch commands.

## Device-local state

The shared repository may contain only the schema, workflow, and non-secret
defaults. The private overlay lives outside Git, normally at:

```text
~/.config/devrules/external-agents/gemini/<account-label>.json
```

The overlay contains an opaque account label, not an email address, token,
cookie, keychain reference, or raw CLI state. Its minimum shape is:

```json
{
  "schemaVersion": 1,
  "kind": "external-gemini-route",
  "accountLabel": "<user-supplied-label>",
  "state": "awaiting_provisioning",
  "provisioningRequired": true,
  "binaryPath": "/absolute/path/to/agy",
  "dedicatedHome": "/absolute/path/to/dedicated-cli-home",
  "wrapperPath": "/absolute/path/to/agy-gemini",
  "target": {
    "provider": "antigravity",
    "model": "gemini-3.8-flash",
    "effort": "high",
    "authPolicy": "existing_device_login_only"
  },
  "frontendSubagent": {
    "enabled": false,
    "laneId": "frontend-gemini",
    "requiresBakeoffAcceptance": true
  }
}
```

The device-level selection is kept separately from account routes:

```json
{
  "schemaVersion": 1,
  "kind": "external-model-selection",
  "locked": true,
  "provider": "antigravity",
  "model": "gemini-3.8-flash",
  "effort": "high",
  "authPolicy": "existing_device_login_only"
}
```

Purpose selections are stored with restrictive local permissions and contain
no account identifier or credential material. Novel creation uses
`~/.config/devrules/external-agents/gemini/model-selection.json`; frontend
development uses
`~/.config/devrules/external-agents/opus/model-selection.json`. The historical
slot names are compatibility paths, not fixed-purpose model constraints. A
dashboard may expose unlock, choose, then lock-and-apply controls, but a draft
is never used by a caller and merely opening the page must remain read-only.

If a device has no overlay, provisioning must stop and ask the user for one
explicit account label before creating it. Do not infer an account from the
machine, a browser, an IDE, a keychain, or another CLI. A device may enroll
multiple explicitly selected opaque labels, but the label list and its full
account identifiers remain device-local and are intentionally not persisted by
this route.

## Provisioning boundary

Installing the official CLI binary is a routine local setup action. Login is a
separate credential-boundary action and is never implicit. The agent must not
open a browser, invoke OAuth, start an interactive login, infer an account, or
print tokens, cookies, emails, or keychain data. A local provisioning adapter
may transfer an already-existing device session only after the user explicitly
supplies the exact account identifier and passes `--apply`.

On macOS, the supported local adapter is Cockpit Tools' authenticated localhost
session. `provision-cockpit` performs this bounded flow:

1. read the local Cockpit server metadata and request its account list with
   tokens over the authenticated localhost WebSocket;
2. require exactly one match for the user-supplied account identifier;
3. keep the access/refresh material in memory and write the Antigravity
   keyring payload only to the new dedicated home's
   `Library/Keychains/login.keychain-db`;
4. run the fixed wrapper, which scopes `HOME` and `XDG_CONFIG_HOME` to that
   home and unlocks that account's dedicated Keychain immediately before every
   CLI process; if the exact Keychain cannot be unlocked, stop before starting
   the official CLI rather than letting it fall through to OAuth;
5. persist `ready` only after the real nonce preflight succeeds.

The raw credential is never written to the route config, shared repository,
stdout, or a global profile. The account identifier is used only for the
explicit provisioning request; the route stores the opaque account label.
`security` operations are restricted to the exact dedicated keychain. A JSON
token snapshot alone is not considered a login state for the official macOS
CLI, and the global keychain, `q`, IDE/Desktop, and ambient Cockpit process are
never execution fallbacks.

Initialize and explicitly provision a device-local route with:

```text
node scripts/antigravity-gemini-route.mjs init --account-label <opaque-label>
node scripts/antigravity-gemini-route.mjs provision-cockpit \
  --config <private-config> --account-email <exact-account> --apply
```

If the adapter cannot find the exact account, the dedicated keychain cannot be
created, or the live model check fails, the initial provisioning transaction
does not publish the route as live-callable. A successful credential transfer
with an unavailable upstream model is initially recorded as
`preflight_blocked`, not as `ready`; rerun `preflight` after the upstream
condition clears. After a route has already passed a live preflight, a later
transport, provider, quota, request, lease, capacity, session, output, cleanup,
or orchestration failure preserves its login health and records a typed failure
receipt; it does not send the route back through account authorization.
`upstream-location-unsupported` means authentication and
model selection succeeded but the upstream API rejected the current account or
network location; do not treat it as a token failure or proof that the local
route is wrong, and do not work around it by changing provider, account,
endpoint, or model. On devices without Cockpit Tools, require
the user's explicit account identifier and an equivalent approved
existing-session provisioner; never guess or fall back to another provider.

The dedicated home must be a new CLI-only directory. It must not be the global
home and must not be populated by copying `q`, IDE/Desktop, Cockpit, or global
Gemini state. A ready overlay is not sufficient by itself: a real preflight
must still prove that the dedicated wrapper can reach the locked model and
return a nonce-bearing response with a session identifier and no error.

## Wrapper contract

The wrapper is the only allowed process boundary. On an isolated-route device
it sets the dedicated child-process environment and then `exec`s the fixed
binary:

```sh
#!/bin/sh
set -eu
agy_bin='/absolute/path/to/agy'
agy_home='/absolute/path/to/dedicated-cli-home'
agy_keychain="$agy_home/Library/Keychains/login.keychain-db"
export HOME="$agy_home"
export XDG_CONFIG_HOME="$agy_home/.config"
export AGY_CLI_INTERACTIVE_HEADLESS=1
export AGY_CLI_DISABLE_AUTO_UPDATE=1
unset AGY_ADC_AUTH GOOGLE_API_KEY GEMINI_API_KEY GOOGLE_APPLICATION_CREDENTIALS
if [ -x /usr/bin/security ]; then
  if [ ! -f "$agy_keychain" ]; then
    printf "%s\\n" "devrules-route-error:existing-login-missing" >&2
    exit 78
  fi
  if ! /usr/bin/security unlock-keychain -p "" "$agy_keychain" >/dev/null 2>&1; then
    printf "%s\\n" "devrules-route-error:existing-login-locked" >&2
    exit 78
  fi
fi
exec "$agy_bin" "$@"
```

The wrapper must not accept a caller-provided binary, provider, or alternate
home. On an ambient-route device it instead pins the official binary and the
real current-user home, and rejects model or effort values that conflict with
the locked selection. Route launchers own model/effort flags and read only the
locked device selection.
`scripts/antigravity-gemini-route.mjs` creates and audits this wrapper without
storing secrets.

On Windows, the initializer records a `.ps1` wrapper and the route invokes it
through a hidden, non-interactive Windows PowerShell process. The wrapper keeps
the same isolated-home, credential-environment, model-lock, and fail-closed
contract; Windows does not use POSIX executable mode bits. The current
`provision-cockpit` adapter remains macOS-only because it depends on the
Cockpit Tools authenticated localhost session and macOS keychain layout. A
Windows route therefore requires an explicitly approved existing-session
provisioner before it can become `ready`; the route must not infer a login or
silently use a desktop/IDE session.

## Preflight and execution

Run the route CLI from the repository root:

```text
node scripts/antigravity-gemini-route.mjs status --config <private-config>
node scripts/antigravity-gemini-route.mjs provision-cockpit --config <private-config> --account-email <exact-account> --apply
node scripts/antigravity-gemini-route.mjs preflight --config <private-config>
node scripts/antigravity-gemini-route.mjs run --config <private-config> -- <prompt>
```

`preflight` fails closed when any path, wrapper invariant, provisioning state,
or target check is missing. It first verifies the selected model in the CLI's
catalog, then performs a real nonce prompt using the locked model, effort,
headless, JSON, and timeout flags. A catalog listing alone is never reported as
a live success. The route records only privacy-safe evidence: target
model/effort, fixed provider, session-present, nonce-present, and error-free
status.

The execution command repeats the preflight and rejects caller-supplied
reserved routing flags. It must not be used as a generic shell escape hatch.
Any output containing credential-like material is rejected rather than printed.

### Authorization continuity and preflight ownership

For an isolated route, `scripts/antigravity-gemini-route.mjs` owns static route
validation, Keychain checks, model-catalog validation, real nonce preflight,
and authorization failure classification. The creative pool and independent
model-instance overlay must invoke that route preflight with the route's
absolute private config and locked selection; they must not duplicate those
checks, reinterpret raw CLI stderr, or substitute their own `HOME` for the
control-plane process. The canonical preflight regenerates the deterministic
wrapper from the already-selected private route before starting the child.

For a device marked `antigravityInstancePool: unused`, the fixed current-user
wrapper owns only local path checks, model locking, environment sanitization,
and serialization. The creative caller owns the real nonce call through that
wrapper and must stop on any authentication prompt or failed response. It
must not invoke isolated-route provisioning, Keychain helpers, or account
rotation.

Provisioning creates a new opaque `loginGeneration`. Every privacy-safe
`lastSilentCheck` and `lastFailure` receipt carries that generation and an
`observedAt` timestamp. State resolution is total-ordered:

| Evidence | Login-state effect | User authorization request |
| --- | --- | --- |
| Newer successful silent check for the current login generation | Clear an older failure for that generation | Never |
| Hard authentication rejection or missing dedicated login in the current generation | Block only that generation | Only after the typed receipt proves `userActionRequired: true` |
| Dedicated Keychain is temporarily locked or unreadable | Keep the generation and schedule a silent recheck | Never |
| Authentication failure from an older generation | Ignore it for current admission and silently recheck | Never |
| Transport, provider, quota, request, admission, capacity, lease, session, timeout, output, cleanup, orchestration, or unknown failure | Preserve login health and record the actual class | Never |

`ready` means the route has a configured login generation that previously
passed; it is not a permanent live-callability claim. Each actual launch or
generation performs a fresh silent preflight. Conversely, an expired or absent
fresh receipt means “silent check due”, not “ask the user to authorize”. A pool
may admit `silent-recheck-due` and `quota-recheck-due` routes only by running
the canonical preflight first. A current-generation hard authentication block
is the only `login-action-required` state and is never hidden behind a generic
“no route” or “preflight failed” message.

Every failed caller response must include the stable failure class, whether an
interactive authorization attempt was detected, and whether user action is
actually required. The default wording is “silent call unavailable: <cause>;
no interactive authorization attempted; login health preserved”. If the
upstream CLI emits an OAuth/browser/consent attempt despite headless policy,
devrules stops before launching the requested model and records
`interactiveAuthAttempted: true`; it does not open a browser or convert that
attempt into permission to re-enroll the account.

## Failure classification, bounded retry, and cleanup evidence

An external CLI failure is a layered incident, not a single "login failed"
state. Keep the original caller inputs and classify the first observed failure
before attempting repair:

1. **Route/configuration**: the binary, wrapper, isolated home, model lock, or
   account route is missing or inconsistent.
2. **Authentication/session**: the existing device login is absent, expired,
   unreadable, or rejected by the provider.
3. **Transport/provider**: DNS, TLS, HTTP, location, quota, or upstream
   service evidence prevents a call after the route has passed local checks.
4. **Request/model**: the locked model rejects the request, times out, or
   returns an invalid response.
5. **Orchestration/artifact**: the owned process, lease, response capture, or
   target artifact was not finalized or verified.

These classes must remain distinct in the receipt. For example, a TLS timeout
while refreshing an existing session is transport evidence, not proof that the
account credential is expired; an account visible to an approved local
provisioner is not proof that the token endpoint is reachable. Do not open an
OAuth window, re-enroll an account, switch providers, or switch models to make
an ambiguous class disappear.

Recovery is bounded and evidence-driven:

- preserve the exact prompt, target, route label, model/effort, stage, and
  attempt key in the private receipt without storing tokens, cookies, email
  addresses, or transcript text;
- retry the same operation at most once when the retry is justified by changed
  evidence (for example, a released owned lease or a confirmed transient
  provider response); never use an unchanged retry to conceal an unknown
  failure;
- after a task-owned repair, rerun the same route-specific preflight before the
  original call, and return to the caller's exact blocked stage;
- verify response capture, target-file bytes, and downstream validation as
  separate claims. A zero exit code or non-empty model response is not an
  artifact-success receipt.

### Cleanup must not replace the primary diagnostic

The wrapper or supervisor owns only the process and process group that it
started. Cleanup is a finalizer and must be idempotent. On macOS and other POSIX
systems, group termination can itself report a permission or missing-group
error after the child has already exited, the group has been reaped, or the
group is no longer accessible. That secondary cleanup error must never replace
the primary provider, authentication, transport, timeout, or response error.

The finalizer must therefore:

- retain the original exit status, stdout/stderr classification, timeout, and
  provider error as the primary result;
- record any cleanup failure in a separate privacy-safe `cleanup_error` field;
- fall back only to terminating or killing the directly owned child when group
  cleanup is unavailable and ownership is still proven; never signal an
  unknown PID or broad process family;
- release the lease and close the capture exactly once, then report success
  only when the requested response and artifact checks pass.

Tests for a runner or wrapper must exercise both a primary CLI failure followed
by a cleanup exception and a successful call followed by normal cleanup. The
assertion is that the first case remains the original failure class with
cleanup evidence attached, while the second case remains successful and
leaves no owned process or lease behind.

## Device-local creative account pool

When the user explicitly authorizes more than one account on the same device,
each account remains a separately provisioned route with its own opaque label,
dedicated HOME, dedicated Keychain and real nonce preflight. Enroll only those
explicit routes in the private pool; the pool never discovers accounts, stores
email addresses, copies credentials between homes, or points an existing route
at a different account.

This pool applies only when the device profile's
`antigravityInstancePool` capability is `required` or `optional`. When it is
`unused`, do not initialize or invoke this pool; use only the exact ambient
current-user route if that call was explicitly authorized.

The device entry point is:

```text
~/.codex/bin/agy-creative-gemini status
~/.codex/bin/agy-creative-gemini run -- <prompt>
```

Its private config and runtime state live under
`~/.config/devrules/external-agents/gemini/`. Initialize it from the mutable
source clone with ordered, opaque routes:

```text
node scripts/antigravity-gemini-pool.mjs init \
  --route <preferred-label>=<preferred-private-route-config> \
  --route <standby-label>=<standby-private-route-config>
```

The pool is a bounded continuity lane, not parallel quota aggregation:

- it serializes creative calls across all enrolled accounts;
- it attempts at most two distinct routes per creative call, so one call can
  switch accounts at most once;
- it switches during a call only for the explicit
  `upstream-quota-exhausted` classification;
- authentication, account mismatch, provider/model drift, unsupported
  location, timeout and ordinary upstream failures stop without switching;
- a quota-exhausted route enters a persisted cooldown until provider reset
  evidence, `retryAfterSeconds`, or a conservative exponential recheck window;
- an awaiting-provisioning or failed-preflight route is never executed;
- all routes read the same locked device-local Antigravity model/effort
  selection and retain `existing_device_login_only`; there is no provider,
  account, or implicit model fallback.

On Windows, the generated launcher is a private `.cmd` entry point that
forwards the original arguments to the pinned Node pool runtime and its private
config. The launcher is a process-boundary adapter only; it does not add a
native Antigravity runtime bridge or change the provisioning boundary.

Official CLI quota fields such as `remaining_fraction`, `reset_time` and
`reset_in_seconds` are privacy-safe scheduling evidence when available. Never
persist the accompanying email or transcript fields. An explicit
`RESOURCE_EXHAUSTED` response remains the authoritative exhaustion signal; do
not invent quota numbers, assume undocumented limits, or cycle accounts on a
timer while the cooldown attempt key is unchanged.

## Independent model instance overlay

When the user explicitly requests a model through the same approved
Antigravity CLI account routes, use the independent model-instance overlay. It
is not a second Gemini pool, and it must not be used to bypass Google policy,
account boundaries, location restrictions, or upstream quota controls. The
provider and authentication policy remain fixed, while model and effort come
from the locked device selection:

This overlay is unavailable on a device whose profile marks
`antigravityInstancePool` as `unused`; `devrules antigravity ensure` and the
instance launcher must fail closed there.

- provider: `antigravity`;
- authentication policy: `existing_device_login_only`;
- account boundary: one already-provisioned route and its own dedicated HOME /
  Keychain per instance.

The overlay is initialized from the private Gemini route pool; it copies only
opaque labels and executable/home paths. It never copies credentials, global
profiles, IDE/Desktop state, Cockpit state, emails, cookies, or tokens. A route
must already be explicitly provisioned through the route workflow. The shared
repository does not record which real accounts are enrolled on a device.

Prefer the purpose-aware device-local entry point:

```text
devrules antigravity status --json
devrules antigravity ensure --purpose frontend --purpose novel --apply --json
```

The lower-level compatibility entry point remains available for an explicitly
selected repair or launcher integration:

```text
node scripts/antigravity-model-instance.mjs init \
  --config ~/.config/devrules/external-agents/antigravity-instances.json \
  --gemini-pool ~/.config/devrules/external-agents/gemini/creative-pool.json \
  --apply
node scripts/antigravity-model-instance.mjs status \
  --config ~/.config/devrules/external-agents/antigravity-instances.json
node scripts/antigravity-model-instance.mjs set-selection \
  --config ~/.config/devrules/external-agents/antigravity-instances.json \
  --model claude-opus-4-6 --effort high --lock
node scripts/antigravity-model-instance.mjs launch \
  --config ~/.config/devrules/external-agents/antigravity-instances.json \
  --selection ~/.config/devrules/external-agents/opus/model-selection.json \
  --route <opaque-label>
```

`launch` opens a new Terminal window. `session` delegates a fresh model-catalog
check and real nonce preflight to the canonical route owner before starting the
interactive process; the
provider, effort, and account route cannot be supplied by the caller, and model
changes must go through the locked device selection. Slash commands are
disabled and no permission-bypass flag is allowed.
The child is a detached process group with SIGHUP/SIGTERM cleanup, so closing
the Terminal window terminates the instance and does not leave a resident
model process behind. Routes are never launched in parallel as quota
aggregation, and a quota cooldown is not silently treated as success: the
selected model performs its own live preflight.

A device-local management UI may read status and show an explicit build action,
but page load or refresh must not initialize the local metadata overlay. A
user-invoked build action delegates to the same dry-run then `--apply` contract.
The UI never provisions accounts. It shows only opaque labels and local
readiness states, lets the user unlock and lock a purpose selection, and
delegates launch to the same isolated entry point. A missing route, missing
dedicated home, or failed live preflight remains visible as a blocker.

## Cross-device compatibility

Shared devrules distributes only commands, schemas, defaults, and routing
policy. It never synchronizes `external-agents/`, dedicated homes, wrappers,
Keychains, account labels, selection files, or runtime cooldown state. On every
device:

1. run `devrules antigravity status --json` without creating anything;
2. require explicit user authorization for each model purpose, and a separate
   explicit build request before constructing an instance pool;
3. when the profile marks the instance pool `unused`, use only an explicitly
   authorized ambient current-user CLI call; otherwise require already-
   authorized device-local routes or stop for an explicit account label and
   the approved existing-session provisioner;
4. keep `ensure` blocked on an `unused` profile; on other devices, dry-run it
   and apply only the selected purposes;
5. perform a model-specific live preflight only when the user executes that
   purpose.

Metadata management and an inline `session` boundary are platform-neutral.
The current GUI launcher is the macOS Terminal/`osascript` adapter. Windows and
Linux report GUI launch as unavailable and keep metadata/status usable; they
must use the current terminal or a separately approved native terminal adapter.
The macOS Cockpit/Keychain provisioner is not treated as portable. Another
platform must provide an equivalent reviewed existing-session adapter, and its
absence is a blocker rather than permission to copy profiles or fall back.

## Frontend resident lane

The persistent frontend lane is a separate opt-in device-local setting,
initially disabled. Constructing the `frontend` purpose does not enable it. The
shared managed-agent workflow remains provider- and model-neutral;
the local overlay may map its `frontend-gemini` bounded executor to this wrapper
only after the user reviews the same-task bakeoff and explicitly accepts Gemini.
The main Codex task remains direction owner, core implementer, integrator, and
acceptance owner. The lane does not auto-enable because a model catalog check
passes.

For another device, first collect the user's explicit account label, create a
new dedicated CLI home, provision the existing session there, run the real
preflight, and only then consider enabling the frontend lane. Missing account
selection, missing login state, provider/model drift, or failed preflight is a
blocker—not a reason to fall back to another model.

## Source evidence

The CLI's supported installation and headless/model flags are documented by
the official Antigravity CLI documentation:

- https://www.antigravity.google/docs/cli/install/
- https://www.antigravity.google/docs/cli/headless/
- https://github.com/jlcodes99/cockpit-tools
