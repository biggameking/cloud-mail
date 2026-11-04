---
description: Develop WeChat Mini Programs through source-aware watch loops, truthful DevTools reload boundaries, real-device evidence, and account-safe candidate gates.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# WeChat Mini Program Development Workflow

Use this workflow when creating, standardizing, debugging, or materially changing a WeChat Mini Program, including native WXML/WXSS/JavaScript/TypeScript projects and compiler-driven Taro or uni-app projects. It owns the Mini Program engineering loop. Product definition, visual design, backend/cloud ownership, privacy review, WeChat account configuration, code upload, review, and publication keep their specialist owners.

The goal is the shortest repeatable loop from source save to the real WeChat runtime boundary. DevTools simulator hot reload, full compile, preview upload, real-device debugging, candidate upload, review, and release are different evidence classes.

## Independent Contract

**Inputs**

- exact repository baseline, protected dirty work, source authority, package manager, Node runtime, WeChat DevTools version, and project configuration;
- selected source model: native WeChat, Taro, uni-app, or another compiler with an explicit generated-output contract;
- Mini Program app ID/account boundary, base-library target, pages/subpackages, cloud/server dependencies, permissions/privacy, and supported devices;
- native source-watch, DevTools compile, focused-test, preview, automation, candidate, and upload commands.

**Outputs**

- one source-save inner loop that reaches the affected DevTools simulator page without manual packaging;
- an explicit hot-reload/full-compile/preview/device escalation model for each changed file class;
- source-to-generated-output ownership and source-map/log mapping for compiler-driven projects;
- focused contracts plus simulator and real-device evidence proportionate to the affected APIs;
- explicit account, key, preview-upload, CI upload, review, and publication gates.

**Failure states**

- every edit requires QR scanning, code upload, review, or release;
- Taro/uni-app generated output is hand-edited and then overwritten by the next source watch;
- a source watcher saying “compiled” substitutes for WeChat DevTools simulator execution;
- WXML/WXSS/page-JS hot reload is reported for JSON, `app.js`, unused modules, project config, or other changes that trigger full compile;
- hot reload preserves state that hides `App`/`Page` lifecycle, cold-start, routing, storage migration, or login defects;
- partial compile is used as release package evidence or routes outside its selected page set are called verified;
- DevTools simulator evidence substitutes for device-only APIs, Skyline/WebView differences, permissions, login, payment, sharing, camera, location, Bluetooth, network, or performance;
- preview/auto-preview/miniprogram-ci upload is treated as a local read-only command despite requiring an account, login, network upload, or private key;
- private keys, app secrets, session data, QR codes, user data, or production credentials are printed, committed, or copied into the project;
- upload, review, rollout, or publication occurs without explicit authority.

**Done**

The workflow is done when source save reaches the affected simulator route through the truthful lane, focused contracts pass, device-bound behavior has exact real-device evidence or an open gate, production configuration and package boundaries are audited when in scope, and every account/upload/review/publication action is either explicitly authorized and read back or clearly not run. Simulator speed alone is not release readiness.

## Phase 0: Baseline And Project Authority

Before editing:

1. Record the baseline commit, protected changes, package manager/runtime, WeChat DevTools installation/version, CLI location, enabled service-port state, login/account boundary, and native commands.
2. Inventory `project.config.json`, `project.private.config.json`, `miniprogramRoot`, `app.json`, pages, components, subpackages, workers, cloud functions/server APIs, npm build output, generated output, base library, and compile settings.
3. Complete the affected rows of `templates/wechat-mini-program/wechat-mini-program-brief.md`. Do not create a brief for a trivial bounded fix when equivalent project authority already exists.
4. Run `node devrules/scripts/verification-plan.mjs --repo <repo> --wechat-mini-program-profile --json` when available.
5. Classify evidence as `local-source`, `DevTools-simulator`, `preview-upload`, `real-device`, `candidate-upload`, `review`, or `production`.

`project.private.config.json` is developer-local authority for supported settings and must not silently replace project-wide production configuration. Preserve intentional ignores and never infer that a local “do not validate domain” setting is valid candidate policy.

## Phase 1: Source Model And Toolchain

Follow a healthy existing source model:

| Model | Source authority | Per-save first stage | WeChat runtime authority |
| --- | --- | --- | --- |
| native WeChat | WXML/WXSS/JS/TS/JSON under the Mini Program root | DevTools save/hot reload or compile | the same project in WeChat DevTools |
| Taro | Taro React/Vue source and config | `taro build --type weapp --watch` or project-native equivalent | generated WeChat output opened by DevTools |
| uni-app | Vue/UTS source, `manifest.json`, `pages.json`, and project config | HBuilderX/uni CLI watch for `mp-weixin` | generated WeChat output opened by DevTools |
| other compiler | declared source tree and lockfile | project-native watch | declared generated root opened by DevTools |

