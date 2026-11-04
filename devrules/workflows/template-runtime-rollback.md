---
description: Restore a verified prior devrules runtime across a device and its adopted projects while preserving content and reporting release regressions.
ownership: shared
governs: release
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: external
---

# Runtime Version Rollback

A request to add rollback support is implementation authority, not a request to
roll back the current device. An actual “devrules 回退，当前版本有问题” request
authorizes recovery and the user's diagnostic PR. Resolve the symptom and any
explicit target from the current request. Prepare a context file with expected
and observed behavior, reproduction, task background, recent version changes,
attempted fixes and relevant bounded logs. Never invent logs or import unrelated
private chat history. Record missing evidence explicitly.

```bash
devrules template auto-update rollback --reason "<reported symptom>" \
  --context-file <background.txt> --log-file <relevant.log> --dry-run --json
devrules template auto-update rollback --reason "<reported symptom>" \
  --context-file <background.txt> --log-file <relevant.log> --apply --json
# Add --to 5.x.y when the user specifies an installed release.
```

Without `--to`, use the digest-checked device upgrade history's actual previous
baseline. A jump across several releases returns to the prior used version.
Skip local rejected versions, failed activations and locally known release
withdrawals. No complaint is only a candidate signal, not proof of health.
Missing/corrupt history or no verified installed candidate leaves the runtime
untouched and names the missing target; never guess. Explicit selection checks
template identity, release integrity, withdrawal and direction. Recovery uses
locally verified installed releases without requiring network availability.

Apply holds the updater lock and pins the target before activation. Preserve
runtime configuration and planned global replacement files in the private
incident directory. Restore the old runtime and release-owned global entries,
then restore adopted projects, including paused projects and local registered
copies assigned to another device. Keep project/device assignment unchanged.
Per-project sync verifies the old release tuple and uses the newer immutable
release to validate baseline provenance. Ordinary sync still blocks downgrade.
Shared runtime files are restored; overwritten or removed bytes, the instance
manifest and sync state remain in Git-private recovery journals. User additions,
seed/local files and business files remain in place. Refresh project entries
with the old release's implementation. Maintained Skills retain their independent
bundle authority; runtime rollback does not revert that bundle or overwrite drift.

Report each unavailable or unsafe project explicitly as deferred. Device surface
failure must not stop independent project recovery. Only fresh runtime and
project readback can produce `rolled-back`; otherwise report
`rolled-back-partial` or `failed`. Retry the explicit target to complete partial
recovery, retaining the original provenance root. Do not publish project commits,
change business files, stash user work or switch project branches for recovery.

The private incident report contains supplied background/logs, environment,
upgrade history, selection rationale, original/target identities, device and
per-project results, backup references and unobserved details. Each input file
is limited to 128 KiB and must be regular. Redact credentials and private paths.
Send only the sanitized report to the manifest's exact GitHub source repository.
Create one diagnostic Draft PR and independently read back its head. The Agent
attaches the returned PR URL in Codex. `--no-report` requires an explicit
local-only reporting choice. Reporting failure leaves a local report marked
pending and never undoes successful recovery; use it to retry publication under
the existing authorization. The user's model-quality hypothesis remains a
hypothesis until evidence establishes the cause.
