---
description: Deliver a cloud/remote-implemented feature through an exact branch packet with locally executable acceptance evidence.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Cloud Feature Delivery and Local Acceptance

Use this workflow whenever a feature is implemented in a cloud/remote
environment and delivered through a pull request or shared branch. It extends
`workflows/git-multi-device-sync.md`: the existing device-local handoff packet
describes workstation state, while this workflow's repository packet describes
the committed change and its acceptance contract.

## 1. Establish the branch contract

Start from the authoritative base and record its exact commit.

```bash
git fetch origin
git switch -c feat/<change> origin/main
node scripts/self-iteration-delivery.mjs init \
  --change-id <yyyy-mm-dd-change-id> \
  --title "<change title>" \
  --source-mode cloud \
  --base-ref origin/main \
  --head-ref feat/<change>
```

If the execution environment cannot resolve Git refs, add `--base-commit
<exact-sha>` from the authoritative remote readback. Never scaffold with an
unknown or placeholder base commit.

Replace every scaffold placeholder before the first handoff. The branch packet
must be committed with the implementation, not generated afterward only in PR
text. Before local acceptance, update `source.headCommit` to the exact tested
implementation SHA and keep `source.acceptanceOnlyPaths` limited to the files
that may change in the later evidence-only commit.

## 2. Define acceptance before claiming completion

Give every criterion a stable `AC-*` ID. Each criterion must state an observable
result and cite either:

- a validation ID from `validation.executed`; or
- a blocking/non-blocking item from `validation.deferred`; or
- a durable evidence reference.

An executed validation records the exact command, environment, result, and
evidence. A deferred validation records why it could not run, the exact local
command, the expected result, whether it blocks merge, and its owner.

## 3. Implement and keep the packet current

During implementation, update:

- `scope.changedPaths` for every non-packet file changed by the feature;
- implementation details and ownership boundaries in `report.md`;
- risks, limitations, migrations, and rollback;
- validation results as they are actually observed.

Do not mark a criterion verified from prose, intent, a successful file write, or
a test run that does not exercise that criterion.

## 4. Validate before push or PR update

Run the smallest deterministic checks available in the submitting environment,
then validate the packet:

```bash
node --check scripts/self-iteration-delivery.mjs
node scripts/self-iteration-delivery-selftest.mjs
node scripts/self-iteration-delivery.mjs validate \
  --manifest delivery/changes/<change-id>/manifest.json \
  --base-ref <base-ref>
```

When the authoritative suite required before local merge cannot run, retain it
in `validation.deferred` with `blocking: true`, `requiredBefore: local-merge`,
and `status: local-validation-required`. A check needed only at a later stage or
for one release target instead uses `blocking: false` with the exact
`requiredBefore` and target described in `docs/delivery/validation-lanes.md`.
Run the existing `delivery-validation-lanes check-action` before that action.
Unavailable evidence stays owed; it neither passes nor blocks unrelated development.

A failure in the packet validator blocks a readiness claim. It does not block
continued work on a draft branch.

## 5. Push and open the review surface

Commit the implementation and packet together. Push the branch and, when using
a PR, populate `.github/PULL_REQUEST_TEMPLATE/devrules-feature.md`.

The PR body must link to:

```text
delivery/changes/<change-id>/manifest.json
delivery/changes/<change-id>/report.md
```

Use a draft PR while local validation is pending. The branch-only path has the
same packet requirement even without GitHub review metadata.

## 6. Local intake

Before checking out the submitted head, resolve the project named by the
cloud packet on the receiving device:

```bash
devrules cloud-local-project resolve --input <cloud-local-project-handoff.json> --json
devrules cloud-local-project plan --input <cloud-local-project-handoff.json> --json
devrules cloud-local-project apply --input <cloud-local-project-handoff.json> --apply --json
```

Use the exact matched path when resolution succeeds. If the project is absent,
apply only a plan whose destination is an absent directory under a registered
workspace root; the command uses a non-interactive Git clone and never
overwrites an existing directory. A blocked or ambiguous resolution keeps the
local acceptance lane blocked while leaving unrelated cloud development
eligible to continue. The receipt is device-local and contains no credentials
or raw cloud transcript.

