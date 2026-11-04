---
description: Govern completion and acceptance claims so current product outcomes, not activity records or self-authored verdicts, determine whether work is done.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: none
---

# Outcome Evidence Governance

Use this rule when an Agent, workflow, audit, phase, candidate, or release is
about to claim that a product outcome is complete or accepted. Ordinary local
edits still use their closest truthful behavior check; they do not need an
acceptance ledger merely because this rule exists.

## Protected Claim

Completion means the declared outcome is currently true for the exact claimed
scope. It does not mean that the Agent followed a long process, populated an
evidence directory, passed a formatter, produced many files, ran many commands,
spent substantial time, or wrote an approval sentence.

Separate three deltas:

- **product or operator delta:** observable capability, behavior, quality, or
  external state changed;
- **source or durable-contract delta:** implementation, configuration, data,
  candidate identity, or a governed contract changed; and
- **evidence-only delta:** tests, screenshots, logs, audits, receipts, plans, or
  reports changed without changing the product.

An evidence-only delta can refresh confidence in an already-real outcome. It
cannot complete a phase whose declared outcome still requires a product or
durable-contract delta.

## Evidence Roles

Keep these roles logically separate even when one Agent performs them in
sequence:

1. the **producer** creates the runtime result, command output, readback, or raw
   artifact;
2. the **evaluator** maps that result to one falsifiable acceptance claim and
   records pass, fail, not observed, or justified not applicable; and
3. the **gate** recomputes identity and artifact bindings, checks coverage and
   modality, and rejects contradictions.

The producer's directory, report, score, or status word cannot authorize its
own acceptance. The evaluator cannot erase counterevidence. The gate does not
improve a result; it only determines what the current evidence can support.

## Net Outcome And Regression Counterevidence

Evaluate net outcome, not only closure of the issue that motivated the change.
A user-reported material regression, broken previously accepted journey,
unexplained product-surface delta, data loss, or runtime failure is blocking
counterevidence for the candidate that introduced it. Freeze broad mutation
and recover the affected baseline before resuming unrelated remediation.

A source-pattern assertion, formatter, code-health scan, unit test, build, or
generated checklist cannot disprove an observed interaction, performance,
navigation, persistence, visual, device, or provider failure that it cannot
reach. Passing a weaker oracle while the capable oracle fails is evidence of a
verification gap, not evidence that the product is healthy.

## Cross-Validation Minimum

For a multi-claim acceptance boundary, the gate must verify all of the
following before returning pass:

- **exact identity:** project, source revision, candidate/build, environment,
  and external state are bound wherever the claim depends on them;
- **exact claim:** every required acceptance ID has one final state and every
  evidence record declares which IDs it supports;
- **registry-exact identifiers:** every machine-readable test, requirement,
  acceptance, or claim ID in an evidence index must be copied from the owning
  project's current registry. Test-file names, suite/group labels, headings,
  and human shorthand are context only, not valid IDs. Run the owning project
  validator before committing the evidence record; an unknown ID is an
  evidence-contract failure to repair, not a reason to invent a new gate or
  defer the product task;
- **appropriate modality:** the method can observe the claim—a document cannot
  prove a runtime journey, a unit test cannot prove device behavior, and a
  screenshot cannot prove interaction, accessibility, migration, or recovery;
- **current bytes or readback:** repository-local evidence and raw artifacts
  have recomputed hashes; mutable external state has current provider or target
  readback rather than a hash of its URL string;
- **scope closure:** required states, journeys, platforms, locales, failure
  paths, and exclusions are either covered or explicitly left unproven;
- **counterevidence reconciliation:** failed, stale, not-observed, or conflicting
  evidence is blocking until the underlying result changes or an authorized,
  bounded exception names its consequence and review trigger; and
- **outcome readback:** the reported observed result describes what actually
  happened, not merely that a command exited or an artifact was created.

One raw artifact may legitimately support several claims only when it declares
that scope and its observation method can actually reach every claim. Copying
the same artifact into several evidence records under different labels is not
independent proof.

## Source identity is observed, not assumed

Current-source evidence must bind to the actual candidate source that produced
it. A publication base such as `origin/main` is a delivery/topology reference;
it is not a universal value for the candidate's branch or remote. Validators
may use an explicit expected branch/remote when a handoff contract supplies
one, and should read the current source identity when no expectation is
provided. They must not silently coerce a feature branch to `main`, accept a
missing identity, or treat a mismatched identity as a fresh observation.

This keeps the gate fail-closed without blocking normal task branches: a
matching, source-bound feature-branch receipt remains valid, while an
unavailable or conflicting identity is reported as `not observed`/`failed`
with the exact mismatch. Do not weaken artifact, provider, production, or
credential gates to make a branch pass.

## Evidence Directory Rule

An evidence directory is a candidate input store. Artifact count, file size,
report length, iteration count, commit count, test count, elapsed time, score,
and the strings `approved`, `verified`, or `passed` have no acceptance authority
by themselves.

Store one canonical current record for mutable control state and retain history
only when the underlying observation actually changes or policy requires an
append-only audit trail. A timestamp-only copy, identical provider poll,
rehashed unchanged input, or regenerated board is the same observation and may
not reset a progress budget, invalidate unrelated product proof, or count as a
new acceptance fact.

Do not assign a score unless the project owns a reproducible rubric with named
inputs and weights. Even then, the score is diagnostic display data; a failed
critical claim or unresolved contradiction remains blocking.

## Proportionality

- A clear local change may close with one direct behavior check and final diff
  review. Do not create ceremony to prove that ceremony was followed.
- A feature or module with several behaviors uses the smallest claim matrix
  needed to prevent missing scope.
- A phase, candidate, audit, or release uses structured, identity-bound evidence
  because an unsupported pass would affect downstream work.
- External or human-only observations remain `not_observed` until the owning
  evidence exists. The absence of a tool does not convert them to pass.

## Completion Gate

Return pass only when the exact required claim set is closed, current evidence
supports each claim through an appropriate method, raw identities still match,
and no unresolved counterevidence contradicts the verdict. Otherwise return
failed or not observed and name the unsupported claim. More process output is
never the repair for a product defect.
