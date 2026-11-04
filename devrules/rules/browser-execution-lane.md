---
description: Route all ChatGPT web work directly to the paired Chrome profile; use the Desktop in-app browser first for other sites.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: regression:browser-capability-preflight-selftest
review_after: 2027-02-18
escape_condition: The task does not use a browser or perform a one-time secret handoff.
escape_scope: rule-applicability
---

# Browser Execution Lane

Use this rule whenever a task running in Codex or ChatGPT Desktop actually
requires browser-backed navigation, inspection, authentication, testing, or
interaction. A purpose-built connector, official API, CLI, or SDK remains
preferable when it fully owns the requested operation; this rule selects the
browser lane only after a browser UI is needed.

## Intent-Led Target Binding

Resolve the browser target from the user's requested outcome and the current
task context before asking the user to name a browser. An explicit browser or
tab mention is authoritative. Otherwise reuse a healthy binding already carried
by the task, then apply the direct ChatGPT route or the ordinary in-app-first
route below. A screenshot, visible foreground window, URL, page title, or phrase
such as “this browser” may identify the intended page for readback and native UI
control, but it does not mint the product-owned caller identity required to
enumerate Chrome tabs through the extension bridge.

Do not ask the user to restate a browser choice when the task already exposes a
safe controllable target. Preserve the user's in-progress page and continue in
the first authorized lane that can complete the requested operation. If the
managed Chrome API reports a missing caller identity or equivalent task-binding
failure, classify it separately from extension installation, site permission,
account ambiguity, page failure, and network failure. Do not reinstall the
extension, restart applications, or abandon unaffected work merely to obtain a
binding.

Native application UI control may continue against the exact visible Chrome
window when the user selected that window or page and the action does not need
Chrome-extension-only capabilities such as tab enumeration, history access, or
managed page debugging. This is a bounded execution fallback, not an extension
identity substitute and not permission to inspect other tabs or profiles.

Ask once for an exact `@browser` or `@tab` binding only when all of the following
are true:

- the remaining operation specifically requires the managed browser binding;
- no already-authorized task binding is available;
- the in-app browser and exact native UI control cannot preserve the required
  session, capability, or in-progress state; and
- safe diagnosis and all unaffected in-scope work are complete.

The request names the exact browser or page and why the product binding is
required. It must not ask the user to repeat information that visible task
context or an authoritative non-secret record already resolves.

## ChatGPT Web: Direct Chrome Route

All ChatGPT web work uses Chrome, including reading existing conversations,
downloading their artifacts, ordinary chat, Pro/Deep Research, and account or
connector pages. Do not open an in-app ChatGPT page or require an in-app probe
before selecting Chrome. This is the user-confirmed default, not a fallback.

Select the exact Chrome profile by the current **Codex login identity**, using
the reviewed pairing in `../personal-records/devspace-chatgpt-profiles.json`.
The existing `profiles[].codex.loginIdentity` and
`profiles[].chatgptWeb.browser.profileRef` fields are the single mapping owner;
device code or an already-open browser alone does not select the account.
Keep the private email values in that record, outside portable global entries.
Project template copies omit private records. If the local copy is absent,
resolve the shared authority with `devrules location source` and read the same
record there; do not create a project-local mapping or infer another profile.

Use a host-exposed non-secret account landmark or an explicit user confirmation
to identify the current Codex login. Verify the selected Chrome profile and
visible ChatGPT account against the paired record. Do not inspect credentials,
cookies or browser storage. If identity, profile availability or login is
unresolved, stop only that ChatGPT action; do not substitute the in-app browser
or another profile. Existing user-presence and side-effect gates still apply.

For generated ChatGPT attachments, use the native Chrome download procedure in
`../workflows/codex-browser-automation-fix.md` when the managed browser lane
reports `ERR_BLOCKED_BY_CLIENT`. Keep the same verified profile; do not require
manual download before trying that supported native path.

## Mandatory Order For Other Sites

1. Start with the Desktop in-app browser. Reuse an appropriate healthy in-app
   session or create the smallest task-owned page needed for the flow.
2. Prove the intended site, account, organization, project, and environment
   from non-secret visible landmarks before any external write.
3. Stay in the in-app browser for the complete flow while it satisfies the
   required capabilities. An already-open Chrome window, an existing Chrome
   login, previous habit, or convenience is not a fallback reason.
4. Use external Chrome only after the fallback gate below records a concrete
   capability or session requirement that the in-app browser cannot satisfy.
5. A Chrome fallback is bounded to that requirement and task. Re-evaluate the
   in-app browser first on the next browser-backed task; do not turn a prior
   exception into a new default.

## Chrome Fallback Gate

Outside the direct ChatGPT web route above, external Chrome is allowed only
when at least one of these conditions is observed:

- the required flow depends on a Chrome-only extension, native integration,
  browser feature, download behavior, or site compatibility that the in-app
  browser does not expose;
- the exact intended authenticated session exists only in a recorded Chrome
  profile and transferring or recreating that session would cross an
  authentication, security, or user-presence boundary;
- the user selected an existing Chrome page with material in-progress state,
  and recreating the flow elsewhere would discard entered data or lose the
  exact task context;
- the current Desktop surface does not expose a controllable in-app browser;
- the smallest relevant in-app probe still fails after bounded diagnosis or
  safe in-scope recovery, and the requested browser action cannot otherwise
  proceed.

