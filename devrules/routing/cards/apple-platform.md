---
description: Generated leaf card for the apple-platform routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# apple-platform leaf card (generated)

Generated from `routing/domains/apple-platform.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Apple application architecture, Swift/Xcode, Simulator, previews, accounts, and packaging diagnostics.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- ios-account-data-model-gate: An iOS/iPadOS task introduces or materially changes persistence, iCloud/CloudKit, Sign in with… → workflows/ios-account-data-architecture.md
- revenuecat-apple-suitability-decision: An Apple app introduces, evaluates, or materially changes subscriptions, in-app purchases… → workflows/revenuecat-integration.md
- ios-build-error-triage: An iOS, iPadOS, Catalyst, simulator, Xcode Canvas, package resolution, dependency scanning, module… → workflows/ios-build-error-triage.md
- ios-xcode-verification: An iOS/Xcode task needs local build or test evidence on a Simulator → workflows/ios-xcode-verification.md
- macos-credential-prompts: A task may trigger, or the user reports, macOS Keychain, signing private-key, password, Allow/Deny… → workflows/macos-credential-prompts.md
- ios-simulator-authentication-state: An iOS Simulator task signs in, preserves, refreshes, restores, migrates, clones, or diagnoses an… → workflows/ios-simulator-authentication-state.md
- ios-live-preview-ui-iteration: An iOS app task involves UI changes, frontend interactions, live preview, hot reload, Xcode Canvas… → workflows/ios-live-preview-ui-iteration.md
- ios-simulator-ownership-handoff: An Agent opens, switches, launches, visually verifies, or hands off an iOS Simulator → workflows/ios-simulator-handoff.md
- ios-physical-device-testing: An iOS or iPadOS task requires real-device compatibility, one-time device bootstrap, unattended… → workflows/ios-physical-device-testing.md
- apple-testflight-release-control: An Apple application has passed or is evaluating Beta Entry, is preparing or iterating Internal or… → workflows/apple-testflight-release-control.md
