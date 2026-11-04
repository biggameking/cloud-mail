---
description: Phase 4 workflow for evidence-bound critique, blind pairwise decision, cloud-development continuation, and deferred local acceptance.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Design Critique and Pairwise Decision Workflow

## Entry conditions

Enter only when all are true:

1. the task is open, high-impact or flagship design work;
2. Phase 3 produced an unselected `direction-candidate-set`;
3. all candidates share the same content/state/viewport/locale/appearance/behavior lock;
4. current runtime evidence can be captured or visual limitations are explicitly declared;
5. the project or user remains selection owner.

Do not enter for ordinary UI maintenance, exact reproduction, incomplete product truth, initial candidate generation, or a single candidate.

## 1. Prepare and verify evidence

Create `candidate-evidence-bundle` from real current captures and traces. Give every candidate identical state and viewport coverage. Store actual artifacts under:

```text
<device-private>/design-hub/evidence
```

Run:

```bash
devrules design-hub-review evidence verify \
  --evidence <evidence-bundle.json> \
  --evidence-root <device-private>/design-hub/evidence \
  --json
```

A missing visual runtime is represented as unavailable, never as an inferred pass.

## 2. Compile bounded critique

Select the risk-required roles from `design-hub/critic-registry.json`. The generator cannot be the sole critic. Each role stays within its dimensions and veto classes.

```bash
devrules design-hub-review critique compile \
  --candidate-set <candidate-set.json> \
  --evidence <evidence-bundle.json> \
  --verification <evidence-verification.json> \
  --evidence-root <device-private>/design-hub/evidence \
  --registry design-hub/critic-registry.json \
  --request <critique-request.json> \
  --observations <critic-observation-set.json> \
  --json
```

Do not average contradictions or override a critical veto.

## 3. Create blind board and record decision

```bash
devrules design-hub-review pairwise board \
  --candidate-set <candidate-set.json> \
  --critique <critique-bundle.json> \
  --request <pairwise-request.json> \
  --json

devrules design-hub-review pairwise decide \
  --board <blind-board.json> \
  --critique <critique-bundle.json> \
  --request <pairwise-request.json> \
  --input <decision-input.json> \
  --json
```

A/B order is caller-independent. A vetoed candidate cannot be selected. `tie` requires two eligible candidates. Both blocked candidates require `reject-both`.

## 4. Repair one residual

```bash
devrules design-hub-review repair plan \
  --critique <critique-bundle.json> \
  --candidate-id <id> \
  --iteration <n> \
  --json
```

Change only the dominant residual family and capture fresh evidence. Reject-both derivation must leave the source Critique Bundle unchanged.

## 5. Use the device-private review workspace

Use dry-run before apply, then clean through digest-bound commands. The workspace is not project design authority and cannot persist a preference.

## 6. Classify every validation item by execution lane

Before reporting a blocker, classify it as one of:

```text
cloud-verifiable
cloud-executable
local-only
```

### Cloud-verifiable

Examples:

- GitHub branch, Base and Head identity;
- changed-path and ownership review;
- contract, rule, workflow and schema inspection;
- Delivery Packet consistency that can be checked from repository data;
- static security and privacy review.

### Cloud-executable

Examples when the cloud host has a materialized checkout:

- syntax, schema and unit tests;
- module audit and compile dry-run;
- routing and Host Capability regressions;
- strict audit and `git diff --check`.

### Local-only

Examples:

- a private checkout the cloud host cannot materialize;
- target OS or device testing;
- real runtime screenshot, interaction, accessibility or performance evidence;
- credential-bound or platform-bound integration;
- the two real private product Pilot checkouts.

A local-only item uses `deferred-local-validation` under
`rules/delivery-validation-lanes.md`. That owner also defines the narrow
source-contract exception; local unavailability alone is not a failure.

## 7. Record the local handoff

For every deferred item record:

```text
id
reason local execution is required
required environment or device
exact command or procedure
success criterion
claim or operation gated
local follow-up owner
```

Apply the acceptance and continuation gates in
`rules/delivery-validation-lanes.md` to the named claim and operation.

## 8. Continue cloud development

When all currently available cloud checks have been completed and every unavailable check has a valid local handoff:

```text
cloudDevelopment = continue
localAcceptance = deferred
```

The next phase may be developed on a stacked Draft branch bound to the predecessor's exact Head. The successor must state that its predecessor is unmerged and locally unaccepted. It cannot be merged ahead of its dependency.

## 9. Run exact local acceptance later

When a suitable executable environment is available, run the Phase 4 acceptance orchestrator:

```bash
node scripts/design-hub-phase4-acceptance.mjs plan \
  --repo <clean-devrules-checkout> \
  --branch feat/design-intelligence-hub-critic-pairwise-v9 \
  --expected-main <current-origin-main-sha> \
  --expected-head <exact-feature-head-sha> \
  --mobile-repo <existing-private-mobile-checkout> \
  --tool-repo <existing-private-dense-tool-checkout> \
  --json
```

Then execute explicitly with a create-only receipt path outside every repository. A passing receipt authorizes only an acceptance-only packet update; it does not automatically mutate the PR or merge.

## Exit criteria by lane

### Cloud-development continuation

Use the Cloud Development Continuation Gate in
`rules/delivery-validation-lanes.md` with the bound handoff from step 7.

### Local acceptance

`locally-accepted` still requires the full local matrix, two real private Pilots, unchanged repositories, exact local/remote readback, Delivery validation and a passing content-free receipt.

The devrules implementation checkout must be clean at the exact accepted head.
Read-only product pilots may use existing dirty checkouts: staged, unstaged and non-credential untracked source bytes, plus
ignored/credential file metadata, must be unchanged before and after both success and
failure. Do not commit, clean, copy or replace a product checkout for this gate.
The pilot uses synthetic review inputs after discovering real project authority;
it proves control-plane behavior and no project writes, not real visual quality
or a user's design selection.

Credential/signing contents and ignored runtime/cache contents are never read
for the preservation proof. Compare size, mode, inode, mtime and ctime for those
files; hash tracked/non-ignored non-credential source. Report the mixed snapshot
scope explicitly; do not claim all ignored or credential bytes were compared.
