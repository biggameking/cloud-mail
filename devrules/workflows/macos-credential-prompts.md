---
description: Prevent repeated macOS Keychain, signing, password, sudo, and security prompt loops during Agent work.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# macOS Credential Prompt Diagnostics

Use this workflow when a task may trigger, or the user reports, macOS Keychain,
signing private-key, password, Allow/Deny, Always Allow, sudo, or
privacy/security permission dialogs.

## Goal

Keep unattended Agent work from getting stuck behind invisible macOS GUI
authorization prompts, and keep the user from being asked for the same password
over and over.

## Prompt-Prone Surfaces

| Surface | Examples | Preferred Path |
| --- | --- | --- |
| Keychain reads | `security find-generic-password`, browser cookie decryption, token lookup | Avoid secret reads unless required; use scoped env/API credentials already provided for the task. |
| Signing keys | `codesign`, `xcodebuild archive`, `xcodebuild -exportArchive`, certificate private-key access | Dedicated signing keychain, unlocked once, with explicit key partition list when appropriate. |
| Apple uploads | App Store Connect upload, notarization, `altool`, `notarytool`, Transporter | App Store Connect API key or documented CI credential path. |
| Keychain imports | `security import`, certificate/profile setup | Import once into a dedicated keychain and verify non-interactively. |
| System elevation | `sudo`, privacy/security permission prompts | Avoid if possible; otherwise request one deliberate authorization window and bound the command. |

## Execution Rules

1. Preflight before running the prompt-prone command:
   - name the credential or permission surface;
   - explain why it is needed;
   - identify whether a non-interactive path exists.
2. Batch related work. Do not trigger one prompt per command when the operations
   can be prepared and run together.
3. Use bounded timeouts for commands that can block behind a GUI prompt.
4. Stop after the first prompt, auth failure, or timeout. Do not retry in loops,
   launch parallel attempts, or keep asking for passwords.
5. If user action is required, ask for one deliberate authorization window and
   state the exact operation to authorize. Mention `Always Allow` only when
   persistent access is genuinely intended and the tool/keychain item is clear.
6. Do not rely on screenshots for macOS security dialogs; they may be hidden
   from capture. Diagnose from command scope, logs, and process state.
7. Never print secrets, decrypted cookies, tokens, private keys, or Keychain
   values. Clean temporary credential files created for the task.

## Safe Patterns

### Apple signing and TestFlight

- Follow `apple-developer-api-automation.md` for every Apple account/store
  operation. Use App Store Connect API keys for routine API, Transporter, and
  applicable `notarytool` automation; do not depend on an Apple ID browser
  session for supported operations.
- Resolve `.p8` through its approved account-level `credentialRef`. If a tool
  requires a file, materialize one task-owned `0600` temporary copy outside the
  repository and remove it after the bounded operation.
- Prefer a dedicated signing keychain for certificates used by Agent builds.
- Pass the keychain explicitly to signing/export commands when supported.
- Verify signing access once before starting a long archive/export/upload chain.
- If the login keychain prompts for private-key access, stop and move to a
  dedicated keychain or one deliberate user authorization window.

### Project-Local Signing Contract

For local Apple signing, load `../templates/ops/apple-local-signing.md` and
resolve the project, environment, keychain, identity, and credential references
before running Xcode or `codesign`:

- Projects own Bundle IDs, profiles, entitlements, archive lineage, and explicit
  signer selection. Certificates remain Team quota objects: one Development
  identity may serve the registered profiles of its approved primary Mac, and
  a manual distribution identity may serve several enumerated project profiles
  only through the Team signing registry and one approved key trust boundary.
- Keep the project keychain password as a separate logical credential from the
  Apple App Store Connect `.p8`. They may live in the same approved encrypted
  vault/profile grouping, but neither may be stored beside the other as
  plaintext files.
- Record only the keychain name/path, certificate label, Team ID, bundle target,
  environment, credential IDs, and allowed consumers in project memory or a
  managed inventory.
- Use a declared native/CI adapter or bounded credential activation path for
  non-interactive unlock. macOS marks `security unlock-keychain -p` as
  insecure; do not silently turn it into a generic project script. If no
  reviewed adapter exists, stop with a named blocker instead of exposing the
  password in argv, shell history, logs, or a fallback login keychain.
- Verify one exact identity and one exact keychain before an archive/export;
  stop after the first prompt, denial, timeout, or wrong-keychain result.
