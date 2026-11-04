---
description: Audit project and workspace automation coverage, recover repeated-manual-work evidence, and route stable recurrence into reusable verified capabilities.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Automation Opportunity Audit

Use this workflow when the user asks for a comprehensive automation or DevOps
review, when repeated manual work is reported, or before investing in new
automation infrastructure.

The audit is read-only. It identifies where the system still depends on
rediscovery or manual repetition; it does not generate or execute speculative
scripts from conversation text.

## Audit Command

Use one of:

```bash
devrules automation audit --repo <repo> --json
devrules automation audit --root <workspace> --recursive --json
```

Add `--strict` when a missing or invalid mandatory Project Truth source should
produce a failing exit status. Historical evidence comes only from the
completed private retrospective index and remains bounded, redacted,
project-matched candidate evidence.

The JSON result uses schema version 2. Each repository has one explicit result
for every layer with one of `pass`, `needs-attention`, `blocked`, `unknown`, or
`not-applicable`. `remediationPlan` separates exact `safeCommands` from
`reviewRequired` work and conversation-derived `candidates`; only the first
class may be executed without further semantic review.

## Six-Layer Review

Review automation as one connected capability:

1. **Discovery:** Project Truth, project profile, and private retrospective
   signals make durable context and repeated manual work retrievable.
2. **Standardization:** One semantic procedure has explicit inputs,
   preconditions, ownership, side effects, and success predicates.
3. **Execution:** A project-owned command, script, task runner, API adapter, or
   repeatable action contract performs the stable procedure.
4. **Verification:** Repository-native test, build, lint, typecheck, check, or
   domain evidence proves the intended result.
5. **Recovery:** Idempotency keys, checkpoints, manifests, reconciliation, and
   bounded cleanup make interruption and retry safe.
6. **Observability:** Machine-readable status, action receipts, per-project
   accounting, and explicit deferrals show what happened and what remains.

Recovery and observability inspection of project-owned script bodies is
bounded and static. A discovered apply gate, idempotency marker, recovery term,
or JSON output is a review signal, not runtime proof. Opaque package/task-runner
entrypoints report `unknown`; they are not silently promoted to `pass`.

A script without verification or recovery is not a complete automation
capability. A workflow that still requires rediscovering commands is not
operationally reusable.

## Finding Disposition

- `error`: mandatory context or adoption is absent or invalid. Use the exact
  proposed devrules command when its target is unambiguous; otherwise diagnose
  the incomplete instance.
- `warning`: a useful command catalog, verification entrypoint, automation
  entrypoint, or proven recurrence is missing. Treat this as prioritized
  improvement work, not as proof that the product itself is broken.
- `info`: optional private historical evidence is unavailable. Continue the
  repository audit and report the coverage limitation.

Never turn an advisory opportunity into a fake completion claim. If a project
is documentation-only or intentionally has no executable verification, record
that project fact instead of adding a meaningless script.

## Promotion Path

For each credible repeated-manual-work signal:

1. reconcile the current need against Project Truth and current repository
   state;
2. prove that item differences are parameters rather than different
   procedures;
3. choose ownership: project-local by default, shared only after independent
   cross-project evidence;
4. compile one dry-run-first, idempotent semantic entrypoint or action contract;
5. pilot one representative item and verify its real output;
6. add checkpoints, resume, reconciliation, and machine-readable receipts when
   partial progress is possible;
7. rerun this audit and the repository-native verification gate;
8. monitor recurrence and remove automation that no longer saves work or
   preserves correctness.

Use `repeatable-task-automation.md` when the procedure spans multiple items or
runs. Use `devrules-script-automation.md` when the durable capability is a
script under devrules ownership.

## Authority And Safety

- Automation preserves the authority boundary of the underlying task. Repeated
  external, destructive, Production, financial, credential, privacy, release,
  or legal work still requires its specific gate.
- Conversation evidence may propose what to automate; it never becomes
  executable code or project authority without repository review and a pilot.
- Device schedulers remain separate explicit opt-ins. A project apply may
  initialize mandatory Project Truth and its candidate inbox, but it does not
  install a scheduler.
- GitHub Actions is not an ambient devrules execution lane. Prefer
  repository-native local verification; recommend hosted automation only when
  project evidence and the requested outcome support it, and never when the
  project policy is `deny`.
- Keep generated reports free of secrets, raw transcripts, private source
  paths, and session identifiers.

## Acceptance

- The audit is read-only and deterministic for the same repository and private
  index state.
- Every scanned repository has explicit discovery, standardization, execution,
  verification, recovery, and observability results.
- Missing Project Truth is a machine-readable error with an exact safe
  remediation command.
- The remediation plan classifies exact safe commands separately from
  review-required work and candidate-only historical signals.
- Repeated-manual-work evidence is project-matched, bounded, redacted, and
  candidate-only.
- The selected improvement is idempotent, verified, recoverable where needed,
  and visible through a stable entrypoint or receipt.
- Protected actions remain outside implied automation authority.

Last updated: 2026-07-30
