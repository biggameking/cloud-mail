---
description: Explicit user-authorized device maintenance window covering evidence-backed storage cleanup, environment hygiene inventory, scheduler and artifact-registry reconciliation.
ownership: shared
governs: device
activation: explicit
enforcement: gate
decision_owner: user
side_effects: local
---

# Device Maintenance Window

One explicit, user-requested maintenance window for a single developer device.
It complements — never replaces — the always-on scheduler lane in
`workflows/idle-resource-maintenance.md`: the scheduler handles routine
pressure and registered-artifact reclamation quietly; this workflow is the
deliberate, larger-scope pass the user opens when the machine is visibly out
of space, slow, or due for upkeep, including an explicit environment-hygiene
request. Read `rules/device-resource-safety.md`
with this workflow. Mutations in this window are user-authorized per category,
not granted by the window itself.

## Contract Card

- **Trigger**: explicit user request ("设备空间不足", "清理一下", "维护一下", "检查应用残留"),
  an evidenced storage/pressure incident, or a session report of an unhealthy
  device scheduler with stale registry records.
- **Inputs**: for environment hygiene, the read-only
  `scripts/device-environment-audit.mjs` report; for resource cleanup, `df`
  per volume, bounded `du` over developer roots, `xcrun
  simctl list devices -j`, `devrules idle agent-status --json`, and the
  device-local task-artifact registry.
- **Hard gates**: deletions are grouped into the safety tiers below; Tier B
  items require one explicit user confirmation per group listing exact
  identities (UDIDs, paths); no deletion while a matching build/test lane is
  active; simulator deletion only by exact UDID after the user names what may
  go; Tier C is never touched here.
- **Key commands**: `node scripts/device-environment-audit.mjs audit --json`,
  `devrules idle agent-status --json`,
  `devrules idle artifact-cleanup` (dry-run then `--apply`),
  `devrules idle ensure-agent --apply` (repair, user-approved only),
  `xcrun simctl delete <exact-udid>`.
- **Done when**: an environment-only pass classifies each observed candidate
  and records fresh readback for any exact cleanup; a storage pass reports
  before/after bytes per category, scheduler disposition, and a registry that
  no longer references deleted paths.
- **Escalate/stop when**: ownership of any artifact/device is contested or
  `UNKNOWN`, a build lane starts mid-pass, or a Tier B confirmation is absent.

## Storage Cleanup Tiers

Classify before deleting. Record category bytes before and after. Re-check the
matching toolchain lane immediately before each deletion batch, not once for
the whole pass.

### Tier A — regenerable developer build output

Safe to remove inside this window once the matching build/test lane is proven
inactive. Regeneration cost is minutes of rebuild; nothing here holds the only
copy of evidence or user data.

| Category | Typical roots | Reclaim notes |
| --- | --- | --- |
| SwiftPM `.build` trees | `<repo>/**/.build` | Includes `.build/devrules/*` task-owned descendants; reclaim misfiled attempt-keyed trees per `rules/device-resource-safety.md`. |
| Xcode DerivedData / Results | `~/Library/Developer/Xcode/{DerivedData,Results}` | Rebuilt on next build. |
| Device symbol caches | `~/Library/Developer/Xcode/iOS DeviceSupport/*` | Rebuilt on next physical-device connect. |
| Tool-managed workspaces | `~/Library/Developer/XcodeBuildMCP/workspaces/<id>/{test-products,DerivedData,result-bundles}` | Outside repository roots; report sizes first, then reclaim test products whose project is not mid-release. |
| Toolchain caches | `~/Library/Caches/{go-build,org.swift.swiftpm,ms-playwright,pnpm}` | Safe when the matching toolchain is inactive. |

### Tier B — user-confirmed identities

Report per-item size and meaning, wait for one explicit confirmation, then act
on exact identities only.

- **Simulator devices**: `xcrun simctl list devices -j` (parse JSON; do not
  parse `simctl list` text with `sed` — BSD `sed` lacks `\s` and silently
  matches nothing). Preserve named per-project devices unless the user names
  the project as retired. Delete by exact UDID; never
  `simctl delete unavailable` (it can delete a different, larger set).
- **Dependency trees** (`node_modules`): only with a tracked manifest plus
  lockfile as the deterministic restore proof; otherwise report-only.
