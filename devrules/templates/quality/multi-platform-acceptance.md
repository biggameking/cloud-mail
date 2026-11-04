---
title: Multi-Platform Acceptance
description: Project-owned staged acceptance matrix for shared contracts, adaptive UI, platform hosts, sync, remote commands, entitlements, and exact candidates.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Multi-Platform Acceptance

Use one row per claim. `pass` requires current evidence bound to the named input;
use `partial`, `unrun`, `not-supported`, `not-in-scope`, or `not-authorized`
instead of treating absence as success.

## Acceptance Header

- Product contract path/version:
- Baseline commit:
- Candidate commit/version/build, when applicable:
- Affected feature-ledger rows:
- Affected surfaces:
- Unaffected surfaces and reason:
- Evidence location/retention:
- Acceptance owner:

## Gate Matrix

| Gate | Required evidence | Binding | Result | Remaining owner/condition |
| --- | --- | --- | --- | --- |
| Topology and surface roles | approved topology and non-overlapping role matrix | product contract version | | |
| Feature classification | every affected capability has relationship, implementation, execution, data, surface, and entitlement ownership | feature ledger | | |
| Shared domain | focused deterministic tests | source commit | | |
| Shared contracts | serialization/schema/compatibility tests | contract version + consumers | | |
| Desktop host | affected build and runtime journey | target/variant/build | | |
| Android host | module/variant build plus emulator/device journey | package ID + build + device | | |
| iOS host | target/scheme build plus Simulator/device journey | bundle ID + build + device | | |
| Adaptive navigation | destination transform ledger; phone has ≤5 primary destinations | screen set + dimensions | | |
| Adaptive components | compact/medium/expanded states and input alternatives | screen + state | | |
| Accessibility | text scaling, screen reader/focus, contrast, reduced motion as applicable | platform + scenario | | |
| Lifecycle | cold start, restoration, background/foreground, process recreation where affected | target build | | |
| Data sync | authority, offline, conflict, deletion, migration, reconnect, recovery | schema + scenario | | |
| Remote commands | auth, idempotency, TTL, lifecycle, retry, cancellation, audit | protocol + source/target versions | | |
| Identity/device | account switch, merge, revocation, lost device | identity contract | | |
| Entitlements | purchase/restore/refund/expiry/offline/reconciliation and server enforcement | catalog + environment | | |
| Cross-platform journey | end-to-end behavior across every participating surface | exact builds + account/device set | | |
| Candidate audit | release-mode artifacts, identifiers, permissions, privacy, contents, signing inputs | exact candidate | | |
| Provider/store/release | readback of explicitly authorized external action | provider object/version | | |

## Required Negative Evidence

Record proof that:

- a platform-specific feature does not leak into unsupported clients;
- a remote command cannot execute on an untrusted, revoked, incompatible, or
  expired target;
- stale or duplicate sync/command events do not corrupt final state;
- local cache or UI flags cannot grant paid capability;
- permission denial, offline mode, partial failure, and account/device switching
  preserve a recoverable journey;
- desktop success is not substituted for mobile proof, and one mobile platform
  is not substituted for another.

## Stage Receipt

| Stage | Scope/commit | Commands actually run | Evidence produced | Verdict | Residual risk |
| --- | --- | --- | --- | --- | --- |
| Contract | | | | | |
| Shared implementation | | | | | |
| Desktop | | | | | |
| Android | | | | | |
| iOS | | | | | |
| Cross-platform integration | | | | | |
| Candidate/release | | | | | |

Final acceptance is blocked by any failed required gate, an unclassified feature,
an affected supported target with no honest status, or evidence bound to stale
inputs. External gates may remain `not-authorized` when release is outside scope;
that status must not block honest completion of local development.