- Do not persist project signing keychains in the user's global Keychain search
  list. If a prior setup did so, first prove no signing/archive process is
  active, capture the exact current list, remove only the verified project
  keychains while retaining login and system entries, and read back the result.
  This changes search eligibility only; it must not unlock, delete, reset, or
  modify the removed keychains. Future signing commands name their approved
  keychain explicitly.

### Browser automation

- Do not decrypt browser cookies just to reuse a web session unless the user
  explicitly asked for that path and no safer connector/API path exists.
- For Apple, use an already-open controlled browser only after
  `apple-developer-api-automation.md` classifies the exact step as bootstrap,
  legal/financial/2FA, website-only, or a current API gap.
- A missing local API adapter or a `401`/`403` does not make the browser the
  fallback. Repair authentication/adapter wiring or report the role boundary.

### Recurring Chrome Password Manager Keychain failure

When Google Password Manager repeatedly asks to relaunch Chrome for macOS
Keychain access, distinguish data/sync state from two local Keychain failures
before changing a Chrome profile or deleting browser data:

1. Inspect only non-secret Keychain metadata:

   ```bash
   security list-keychains -d user
   security default-keychain -d user
   security find-generic-password -s "Chrome Safe Storage"
   security find-generic-password -s "Chrome Safe Storage" "$HOME/Library/Keychains/login.keychain-db"
   ```

   If the implicit lookup fails while the explicit login-keychain lookup
   succeeds, the user search list is missing, malformed, duplicated, or ordered
   behind a project signing keychain. Run the read-only audit, then apply only
   its bounded order/default repair when the diagnosis matches:

   ```bash
   node devrules/scripts/macos-keychain-search-list.mjs --json
   node devrules/scripts/macos-keychain-search-list.mjs --apply --json
   ```

2. If metadata lookup succeeds, perform at most one declared value-access
   probe with output discarded:

   ```bash
   security find-generic-password -s "Chrome Safe Storage" -w >/dev/null
   ```

   A denial or authentication failure here, combined with Chrome's relaunch
   loop, points to the item's application ACL/partition list. It does not mean
   the saved-password database is empty. Do not print the value, loop the
   probe, delete Chrome profile data, recreate the login keychain, or sign the
   Google account out as a repair.

3. Verify Chrome's current signed Team ID without trusting a hard-coded value:

   ```bash
   codesign -dv --verbose=4 "/Applications/Google Chrome.app" 2>&1
   ```

   In one visible, deliberate user-presence window, apply the observed Team ID
   to the existing item and let the user enter the macOS login password. Never
   pass that password as an argument or capture it in Agent-visible output:

   ```bash
   security set-generic-password-partition-list \
     -a Chrome \
     -s "Chrome Safe Storage" \
     -S "teamid:<observed-team-id>,apple-tool:,apple:" \
     "$HOME/Library/Keychains/login.keychain-db"
   ```

4. Rerun the discarded-output probe once after the changed ACL, then relaunch
   Chrome once and inspect Password Manager in the exact intended profile. If
   the probe already passes or Chrome still fails afterward, stop changing the
   login keychain and diagnose the profile/account sync layer separately.

This recovery changes access metadata only. It never reveals, exports,
replaces, or deletes saved passwords or the `Chrome Safe Storage` value.

### Structured developer-service credentials

- For one exact structured developer-service profile, use
  `devrules services credential status/store/exec` instead of ad hoc
  `security` commands. The credential leaf owns value capture and activation;
  this workflow owns prompt diagnosis and the one-attempt stop rule.
- `store --apply` may open one native hidden Keychain prompt. It never accepts
  the value as an argument. A denial, timeout, or authentication failure blocks
  the attempt; do not rerun it automatically.

### `sudo`

- Avoid `sudo` for project work unless the task truly requires system-level
  changes.
- If required, explain the system path affected and run a bounded command.
- Do not repeatedly invoke `sudo` after a failed password or expired timestamp.

## Verification

- The command either completes without repeated prompts or stops after one
  bounded failure.
- The final report names the blocked operation and the safer next path.
- No secrets or credential values were printed or written to devrules memory.
- Temporary credential files were removed or explicitly left in a documented,
  intended location.

## Memory Updates

If a project needs a stable credential setup, record only non-secret facts in
`devrules/memory/project-profile.md`: keychain name, certificate identity label,
API key identifier, provisioning profile names, and verification commands.

If the issue is a reusable cross-project failure mode, add an evolution
suggestion rather than storing credentials or private transcripts.

Last updated: 2026-08-10
