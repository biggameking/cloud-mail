---
description: Private DeepSeek Harness execution-surface adapter owned and distributed by devrules.
ownership: shared
---

# DeepSeek Harness surface

This directory is the private, source-digested DeepSeek Harness adapter for
devrules. DeepSeek Harness remains an external execution surface; rules,
workflows, Skill policy, Goal acceptance semantics, and release authority remain
in devrules.

The adapter records verified Developer Preview runtimes in `compatibility.json`,
but version strings are evidence labels rather than an activation whitelist. An
unlisted runtime is admitted after an isolated public-seam probe proves plugin
add/remove, profile readback, Bundle composition, and the required Cordis,
Agent, Tool, Goal, and Skill services. A failed or unavailable capability and
an unknown upstream preset digest fail closed.

## Layout

- `package/`: private `@devrules/dsh-bundle` Cordis plugin and bundle patch.
- `presets/devrules-standard/`: complete managed preset snapshot; its filesystem
  provider is disabled because the adapter supplies governed devrules Skills and
  project-local Skills through one provider.
- `baseline/`: reproducible isolated-runtime observations and prompt-cost data.
- `compatibility.json`: verified runtime evidence and capability admission contract.

The installer owns only `$DSH_HOME/.agent-presets/devrules-standard` and the
adapter directory under `$DSH_HOME/.devrules`. It never edits DSH core, user
presets, credentials, sessions, activation state, or Goal leases.

The generated `package/lib/` closure is rebuilt by `scripts/dsh-build.mjs`
from canonical Goal and orchestration runtimes plus shared support files,
including `safe-files.mjs` and `progress-convergence.mjs`. After changing one
of those source owners, rebuild the projection and run
`node scripts/dsh-integration-selftest.mjs` for byte parity and integration
checks. Do not edit generated runtime files directly. File replacement failure
preservation is also covered by `node scripts/safe-files-selftest.mjs`.

The generated Goal kernel preserves `state-machine.mjs` as the public event
entrypoint. `event-creators.mjs` owns event construction and
`state-machine-support.mjs` contains shared canonical checks. Change these in
`../../scripts/devrules-lib/goal/`, regenerate with `node scripts/dsh-build.mjs`,
and validate the shipped copy with `goal-proof-boundary-selftest.mjs` and
`dsh-integration-selftest.mjs`; do not hand-edit the package projection.
`goal/product-delta.mjs` is projected the same way; it decides which file
changes count as Goal progress.

`goal/execution-transfer.mjs` is also generated from the canonical Goal kernel.
It preserves exact Goal identity, accounting and exclusive execution ownership
across an admitted session transfer; an unsupported native carrier remains
unbound. The shared `safe-files.mjs` owner now also produces the flat global
hook dependency at `hooks/safe-files.mjs` through the same build command.
Verify Goal transfer with `goal-execution-transfer-selftest.mjs` and hook mirror
parity with `codex-goal-product-stall-selftest.mjs` before publication.