When the feature's local acceptance or cloud continuation uses DevSpace/MCP
through a public endpoint, compose
`workflows/devspace-chatgpt-mcp-setup.md` with
`workflows/cloudflare-project-operations.md` before invoking that endpoint.
Consume a fresh non-secret endpoint receipt containing the matching profile,
device code, Cloudflare account/zone, tunnel ID, HTTPS hostname, loopback
target, topology, `endpointStatus`, and `observedAt`. The receipt must prove
the local/public health, MCP authentication, OAuth metadata, DNS/route, and
tunnel connection checks described by the endpoint workflow. A project match
or clone never substitutes for this transport evidence.

`endpointStatus: ready` permits the dependent step. `degraded` is permitted
only when the task explicitly accepts the recorded fallback and public probes
pass. `down`, `unverified`, or `blocked` keeps only the endpoint-dependent
acceptance/connector claim blocked; unrelated cloud development may continue.
Do not report ChatGPT-to-DevSpace connectivity from a stale Dashboard label or
from a running `cloudflared` process alone.

On the authoritative local device:

```bash
git fetch origin
git switch <feature-branch>
git rev-parse HEAD
git diff --stat <base-commit>...HEAD
node scripts/self-iteration-delivery.mjs validate \
  --manifest delivery/changes/<change-id>/manifest.json \
  --base-ref <base-ref>
```

Confirm that the checked-out head is the submitted head and that all non-packet
changes are claimed by `scope.changedPaths`. If the local branch does not equal
the fetched submitted ref, reconcile it through the repository sync workflow;
do not replace unique work with `reset --hard`.

## 7. Run blocking local acceptance

Run `localAcceptance.prerequisites`, then every blocking deferred command in
the recorded order. Preserve concise evidence references such as log paths,
test report paths, checksums, or commit-bound receipts.

For each result:

- pass: move the validation into `validation.executed`, record evidence, and
  update dependent criteria to `verified`;
- fail: record the failed execution, keep the branch unaccepted, and return to
  implementation;
- blocked: record the external blocker without converting it into success.

Then run the packet validator again.

## 8. Seal the exact tested head

After every criterion is verified and no blocking deferred validation remains:

1. set `localAcceptance.status` to `pass`;
2. add local evidence references;
3. set `status` to `locally-accepted`;
4. update `updatedAt`;
5. record the tested executable SHA in `source.headCommit` and enumerate every
   allowed evidence-only path in `source.acceptanceOnlyPaths`;
6. commit only those acceptance paths;
7. push and fetch the final acceptance head;
8. run:

```bash
node scripts/self-iteration-delivery.mjs validate \
  --manifest delivery/changes/<change-id>/manifest.json \
  --base-ref <exact-base-ref> \
  --head-ref origin/<feature-branch> \
  --require-exact-identity
```

9. record the exact branch readback in the PR summary or local finalization
   receipt.

Do not rebase, amend implementation, regenerate artifacts, or change source
files after acceptance without rerunning affected checks.

## 9. Merge and post-merge verification

Follow `localAcceptance.mergeProcedure`. Merge the exact accepted head, then run
all `postMergeChecks`.

After merge:

```bash
git rev-parse HEAD
git status --short
git log -1 --oneline
```

Read the remote target branch back. If post-merge behavior differs, revert or
restore using the packet's rollback procedure rather than weakening acceptance.

## 10. Self-iteration additions for devrules

For changes to `devrules` itself, local acceptance must also consider:

- rule/frontmatter compilation and routing coverage;
- module manifest and generated host projection integrity;
- installer/bootstrap behavior;
- cross-host compatibility;
- the GitHub Actions prohibition;
- release/finalization behavior;
- multi-device propagation and rollback.

Record unavailable regeneration or full-suite execution as blocking local
validation. The cloud agent must deliver the commands, not claim they ran.
