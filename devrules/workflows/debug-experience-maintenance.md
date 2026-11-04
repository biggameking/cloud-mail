---
description: Maintain searchable project Debug cases, distill higher-level engineering signals, and prepare privacy-safe cross-project learning.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
maturity: experimental
---

# Debug Experience Maintenance Workflow

Use this workflow when a project needs to create, search, audit, repair, distill, or migrate its Debug experience library, or when several cases should inform architecture, tests, observability, automation, or shared devrules evolution. `debug-root-cause.md` owns the live investigation; this workflow owns the durable case lifecycle and knowledge maintenance.

## Operating Contract

Canonical cases live under `devrules/debug/cases/`; `index.json` is derived. Search current-project evidence before workspace evidence. A prior remedy is evidence, not authority: compare platform, stack, versions, environment tags, applicability, counterexamples, and verification before reusing it.

Use the CLI:

```text
devrules debug init --repo <repo> --apply
devrules debug capture --repo <repo> --input <json> --apply
devrules debug search --repo <repo> --text <symptom> --platform <platform> --stack <stack> --json
devrules debug workspace-search --root <workspace> --text <symptom> --json
devrules debug update --repo <repo> --case <id> --input <json> --apply
devrules debug resolve --repo <repo> --case <id> --input <json> --apply
devrules debug audit --repo <repo> --json
devrules debug reindex --repo <repo> --apply
devrules debug distill --repo <repo> --json
devrules debug propose-evolution --repo <repo> --apply
devrules debug migrate-lessons --repo <repo> --apply
```

Every mutation defaults to dry-run. Inputs use JSON files so secret material is not placed in shell history. Store bounded observations and repository-relative evidence references, never raw logs, credentials, private absolute paths, or customer data.

## Case Lifecycle

1. Search by exact problem fingerprint when known; otherwise use symptom, platform, stack, and environment tags.
2. Reuse an existing open case for the same episode. Create a new case for an independently observed recurrence and link `recurrenceOf`; do not overwrite the earlier success.
3. New cases use schema version 2. Bind a stable problem oracle to the exact
   procedure, failure/pass signals, and material environment assumptions;
   record its pre-change result as `reproduced`, `not-reproduced`, `blocked`, or
   `inconclusive`. Version 1 cases remain readable for compatibility and are
   never silently upgraded or given invented evidence.
4. Classify scope as `local`, `structural`, or `undetermined` from the observed
   owner, callers, state, side effects, recurrence, and experiment evidence.
   Append hypotheses, predictions, controlled variables, attempts,
   observations, counterexamples, and evidence. Never repeat an unchanged
   failed attempt merely because it appears in history.
5. Record command execution outcome separately from causal disposition:
   `supports`, `refutes`, or `inconclusive`. Use `unresolved`, `probable`,
   `confirmed`, or `refuted` causal status. A root cause is valid only for
   `confirmed` evidence with at least one supporting attempt; a successful
   command or workaround alone does not confirm it.
6. Resolve with `fixed`, `contained`, or `workaround`, plus a bounded summary,
   timestamp, repeatable verification, limitations, and applicability.
   `fixed` requires a reproduced baseline, confirmed root cause, same-oracle
   post-change pass, and affected regression or boundary verification.
   Containment and workarounds must retain their limitations and must not be
   presented as causal fixes.
7. When a former remedy fails, retain its earlier verification, attach the new counterexample and environment difference, narrow its applicability, then relate or supersede it only when evidence justifies that conclusion.
8. Run `audit` after case mutation. Rebuild a stale derived index with `reindex`; never edit case truth merely to make the index pass.

## Clean-Room Diagnostic Records

When `debug-root-cause.md` admits a clean-room escalation, schema-version 2
cases may append `diagnosticRuns`. The existing `debug update` input carries the
record under `append.diagnosticRuns`; no parallel Debug command or case owner is
created.

Each run binds `D1` or terminal `D2` to the immutable problem-oracle ID and one
frozen baseline digest. It records a semantic role rather than a provider model
ID, explicit `contextPolicy: clean-room`, `freshContext: true`, `readOnly: true`,
`acceptanceOwner: primary-agent`, packet/output digests, the required
excluded-context set, evidence deltas, hypothesis references, the selected
experiment, and the primary Agent's `supported`, `refuted`, or `inconclusive`
disposition.

The record is append-only. Up to three D1 scouts may precede one D2
adjudicator; no consultation may be appended after D2. D2 requires an earlier
D1 and must exclude `prior-stage-conclusions`. The baseline digest and oracle ID
must remain identical across all runs. These structural checks prove isolation
claims that can be represented in data; they do not prove that a provider
actually forgot hidden context, so the primary Agent still inspects host
receipts and owns acceptance.

Freeze each clean-room output before searching or comparing prior Debug cases.
Only raw evidence newly observed after D1 may enter the D2 packet. Store report
and packet digests plus repository-relative evidence references, never the
parent transcript, raw logs, credentials, private absolute worktree paths, or
provider-private reasoning.

## Higher-Level Distillation

Run `distill` after a material resolution, recurrence, or periodic maintenance. For every fingerprint group, evaluate:

- a concise project lesson and better first check;
- an architecture ownership, coupling, state, dependency, or recovery signal;
- a missing regression or boundary test;
- a logging, tracing, diagnostic-command, or observability gap;
- a repeated safe semantic action worth automating; and
- a stack-neutral evolution suggestion for shared devrules.

Distillation proposes evidence-linked candidates. It does not silently change architecture, tests, rules, or shared templates. Durable project decisions go to `memory/decisions.md`; concise reusable lessons go to `memory/lessons.md` with case IDs; cross-project candidates go through `memory/evolution-suggestions.md` and `devrules-evolution-review.md`.

Workspace search returns opaque project identities and redacted summaries only. Cross-project counts and recurrence are review signals, not automatic promotion or a hard threshold.

## Migration And Verification

`migrate-lessons` preserves `memory/lessons.md` and emits review-only candidates. An Agent reconstructs a full case only when real evidence exists; migration must never invent reproduction, causal confirmation, versions, or verification.

Done means the library audit passes, derived indexes match canonical cases,
every version 2 `fixed` case has a reproduced baseline and same-oracle
post-change pass plus affected regression evidence, every non-fix disposition
retains its limitations, relations resolve, privacy checks pass, and any
higher-level change remains traceable to case IDs and its own owner-specific
proof.

Last updated: 2026-08-26