- **Application caches with user data** (browsers, Lark, Codex/Claude app
  caches): report size; actual cleanup belongs inside the application.

### Tier C — out of scope

Home-directory broad cleanup, Keychains, credentials, cloud-sync roots,
anything covered by `rules/safety-bottom-line.md`. Say no and point the user
to the right owner.

## Environment Hygiene Intake

For an explicit request to inspect application residue, proxy settings, or a
device's general environment, run one bounded macOS inventory:

```bash
node scripts/device-environment-audit.mjs audit --json
# Supply only an exact, relevant application root when the user named it:
node scripts/device-environment-audit.mjs audit --app-path "$HOME/.claude" --json
```

The command returns the reported time zone, system-proxy enable flags, `utun` interface names, proxy
environment-variable names, metadata for fixed shell/Git/npm configuration
paths, and metadata for requested application paths. It does not read file
contents, environment values, Keychain items, browser storage, or application
data. It has no apply/delete mode and is not scheduled. A present or old file,
an empty system-proxy setting, and an observed `utun` name are separate facts;
none proves unwanted residue, the selected traffic path, a provider's account
decision, or a removable device fingerprint. Unknown observations remain
unknown rather than becoming zero or clean.

For each candidate, identify its exact owner, current use, retention need,
recoverability, rollback, and the least disruptive cleanup path. Use this
window's Tier A/B procedures and `idle-resource-maintenance.md` only for
their declared resource classes. For network settings, enter
`rules/network-operations.md` and `workflows/network-troubleshooting.md`;
compare the final merged client configuration, live connection chain, and
application result before and after any separately authorized network change.
Never toggle the conversation's active tunnel merely to make a proxy flag
read zero. App sessions, account files, browser profiles, and Keychain items
remain with their respective application/credential owners; a generic
device-maintenance window cannot delete them by path pattern, age, or a
claimed anti-fingerprinting benefit.

After an exact authorized cleanup, reread only the affected object and run
the relevant application or network oracle. Report removed objects, retained
objects, failed checks, and any unverified effect separately. The outcome is
measured local state and function, not a promise about account access or risk
scoring.

## Scheduler And Registry Reconciliation

Every window closes the loop that the 2026-08-22 incident broke
(see `memory/lessons.md`): rules existed, artifacts were registered, yet the
device never reclaimed anything because the scheduler never completed one
successful run and nobody responded to the unhealthy status.

1. `devrules idle agent-status --json` first. If `healthy: false`:
   report the exact failure (missing success marker, configuration drift,
   stale registration) and ask whether to run
   `devrules idle ensure-agent --apply` now. Repair is its own explicit
   decision; a declined repair must be recorded, not retried silently.
2. After any external deletion of registered artifact paths, run
   `devrules idle artifact-cleanup` (dry-run, then `--apply`) so stale
   registry records retire instead of poisoning later audits.
3. If the registry holds claims with dead owner PIDs and cold heartbeats,
   report them as `ORPHANED_CLAIM` candidates under the hardened
   `rules/device-resource-safety.md` terms; do not improvise deletion.

## Verification

- `df` before/after for each affected volume, with per-category reclaimed
  bytes in the final report.
- Post-pass `simctl list devices -j` when simulators changed, and
  `agent-status --json` healthy (or explicitly declined) at close.
- No deletion executed while `xcodebuild`, `swift`/`swiftc`, `cargo`,
  `gradle`, or a dev-server lane for the same artifact class was active.

## Reserved Lanes

This workflow is the umbrella for future device upkeep documents; add each as
a focused section or sibling workflow that reuses this contract-card shape:

- **Performance maintenance** (future): startup/login latency, Spotlight
  indexing health, thermal pressure, per-app CPU/memory outliers.
- **Resource maintenance** (future): sustained process-slot pressure, lease
  registry hygiene, execution-lane watchdog tuning.

Each lane keeps the same invariants: evidence first, tiers for blast radius,
exact identities for anything user-confirmed, and a closing reconciliation
step.

## When Not To Use

- Routine idle cleanup without a user request — that is the scheduler lane in
  `idle-resource-maintenance.md`.
- A stuck Simulator window or handoff (`ios-simulator-handoff.md`).
- Anything in Tier C.

Last updated: 2026-08-22
