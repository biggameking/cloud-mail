---
description: Run a bounded isolated discussion against an immutable main-conversation snapshot, then transfer only explicitly selected context without treating it as work, proof, or authority.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: none
---

# Isolated Side Inquiry Workflow

Use this workflow when a user wants a second line of reasoning, clarification,
or critique without adding its question and response to the main transcript.
This is a conversation-isolation capability, not a background worker, review
approval, Goal proof source, or mutation lane.

## Capability preflight

Resolve the three-part contract for the active host:

```bash
devrules capability resolve --host <host> --capability conversation.snapshot@1 --capability conversation.isolated-thread@1 --capability conversation.selective-transfer@1 --minimum-evidence-level E2 --json
```

- `native` or `devrules-adapter` may proceed only at its declared evidence
  level and limitations.
- `degraded` must name the exact missing guarantee. A read-only subagent may
  simulate the side thread only when it can preserve the same immutable
  snapshot, lineage, no-mutation, and explicit-transfer contract.
- `unavailable` must not claim isolation. Offer either cancellation or an
  explicit main-thread question that will pollute the main transcript.

Native host threads remain adapters to this contract; they do not replace it.

## Required state

Every side inquiry owns exactly one:

- opaque `threadId`;
- immutable, redacted `contextSnapshotRef` and digest bound to session, branch,
  leaf, and byte-stable main transcript digest;
- explicit model/effort request and resolution receipt; an unavailable request
  cancels unless the user chose a named fallback;
- ordered `question | follow-up | steering` queue;
- tool policy with no mutating tools and no claim that the main task changed;
- `ephemeral-session` retention policy by default;
- single-use transfer preview and commit receipt.

Session, branch, leaf, or transcript replacement makes the inquiry stale. It
cannot be rebased silently. Reload, switch, fork, tree navigation, compaction,
and shutdown clear ephemeral state.

## Pi adapter

Pi exposes the devrules-owned command only; the legacy `/btw` alias remains
disabled until explicit migration/cutover:

```text
/devrules-side ask [--model provider/id] [--effort level] [--fallback cancel|current] <question>
/devrules-side follow <text>
/devrules-side steer <text>
/devrules-side show
/devrules-side transfer latest [append|replace]
/devrules-side transfer suffix <count> [append|replace]
/devrules-side transfer line-range <start> <end> [append|replace]
/devrules-side transfer text-range <start> <end> [append|replace]
/devrules-side transfer entire [append|replace]
/devrules-side abort [reason]
/devrules-side clear
```

The Pi adapter runs a separate `SessionManager.inMemory()` session with an
empty extension/resource set and zero active tools. `show` opens a scrollable
read-only transcript copy. Transfer first previews exact selected content,
source label, character/byte estimate, and operation; it then requires user
confirmation and rechecks editor and main-lineage digests before setting editor
text. Replacing non-empty editor text requires confirmation. No command calls
`sendMessage`, appends a main session entry, writes settings, or persists a
thread.

## Transfer law

Selection is deterministic:

- `latest`: latest assistant answer;
- `suffix N`: last N assistant answers;
- `line-range A B`: inclusive 1-based lines of the latest answer;
- `text-range A B`: inclusive 1-based Unicode code points of the latest answer;
- `entire`: all assistant answers in order.

Only that selection may enter the editor. Every payload begins with
`discussion context, not completed work` and identifies its thread and snapshot.
Transferred text is never automatically Goal evidence, a code change, a review
decision, user approval, or execution authority. A concurrent editor change,
stale preview, altered digest, aborted thread, or second transfer fails closed;
the user must create a new preview or inquiry.

## Privacy and acceptance

- Redact common credentials, bearer tokens, private keys, embedded URL
  credentials, and secret query/assignment values before snapshot, prompt,
  transcript, preview, notification, or error storage.
- Never persist raw prompt/output or a side thread under project memory.
- Before transfer, prove the main transcript exactly equals its creation
  baseline. After transfer, prove only editor text changed and only the selected
  labelled payload was added or replaced.
- Run `side-inquiry-kernel-selftest.mjs`,
  `pi-side-inquiry-extension-selftest.mjs`, and the isolated real-Pi
  `pi-side-inquiry-runtime-smoke.mjs` for an E3 Pi claim.

Last updated: 2026-08-20