For a WeChat-only product with no stronger project authority, native Mini Program source is the default candidate because it exposes platform behavior directly. Choose Taro or uni-app when multi-end reuse and team skills justify an extra compiler/runtime boundary. Record unsupported APIs, platform conditionals, bundle cost, source maps, generated-file ownership, dependency health, and escape path.

Current source anchors:

- WeChat DevTools code hot reload: <https://developers.weixin.qq.com/miniprogram/dev/devtools/hotreload.html>
- WeChat DevTools partial compile: <https://developers.weixin.qq.com/miniprogram/dev/devtools/partial-compile.html>
- WeChat DevTools CLI V2: <https://developers.weixin.qq.com/miniprogram/dev/devtools/cli.html>
- WeChat project configuration: <https://developers.weixin.qq.com/miniprogram/dev/devtools/projectconfig.html>
- WeChat simulator, custom compile, auto-preview, and real-device debugging: <https://developers.weixin.qq.com/miniprogram/dev/devtools/debug.html>
- Taro WeChat watch/build: <https://docs.taro.zone/docs/GETTING-STARTED>
- uni-app WeChat debugging: <https://uniapp.dcloud.net.cn/tutorial/debug/debug-mp.html>

## Architecture Boundaries

Keep source and platform dependencies explicit:

- **domain/application core** owns deterministic rules without `wx`, page globals, component instances, or provider secrets;
- **pages/navigation** own route parameters, lifecycle coordination, presentation state, and page-level rendering;
- **components** own reusable UI with narrow properties, events, slots, and style boundaries;
- **WeChat adapters** own `wx.*`, base-library feature detection, authorization, failure, and unavailable behavior;
- **data/storage** own cache, storage schema/version, offline behavior, invalidation, migration, and recovery;
- **server/cloud functions** own secrets, privileged operations, authentication/session exchange, idempotency, and external-provider integration;
- **app/configuration** owns `app.json`, subpackages, tab bar, permissions/privacy declarations, network domains, base library, plugins, workers, and rendering choices;
- **build/source adapter** owns Taro/uni-app compilation, environment conditionals, source maps, npm construction, generated root, and production settings;
- **account/release adapter** owns app ID, upload robot, private-key path, versions, descriptions, provider readback, and review/publish boundaries.

Never place `AppSecret`, upload private-key contents, provider private keys, or server credentials in Mini Program source. Keep keys in approved local secret storage or provider secret stores and pass only paths/handles to explicitly authorized tooling.

## Truthful Fast-Feedback Model

| Changed boundary | Inner-loop behavior | State expectation | Required observation/escalation |
| --- | --- | --- | --- |
| native WXML/WXSS | DevTools code hot reload after save when enabled | simulator need not refresh | affected simulator page shows the new marker; full compile if stale |
| page JS or a used dependency | DevTools page hot reload when supported | page/runtime state may be retained or reconstructed | execute the changed handler/lifecycle; compile when behavior is inconsistent |
| unused JS | DevTools may perform a full compile | do not assume state preservation | compile receipt and affected route execution |
| JSON, `app.js`, global config, project config | full compile | app/page lifecycle restarts | cold route/config observation and relevant lifecycle checks |
| Taro/uni-app source | source watch first, then DevTools reload/compile of generated output | two-stage state behavior | watcher output path plus DevTools runtime marker mapped back to source |
| large project, bounded page set | DevTools partial compile | only configured pages are available | every claimed page is in the compile mode; full compile before broad/candidate checks |
| npm dependency | install/lockfile plus “build npm” or framework watch | generated `miniprogram_npm` changes | dependency output and DevTools runtime; production build from clean dependency state |
| preview/auto-preview | code is packaged and uploaded to an account-bound preview lane | client/session dependent | explicit authorization, exact app/account, QR/auto-preview result, device route |
| upload/review/release | production build and provider mutation | provider-owned | exact version/robot/package readback; never a per-save lane |

WeChat DevTools documents hot reload for saved WXML/WXSS/page JS, while JSON, `app.js`, unused JS, or unexpected cases may trigger a full compile. If the result differs from a clean compile, the clean compile and cold lifecycle are authoritative.

## DevTools Inner Loop

1. Start the native compiler/watch process once when the source model requires it.
2. Open the exact project or generated `miniprogramRoot` in WeChat DevTools; record base-library and compile-mode identity.
3. Select a custom compile condition that opens the affected page with deterministic query/scene data.
4. Enable project-supported code hot reload and observe the changed marker in the simulator after save.
5. Escalate to `Compile` (`Cmd/Ctrl+B`) for JSON, app lifecycle, unsupported changes, stale output, or any ambiguous result.
6. For large projects, use partial compile only with an explicit page allowlist. It can speed simulator, preview, and real-device debug packages, but it does not constrain or validate upload.
7. Keep one cold/full-compile check in completion evidence for any behavior sensitive to lifecycle, routing, global state, storage, or compiler configuration.

