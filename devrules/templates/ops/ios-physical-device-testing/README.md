---
title: iOS Physical-Device Testing Templates
description: Exact-candidate iPhone and iPad session receipt plus narrow consumer adapters.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# iOS Physical-Device Testing Templates

Use `development-session.example.json` for development runtime evidence.
It has no TestFlight Build or IPA requirements: bind the actual source snapshot,
App artifact, scheme, ID/version/Build and observed tests, then audit at
`--stage session`. Unfilled examples do not pass. A legacy session without the
development block proves readiness only; `proofScope` distinguishes the claims.
Development-runtime evidence returns no distributed-candidate consumer adapter.

The example defaults to XCTest. For direct phone observations, use
`development-manual` with `unattendedRequested: false`,
`macSleepPolicy: "not-required"`, `phoneLockPolicy: "user-controlled"`, and
`mirroringAuth: "not-applicable"`; retain development install/bootstrap proof.
For the distributed receipt, `testflight-manual` uses those same session fields
and TestFlight installation/support evidence, without Xcode or mirroring
requirements. Both manual lanes still require actual scenario evidence;
only the distributed lanes can close candidate acceptance.

Use `receipt.example.json` as the project-owned, exact-candidate evidence
contract. Replace every placeholder with reviewed facts and store the result
under `docs/testflight/device-sessions/`.

The receipt deliberately excludes UDID, serial number, passwords, passcodes,
and tester email. Pass runtime-only identifiers directly to Xcode or
`devicectl`; use `device.logicalRef` in durable evidence.

Validate before any consumer imports the receipt:

```bash
devrules apple physical-device audit \
  --repo <repo> \
  --receipt docs/testflight/device-sessions/<receipt>.json \
  --stage candidate --json
```

The command is read-only. It does not unlock a phone, change Auto-Lock, change
iPhone Mirroring authentication, install an app, call Apple APIs, upload a
Build, or mutate TestFlight.

`full-audit-consumer.template.json` shows the narrow integration shape for a
project full audit. The live command output contains the exact populated
adapter and should be preferred over hand transcription.
