---
description: Release-scoped App Store review-risk gate templates and receipt contract.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: user
side_effects: local
---

# Apple App Review Risk Gate Kit

This kit is the leaf gate for App Store review-rejection risk. It is runnable
on its own, consumed by Apple Launch Kit at candidate and submission stages,
and consumable by any project full-audit workflow through its narrow receipt.
It does not replace product, security, privacy, release, or runtime audits.

The catalog contains 98 unique controls. The source research report says 56,
but its tables contain 87 distinct IDs. B09/B10/B11/B12/C14/C15/C16/M11/P19 add
subsequently verified Apple-service monetization, subscription-level,
production StoreKit-test-artifact, production filesystem-metadata,
universal-device, Files/iCloud-document, implicit Mac/Apple Vision Pro
compatibility, localized-creative, and public-legal-truth risks.
Community incidents inform priority only. Current official Apple policy and
project evidence decide whether a control blocks.

M09 is freshness-sensitive. A previous age label is not reusable after Apple
adds capability questions or changes OS/region rating outputs. Audit the exact
candidate against the current UGC/social-media/under-13/chat/advertising
questions, then bind provider readback of the saved answers and every relevant
derived rating. Source inspection alone cannot close this provider control.

Copy `review-risk-plan.template.json` to:

```text
docs/app-store/releases/<candidate-id>/review-risk-plan.json
```

Then run:

```bash
devrules apple review-risk init --repo <repo> --candidate <candidate-id> --apply
devrules apple review-risk scan --repo <repo> --candidate <candidate-id> --apply
devrules apple review-risk render --repo <repo> --candidate <candidate-id> --stage baseline --apply
devrules apple review-risk audit --repo <repo> --candidate <candidate-id> --stage baseline
devrules apple review-risk audit --repo <repo> --candidate <candidate-id> --stage candidate
devrules apple review-risk audit --repo <repo> --candidate <candidate-id> --stage submission
```

`init` deliberately leaves the policy snapshot blank. Read the current official
Apple sources listed by the catalog, then record the actual check date and
freshness window; the tool never claims that a policy review happened merely
because a plan was created.

Generated artifacts live under:

```text
docs/app-store/releases/<candidate-id>/review-risk/generated/
```

The stable integration artifact is
`review-risk/generated/review-risk-receipt.json`. Consumers must validate:

- record type and schema version;
- candidate ID and source commit binding;
- required stage, freshness, and fingerprint;
- `status: passed`;
- every `not_applicable` result has rationale and evidence.

Use `full-audit-consumer.template.json` as the narrow adapter for an existing
project full audit. See `MIGRATION.md` for existing Apple Launch candidates.

`scan` is conservative. It detects repository facts and bounded heuristics; it
does not turn an absence of text into proof. Runtime, provider, legal,
business-model, metadata, and human product decisions remain explicit plan
items. Unknown state blocks only the stage where the catalog requires it.
Generated `.app`/`.dSYM`/`.xcarchive`/`.xcresult` bundles do not consume the
source-scan budget. macOS `.DS_Store` and AppleDouble `._*` sidecars are also
ignored because they are metadata/duplicate forks rather than shipping source.
That source-scan exclusion is not permission to ship them: B12 separately
requires an exact candidate-bundle inventory that rejects those artifacts.
Heuristics default to shipping source rather than docs,
tests, examples or fixtures; rules that own Apple-facing metadata opt into
those evidence paths explicitly and still exclude dependency manifests.

Every `not_applicable` conclusion is a positive claim that the trigger is
absent. Before recording it, search shipping source, entitlements, Info.plist,
registered document types, dependencies, and provider metadata for the clause's
feature trigger. A declared capability such as a Files document type, iCloud
container, background task, account flow, or purchase path cannot remain N/A;
route it to source, binary, runtime, or provider evidence instead.
When the bounded source scan finds such a trigger, the audit rejects a
contradictory N/A even if the plan attached an evidence file; the trigger must
first be resolved or the control must carry the appropriate non-N/A decision.

Project-specific thresholds stay project-local. For example, a product may
require a longer purpose string or narrower HealthKit data scope, but those
thresholds must not be promoted into this shared catalog without evidence that
they are general Apple requirements.

The commands are local-only. They do not call Apple APIs, open a browser,
modify App Store Connect, sign, upload, submit, or release anything.