The CLI V2 can open projects, preview, auto-preview, upload, and run automation after the DevTools service port is enabled. `open` can support local setup; preview, auto-preview, login, upload, account automation, and QR generation cross account/privacy or external-write boundaries and are not silently run.

## Simulator, Preview, And Real Device

- **Simulator** is the per-save lane for structure, style, logic, network inspection, source maps, and deterministic fixtures.
- **Preview/auto-preview** packages and uploads code so WeChat can open it. It requires explicit account/app identity and authorization even though it is not publication.
- **Real-device debugging 2.0** is the preferred device diagnostic lane where supported; bind evidence to the exact device, WeChat client, base library, account, page/query, and timestamp.
- **Physical-device acceptance** is required when the change depends on login/session, payment, sharing, subscriptions/messages, camera, photos, location, Bluetooth, NFC, sensors, keyboard, safe area, Skyline/WebView, network conditions, performance, or platform-specific permissions.
- A preview QR code is sensitive task output. Do not publish it, embed it in documentation, or retain it beyond its approved purpose.

## Focused Checks And Automation

Run the smallest truthful layer first:

1. **Per save**: source watch plus affected DevTools simulator page and a visible/versioned marker.
2. **Focused contracts**: domain, state reducer, serializer, storage migration, adapter, component properties/events, permission-denial, network/error, and cloud/server contracts.
3. **DevTools automation**: use the official automation lane for stable recurring journeys; keep fixtures independent of production users and provider secrets.
4. **Full compile**: cold app/page lifecycle, routes, subpackages, npm output, configuration, and source-map correspondence.
5. **Real device**: affected hardware/client/API journey, allow/deny, slow/offline network, foreground/background, and recovery.
6. **Candidate audit**: clean production compile, package/subpackage sizes, dependency and unused-file analysis, base-library compatibility, domains, plugins, permissions/privacy, source-map policy, version, and exact candidate smoke.
7. **Provider**: `miniprogram-ci` preview/upload, robot selection, review, staged release, and publication only with explicit authority and provider readback.

Source watch and simulator compile receipts do not prove the candidate uploaded by a CI robot. Bind provider claims to the exact source revision, production settings, version, robot, and returned provider result.

## Privacy, Permissions, Network, And Data

- keep server domains, business domains, TLS behavior, request failures, and environment selection explicit;
- verify permission allow, deny, cancel, previously denied, settings recovery, and unsupported base-library/device behavior;
- inventory user data, identifiers, login codes, storage, telemetry, clipboard, photos, location, contacts, and external requests against current WeChat privacy authority;
- version storage and cache schemas; test cold start, update, interrupted write/migration, logout/account switch, expiration, and recovery;
- keep production domain validation and security settings authoritative even when local DevTools relaxes them;
- keep cloud functions and backend mutations in disposable/test environments unless Production access is explicitly authorized.

## Candidate And External-Write Boundary

Local source builds, DevTools simulator compile, static analysis, focused tests, and package inspection are local evidence. DevTools login, preview/auto-preview, real-device debug upload, `miniprogram-ci` preview/upload, upload-key use, review submission, rollout, and publication are account-, credential-, or provider-bound actions. Perform only the explicitly authorized action and read back the exact result. A request to develop or test does not authorize release.

## Acceptance Matrix

| Boundary | Passing evidence |
| --- | --- |
| Baseline | exact commit, protected work, source/generated authority, DevTools/toolchain inventory, account boundary |
| Source model | native/Taro/uni-app decision, watch command, generated root, source-map/log mapping, no generated-source drift |
| Architecture | independent core, thin pages/components, explicit `wx` adapters, versioned data, server-owned secrets |
| Hot feedback | source save reaches the affected simulator route through the documented hot/full lane with visible marker |
| Full compile | cold app/page lifecycle and configuration execute from a current full compile without stale generated output |
| Partial compile | page allowlist is explicit; unselected routes remain unclaimed; full/candidate compile remains separate |
| npm/dependencies | lockfile and built npm/generated output are current; clean production construction is reproducible |
| Simulator | exact base library, compile mode, page/query, logs, network, and affected behavior evidence |
| Real device | exact client/device/account route for every affected device-only API, or an explicit unrun gate |
| Privacy/security | domains, permissions, data use, secrets, denial, and local-vs-production setting diff audited |
| Candidate | clean production settings, package sizes/subpackages, version, contents, source maps, and exact-candidate smoke |
| External state | preview/upload/review/release readback only after explicit authorization; otherwise `not-authorized` |

Last updated: 2026-08-05
