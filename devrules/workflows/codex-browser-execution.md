---
description: Execute ChatGPT web tasks in the account-paired Chrome profile and other browser tasks through the in-app-first lane.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: external
---

# Codex Desktop Browser Execution

Use this workflow when a task running in Codex or ChatGPT Desktop needs browser
navigation, inspection, authentication, testing, or interaction. It coordinates
lane selection and completion; it does not grant authority for an external
write or replace provider-specific account, credential, Production, financial,
legal, or destructive gates.

## Entry Gate

1. Confirm that a browser UI is actually required. Use a purpose-built
   connector, official API, CLI, or SDK when it fully owns the requested
   operation and preserves the intended identity and effects.
2. Read `../rules/browser-execution-lane.md` and
   `../rules/browser-automation-page-ownership.md`.
3. Resolve the intended site, account, organization, project, environment, and
   allowed side effects from the request and authoritative non-secret records.
4. Resolve the target from explicit browser/tab mentions, an existing authorized
   task binding, and visible current-page context before asking the user. Treat
   intent resolution and product-owned Chrome caller identity as separate facts.
5. For ChatGPT web, select the exact Chrome profile from the current Codex login
   pairing in `../personal-records/devspace-chatgpt-profiles.json`; inventory its
   controllable pages directly. For other sites, inventory in-app pages first.
   Preserve user-owned and unknown pages.

## Automatic Binding And Minimal Interruption

The Agent owns routine lane selection. Infer whether the outcome needs a
purpose-built connector, in-app browser, existing signed-in browser session, or
the exact page the user is already viewing. Reuse a healthy authorized binding
without asking the user to repeat `@Chrome`, a profile, or a tab choice.

When the Chrome extension bridge rejects inventory because caller identity is
missing, do not describe the extension as broken unless separate evidence shows
an installation or native-host failure. Continue automatically through the
in-app browser or exact native UI control when that lane preserves the intended
session and capability. ChatGPT remains on its verified paired Chrome profile;
caller-identity failure never permits an in-app ChatGPT fallback or another
profile. Native UI control stays confined to the selected visible
window and does not authorize history access, broad tab inventory, or profile
discovery.

If a browser observation is recorded for this condition, use the enum
`caller-identity`. The advisory guard treats it as a one-bounded-readback
condition: it keeps the in-app/native lane available, and asks for one exact
managed binding only when the next operation genuinely needs managed tab
enumeration or debugging. It does not trigger extension reinstall, application
restart, reauthentication, or an unchanged retry.

Request one exact browser or tab mention only if the next required operation is
managed-Chrome-exclusive and no safe authorized lane can complete it. Finish
read-only preparation and unaffected work first, preserve any in-progress page,
and explain the single capability that requires the product binding. A missing
binding must not create a generic pause state or repeated setup loop.

## ChatGPT Web In Chrome

Follow the direct ChatGPT route in `../rules/browser-execution-lane.md` for every
ChatGPT webpage, including historical conversations and artifact downloads.
No in-app attempt or fallback justification is required. Resolve the current
Codex login through a non-secret host landmark or user confirmation; verify
the paired Chrome profile and visible ChatGPT account before operating.
An unavailable or ambiguous profile blocks that action without switching to
another account or the in-app browser. Complete and clean up only task-owned
pages in that exact profile. Other external and human-presence gates remain.

## In-App Browser First For Other Sites

1. Open or reuse the smallest suitable task-owned page in the Desktop in-app
   browser.
2. Read back the URL, page title, and a few expected visible account/target
   landmarks. Do not read cookies, saved passwords, or secret-bearing DOM
   content merely to establish identity.
3. Complete the requested browser flow in this lane while the required controls
   and session are available.
4. For credential bootstrap or a one-time reveal, hand the value directly to
   the approved encrypted store without returning it through Agent-visible
   output. Follow
   `developer-service-api-credential-automation.md`.
   Before the provider creates or reveals the one-time value, pass the
   machine-checkable preflight in `browser-execution-lane.md`; prose confidence
   or an unproven default Downloads location is not sufficient.
5. Finalize only task-owned in-app pages and preserve the useful handoff page
   requested by the user.

For persistent authenticated pages, or when the same site has a recent
refresh/storage incident, apply the selective early health check in
`browser-automation-fix.md` before entering the deepest target route. This is
evidence-triggered guidance, not a requirement to probe every static page or
to run a resident browser watchdog. A failed probe opens the bounded recovery
branch; it does not authorize repeated reloads, broad cache clearing, or an
automatic Desktop restart.

When a machine-readable decision is useful, use the optional
`devrules browser observation health --repo <repo> --input <temporary-json>
--json` command with the enum-only health template. `healthy` records only a
passed bounded probe; `not-run` and `unsupported` continue normally. A
`failed`/`timeout` probe, an authenticated-to-login downgrade, or an unchanged
repeat returns `stop-preserve` and requires one changed-state read before the
next transition. The command never mutates browser state or starts a resident
watchdog.

