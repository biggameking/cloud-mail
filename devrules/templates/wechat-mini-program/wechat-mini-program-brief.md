---
title: WeChat Mini Program Development Brief
description: Project-owned source, DevTools feedback, page, permission, device, account, and acceptance decisions for a WeChat Mini Program.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# WeChat Mini Program Development Brief

Complete only the sections needed for the affected product and phase. Existing project authority wins over this seed.

## Outcome And Baseline

- Product/Mini Program:
- Stage:
- Baseline commit:
- Stable journeys to preserve:
- Source model: native / Taro / uni-app / other
- Package manager and Node/runtime:
- WeChat DevTools version/path:
- Project/app ID identity without exposing secrets:
- Base library and renderer:
- Native source-watch/compile/test/candidate commands:
- External-write/account boundaries:
- Owner:

## Source And Generated-Output Contract

- Source authority root:
- `project.config.json` authority:
- `project.private.config.json` local-only policy:
- `miniprogramRoot`/generated root:
- Generated paths never hand-edited:
- Source watch command:
- Production build command:
- Source-map/log mapping:
- npm install/build-npm contract:
- Environment/conditional-compilation policy:
- Clean regeneration and drift check:

## Page, Package, And Runtime Matrix

| Page/journey | Route/query/scene | Main/subpackage | Compile mode | Hot/full behavior | Simulator evidence | Device evidence | Remaining gate/owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

- App lifecycle authority:
- Navigation/tab bar authority:
- Component library/style isolation:
- Workers/plugins/custom components:
- Skyline/WebView choice and fallback:
- Package/subpackage size budgets:
- Base-library compatibility policy:

## Architecture And Ownership Map

| Boundary | Path/module | Responsibility | Platform dependency | Focused evidence |
| --- | --- | --- | --- | --- |
| Domain/application core | | | none | |
| Pages/navigation | | | lifecycle/routes | |
| Components | | | properties/events/styles | |
| WeChat API adapters | | | `wx.*`/feature detection | |
| Data/storage/migrations | | | storage/cache | |
| Server/cloud functions | | | secrets/privileged work | |
| App/project configuration | | | manifest/domains/privacy | |
| Build/source adapter | | | watch/generated output | |
| Account/release adapter | | | preview/upload/review | |

## Fast-Feedback Contract

| Change class | Source action | DevTools action | State expectation | Visible probe | Measured latency | Fallback |
| --- | --- | --- | --- | --- | --- | --- |
| WXML/WXSS | | | | | | |
| Used page JS/dependency | | | | | | |
| Unused JS | | | | | | |
| JSON/app/config | | | | | | |
| Taro/uni-app source | | | | | | |
| npm dependency | | | | | | |
| Cold lifecycle/storage | | | | | | |

- DevTools compile shortcut/command:
- Hot-reload setting and base-library prerequisite:
- Custom compile condition/page/query:
- Partial-compile page allowlist:
- Full-compile/cold-start command:
- Exact simulator project/base-library identity probe:
- Known stale-output failure and recovery:

## Simulator, Preview, Device, And Account

| Lane | Exact target/account identity | Authorization | Command/action | Evidence | Retention/cleanup | Remaining gate |
| --- | --- | --- | --- | --- | --- | --- |
| DevTools simulator | | local | | | | |
| DevTools automation | | local/account as applicable | | | | |
| Preview/auto-preview | | required | | | | |
| Real-device debug 2.0 | | required | | | | |
| `miniprogram-ci` preview | | required | | | | |
| Candidate upload robot | | required | | | | |
| Review/release | | required | | | | |

## Permissions, Privacy, Network, And Data

| API/data/domain | Required reason | Environment | Allow evidence | Deny/unavailable evidence | Disclosure authority |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

- Production request/business domains:
- Local “ignore domain validation” policy:
- Login/session/account-switch behavior:
- Storage schema/version/migration:
- Offline/expiration/partial-failure recovery:
- Collected/stored/transmitted user data:
- Analytics/diagnostics identifiers:
- AppSecret/server credential boundary:
- Upload private-key canonical path/handle without content:
- QR code and device-session handling:

## Verification And Candidate Evidence

| Layer | Command/evidence | Exact project/page/device identity | Result | Remaining condition/owner |
| --- | --- | --- | --- | --- |
| Source watch | | | pass/fail/N/A | |
| DevTools hot lane | | | pass/fail/unrun | |
| Full compile/cold lifecycle | | | pass/fail/unrun | |
| Focused contracts | | | pass/fail | |
| DevTools automation | | | pass/fail/N/A | |
| Simulator primary journey | | | pass/fail/unrun | |
| Real-device primary journey | | | pass/fail/unrun | |
| Permission deny/recovery | | | pass/fail/N/A | |
| Package/subpackage audit | | | pass/fail | |
| Clean production build | | | pass/fail/unrun | |
| Preview/upload/provider readback | | | pass/fail/not-authorized | |
| Review/release readback | | | pass/fail/not-authorized | |

## Phase Acceptance

| Phase | Acceptance evidence | Result | Remaining condition/owner |
| --- | --- | --- | --- |
| Baseline/source authority | | pass/fail | |
| Architecture/toolchain | | pass/fail | |
| Fast-feedback loop | | pass/fail | |
| Full compile/simulator | | pass/fail | |
| Real-device compatibility | | pass/fail/unrun | |
| Candidate/package | | pass/fail/N/A | |
| Account/provider/release | | pass/fail/not-authorized | |
