---
description: Generic browser automation and rendered frontend debugging workflow.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
maturity: experimental
evidence_basis: observed-browser-storage-loop-2026-09-09
review_after: 2027-03-09
escape_condition: The target has no persistent browser storage or repeated-navigation symptom.
escape_scope: rule-applicability
---

# Browser Automation Fix Workflow

Use this workflow when browser-driven testing, in-app browser inspection, Playwright, WebDriver, or manual rendered verification cannot proceed.

In Codex or ChatGPT Desktop, apply
`../rules/browser-execution-lane.md` before selecting a browser. Diagnose the
account-paired Chrome lane directly for ChatGPT web work. For other sites,
diagnose the in-app lane first and use the authenticated external-browser
steps below only after its Chrome fallback gate passes.

## Common Symptoms

| Symptom | First checks |
| --- | --- |
| Page does not load | Dev server running, correct URL/port, build errors, network errors. |
| Page is blank | Console errors, failed module imports, runtime exceptions. |
| Click/type fails | Selector stability, visibility, disabled state, overlay/modals. |
| Test times out | Long polling, animation loops, unresolved network requests, waiting strategy. |
| Visual result differs | CSS cascade, computed style, layout constraints, viewport size. |
| Logged-in site appears logged out | Wrong browser profile/window, stale auth-failed tab, or route/container failure before assuming session expiry. |
| Authenticated tab becomes a login page after a read-only action | Same-tab session downgrade; preserve the tab and use the bounded session-downgrade branch below before considering reauthentication. |
| Page reloads or stays blank with the same runtime/storage error | Stop reloads and use the bounded persistent-storage branch below. |

## Steps

1. Confirm target URL and port.
2. When an allowed fallback depends on an existing logged-in external-browser
   session, resolve the exact recorded profile first, then identify the
   matching frontmost window and list controllable profile/window candidates.
   Never resolve a generic browser alias or default extension instance before
   candidate selection. `last-used` is only a tie-breaker after exact-profile
   resolution; it is not proof that a profile owns the current frontmost
   window. Do not treat a default instance's stale login page as proof that the
   user is logged out.
3. Confirm the development or preview server is running.
4. Check terminal/build output for compile errors.
5. Inspect browser console and network failures.
6. Verify the selector or interaction target exists, is visible, and is enabled.
7. Check whether timers, realtime subscriptions, animation loops, or pending requests prevent idle states.
8. Prefer condition-based waits over fixed sleeps.
9. After a fix, rerun the smallest browser verification that reproduces the issue.

## Persistent Storage And Refresh-Loop Branch

Use this branch when a page repeatedly navigates, stays blank after a route
loads, or emits the same storage/runtime signature more than once during a
bounded observation. The counts are diagnostic signals, not a universal retry
quota; a page with an intentional redirect or long poll still needs ordinary
page-state inspection.

### Early health check

For a persistent authenticated page, or a site with a prior storage-related
failure, do one lightweight check before entering the deepest target route:

1. Create or reuse one task-owned page and read its visible URL, title, account
   landmark, and a small rendered-state signal.
2. When the supported tab API exposes the page's main world, check only the
   storage capability (`indexedDB` presence and database names) and one
   time-bounded open/transaction probe. Do not read database records, cookies,
   saved passwords, or browser profile files.
3. If the probe is unavailable, continue the normal lane; lack of a probe is
   not evidence that storage is broken. If it hangs or fails, do not navigate
   into a reload loop. Route the transition to recovery below.

For a repeatable, content-free decision before entering the deep route, use the
optional early health check:

```bash
devrules browser observation health --repo <repo> --input <temporary-json> --json
```

Start from `templates/devrules/browser-transition-health.template.json`. Set
`storageProbe` to `healthy` only after the bounded probe passes; use
`failed`/`timeout` for an observed probe failure, and keep `not-run` or
`unsupported` when the browser cannot expose the probe. The latter two states
continue normally so a missing browser capability does not become a new hard
gate. A failed/timeout probe, an authenticated-to-login downgrade, or an
unchanged repeated transition returns `stop-preserve`; remove the temporary
input after reading the result.

### Preventive transition preflight

When a persistent page has a known recent refresh, crash, version-skew, modal,
or session-downgrade symptom, run one content-free preflight immediately before
the next navigation, reload, login, dismissal, relaunch, or storage-recovery
action:

```bash
devrules browser observation preflight --repo <repo> --input <temporary-json> --json
```

Use `templates/devrules/browser-transition-preflight.template.json`. The
preflight is deliberately advisory and scoped: the first attempt continues,
and one retry is still allowed when a fresh landmark proves that the provider
or runtime state changed. A repeated same action with no changed state returns
`stop-preserve` with reason `unchanged-retry`, which is the early fuse for the
refresh/login/relaunch death loop. It never clears storage, switches profiles,
restarts Desktop, or blocks unrelated work. Remove the temporary input after
reading the result.

