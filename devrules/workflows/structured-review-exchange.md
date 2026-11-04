---
description: Exchange a durable plan or review artifact through digest-bound annotations, revision, acceptance, recovery, and execution handoff while mechanically gating planning effects.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Structured Review Exchange

Use this workflow when a plan or review must survive an asynchronous reviewer,
host reload, revision cycle, or execution-owner handoff. It is not required for
ordinary planning discussion, an ordinary bounded code review, or a host-native
plan mode that already proves the same portable contract.

## Capability preflight

Resolve only the five review capabilities:

```bash
devrules capability resolve --host <host> --capability review.plan-mode@1 --capability review.action-gate@1 --capability review.annotations@1 --capability review.async-recovery@1 --capability review.handoff@1 --minimum-evidence-level E2 --json
```

A `degraded` or `unavailable` host may use the Agent-neutral CLI adapter. It
must not claim mechanical planning safety if it cannot intercept every tool
call before effect. A native host mode remains an adapter to this contract; do
not add a duplicate runtime when native behavior already conforms.

## Review state and authority

Each exchange owns one stable `reviewId`, exact repository cwd/identity,
artifact ref/content digest/revision, status, actor authority, timestamps,
history, annotations, diffs, and recovery receipt. The legal state flow is:

```text
idle -> drafting -> review_requested
review_requested -> accepted | revision_requested | cancelled
revision_requested -> drafting | cancelled
accepted -> handed_off | executing | closed
handed_off -> executing | closed
executing -> closed
```

Ordinary quality planning uses `agent-review`: the Agent may request, revise,
and accept it without asking the user to perform a ceremony. A `user-gate` is
created only by explicit per-plan approval or a product-direction,
material-user-outcome, irreversible, Production, credential, financial, or
workflow-user-owned decision. An Agent actor cannot satisfy that gate.

## Annotation, revision, and handoff law

- An annotation binds an artifact/file/message reference, line or Unicode text
  anchor, selected-text hash, comment, severity, author, creation time,
  disposition, and stale-anchor state.
- Revision creates a before/after digest-bound diff. Every existing anchor is
  rechecked; a moved or changed selection becomes stale rather than silently
  attaching to new text.
- Acceptance rejects unresolved `error`, `blocker`, or stale open annotations.
- Handoff embeds the complete artifact, exact cwd and repository identity,
  artifact digest, accepted-review receipt digest, declared execution owner,
  and handoff digest. A recipient must present the exact handoff digest and
  owner identity; a path or review ID alone is insufficient.
- Recovery by ID reports exactly `pending`, `completed`, `missing`, or `stale`.
  A file-backed artifact whose bytes changed or disappeared is stale.

## Mechanical planning gate

While `drafting`, `review_requested`, `revision_requested`, or `accepted`, every
host tool call is normalized through `hooks/action-envelope.mjs` and checked
before execution. The initial policy permits proven repository reads only.
Filesystem writes, command writes, cwd/path escape, credentials, external
effects, destructive/irreversible effects, shell control/redirection, and any
command that is not proven read-only are blocked. Unknown actions default to
block. Plan revision occurs through the review surface, so no general Bash or
filesystem write exception is needed.

When the phase exits, an adapter restores only tool/profile state recorded in
its own `hiddenToolsOwned` set. The current Pi adapter changes no tool profile,
so there is nothing ambient to restore.

## Portable CLI and Pi adapter

The CLI is dry-run by default for state changes:

```text
devrules review create --repo <repo> --input <plan> [--decision-class <class>] [--apply] [--json]
devrules review list|get|recover --repo <repo> [--review <id>] [--json]
devrules review request|annotate|request-revision|revise|resolve|accept --repo <repo> --review <id> ... [--apply] [--json]
devrules review handoff|claim|execute|close|cancel --repo <repo> --review <id> ... [--apply] [--json]
```

Pi exposes `/devrules-review` with the same vocabulary. `create` and `revise`
use the TUI editor; `show` is a read-only copy; protected acceptance requires
an interactive confirmation; `handoff` displays the full payload; `claim`
requires review ID, handoff digest, owner kind, and owner ID. Session start and
tree navigation recover durable state. The browser annotation UI is not part
of this workflow's E3 surface.

## Storage, privacy, and verification

Review state is owner-private device-local data, not project truth or Git
content. Directories use mode `0700`, records `0600`, writes are atomic and
locked, symlinks fail closed, and updates compare record/artifact digests.
Credential-like artifact or annotation content is rejected before persistence.

E3 verification requires:

```bash
node scripts/review-exchange-kernel-selftest.mjs
node scripts/review-exchange-cli-selftest.mjs
node scripts/pi-review-exchange-extension-selftest.mjs
node scripts/pi-review-exchange-runtime-smoke.mjs
node scripts/host-capability-contract-selftest.mjs
```

The real-Pi smoke must observe a provider-issued Bash write tool call, prove
the pre-tool hook returned an error, and prove the target file never existed.

Last updated: 2026-08-20