If a tab that already showed an authenticated account/target landmark moves to
the login shell during a read-only action, route it to the
`Authenticated Session-Downgrade Branch` in
`browser-automation-fix.md`. Stop the original action and preserve the tab.
Resume only after a fresh authenticated account/target landmark is visible;
request deliberate same-lane reauthentication only when the provider requires
a human step. Do not loop login attempts or infer that credentials are invalid
from the redirect alone.

For authenticated provider pages, keep one baseline landmark and take one
fresh visible landmark read after any action that can replace the page shell.
This selective per-transition readback catches a downgrade early without
introducing a resident browser watchdog or broad probing overhead.

After a recent refresh, crash, version mismatch, persistent modal, or session
downgrade, use the optional transition preflight before the next risky action:

```bash
devrules browser observation preflight --repo <repo> --input <temporary-json> --json
```

It permits the initial action and a retry backed by a changed-state read, but
stops an unchanged repeat with `stop-preserve`. This is an early, low-cost
fuse—not a universal retry quota—and it performs no browser or storage
mutation.

When a transition is likely to replace the shell, the advisory guard can turn
that baseline/current readback into a bounded next step. It remains optional
for a first healthy transition, but use it before the next transition after a
refresh loop, session downgrade, version mismatch, crash, persistent modal, or
unchanged state:

```bash
devrules browser observation guard --repo <repo> --input <temporary-json> --json
```

Use the enum-only template in `templates/devrules/` and keep the input
content-free. This is a decision aid, not an automatic browser controller: it
does not restart Desktop, clear storage, select Chrome, or bypass a human gate.
A `stop-preserve` result includes `changedStateRequired: true`; preserve the
same task-owned surface and do not replay login, reload, relaunch, or modal
dismissal until one fresh landmark read proves the provider/runtime state
changed. A `pause-and-inspect` result permits one bounded readback, not a retry
loop.

## Bounded Failure Handling

For a normal page, selector, local preview, or rendered-frontend failure, follow
`browser-automation-fix.md` and retry the smallest failed probe after the
repair. For Codex Desktop route, helper, proxy, or `tabID` signatures, follow
`codex-browser-automation-fix.md`.

A failed probe blocks only the affected browser transition. Continue safe
diagnosis and unaffected in-scope work. Do not weaken the gate, loop through
route resets, or switch browsers simply because a wait window expired.

## Exact-Profile Chrome Fallback

For sites outside the direct ChatGPT route, switch to external Chrome only after the fallback gate in
`../rules/browser-execution-lane.md` passes:

1. Record the non-secret capability/session failure class.
   A one-time secret handoff records it through `devrules browser preflight
   observe`; do not improvise unrelated public download probes after the
   credential already exists.
2. Resolve the exact recorded Chrome profile; never use a generic/default,
   first-listed, most-recent, or ambient profile.
3. Attach to that profile, inventory its pages, and verify the visible
   account/organization/project/environment landmarks before acting.
4. Complete only the bounded flow that required the fallback. Preserve
   user-owned Chrome pages and follow exact page ownership during cleanup.
5. Report the fallback as an exception for this task. Do not persist it as the
   default lane for later tasks.

If the in-app browser cannot satisfy the task but the Chrome profile is
ambiguous, stop only the Chrome-only action and request the exact profile
choice. Do not guess an identity or abandon other safe work.

## Optional Private Execution Observation

Do not record every browser action. During an explicitly selected measurement
window, when an active lifecycle observation requests browser evidence, or
after meaningful stall/fallback friction whose comparison serves a real
development decision, record at most one content-free observation for the
completed browser flow:

```bash
devrules browser observation record --repo <repo> --input <temporary-json> --apply --json
```

Start from
`templates/devrules/browser-execution-observation.template.json`, then remove
the temporary input after reading the result. The private record keeps only a
hashed repository identity, devrules version, route/lane classes, bounded
counts, status enums, duration, verification, and cleanup outcome. It rejects
URLs, page text, prompts, identities, credentials, screenshots, and arbitrary
extra fields. Use `devrules browser observation summary --repo <repo> --json`
for descriptive version cohorts.

Repeated-action and unchanged-page signals may request bounded diagnosis or a
replan. They do not prove failure, open the Chrome fallback gate, authorize a
retry/termination, or override `decision-threshold-governance.md`. Keep this
observation optional and non-visual; promote thresholds only from real evidence
and the existing authority rules.

## Done Criteria

- ChatGPT web used the exact account-paired Chrome profile directly; other sites
  attempted the in-app browser first whenever the Desktop exposed it.
- The intended account and target were verified from non-secret visible state.
- Any non-ChatGPT Chrome fallback had a recorded allowed reason and exact profile.
- Routine target selection and healthy binding reuse occurred without requiring
  the user to restate an already-resolved browser choice.
- A missing caller-identity binding was kept distinct from extension, site,
  account, page, and network failures; any user request was a single exact
  managed-browser requirement after automatic alternatives were exhausted.
- Secret values did not enter Agent-visible DOM output, screenshots, clipboard
  reads, logs, source, transcript, or memory.
- Only task-owned pages were closed or regrouped.
- The requested result and allowed side effects were read back, or one precise
  protected blocker remains.
- When optional measurement was actually selected, one private flow
  observation was recorded and its temporary input was removed.

Last updated: 2026-09-19