### Circuit breaker

Treat a repeated identical console error, unchanged rendered state across
repeated navigations, or a storage probe that never returns as a refresh-loop
signal. Stop automatic reloads after the first bounded confirmation, preserve
the task-owned evidence, and classify the affected browser transition. Do not
turn a page failure into a global cache clear or an unbounded retry cycle.

For a lightweight, machine-readable decision before the next navigation or
retry, use the advisory transition guard with only enum states and generic
signals:

```bash
devrules browser observation guard --repo <repo> --input <temporary-json> --json
```

The input may use
`templates/devrules/browser-transition-guard.template.json`. A guard result of
`stop-preserve` or `awaiting-user-presence` is an immediate stop/hand-off
signal; `pause-and-inspect` permits one bounded readback; `continue` preserves
the normal flow. A stop result carries `changedStateRequired: true`; do not
replay the same transition until one fresh landmark read proves a changed
state. The guard never kills a process, clears storage, switches
browsers, authorizes fallback, or imposes a universal retry quota. Remove the
temporary input after reading the result.

### Compatibility, Version-Skew, And Crash/Modal Branch

Use this branch when the visible surface reports a version mismatch, the
task-owned app/process crashes, or the same warning/error modal reappears after
it was dismissed. These are transition signals, not reasons to keep reopening
the same page or app:

- `version-mismatch` means the observed producer, runtime, build, or client
  identity is not the one the task expects;
- `app-crash` means the task-owned app/process exited unexpectedly; and
- `persistent-modal` or `unchanged-transition` means the same visible failure
  survived a bounded recovery attempt.

Pass the applicable enum signal to the observation guard while keeping the
landmark states content-free. The result is `stop-preserve` and
`changedStateRequired: true`: stop reloads, login retries, relaunch loops, and
modal-dismiss/reopen cycles; preserve the exact task-owned surface and the
smallest diagnostic evidence; then perform one fresh readback of the runtime,
build, or provider landmark before resuming. A close button only dismisses the
symptom—it is not evidence that the producer state changed.

If the fresh readback is unchanged, classify the transition as
`awaiting-external-change` and continue unaffected local work. Recovery may
resume after a real state change such as a newly selected compatible toolchain,
an exact canonical app replacement, a provider-authenticated landmark, or a
user-completed native prompt. Do not clear broad storage, switch profiles,
restart the host, or invent a retry quota as a generic response. The guard is
still advisory and never performs those actions itself.

### Recover the narrowest state

1. Close only task-owned failed or duplicate pages; preserve user-owned and
   unknown pages.
2. If the browser exposes an exact per-origin storage directory, identify its
   lock holder before touching it. An unknown target, a held lock, or an
   ambiguous owner is a stop-and-preserve condition.
3. If the exact lock is not held, move only that origin's storage directory to
   a timestamped, recoverable quarantine. Never delete it, glob across origins,
   or clear the whole browser profile.
4. If the lock belongs to the browser/Desktop main process, do not move files
   underneath it. A full application restart is a last-resort, one-time
   recovery action and needs the task's existing authorization; after exit,
   recheck the lock, quarantine the exact origin, and reopen the same lane.
5. Do not switch to another browser merely because a wait expired. Use the
   exact-profile fallback gate only when the in-app lane remains unusable after
   this bounded diagnosis.

### Verify and observe

Reopen the original user-requested URL, not a guessed deep link, and verify a
visible landmark plus one follow-up read or interaction. Keep the quarantined
copy until the flow is stable. When an observation receipt is already in scope,
record only bounded route, outcome, retry/stall counts, and generic signals
such as `refresh-loop` or `storage-failure`; never record URLs, page text,
database paths, cookies, credentials, or raw console logs.

## Authenticated Session-Downgrade Branch

Use this branch when a task-owned tab has already shown a valid authenticated
landmark (for example, an account header and the requested app or dashboard)
and the same tab then transitions to a login page, `authResult` failure, or an
equivalent unauthenticated shell during a read-only interaction or navigation.
This is a `session-downgrade` signal. It is evidence about browser session
continuity, not proof that the user intentionally logged out or that credentials
are invalid.

Preventive landmark readback is intentionally lightweight: immediately before
an interaction that can replace the provider shell, keep the current visible
URL/title/account/target landmark, then perform one fresh landmark read after
that interaction. This is a per-transition check, not a resident watchdog or a
requirement to probe every static page.

1. Stop the original typing, search, navigation, reload, and login-retry loop
   at the first confirmed downgrade. Preserve the task-owned tab and record
   only non-secret URL/title/landmark state; never inspect cookies, passwords,
   tokens, or browser profile files to explain the transition.
2. Take one bounded recovery action: remain on the login page for deliberate
   user reauthentication, or return once to the known rendered parent route if
   the tab API can do that without replaying the failed deep link. Do not clear
   the whole profile, switch browsers, restart Desktop, or repeat the original
   action until a fresh authenticated landmark is visible.
