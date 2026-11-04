---
description: Run an evidence-backed review of a bounded code change while adapting attention to project facts, tool coverage, and consequence.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Adaptive Code Review

Use this workflow when the user asks to review a local diff, staged or
unstaged changes, a commit range, pull request, named files, or a coherent
implementation checkpoint. It is the shared owner for ordinary bounded code
review. A host Skill, reviewer Agent, IDE feature, or external tool may execute
one review pass, but it does not replace this scope and evidence contract.

Do not use this workflow for an explicitly full or repository-wide audit, a
focused security/privacy audit, App Store review risk, product acceptance, or
an editorial/design review. Those owners remain separate. Review-only work
does not authorize edits, remote comments, checkout, pushes, or branch changes.
When fixes are authorized, verify a finding here before handing its root-cause
repair to `code-change.md` and returning for focused re-review.

## Goal

Reduce model-assisted review omissions without imposing one tool, checklist,
file order, or depth on every project. Review depth follows the changed
contract, consequence, uncertainty, repository guidance, and current evidence;
it never follows a fixed file count or model identity.

## Review Integrity

Every review preserves four invariants:

1. Name the exact target and intended outcome. For local work, distinguish
   staged, unstaged, and untracked state; for a range or pull request, resolve
   exact endpoints without requiring a checkout.
2. Inspect enough surrounding code to support non-local claims. Do not infer
   concurrency, attacker control, ownership, lifecycle, compatibility, or an
   error contract from a path, symbol name, or import alone.
3. Report only evidence-backed findings at the changed boundary. Treat style
   preferences and tool-owned diagnostics as non-blocking or omit them.
4. State material coverage limits. Zero confirmed findings in a limited review
   is not evidence that every affected boundary is safe.

These are integrity obligations, not a mandatory execution sequence.

## Structured asynchronous review boundary

This ordinary bounded code-review workflow does not create a durable planning
phase or require user approval. When the requested review must support stable
IDs, inline annotations across revision, reload recovery, or a digest-bound
execution handoff, compose `structured-review-exchange.md`. That protocol may
carry this workflow's findings, but it does not change finding standards or
turn `no-confirmed-findings` into approval. Its default authority remains
Agent review unless a protected decision class or explicit user-owned gate is
actually present.

## Compile The Smallest Attention Map

Derive attention from requirements, the diff and deletions, affected callers
and data, project instructions, prior verified incidents, available native
checks, and new facts discovered during inspection. Select only applicable
attention lenses; do not render the unused lenses as a checklist or N/A table.

| Attention lens | Evidence that activates it | Questions worth model attention |
| --- | --- | --- |
| `behavior-contract` | Logic, conditions, errors, or observable behavior changed | Can a reachable branch return the wrong result, hide failure, or violate the stated behavior? |
| `integration-compatibility` | Callers, interfaces, schemas, protocols, or public contracts may change | Do current callers, consumers, versions, and removal effects still agree with the changed contract? |
| `state-concurrency-lifecycle` | Mutable state, asynchronous work, cancellation, locks, timers, or owned resources changed | Is ownership explicit; can work outlive its owner, race, block, leak, or lose the primary error? |
| `data-migration-recovery` | Persistence, identity, schema, migration, deletion, import/export, or recovery changed | Are existing data, rollback, partial failure, and compatibility protected? |
| `security-trust-boundary` | Untrusted input, permissions, secrets, sensitive data, privileged effects, or trust boundaries changed | Is enforcement at the authoritative boundary, with safe validation, redaction, and least privilege? |
| `external-effects-reliability` | Network, provider, queue, webhook, payment, filesystem, or other external effects changed | Are timeout, cancellation, retry, idempotency, ordering, and partial success semantics correct? |
| `configuration-dependency-release` | Build logic, manifests, dependencies, generated contracts, packaging, or environment behavior changed | Does the change preserve reproducibility, supported versions, target environments, and release identity? |
| `complexity-containment` | The change adds or removes an abstraction, dependency, configuration surface, wrapper, helper, shared type, custom protocol, or meaningful indirection | Could an existing repository owner, standard-library/native capability, or installed dependency satisfy the contract? Does the change reduce total concepts and inspection locations, or move policy and side effects into callers? |
| `ui-interaction-accessibility` | User-visible state, navigation, interaction, layout, or accessibility changed | Are loading, empty, error, interruption, input, focus, and platform interaction states coherent? |
| `spec-fidelity` | The target has explicit requirements, acceptance claims, non-goals, user-visible promises, or another exact product contract | Does the implementation satisfy every applicable claim without omission, unauthorized expansion, or substitution with an easier technical interpretation? |
| `test-evidence` | Critical behavior changed or current checks claim coverage | Do tests exercise the consequential success and failure boundaries rather than merely execute code? |
| `other-project-specific` | A repository-owned rule or verified project incident establishes another concern | Apply that narrow owner without promoting it into a global checklist. |