Before switching, record only the non-secret fallback class and evidence. A
slow page, one stale tab, a generic route error, or an untested assumption is
diagnostic input, not immediate permission to abandon the in-app lane. Follow
`../workflows/browser-automation-fix.md` for a normal in-app page failure and
`../workflows/codex-browser-automation-fix.md` for a Codex Desktop route or
helper failure when its signatures apply. Safe diagnosis and unaffected work
continue while the affected browser transition remains closed.

## Exact Chrome Profile

For the direct ChatGPT route or when the fallback gate passes, select only the exact Chrome profile named by
the user's current instruction, the project's non-secret developer-service
inventory, or another authoritative task/session record. Verify the visible
account and target again after attaching.

Never select a generic/default, first-listed, most-recent, or ambient Chrome
profile merely because it is available or already authenticated. Do not inspect
or decrypt cookies, passwords, browser profile files, or secure storage to
discover the identity. If multiple profiles remain plausible, stop only the
Chrome-only action and request the missing profile choice; preserve safe
in-app work and read-only diagnosis.

## Credentials And Secret Values

Use the selected lane for login, consent, credential creation, and one-time
reveal/download surfaces: paired Chrome for ChatGPT web, the in-app browser
first for other sites. Move
a newly revealed value directly into the approved encrypted credential
authority through the secret-aware adapter or one deliberate native secure
prompt described by
`../workflows/developer-service-api-credential-automation.md`.

The in-app browser preference does not make browser storage, DOM reads,
screenshots, clipboard reads, logs, source files, task transcripts, or memory
approved durable secret stores. Never expose a raw key or token merely to make
capture convenient.

### One-time handoff preflight

Before creating a credential whose secret can be downloaded or revealed only
once, initialize the device-local capability state machine:

```bash
devrules browser preflight init --repo <repo> --input <reviewed-json> --apply --json
```

The reviewed input contains only the stable operation, account/target,
environment, required capability, and encrypted custody-destination references.
It never contains a URL, prompt, path, key, token, or revealed value.

Probe the selected lane with a non-secret disposable artifact first and record
the result through `browser preflight observe`. `probe-succeeded` is valid only
when the adapter returns a privacy-safe receipt proving an exact persisted
artifact and the approved custody destination is already resolved. Until then,
the irreversible credential creation/download action remains closed. If the
preflight cannot represent the direct ChatGPT Chrome route, keep that one-time
action blocked; do not substitute an in-app ChatGPT page to satisfy it.

An in-app `capability-gap` moves the same operation to `fallback-required`.
Selecting exact-profile Chrome must consume an active scoped authorization
receipt for `browser.exact-profile-fallback`; an already-covered fallback does
not ask the user again. Other failures do not silently open the fallback. A
failed lane cannot be retried unchanged, and `consume` permits the one-time
action exactly once after preflight reaches `ready`.

## User Presence And Session Reuse

Reuse a healthy authenticated session in the selected lane before initiating login. When a
new tab reaches the expected signed-in account/organization/target landmarks,
continue without reauthentication; do not force a fresh login merely to prove
that automation can complete it.

Passkey, Touch ID, Face ID, MFA, CAPTCHA, password-manager unlock, Keychain
unlock, and other native user-presence prompts are protected human gates. The
Agent may navigate to the exact prompt and preserve the task-owned page, but it
must not simulate, disable, intercept, or bypass the verification. Record
`awaiting-user-presence`, let the user complete one deliberate prompt, and
resume the same flow from fresh visible account/target readback.

A user-presence prompt is not an in-app browser failure and does not by itself
open the Chrome fallback gate. Chrome may present the same gate. Minimize future
interruptions by reusing persistent sessions, batching related bootstrap steps
inside one authorization window, and handing routine work to a scoped
API/CLI/OAuth profile stored through the approved credential authority.

Managed account records use non-secret browser metadata only: lane, logical
session reference, expected human gates, resume policy, and an exact Chrome
profile reference when applicable. Never record cookies, passkeys, biometric
data, browser databases, ephemeral tab IDs, or authentication responses.

## Hosts Without An In-App Browser

Pi, terminal Agents, and other hosts that expose no Desktop in-app browser use
the DevRules managed browser (`devrules computer browser`, or the Pi
`devrules_browser` tool) as their first lane. It runs a dedicated DevRules
Chrome profile, so it never enumerates or drives the user's everyday profile.
The ChatGPT direct route, exact-profile fallback gate, credential handoff, and
user-presence rules above still apply unchanged. See `../docs/computer-use.md`.

## Page Ownership And Completion

Apply `browser-automation-page-ownership.md` in both lanes. Preserve
pre-existing and unknown pages, isolate concurrent workers, close only exact
task-owned pages, and leave at most the requested useful handoff page.

Completion evidence names:

- the lane used;
- the non-secret site/account/target readback;
- whether the direct ChatGPT Chrome route or the ordinary in-app-first route applied;
- when Chrome was required, the applicable direct-route or fallback reason and exact profile identifier;
- task-owned page cleanup and any remaining user action.

Lane selection never broadens the user's authority for external writes,
Production, destructive, financial, legal, credential, or privacy actions.

Last updated: 2026-09-25
