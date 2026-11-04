---
description: Migration guide for existing Apple Launch candidates and full-audit consumers.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: local
---

# App Review Risk Gate Migration

Existing Apple Launch candidates remain usable at `preparation`, `intake`, and
`materials`. The `candidate`, `submission`, and `live` transitions now require
a verified review-risk receipt.

For an existing candidate:

1. Run `devrules apple review-risk init --repo <repo> --candidate <id> --apply`.
2. Reconcile `release.sourceCommit` with the same frozen source used by the
   launch plan.
3. Run `scan` and inspect the inferred facts.
4. Record applicable manual, runtime, provider, legal, metadata, and business
   decisions with evidence.
5. Run `render --stage candidate --apply`, commit the plan/evidence/generated
   package, and rerun the candidate audit.
6. Before submission, refresh official policy/readbacks and render a
   `submission` receipt.
7. Re-render Apple Launch artifacts because their provenance fingerprint now
   includes the review-risk receipt.

For a project that already has a full audit, add the object from
`full-audit-consumer.template.json` to its local external-gate registry. The
full audit consumes the receipt; it does not copy the 98 controls or call this
gate's internals.

If no Apple Launch plan exists, the review-risk gate remains fully standalone.
