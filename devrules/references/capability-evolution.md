---
description: Agent-neutral lifecycle for monitoring a promoted capability implementation and deciding proven, revise, native-map, or retired without automatic promotion.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Capability Implementation Evolution

## Three separate facts

Do not collapse these records:

1. The host capability registry proves whether one host implementation currently
   satisfies a versioned outcome contract at E0–E3. It is technical conformance,
   not evidence that the implementation improved real project work.
2. The external-capability adoption registry records why a project accepted,
   retained, or superseded a package, Agent plugin, Skill, MCP server, or
   connector. It remains about the external dependency.
3. The capability implementation lifecycle records the maturity of a promoted
   devrules or host-native implementation. It starts `monitored`; field evidence
   and an evolution-review decision may later make it `proven`, `revise`,
   `native-map`, or `retired`.

Installing a file, passing unit tests, observing a call count, or removing the
old dependency does not merge these facts and does not imply `proven`.

The DevRules Capability Module Engine records a fourth, orthogonal fact: the
implementation's static resource/dependency/projection topology. Its
`modules/<module-id>/module.json` may link to the exact external source and one
lifecycle implementation ID, but it cannot write adoption evidence, define
capability operations, or transition lifecycle state. `devrules module audit`
checks these links in both directions.

## Canonical lifecycle

`scripts/devrules-lib/capability-lifecycle-catalog.mjs` is the shared executable
catalog. Each implementation has a stable revision and runtime identity, host
adapter, Agent-neutral Kernel owner, release identity, monitoring window,
rollback identity, superseded dependency identities, and per-capability state.
Its digest and the active host registry are audited together.

| State | Meaning | Required transition evidence |
| --- | --- | --- |
| `monitored` | Promoted implementation has technical evidence but field effect remains under observation. | Default after acceptance; a pre-release implementation must remain here. |
| `proven` | Released implementation retains current E3 and reviewed real-task outcomes show effectiveness without unresolved P1 correctness, security, authority, or privacy issues. | Release identity, E3 receipt, reviewed outcome references, no P1 issue, evolution-review decision. |
| `revise` | Correct routing or surface exists but the operation fails/degrades, recovery fails, coordination cost is material, or an issue invalidates the current claim. | Bounded incident/outcome references and a repair/rollback owner. |
| `native-map` | The host now natively meets the same contract and the duplicate devrules runtime is removed or reduced to mapping. | Current native conformance fixture and ownership reconciliation. |
| `retired` | The implementation is obsolete, replaced, or unsafe and no longer owns an active host capability. | Replacement/obsolescence evidence, rollback identity, and removal/readback receipt. |

There is no “N uses means proven” threshold. Lifecycle changes are source edits
performed through `workflows/devrules-evolution-review.md`; the observation CLI
has no transition or promotion operation.

## Runtime identity law

Every content-free field event names the exact implementation ID, implementation
revision, runtime identity, and capability identity. A mismatched runtime or
revision is ignored and never counted. Therefore a failure produced by the old
third-party runtime cannot be attributed to the devrules replacement, and a
failure from revision 1 cannot silently downgrade revision 2.

Use `templates/devrules/capability-runtime-event.template.json`. The event may
contain only:

- task outcome and degradation class;
- bounded duration, retry, and extra-coordination counts;
- recovery outcome;
- coarse resource and cost bands;
- privacy signal plus issue class/severity;
- an optional opaque `lifecycle-observation-*` reference.

Prompt, arguments, tool output, transcript, path, URL/query, credential, source
body, and arbitrary commentary fields are rejected. Accepted events collapse
immediately into daily owner-private aggregates under
`~/.local/share/devrules/capability-lifecycle-observations/`. Directories use
0700, files use 0600, writes are atomic/locked, paths reject symlink traversal,
and only the newest 90 days remain. Raw events and exact times are not retained.

## Review surface

```bash
devrules capability lifecycle audit --json
devrules capability lifecycle inventory --repo <repo> --json
devrules capability lifecycle observe --repo <repo> --implementation <id> --input <event.json> --apply --json
devrules capability lifecycle review --repo <repo> --implementation <id> [--capability <id@version>] --json
```

`observe` is dry-run unless `--apply` is explicit and writes only private device
state. `review` joins current E3/native conformance, release state, rollback
identity, and the local aggregate. Its disposition is candidate-only, its local
aggregate is not authority, `automaticThreshold` is null, and
`transitionAuthorized` is always false.

If a candidate should change shared devrules, collect/reconcile evidence through
the existing evolution workflow and
`workflows/capability-module-engine.md`, update the smallest canonical owner,
module manifest, and lifecycle catalog together, rerun module plus
focused/strict/release audits, and retain a rollback identity. Commit, push,
tag, release, dependency reinstall/removal, and device convergence keep their
normal separate authority gates.

## Current Pi program state

The Goal, side inquiry, review exchange, Web acquisition, and governed
orchestration Pi implementations each have E3 clean-profile conformance and
begin as `monitored`. They remain `pre-release` with no real-task outcome
evidence in the catalog until an authorized compatible release and later
reviewed field cases occur. Their prior pinned Pi package sources are rollback
identities, not permission to reinstall a package or mutate global/user scope.

## Acceptance evidence

- `node scripts/capability-lifecycle-selftest.mjs`
- `node scripts/host-capability-contract-selftest.mjs`
- `node scripts/pi-capabilities-clean-profile-smoke.mjs`

The suite covers catalog integrity, current E3 ownership, premature-proven,
duplicate/native-map/retired contradictions, private aggregation, runtime and
revision exclusion, P1 revise candidates, no-transition CLI, permissions,
symlink traversal, and raw-content rejection.
