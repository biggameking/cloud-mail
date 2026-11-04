---
description: Trace internal development scope through release trains, builds, candidates and exact public-release evidence without copying release authority.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Product Version Control

Use when the project explicitly requests internal development versions, release
trains or requirement-to-build history. Ordinary Git versions are not this
contract. Initialize only under the project's authorization. Installing/updating
devrules creates no project ledger. Lifecycle phases, Project Truth, TestFlight
QA/candidate approvals and App Store live readback retain their own authority.

Seven independent identifiers are initiativeId, phaseId, development version,
trainId, marketingVersion, buildNumber and candidateId. Internal versions before
first public release use `0.MINOR.PATCH`; later iterations can use the train's
`MARKETING-dev.N`. No phase is inferred from a number. A train has at most one
active development version; separate trains may proceed concurrently.

## Execute

`devrules product version` provides:

- `init`, `plan`, `activate`, `accept`, `close`;
- `train plan|activate|candidate|release|close|cancel`;
- `link build|candidate|release|requirement|incident|feedback|correction`;
- `status|context|validate`, `timeline`, `trace|impact --query <id-or-build>`,
  `diff --from <version> --to <version>`, and `rebuild`.

All commands accept `--repo <root> --json`. Mutations require `--input <json>` and
are dry-run unless `--apply`. Rebuild also defaults to dry-run. Read commands
never initialize, repair, fetch, deploy or write. Context may select `--train`.
The CLI returns a fixed error code without echoing unsafe input or file contents.

The input envelope is `{data, actor, reason, correlationId, expectedHead}`. Read
`head` with `status` immediately before a mutation. An uninitialized head is 64
zeros. The actor records the actual executor; it is not a cryptographic signature
or evidence that a human approved a release. Current session scope and the
existing release authorities still apply.

Initial data is `{initiativeId: "app"}`. A regular train declaration is
`{id: "launch", marketingVersion: "1.0.0", kind: "regular"}`. A version plan
contains `id`, `trainId`, `phaseId`, `objective`, `scope` with disjoint included,
excluded and deferred requirement-ID arrays, nonempty `criteria`, `sourceRange`
with exact 40-hex from/to commits or explicit `unknown`, and `authorityRefs`.
Every authority reference is `{path: "repo/relative/file", sha256: "..."}`.
Paths cannot escape, traverse symlinks or refer back to this ledger's directory.

Accept a version with `{id, evidence: [{criterionId, authorityRef}]}` covering
every criterion exactly once. Refer to actual owning test/review evidence; this
association command does not adjudicate arbitrary prose or replace a quality
gate. Accepted declarations cannot be edited or replanned. Plan a successor
version for scope changes; retain the original history.

A link declares `id`, `kind`, `trainId`, `versionIds`, and `authorityRef`.
Build/candidate/release links also declare buildNumber and marketingVersion;
candidate/release links declare candidateId. Requirement links include
requirementId. Multiple internal versions may map to one build and each version
may map to multiple builds. Trace works from a build, requirement, version,
candidate or train in either direction. Duplicate build numbers across trains
are returned together, not silently resolved to one.

Candidate links read the real TestFlight state and run its current candidate
audit including QA, exact build evidence, materials and selection approval.
Release links read a real App Store launch plan and run the existing full `live`
audit including provider readback. A `live` input label or a merged PR cannot
satisfy it. `train candidate|release` takes `{id, linkId}` and rechecks current
references before advancing. Release must use the selected exact candidate and
build. Non-Apple release adapters are unavailable, not inferred from generic
JSON labels. This layer never invokes a provider or performs a release action.

Hotfix trains require a previously verified live release link and an incident
link. Review-fix trains may use an exact currently verified candidate link as
their baseline, including before the first public release. Closing a fix train requires a correction link to a different
mergeBackTrainId with hash-bound evidence. A correction includes relatedLinkId
and a note. Optional replacementLinkId explicitly supersedes an old link with a
new link of the same kind, train and versions; the original event stays intact.
A changed candidate still requires explicit reselection. Review fixes before
first live publication currently use a regular train; that narrower modeling
boundary is visible, not an invented live baseline.

## Authority and recovery

The sole association authority is `docs/product-versions/events.ndjson`: bounded
hash-chained events with sequence, actor, current timestamp, reason, correlation,
previous hash and event hash. The chain detects edits, not an attacker able to
rewrite the whole Git history. Git review/history is the durable trust boundary.
Mutation holds a directory lock, rechecks the expected head and current external
references, then atomically writes the exact prior byte prefix plus one event.
A stale head, invalid transition or failed authority audit leaves history intact.
Foreign processes changing external authorities concurrently cannot be locked by
this owner: always revalidate at the actual release owner before release.

`generated/view.json` is a deterministic disposable projection. Rebuild never
rewrites the event authority. Context computes current reference freshness and
candidate readiness each time; it does not trust cached views. Git context
excludes the association directory so its own generated changes cannot create
a perpetual freshness loop. Historical unknowns remain unknown. A stale reference
must be refreshed at its owner and explicitly associated again; never change a
stored hash to manufacture freshness. Context includes objective, scope,
criteria, source range, links, limits and next action without copying source
transcripts, QA state, credentials or approval bodies.

Validation: `node scripts/product-version-control-selftest.mjs` exercises actual
CLI boundaries, dry-run absence, many-to-many lineage, immutable declarations,
concurrency fences, existing TestFlight candidate audit, forged live denial,
stale evidence, deterministic views and path/secret rejection. A production
storefront pilot is separate existing-owner evidence, never implied by fixtures.

## Read-only build evidence

`context`, `trace` and `impact` resolve each effective link against the current
hash-bound owning file and its existing candidate/live audit. They expose only
bounded build identifiers, artifact digests, QA/distribution states and candidate
fingerprints. These facts are not written into version events. A changed owner
returns `unavailable-or-stale`, omits the old facts and blocks the trace command;
append a reviewed correction link after refreshing the owning evidence.
