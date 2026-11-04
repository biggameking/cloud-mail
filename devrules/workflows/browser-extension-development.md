---
description: Build and verify browser extensions through truthful hot feedback, explicit runtime boundaries, and browser-specific evidence without packaging on every edit.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Browser Extension Development Workflow

Use this workflow when creating, standardizing, debugging, or materially changing a Chrome, Edge, Firefox, or Safari WebExtension. It owns the extension engineering loop. Product definition, visual design, security/privacy review, provider credentials, store submission, signing, and public release keep their specialist owners.

The goal is not to call every rebuild HMR. The goal is the fastest repeatable lane that reaches the real extension context, followed by evidence proportionate to the changed boundary.

## Independent Contract

**Inputs**

- exact repository baseline and preserved dirty work;
- affected extension entrypoints: extension page, content script, background/service worker, manifest, browser adapter, or packaging;
- target browser and manifest-version matrix;
- current toolchain, native commands, task-owned browser profile, and verification paths;
- permissions, host access, data collection, remote-code, signing, provider, and store boundaries.

**Outputs**

- one declared inner-loop command that starts the development build and reaches the primary browser without packaging;
- an entrypoint and browser matrix with explicit reload behavior and feature differences;
- focused automated checks plus real-browser evidence for each affected context;
- production manifest and package evidence kept separate from development-only permissions and runtime helpers;
- a candidate/store handoff that identifies every unrun browser, device, signing, upload, review, and publication gate.

**Failure states**

- every edit requires zip, store upload, manual reinstall, or a production signing step;
- selective script reload or full extension reload is reported as state-preserving HMR;
- a framework log says `Reloaded` while the installed extension is disabled, stale, or missing;
- popup-only evidence substitutes for content-script, background, permission, or host-page behavior;
- a Chrome result is reported as Firefox, Edge, Safari, mobile Safari, store, or release proof;
- background logic assumes a Manifest V3 service worker remains alive or preserves in-memory state;
- generated TypeScript types substitute for runtime API feature detection;
- development-only permissions, localhost access, remote debugging, or reload helpers leak into the candidate manifest;
- a regular user browser profile, credentials, browsing history, or unrelated installed extensions become test fixtures;
- provider credentials, signing material, store uploads, review submission, or publication occur without explicit authority.

**Done**

The workflow is done when the affected entrypoint reaches the real primary browser through its truthful feedback lane, focused contracts pass, each claimed browser has browser-bound evidence, generated manifests and permissions match the declared matrix, candidate packaging is reproducible when in scope, and every external or unrun gate remains explicit. A fast development loop alone is not release evidence.

## Phase 0: Baseline And Target Matrix

Before editing:

1. Record the baseline commit, current dirty work, package manager, Node/runtime version, installed browsers, current manifest versions, and native fast/full commands.
2. Inventory extension pages, content scripts, background/service worker entrypoints, browser API adapters, message contracts, storage ownership, permissions, host matches, web-accessible resources, and build outputs.
3. Complete the affected rows of `templates/browser-extension/browser-extension-brief.md`. Do not create the brief for a trivial bounded fix when the repository already has equivalent authority.
4. Run `node devrules/scripts/verification-plan.mjs --repo <repo> --browser-extension-profile --json` when available.
5. Classify every target as `inner-loop`, `milestone`, `candidate`, `store-only`, `device-only`, or `not-supported`.

Do not force one manifest version across browsers. Chrome and Edge normally use Manifest V3. Firefox and Safari require an explicit project decision because their background and manifest support differs. Revalidate current browser and store requirements from primary documentation before changing the support matrix.

## Toolchain Selection

Follow an existing healthy project toolchain first. For a new TypeScript WebExtension with no stronger project authority, the default is:

- WXT and Vite for entrypoint discovery, browser-specific output, UI HMR, and script reload orchestration;
- `web-ext` as an explicit development dependency when automatic browser startup/temporary installation is required;
- the project's chosen UI framework rather than a devrules-mandated React, Vue, Svelte, or other UI stack;
- one source tree with browser-specific manifest/entrypoint configuration and runtime feature detection.

Use Plasmo when an existing React-centered Plasmo product is already healthy. Use CRXJS when an existing low-level Vite extension benefits from direct manifest-plugin control. Use raw `web-ext` when build orchestration is intentionally project-owned. Framework adoption is a reversible project decision, not a universal rule.

Current source anchors:

- WXT capabilities and targets: <https://wxt.dev/> and <https://wxt.dev/guide/essentials/target-different-browsers.html>
- WXT browser startup/profile configuration: <https://wxt.dev/guide/essentials/config/browser-startup.html>
- Mozilla `web-ext` runner behavior: <https://extensionworkshop.com/documentation/develop/web-ext-command-reference/>
- Chrome Manifest V3: <https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3>

## Architecture Boundaries

Keep entrypoints thin and independently reloadable:

- **domain/core** owns deterministic business rules and browser-independent state transitions;
- **browser adapters** own `browser`/`chrome` API access, feature detection, and browser-specific fallbacks;
- **message contracts** own typed request, response, error, version, and compatibility envelopes;
- **storage adapters** own durable state, migrations, quotas, serialization, and recovery;
- **extension pages** own popup, options, side panel, new-tab, or developer-tools rendering;
- **content scripts** own the minimum host-page bridge and isolated/Shadow DOM/iframe UI mount;
- **background/service worker** owns event coordination, privileged browser operations, alarms, commands, and durable handoff, never durable in-memory authority;
- **manifest/build configuration** owns permissions, host matches, CSP, resources, commands, browser overrides, versions, and output selection.

Pass only the data an entrypoint needs. Do not expose privileged credentials to an extension bundle. Network services that require secrets stay behind a server-owned authenticated boundary.

## Truthful Fast-Feedback Model

| Changed boundary | Inner-loop behavior | State expectation | Required observation |
| --- | --- | --- | --- |
| popup/options/side-panel/extension HTML UI | Vite/framework HMR when supported | UI state may survive | the already-open extension page shows the new marker without reinstall or page recreation |
| iframe content UI | HMR when the project uses WXT's supported iframe lane | iframe state may survive | the real host page shows the new UI marker |
| integrated or Shadow DOM content script | selective rebuild and content-script reload/re-registration | assume context replacement | the current matching host page executes the new content marker; refresh only when the platform requires it |
| background/service worker | rebuild plus full extension reload | service worker and extension pages may restart; memory state is lost | a message/command probe returns the new background version and durable state remains correct |
| manifest, permissions, CSP, browser config | explicit dev-server/browser restart and permission re-evaluation | all extension contexts may be invalidated | fresh installed-extension health plus generated manifest/permission diff |
| candidate package | production build/zip only | unrelated to HMR | unpacked/packaged candidate identity, manifest, contents, and real-browser smoke |

Treat timing as an optimization budget, not fabricated correctness. A useful initial local target is UI feedback within about 2 seconds and script/extension reload within about 5 seconds after the filesystem event. Measure the project on its actual device, record the observed latency, and investigate regressions; tool-launch and remote-control round trips are not framework compile time.

## Chrome And Edge Development Profile

Use a task- or project-owned browser data directory. Never point automation at the user's normal browser profile.

For current Chromium development:

1. declare `web-ext` explicitly when WXT should open the browser automatically;
2. use a dedicated persistent profile when login state, Developer mode, or stable extension identity must survive restarts;
3. enable extension Developer mode in that profile once and verify it through the browser's installed-extension state;
4. verify the expected unpacked path, extension ID, enabled state, manifest version, and absence of manifest/runtime errors;
5. after a background or manifest change, fail the lane if the extension becomes disabled, blocked, stale, or missing even when WXT printed `Reloaded`;
6. restart the development command explicitly after manifest/config changes when the runner's automatic browser restart is unreliable, then rerun the installed-extension health probe.

Chrome 151+ may disable an unpacked extension after reload when Developer mode is off (`DISABLE_UNSUPPORTED_DEVELOPER_EXTENSION`). The profile preflight and post-reload health probe are therefore completion evidence, not optional troubleshooting. Do not bypass organization policy or use flags to conceal a managed-browser restriction.

Edge can often reuse the Chrome MV3 source and candidate package, but a true Edge development lane must name the Edge binary or use an Edge-owned profile. A build named `edge` that was only run in Chrome is build evidence, not real Edge evidence.

## Firefox And Safari Lanes

Firefox:

- build the declared Firefox MV2 or MV3 target independently;
- use Firefox/web-ext temporary installation for real browser evidence;
- declare the extension ID where required and address current AMO `browser_specific_settings.gecko.data_collection_permissions` requirements rather than suppressing warnings without a product decision;
- verify Promise/callback behavior, background configuration, permissions, host matching, and any API fallback on Firefox itself;
- if Firefox is not installed, report build/static evidence only and leave real-browser acceptance open.

Safari:

- generate the Safari target independently;
- keep the generated host app bundle identifier as the exact prefix of the embedded extension identifier, and treat converter warnings such as missing manifest icons as unresolved candidate inputs even when a local unsigned build can continue;
- on macOS, use Safari's Temporary Extension lane for milestone smoke when supported: <https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension>;
- when an app wrapper is required, convert with the Xcode toolchain, build the generated host plus extension, and verify embedded-binary validation before claiming Safari package readiness;
- treat Safari reload as a browser-specific reload lane unless the exact project proves HMR in Safari;
- use Xcode, an app wrapper, Simulator/device evidence, signing, and App Store distribution only when that product stage requires them;
- macOS Safari evidence does not prove iOS or iPadOS Safari.

## Verification Ladder

Run the smallest truthful layer first and escalate only as the boundary requires:

1. **Per save**: project-native dev command, affected real extension context, and a visible/versioned probe.
2. **Focused local**: unit tests for core, storage migrations, message schemas, browser adapters, denial paths, and restart-safe background behavior. WXT projects may use Vitest and a fake browser for isolated contracts.
3. **Chromium extension E2E**: use Playwright's persistent Chromium context with the unpacked production/dev output for critical flows. Playwright extension automation is Chromium-bound; it does not prove Firefox or Safari: <https://playwright.dev/docs/chrome-extensions>.
4. **Browser compatibility**: real Firefox, Edge, and macOS Safari smoke only for supported and affected targets. Add browser-specific automation when the journey recurs often enough to justify it.
5. **Candidate audit**: production builds, manifest/permission/CSP/remote-code diff, package contents, version, source map/source archive policy, and real candidate smoke.
6. **Store/device**: exact signed/uploaded build, provider readback, review state, physical device, and publication evidence only under their own authorization.

The primary journey should cover installation/startup, the affected extension surface, content/background messaging, persistence across service-worker restart, permission denial, host mismatch, browser restart, and safe failure/recovery where applicable.

## Permissions, Privacy, And Package Boundaries

- request least privilege and prefer optional permissions when the user can initiate them;
- keep host matches narrow and explain why each broad origin is necessary;
- verify allow and deny behavior for permissions, restricted pages, unsupported APIs, and invalidated extension contexts;
- keep WXT development-only `tabs`, `scripting`, localhost, reload commands, and dev-server CSP additions out of production manifest evidence;
- reject remotely hosted executable code where the target store forbids it;
- inventory storage, browsing data, telemetry, identifiers, and external requests against the project's privacy disclosure;
- never print, commit, or embed store credentials, signing keys, private keys, or tokens.

## Candidate And External-Write Boundary

`build`, `zip`, manifest inspection, and local unpacked smoke are local evidence. Chrome Web Store, AMO, Edge Add-ons, Apple signing/App Store Connect, OAuth credential creation, upload, submission, tester distribution, review, and publication are external mutations. Perform only the explicitly authorized action, then read back the authoritative provider state.

The development workflow never requires GitHub Actions. Use repository-native local commands and approved provider interfaces.

## Acceptance Matrix

| Boundary | Passing evidence |
| --- | --- |
| Baseline | exact commit, protected work, installed browser inventory, native commands, and target/manifest matrix |
| Toolchain | existing healthy toolchain or documented decision; WXT auto-open includes explicit `web-ext` |
| Architecture | thin entrypoints, independent core/adapters, typed messages, durable storage, restart-safe background |
| UI feedback | already-open extension page observes the new version through truthful HMR |
| Content feedback | real matching host page executes the new content version without packaging/reinstall |
| Background feedback | full extension reload is acknowledged; new background version responds and durable state survives |
| Manifest/config | explicit restart, installed-extension health, permission/manifest diff, no stale contexts |
| Chrome profile | isolated profile, Developer mode verified, expected unpacked path enabled, no runtime/manifest errors |
| Firefox | independent build plus real Firefox evidence, or an explicit unrun gate; ID/data-collection contract resolved |
| Edge | independent target plus real Edge evidence when claimed; Chrome-only execution is not mislabeled |
| Safari | independent target plus macOS Temporary Extension evidence when claimed; iOS/Xcode gate remains separate |
| Automated checks | focused core/message/storage tests and Chromium E2E for critical affected journeys |
| Candidate | production manifest, permissions, CSP, remote-code, contents, version, and reproducible package audit |
| External state | exact provider/build readback only after explicit authorization; otherwise clearly not run |

Last updated: 2026-08-05
