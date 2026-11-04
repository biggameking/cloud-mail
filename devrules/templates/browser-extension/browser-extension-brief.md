---
title: Browser Extension Development Brief
description: Project-owned browser, entrypoint, feedback, permission, and acceptance decisions for a WebExtension.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Browser Extension Development Brief

Complete only the sections needed for the affected product and phase. Existing project authority wins over this seed.

## Outcome And Baseline

- Product/extension:
- Stage:
- Baseline commit:
- Stable journeys to preserve:
- Package manager and runtime:
- Existing extension toolchain:
- Native fast/full commands:
- External-write boundaries:
- Owner:

## Browser And Manifest Matrix

| Target | Chrome | Edge | Firefox | Safari macOS | Safari iOS/iPadOS |
| --- | --- | --- | --- | --- | --- |
| Supported/unsupported | | | | | |
| Manifest version | | | | | |
| Inner-loop/milestone/candidate/device/store lane | | | | | |
| Browser binary/profile | | | | | |
| Build output | | | | | |
| Browser-specific manifest/entrypoint | | | | | |
| Host/extension bundle IDs and manifest icons | N/A | N/A | N/A | | |
| Real-browser evidence | | | | | |
| Remaining gate/owner | | | | | |

## Entrypoint And Ownership Map

| Entrypoint/boundary | Path | Responsibility | Dependencies | Reload behavior | Focused evidence |
| --- | --- | --- | --- | --- | --- |
| Core/domain | | | | focused test/watch | |
| Popup/options/side panel | | | | HMR/reload | |
| Content script/UI | | | | HMR/selective reload/page refresh | |
| Background/service worker | | | | full extension reload | |
| Message contracts | | | | caller/context restart | |
| Storage/migrations | | | | durable/restart-safe | |
| Browser API adapter | | | | feature detection/fallback | |
| Manifest/build configuration | | | | explicit browser restart | |

## Fast-Feedback Contract

- Primary inner-loop command:
- Explicit `web-ext` dependency/version when auto-open is required:
- Task/project-owned profile path:
- Developer mode preflight:
- Installed extension ID/path/state probe:
- UI version marker and observed latency:
- Content version marker and observed latency:
- Background message/version marker and observed latency:
- Manifest/config restart command and health probe:
- Refresh/reopen actions that remain necessary:
- Known framework/browser reload failure and fallback:

## Runtime And State Contract

- Core/domain authority:
- Browser API adapter and feature detection:
- Message request/response/error/version schema:
- Background restart and event-registration rules:
- Durable storage authority and migration version:
- Invalidated-context recovery:
- Host-page isolation choice: integrated/Shadow DOM/iframe:
- Offline, browser restart, extension update, and partial-failure behavior:

## Permissions, Privacy, And Security

| Permission/host/data class | Required reason | Optional/user-triggered | Browser differences | Allow evidence | Deny evidence |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

- Production manifest authority:
- Development-only manifest additions:
- CSP and remote-code policy:
- Web-accessible resources:
- Collected/stored/transmitted data:
- Telemetry and disclosure authority:
- Server-owned credential/provider boundary:
- Firefox extension ID/data-collection declaration:
- Signing/store credential boundary:

## Verification And Candidate Evidence

| Layer | Command/evidence | Target identity | Result | Remaining condition/owner |
| --- | --- | --- | --- | --- |
| UI inner loop | | | pass/fail | |
| Content inner loop | | | pass/fail | |
| Background inner loop | | | pass/fail | |
| Manifest/config restart | | | pass/fail | |
| Focused unit/contracts | | | pass/fail | |
| Chromium extension E2E | | | pass/fail/N/A | |
| Chrome real browser | | | pass/fail/unrun | |
| Edge real browser | | | pass/fail/unrun | |
| Firefox real browser | | | pass/fail/unrun | |
| Safari macOS temporary extension | | | pass/fail/unrun | |
| Safari iOS/iPadOS device | | | pass/fail/unrun | |
| Production manifest/permission diff | | | pass/fail | |
| Candidate package/content audit | | | pass/fail/N/A | |
| Store/provider readback | | | pass/fail/not-authorized | |

## Phase Acceptance

| Phase | Acceptance evidence | Result | Remaining condition/owner |
| --- | --- | --- | --- |
| Baseline/target matrix | | pass/fail | |
| Architecture/toolchain | | pass/fail | |
| Fast feedback | | pass/fail | |
| Cross-browser compatibility | | pass/fail/partial | |
| Candidate/package | | pass/fail/N/A | |
| External store/device | | pass/fail/not-authorized | |