Language and file-type guidance may refine a selected lens when repository
evidence warrants it. It must not turn a project preference into a universal
finding or duplicate formatting, compilation, lint, type, or static-analysis
diagnostics that a current native tool determines more reliably.

For a `complexity-containment` finding that proposes deletion, inlining, or
replacement, bind the claim to the exact reviewed revision and search the
complete relevant tree, including tests, fixtures, configuration, generated
registries, and plausible dynamic or string references. A symbol used only by
tests is still used. Inspect affected callers and re-verify the claim against
current HEAD before applying a repair; a previously correct deletion finding
can become stale as callers appear. Estimated line reduction may support the
explanation but is never the verdict. Do not classify required validation,
authorization, data-integrity handling, accessibility, or risk-proportionate
tests as bloat.

## Separate Engineering Integrity From Specification Fidelity

When `spec-fidelity` is active, compile the smallest applicable claim set from
the current request and project truth. Assess engineering integrity and
specification fidelity independently: a safe implementation can still omit a
required scenario, while a conforming implementation can still be unsafe.
Sufficient specification coverage means every declared claim was assessed.
If the authoritative contract cannot be recovered, report limited coverage or
not-applicable with the missing owner; do not invent a replacement contract.

## Work With Existing Tools

Use the repository's existing compiler, formatter, linter, type checker,
tests, static analyzers, dependency scanners, and platform checks as distinct
evidence classes. Read fresh results when they materially answer the review;
do not install or run a second framework merely because this workflow exists.

Let deterministic tools own rules they can prove reliably. Use model review
for intent mismatch, reachable semantic defects, deletion effects, cross-file
contracts, failure and recovery paths, unsafe assumptions, and gaps between
tool output and product behavior. A passing tool is not proof of an unmodeled
semantic boundary, while an unrun tool must be reported as unverified rather
than silently assumed to pass.

## Inspect, Challenge, And Close

The Agent may combine or reorder these activities as the target warrants:

- inspect the diff, requirements, relevant surrounding code, callers, tests,
  and project-native evidence;
- follow each activated lens only far enough to confirm or reject a concrete
  risk;
- perform one omission counter-pass over removed behavior, affected consumers,
  failure/interruption/retry/recovery paths, and boundaries not covered by
  existing tools;
- try to falsify every proposed finding against the diff and necessary
  context; reject unsupported claims instead of lowering their severity; and
- stop when the selected evidence budget is satisfied and no new fact exposes
  another affected boundary.

For a small target, name exact files when useful. For a wider bounded target,
group coverage by contract or subsystem. Ordinary review does not require a
per-file state machine or numeric coverage rate. An explicit full audit keeps
the deterministic 100% inventory contract in `full-repository-audit.md`.

## Findings And Result

Each finding names severity, changed location, evidence, consequence, and the
condition or check that proves closure. Verify feedback as a technical claim
and classify it as blocking, improvement, preference, unsupported, or needing
named context. Do not invent a finding to demonstrate that a lens was used.

Report these dimensions separately:

- **Engineering integrity:** `no-confirmed-findings`, `changes-requested`, or `blocked`.
- **Specification fidelity:** the same result set, or `not-applicable` when no exact contract exists.
- **Coverage:** `sufficient` for the requested bounded claim, or `limited` with
  the missing evidence and consequence.

Only translate both dimensions being clear with sufficient coverage into an approval when the
user actually requested an approval checkpoint and applicable repository-owned
checks also pass. A limited review remains limited even when it found nothing.

## Private Feedback

For a non-trivial completed review, record one optional private work receipt
when a fresh inspection or verification result exists. Use the bounded
`review` object supported by `work-receipt.mjs`:

- target kind;
- activated attention lens IDs;
- counts of verified, preference, unsupported, and needs-context findings; and
- `sufficient` or `limited` coverage.

When `spec-fidelity` is active, also record bounded `dimensions` and numerical
`specClaims` (`declared`, `assessed`, `driftFindings`). Consequential changes
may record a `changeProof` that classifies the pre-change witness and the tested
entry, authorization, state, persistence, external-effect, caller-result,
observability, and recovery boundaries. These fields hold counts and status
only; requirement text and source excerpts remain excluded.

```json
{
  "review": {
    "targetKind": "local-changes",
    "attention": ["behavior-contract", "test-evidence"],
    "findings": {
      "verifiedBlocking": 0,
      "verifiedImprovement": 0,
      "preference": 0,
      "unsupported": 0,
      "needsContext": 0
    },
    "coverage": "sufficient"
  }
}
```

Keep deterministic commands in the existing verification list and material
unknowns in limitations. Never store source excerpts, prompts, review comments,
private absolute paths, secrets, or user content. These observations support
later aggregate P2/P3 analysis; they do not automatically promote a reminder
into a rule or hard gate.

## Verification

A completed review identifies the exact target, activated attention, evidence
actually inspected, confirmed findings and rejected claims, checks actually
run, material coverage limits, and the two-dimensional result. If remediation
changed code, rerun the closest affected check and perform a focused re-review
of the original finding plus the repair diff.
