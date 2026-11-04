---
title: Apple TestFlight Release Control Inputs
description: Portable JSON input examples for managed TestFlight iteration and formal-release approval tracking.
ownership: shared
governs: release
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: none
---

# Apple TestFlight Release Control Inputs

These files document the portable JSON input contract for
`devrules apple testflight`. Copy an example to a temporary, project-owned
location, replace every placeholder with reviewed evidence, run the command in
dry-run mode, then add `--apply`.

The template never contains project names, bundle identifiers, Apple IDs,
tester addresses, credentials, or release decisions. Project state is created
only by the explicit `init-current --apply` command.

Common inputs:

- `init-current.example.json`: adopt the current already-submitted Build as the
  first managed record and establish its stable candidate-ID prefix. Older
  history is intentionally not reconstructed.
- `prepare-build.example.json`: describe the next Build relative to the prior
  managed source, including what changed and exactly how to verify it.
- `distribution.example.json`: record provider readback for the exact uploaded
  IPA after the separately approved packaging/upload workflow.
- `qa-results.example.json`: record real-device results and defects.
- `promote.example.json`: bind a passed TestFlight Build and reviewed release
  materials to the exact candidate derived from that prefix, version, and
  Build number.
- `approve.example.json`: record one explicit user-owned release gate.

Upload authorization and App Store external mutations remain governed by
`templates/ops/testflight-packaging.md`,
`workflows/apple-developer-api-automation.md`, and
`workflows/apple-app-store-launch.md`.