3. If the provider asks for a password, passkey, MFA, or other human step,
   classify the transition as `awaiting-user-presence`. The user may reauthenticate
   once in the same lane; after that, re-read the account and target landmarks
   before resuming. Never ask the user to paste a credential into the task.
4. If the same tab downgrades again without a changed provider/session state,
   stop the affected transition as `awaiting-external-change`. Keep unaffected
   local diagnosis and development moving; do not cycle through cache clears,
   profile guesses, or automatic browser restarts.

When an observation receipt is in scope, record `session-downgrade` together
with bounded counts and the recovery outcome. The receipt must not contain
URLs, account names, page text, cookies, credentials, or raw browser logs.

## Authenticated Browser Checks

When the target is a logged-in SaaS, dashboard, developer portal, or admin
console:

1. Determine which browser window is frontmost through the active browser or
   computer-control capability when it exposes that state. Record only
   non-secret evidence such as browser family, profile name, window title,
   active tab title, and URL. Do not inspect cookies, passwords, or browser
   profile files merely to discover the foreground window.
2. Enumerate available controllable browser/profile/window candidates before
   resolving any generic alias. Select in this order:
   - the explicit candidate proven to represent the current frontmost window;
   - a unique candidate whose active/open tab matches the user's visible URL,
     title, account, project/app, or page landmarks;
   - the last-used profile only when the first two signals are unavailable and
     a fresh target-page landmark check makes the match unique.
3. If the frontmost browser family or window is not supported by the available
   automation connector, report that capability boundary and ask for one
   deliberate browser switch or human-assisted action. Do not silently operate
   a different default profile or browser.
4. If frontmost state is unavailable and multiple candidates remain plausible,
   report `frontmost controllable browser unproven` and stop before external
   writes. Do not guess from candidate ordering.
5. Match the controlled profile to user-visible evidence: expected tab title,
   URL, account header, project/app name, or page landmark.
6. Read a small page-state signal after claiming the tab: current URL, title,
   body length, and a few expected landmarks.
7. If a wrong profile shows `authResult=FAILED`, login pages, or unrelated tab
   sets while another profile shows the authenticated page, switch profiles
   instead of asking the user to log in again.
8. If the correct profile is authenticated but a page is blank or has partial
   module/route errors, do not make an internal deep-link URL the next
   diagnostic: first return to a known rendered parent page through its visible
   navigation, then follow the target's visible links one level at a time and
   record which transition fails.
9. When a rendered, enabled control does not respond through a semantic
   selector, perform exactly one equivalent accessible-DOM or coordinate-based
   interaction before diagnosing authentication, profile selection, or a
   platform route failure. If that alternative works, classify the problem as
   an automation interaction-surface mismatch and preserve the proven browser
   context. If it also fails, record the control, the two interaction methods,
   and the resulting product/server error before escalating.

## Managed Caller-Identity Branch

When the browser-control layer reports `Browser request-header policy requires
caller identity` (or an equivalent missing task-binding error), record the
content-free `caller-identity` signal for the affected transition. This is a
managed-control binding condition, not evidence that the extension is missing,
the account is logged out, the site is unhealthy, or the network is broken.

Perform one bounded readback of the current in-app page or the exact visible
native window selected by the user. Continue in that lane when it preserves the
requested session and capability under `../rules/browser-execution-lane.md`.
ChatGPT remains on its verified paired Chrome profile; an in-app ChatGPT
fallback or another profile is never a caller-binding repair.
Ask for one exact `@browser` or `@tab` only
when the remaining operation specifically requires managed tab enumeration or
debugging and no authorized lane can complete it. Do not reinstall the
extension, restart Desktop, reauthenticate, or replay the same managed probe
just to manufacture a caller binding; preserve the page and continue unaffected
work.

## Useful Checks

```bash
curl -I http://localhost:<port>
```

Search likely async blockers with the fastest local search tool available:

```bash
rg "setInterval|requestAnimationFrame|\\.subscribe\\(|EventSource|WebSocket" src app components lib server
```

## Selector Guidance

- Prefer accessible names and roles.
- Prefer stable `data-testid` only when user-facing selectors are unavailable.
- Avoid brittle selectors tied to layout depth or generated class names.
- Wait for a meaningful UI state, not merely for a timeout.

## Visual Debugging

For CSS/layout problems:

1. Inspect real DOM structure.
2. Inspect computed styles.
3. Check parent constraints before changing child styles.
4. Verify at relevant desktop and mobile viewports.
5. Capture screenshots when useful.

## Memory Update

If a browser issue reveals a repeatable project-specific pattern, record it in `devrules/memory/lessons.md`. If it should improve this shared workflow, record an evolution suggestion.

Last updated: 2026-09-11
