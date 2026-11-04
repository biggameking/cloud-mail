---
description: One shipped daily device-update task for devrules runtime devices, including the mandatory agent-surface re-projection step and the one-time device bootstrap checklist.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: local
---

# Device Daily Update Workflow

Use this workflow when a user enables, repairs, extends, or audits the daily
device-update task, bootstraps devrules on a new device, or asks why a
governed capability (for example the pi Goal extension) is missing from the
host even though the repository module catalog is healthy.

This workflow implements the "One daily device-update task" contract from
`workflows/template-auto-update.md` for devices that run the devrules mutable
source directly. Devices on immutable releases instead install
`devrules template auto-update ensure-agent` (systemd user unit, launchd, or
Task Scheduler); its global-assets refresh already re-projects the agent
surfaces. Read `workflows/git-multi-device-sync.md` before touching Git state
and `rules/device-resource-safety.md` before any device mutation.

## Why the task is shipped, not hand-rolled

The daily task is the only authorized writer for device-level refreshes. A
hand-rolled side script on one device silently omitted the pi re-projection,
so the digest-managed `extensions/devrules` projection was never installed,
and every module capability projected onto that surface (Goal, side inquiry,
review exchange, governed web, orchestration, skill dispatch) was absent from
the host while `devrules module audit` stayed green. The failed probe evidence
was recorded as `DBG-20260903-4C1110E3D3`. The shipped task makes the step
structural, and `scripts/device-daily-update-selftest.mjs` fails if the plan
ever loses it.

Adding a new device-level daily refresh means editing the shipped task's plan
(`scripts/device-daily-update.mjs`, `buildDailyUpdatePlan`) and extending its
selftest. Creating another scheduler script is prohibited; the daily task is
the single device-level writer.

## Daily steps

Run `node scripts/device-daily-update.mjs --apply` from any directory (dry-run
without `--apply`). The task resolves the runtime locator itself; every step
is idempotent and failures are logged with an aggregated non-zero exit code.

| Step | Command (conceptual) | Failure semantics |
| --- | --- | --- |
| `runtime-update` | mutable source: guarded `git fetch` + `git merge --ff-only origin/main`; release mode: `devrules template auto-update run --apply --reconcile-ownership` | Dirty tree, divergence, or fetch failure skips the pull with a WARN and continues; the remaining steps still run from the local runtime. |
| `approved-project-claims` | explicit device opt-in with `--adopt-approved`; consumes only resolved `accepted` `project-location` decisions from the private maintenance queue | Advisory. Requires a recorded logical project id, exact absolute Git root inside the configured workspace, and a fresh exact-root check. It never scans directories, guesses from a basename, creates a project, or consumes unresolved/registration decisions. Successful claims are marked `completed`; failures remain accepted for a later bounded retry. |
| `workspace-sync` | `devrules workspace sync-template --root <workspaceRoot> --apply` | Mandatory. Conflict-safety is owned by the workspace sync gate; never overwrite local edits. |
| `agent-surfaces:<id>` | `node scripts/global-devrules.mjs install --surface <id> --apply` (default surface: `pi`; opt into more via `DEVRULES_DAILY_SURFACES`) | Mandatory. Fail-closed against unowned directories; digest-verified readback. This step is the reason agent-side capabilities keep arriving after `git pull`. |
| `skills-freshness` | `devrules skills consistency --fetch --json` | Advisory. Record status in the log; seal/activation decisions stay user-governed. |

The task appends one timestamped block to `<workspaceRoot>/.devrules-daily.log`
(or `--log-file`). Install it as a systemd user timer, launchd agent, or Task
Scheduler job after explicit device-local opt-in; release-mode devices use
`devrules template auto-update ensure-agent --apply` instead.

`--adopt-approved` is a narrow maintenance intake, not legacy workspace
auto-adoption. The operator first resolves the exact project-location decision
as `accepted`; the daily task then invokes the existing `projects claim`
authority with that exact root and project identity. Discovery and read-only
diagnosis never authorize the claim.

## One-time device bootstrap checklist

A new device is not "done" when the repository is cloned. Run, in order, and
verify after each stage:

1. **Runtime locator and launcher**
   `devrules location configure --template-root <runtime> --workspace-root <workspaceRoots> --apply`
   then `devrules location install-launcher --apply`; read back with
   `devrules location show --json` (`source` must not stay `fallback` for
   scheduler use).
2. **Agent surfaces** — `node scripts/global-devrules.mjs install --surface pi --apply`
   (or `--surface all` when the device opted into every host). Cursor Agent CLI
   users share the `cursor` surface (`~/.cursor`); add `cursor` to
   `DEVRULES_DAILY_SURFACES` when the device should re-project hooks after
   every pull. Verify with `node scripts/global-devrules.mjs audit --surface pi`
   (and `--surface cursor` when applicable); all checks OK.
3. **Skill governance** — `devrules skills bundle bootstrap --apply` →
   `devrules skills bundle sync --apply` → `devrules skills manifest seal
   --apply` → `devrules skills profile init --apply` → `devrules skills
   profile activate --profiles <names> --apply`. Verify with
   `devrules skills dispatch index --json` (`status: ready`).
4. **Device baseline** — `devrules device baseline refresh --apply`; verify
   `devrules device baseline status --json` reports `current`.
5. **Daily task** — install the shipped task per the section above; verify one
   dry-run plan and one applied run in the log.
6. **Host verification** — start one agent session on the device and confirm
   the session-start health entry shows the active profile, current baseline,
   and a ready dispatch index; confirm surface-specific receipts (for pi:
   `devrules-health`, goal workspace observation, routing finalization).

## Rollback boundary

Every step writes only managed, marker-owned artifacts (managed directories,
managed entry blocks, installer digests) or device-private state under the
user config home. Repair is always a re-run of the failed step; the task never
deletes user content, never merges a diverged runtime, and never projects an
unsealed or drifting skill authority.
