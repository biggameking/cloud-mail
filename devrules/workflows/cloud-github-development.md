---
description: PR-first cloud development with source-controlled requirement lineage and separate cloud-continuation and final local-acceptance gates.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: external
document_role: workflow
---

# Cloud GitHub Development

Use this workflow whenever repository writes occur through a cloud connector,
hosted Agent, API-only session, browser-backed GitHub session, or remote
workspace rather than an already verified local source clone.

It applies to `devrules` and every repository that adopts the released devrules
entry. It coordinates existing owners:

- `rules/self-iteration-delivery.md` owns requirement lineage, delivery truth,
  and packet state;
- `workflows/git-multi-device-sync.md` owns Git safety and repository identity;
- repository-native tests own executable behavior proof;
- GitHub owns remote branch, PR, review, and merge state;
- this workflow orders those owners for the cloud lane.

## Entry, bounded phases and recovery

An explicit “吸收 <GitHub URL>” enters the existing external-source intake;
a URL alone is not an instruction to modify a system. Select devrules for
product engineering, AutoGrowth for growth/content and jax-skills when a
maintained game/fiction Skill is involved. Evaluate source facts, concrete
scenario value and system changes separately. A useful sidecar or scenario
template may coexist with `no-system-change`. Research-only scope never
authorizes code changes, branch/PR writes, installation or scheduling.

For a staged cloud request, recover the existing Phase Goal Card before work.
Use source understanding → scenario/system comparison → proposal/necessary
pilot → authorized implementation → validation. Ordinary fixes use diagnosis,
fix and validation without an unrelated research sequence. Activate
`long-horizon-goal-continuity.md` only when its terminal-outcome, breadth and
context-discontinuity conditions hold; a phase label alone is insufficient.

Size a run around one verifiable outcome and leave time for durable saving,
verification and the report. A pilot may budget 20–35 minutes of work plus
5–10 minutes for closure; these are planning estimates, not a platform limit
or reason to mark unfinished work complete. Split an oversized phase into
resumable slices, retaining the current phase until its criteria pass.

At every cloud result/status report and phase boundary, state the current-round
change, actual GitHub persistence, next action and owner, and closeout state in
plain language. Keep next-phase inputs, acceptance and exact commands in the
existing technical record, not the default chat report. Reuse
`templates/devrules/cloud-phase-report.md` inside the existing research artifact
or Delivery Packet report. Keep one canonical state chain: workflow session and
Phase Goal Card when available, otherwise the existing durable continuation
snapshot. A portable report projects that chain; do not add fields to manifest
v2 or create another Goal state machine. A private local workflow-session path
is not proof that a later cloud run can read it. Confirm durable readback in
the actual host before claiming cross-run recovery.

Automatic continuation requires the selected account's observed native trigger,
durable state and single-writer behavior. A configured schedule is not an
observed run. Reuse one supported scheduler; do not assume a Desktop hook or
local automation runs in ChatGPT web. Until those capabilities are proved,
report manual or configured-unobserved continuation. Before any resumed write,
reconcile the latest user direction, active phase, artifacts, branch and PR.
Duplicate triggers do not repeat completed work; uncertain writes require
remote reconciliation, and a second trigger must not write while a run is
active. A lease timeout alone never proves the earlier writer stopped.
Pause/cancellation, changed user constraints and the agreed terminal outcome
invalidate old continuation. A login or user-presence wait is not polled.
These are scheduling acceptance conditions, not a scheduler implemented by
this Markdown workflow.

## Requirement and evidence continuity

A cloud PR must preserve two connected chains:

```text
initial user need and why now
  -> desired outcome / constraints / assumptions / non-goals
  -> reviewable DEC-* decisions and rejected alternatives
  -> REQ-* mappings
  -> changed paths / AC-* criteria / VAL-* checks
  -> final PR and lineage-first local intake
```

```text
cloud-observable implementation evidence
  -> deferred exact local evidence
  -> local acceptance
  -> merge / release evidence when separately authorized
```

The first chain prevents a technically passing PR from solving the wrong
problem. The second prevents unavailable local checks from being represented as
passed. Both live in the existing Delivery Packet; no second PRD, task,
transcript, handoff, or acceptance lifecycle is created.

## Two-gate model

Cloud work uses two independent gates:

```text
Cloud Development Continuation Gate
  permits same-PR implementation and dependent stacked Draft PRs

Acceptance / Merge / Release Gate
  protects ready state, merge, release, and exact runtime claims
```

A local-only validation can block the second gate without blocking the first.
`blocking: true` on a deferred validation means “blocking the protected final
claim/action,” not “stop all cloud development.”

The exception is a genuinely source-dependent local question: if the next code
decision cannot be made safely without that result, only that dependent work is
paused. Unavailable simulators, devices, private checkouts, platform SDKs, GPUs,
browsers, or credentials do not automatically create such a source blocker.

## Default contract

For a committed source clone with Git and an already authenticated GitHub CLI,
the existing delivery validator has a read-only remote lane:

```bash
node scripts/self-iteration-delivery.mjs verify-pr \
  --manifest delivery/changes/<change-id>/manifest.json \
  --base-ref <exact-base-sha> --head-ref <submitted-ref> \
  --repository <owner/repo> --pr <actual-number> --json
```

This first runs manifest, changed-path and exact tested/submitted identity
validation. It then independently reads the real open PR, every changed-files
page, the exact remote commit and relevant Git trees, and the PR again. Both
repository identities, refs and SHAs must match; fork PRs require the explicit
`--head-repository <owner/repo>`. It checks blob/type/mode identity and deleted
and renamed paths, and rejects local uncommitted bytes, truncated pages/trees,
the REST 3000-file ceiling and changed remote identity. A moved base/head needs
reconciliation, not a guessed acceptance. Keep output outside the worktree
until readback finishes; otherwise the output itself is an uncommitted byte.

The receipt proves point-in-time remote identity and coverage. REQ/AC/VAL
semantic and behavior proof remains separately required, including existing
acceptance-only handling for evidence commits. Re-read before later protected
actions. A host without Git/shell may satisfy the same checks through its
observed connector; this local command does not establish web tool support.
The GET adapter retries at most twice only for observed transport disconnects
(EOF/connection reset/timeout); authorization, HTTP and invalid-JSON failures
are not silently retried. No write is performed or retried by this command.
Local fixtures are not live GitHub or web scheduling proof. See the GitHub
[PR files](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files)
and [Git trees](https://docs.github.com/en/rest/git/trees#get-a-tree) contracts.

A cloud write is PR-first by default:

1. read back the repository and current default-branch head;
2. identify the initial user need, why the change is needed now, desired
   outcome, constraints, material assumptions, non-goals, and stable source
   references;
3. create one task branch from that exact head;
4. commit the packet scaffold or first bounded change, including initial
   `DEC-*` and `REQ-*` entries;
5. open a real Draft PR immediately;
6. independently read back the PR;
7. continue implementation on that PR branch while keeping decisions and
   mappings current;
8. validate every cloud-observable claim;
9. defer local-only proof truthfully and map it to the requirement it protects;
10. decide whether cloud development may continue;
11. report the actual PR number and canonical URL.

Direct-main cloud writes are allowed only when the user explicitly requests that
exact bounded exception and repository policy permits it.

New material cloud handoffs use Delivery Packet schema version 2. Historical
schema-v1 packets remain valid. If an open v1 cloud PR receives new material
implementation after this contract is adopted, backfill its lineage before the
next user-facing or local-Agent handoff instead of rewriting merged history.

## Phase 1 — Preflight, requirement framing, and evidence lanes

Before writing:

1. fetch repository metadata and current default branch SHA;
2. inspect open PRs and branches for overlap;
3. read repository instructions and applicable devrules owners;
4. restate the initial request faithfully and self-sufficiently;
5. distinguish requested outcome from suggested implementation, locked
   constraints, material assumptions, and non-goals;
6. retain stable source references when available, while ensuring the packet
   does not depend on them remaining accessible;
7. identify the initial material decisions, rejected alternatives, and evidence;
8. classify each acceptance criterion:
   - `cloud-observable`;
   - `local-required`;
   - `release-only`;
9. identify which deferred results are actual inputs to the next code decision;
10. record `REQ-*` statements and dispositions mapped to decisions, intended
    changed paths, acceptance criteria, and validation IDs;
11. record the initial local-validation backlog;
12. verify the exact target repository identity.

A remembered SHA, stale branch listing, inferred repository name, or URL copied
from another context is not fresh evidence.

The packet stores bounded reviewable conclusions. It must not require or expose
a raw private transcript, hidden chain of thought, private scratchpad,
credentials, or irrelevant personal content.

## Phase 2 — Branch, packet, and real Draft PR

Create one branch from the exact preflight base. For a material change create:

```text
delivery/changes/<change-id>/
├── manifest.json
└── report.md
```

The initial packet records:

- repository, base branch/SHA, and head branch;
- origin kind, self-contained initial request, and why now;
- desired outcome, constraints, material assumptions, and non-goals;
- stable source references where available;
- ordered `DEC-*` decisions with questions, rationale, rejected alternatives,
  and evidence references;
- `REQ-*` statements and dispositions mapped to decisions, intended changed
  paths, acceptance criteria, and validation IDs;
- cloud-observable criteria;
- local-required criteria and exact future commands;
- protected requirements, claims, and actions;
- dependency order;
- rollback and merge procedure.

After the first bounded diff, open a real Draft PR before continuing material
implementation. Capture and independently read back:

- repository;
- PR number and canonical URL;
- base branch/SHA;
- head branch/SHA;
- Draft/ready and merged/not-merged state.

If PR creation or readback fails, stop additional feature writes except bounded
recovery of the existing branch/packet. Never guess the PR identity.

## Phase 3 — Continue implementation on the PR branch

All later writes remain on the same PR head unless a documented conflict
requires a reviewed replacement.

For connector/API writes:

1. fetch current Blob SHA before replacing a file;
2. serialize writes to the same path;
3. group changes into coherent commits;
4. read back the branch head after each logical group;
5. keep packet, requirement lineage, and PR summary aligned;
6. add or revise a `DEC-*` when evidence changes a material assumption,
   implementation direction, scope, or validation strategy;
7. update affected `REQ-*` dispositions and mappings whenever changed paths,
   acceptance criteria, or validation IDs move;
8. exclude credentials, logs, temporary files, build output, generated junk,
   raw transcripts, and private scratchpads;
9. do not create parallel branches merely to bypass an update conflict.

A connector commit receipt proves only that one mutation was accepted. It does
not prove complete scope, requirement fidelity, behavior, or PR state.

## Phase 4 — Cloud-observable verification

Run every check the cloud environment can genuinely observe, including where
available:

- exact file/Blob readback;
- changed-path comparison;
- schema-v2 lineage structure and cross-reference validation;
- complete `REQ-*` coverage of declared changed paths, `AC-*`, and `VAL-*`;
- static contract and schema inspection;
- ownership and routing inspection;
- repository/base/head/PR identity;
- source-level security, privacy, and boundary review;
- deterministic metadata checks;
- provider or remote-state readback exposed by the connector.

A failed cloud-observable check blocks continuation until repaired. An
unavailable local check is not a failure.

For every local-required item record:

- stable `VAL-*` ID;
- reason it cannot run in the cloud lane;
- exact local command or device procedure;
- required OS/device/runtime;
- expected result and evidence;
- owning `REQ-*` and protected claim/action;
- effect of failure on later dependent work;
- local owner.

Never use a self-authored report, commit count, file count, or model confidence as
behavior proof.

## Phase 5 — Cloud Development Continuation Gate

Cloud development continuation is `allowed` when:

- the real Draft PR and current head are remotely verified;
- current scope, packet, lineage, and changed paths are synchronized;
- every material requirement and scope change is represented by current
  `DEC-*` and `REQ-*` entries;
- all available cloud-observable checks pass;
- no known source, security, privacy, ownership, requirement, or data-loss defect
  makes further work unsafe;
- local-required items are explicit and their answers are not indispensable to
  the next bounded source task;
- claims remain limited to cloud-observable evidence.

The handoff may say:

```text
Cloud implementation: complete for the stated source scope
Requirement lineage: recorded and mapped to the current PR
Local validation: deferred and recorded
Cloud continuation: allowed
PR acceptance/merge/release: still blocked by the listed local gates
```

Do not say runtime-verified, device-verified, pixel-perfect, locally accepted,
merge-ready, merged, released, or Production-ready.

## Cloud closeout decision

Apply this decision after source checks and again before the final report. It
selects the disposition of this cloud run; it does not add a third acceptance
gate, a new lifecycle, or fields/statuses to Delivery Packet schema v2.

1. Reconcile the original request, latest constraints and each existing REQ/AC
   with actual source, tests and remote files. Separate the user's requested
   outcome from optional enhancements. After repairing these workflow rules,
   return to the original task and run this check there; the rules PR is not
   evidence that the original task was completed.
2. Finish all authorized work that the current cloud environment can actually
   perform: implementation, required research/design/plan material, tests,
   review, corrections, durable handoff and GitHub publication. Do not relabel
   an available test or unfinished source change as local merely to stop.
   An observed failure requires repair; an unavailable check remains deferred.
3. Commit every required deliverable to the task PR and independently verify
   its current head and changed paths. Local files, ZIPs, planned writes, branch
   creation and a commit acknowledgment are insufficient. Required code, source
   pins, templates, tests, bounded sanitized evidence and next-step instructions
   must survive loss of the current session. Keep secrets and raw private logs
   out; store reproducible commands and bounded evidence instead. Do not create
   extra receipts, frameworks or features solely to manufacture another round.
4. Classify the actual remainder with the existing validation-lane owner:

   | Actual remainder | Report and action |
   | --- | --- |
   | Authorized cloud work or a failing available check remains | Cloud not closed; repair/complete the next concrete item. |
   | Required artifacts are unsaved, PR missing, or remote readback is stale/failed | Cloud delivery incomplete; repair publication or name the exact failure. A local handoff is not a substitute. |
   | Only local/target-environment work remains, and an authorized tool is available | Use its read-only device/path preflight and continue the bounded local work. |
   | Only local/target-environment work remains, and current tool discovery/access/path preflight proves it unavailable | Cloud closed, handed to local; preserve deferred acceptance and the exact local backlog. |
   | No required work remains in the explicitly agreed scope | Complete for that scope, with evidence; do not invent implementation, deployment or product-effect claims. |

5. Before the local-only disposition, discover the actual tool once for the
   relevant handoff boundary and use its read-only preflight if available.
   No returned tool is evidence of unavailable access, not a failed product.
   Do not repeatedly search an unchanged unavailable connector within the same
   boundary, invent a local path, request authorization already given, or turn
   connector repair into new scope. Connection/authorization safety still applies.
6. Put one canonical intake entry in the existing report and point the PR body
   and user report to it. Include the exact original requirement and remainder,
   repository/PR/head, required environment, safe checkout resolution, first
   command/procedure, expected evidence, failure repair/rollback and dependencies.
   Use the existing `cloud-local-project-handoff` input described below rather
   than making the local Agent reconstruct the conversation. Keep its required
   commands runnable in that environment, not placeholders or guessed host APIs.
7. Explicitly report **“云端已收尾，交本地 Agent；本地验收/合并仍未完成”** when
   applicable. Keep `local-validation-required` and Draft while those gates are
   pending. Cloud closeout does not close the GitHub PR, mark readiness, merge,
   deploy, release, or claim global rollout. No user “continue” is required just
   to acknowledge this handoff, and no background work is promised.
8. On a later “continue”, read the latest user direction and remote state, then
   check for changed capability or genuinely outstanding authorized cloud work.
   Resume only that work. With unchanged local-only prerequisites, give a brief
   unchanged-status handoff; do not reopen completed source work, invent more
   tests/features, repeat a tool search loop or claim historical commits as new.

`Cloud continuation: allowed` means permission to do still-needed work, not an
obligation to keep working after the cloud scope is complete. Optional expansion
and unmeasured long-term benefits are not reasons to keep an otherwise complete
cloud task open. Required local evidence remains owed to the same acceptance
owner; cloud closeout never turns deferred or failed evidence into pass.

## Phase 6 — Dependent stacked cloud phases

A local-validation backlog on a parent PR does not block cloud implementation of
a later phase. Create a dependent stacked Draft PR:

1. branch from the exact current parent PR head;
2. use the parent feature branch as the PR base when supported;
3. otherwise record parent PR number, URL, branch, and exact head in the child
   packet and PR body;
4. state which parent outputs and requirements remain provisional;
5. reference inherited parent lineage and record the child's own origin,
   `DEC-*`, and `REQ-*` additions rather than copying ambiguous prose;
6. keep the child Draft and merge-blocked;
7. do not claim unverified parent runtime behavior;
8. restack and revalidate the child whenever the parent head changes;
9. merge and locally accept the stack in dependency order.

This permits continuous cloud development while preserving truthful final
acceptance. Local validation may later be batched across the stack, but every PR
retains its own exact requirement mappings, commands, and evidence.

## Phase 7 — Final remote identity and lineage gate

Before a result/phase handoff or a GitHub-delivery/closeout claim, read back the
following. Brief in-flight updates may report pending work without rerunning the
whole receipt, but must not imply an unverified write has been delivered:

| Field | Required proof |
| --- | --- |
| Repository | exact `owner/repository` returned by GitHub |
| Base | PR base branch and base SHA |
| Head | PR head branch and remote head SHA |
| PR identity | actual numeric number and canonical URL |
| State | open/closed, Draft/ready, merged/not merged |
| Change surface | expected changed paths present |
| Packet | same scope, schema, and truthful status |
| Initial need | self-contained request, why now, desired outcome, and constraints |
| Decisions | current material `DEC-*`, assumptions, rejected alternatives, and evidence |
| Requirement map | all `REQ-*` references resolve and cover changed paths, `AC-*`, and `VAL-*` |
| Continuation | allowed/blocked with concrete reason |
| Local backlog | exact deferred items, owning requirements, and protected claims |
| Dependency | parent PR/head for stacked work |

If the remote head moved, repeat cloud-observable validation against the new
head and update any affected decision or requirement mapping.

## Phase 8 — Required user handoff

Use the **User-facing report** in `templates/devrules/cloud-phase-report.md`.
Every result report must explicitly answer:

- What changed in this round and what actually passed, without recycling old work.
- Whether all required work is on GitHub: actual repository, verified PR link,
  latest submitted short SHA and Draft/merged state. Say partial/not submitted
  or no new commit when that is the truth; identify unsaved required artifacts.
- What happens next, by which Agent/environment, and the repository-owned entry.
- Whether cloud work remains, cloud work is closed and handed to local, or the
  explicitly agreed scope is fully complete. State any remaining acceptance gap.

These are facts, not mandatory headings. Keep normal chat to a few plain-language
paragraphs. Mention problems and required user action only when meaningful. A
sandbox/ZIP link never replaces the PR receipt. Do not say merely “continue
later”, “local testing pending” or “Draft” without a concrete next step and
closeout decision. A no-change/review-only round states that explicitly.

Keep the complete technical receipt below in the **existing Delivery Packet
report**, not as the default user-facing answer. It supports, rather than replaces,
the compact report and the independent Phase 7 remote readback:

```text
Repository: owner/repository
Branch: <head-branch>
Remote head: <sha>
PR: #<number>
PR URL: https://github.com/<owner>/<repo>/pull/<number>
PR state: open|closed, draft|ready, merged|not merged
Base: <branch>@<sha>
Initial need / why now: <bounded summary>
Requirement lineage: <schema and DEC/REQ coverage result>
Cloud-observable validation: <actual checks>
Local validation backlog: <exact deferred checks and owning REQ-*>
Cloud continuation: allowed|blocked
Merge/release: allowed|blocked
Dependency: <parent PR/head or none>
```

Distinguish:

- sandbox-only implementation — not GitHub delivery;
- branch pushed, PR missing — incomplete and abnormal;
- Draft PR open, implementation in progress;
- Draft PR open, cloud implementation complete, local validation deferred;
- ready PR open, accepted to the stated level but not merged;
- merged, with merge identity and current-main inclusion.

## Local project resolution and materialization

Cloud audit and development packets may leave work for a local Agent. Every
such packet must carry a bounded, non-secret `cloud-local-project-handoff`
input with the exact `owner/repository`, optional project name, and either the
sanitized repository URL or an already available local source path. The local
Agent resolves it before running deferred commands:

```bash
devrules cloud-local-project resolve --input <handoff.json> --json
devrules cloud-local-project plan --input <handoff.json> --json
devrules cloud-local-project apply --input <handoff.json> --apply --json
```

Resolution reads the current device's registered workspace roots and checks
the exact Git origin first, then an exact registered project location, and
finally a unique explicit name fallback. A known contradictory repository or
Git host excludes a candidate before any name/location fallback; a local clone
source must also match the explicitly requested remote host. A unique match returns the existing
checkout and never copies or overwrites it. When no match exists, `plan`
selects the registered repository workspace with the strongest current
project coverage from the current device's registered workspace records
and proposes a new directory. `apply` claims that absent destination with a
bounded `git clone` and writes only a mode-0600 device-local receipt. Existing
destinations, symlinks, ambiguous matches, credential-bearing URLs, missing
roots, and missing source identity fail closed; no raw cloud transcript,
cookie, token, password, or API key enters the input or receipt.

The materialized checkout is a local copy of the Git project, not proof that
the original cloud transport or provider remains healthy. The local Agent
must still run `devrules projects inspect --repo <path> --json`, the exact
deferred commands, and the normal Git preflight before acceptance. A missing
local checkout is therefore resolved through this lane and does not block
unrelated cloud continuation; ambiguity or a failed clone blocks only the
dependent local acceptance work.

## DevSpace and Cloudflare endpoint dependency

When a cloud task, local handoff, or ChatGPT web delegation depends on reaching
the local DevSpace/MCP server, compose
`workflows/devspace-chatgpt-mcp-setup.md` and
`workflows/cloudflare-project-operations.md` before the endpoint-dependent
step. Cloudflare account/zone selection, Named Tunnel configuration, hostname
and DNS routing, `cloudflared` ownership, and tunnel health are workflow
evidence, not an informal side check.

The endpoint owner must read back the same non-secret profile used by the task:
`profileId`, `deviceCode`, ChatGPT/Codex account aliases, Cloudflare account and
zone, tunnel ID/name, HTTPS hostname, loopback service, allowed roots, and
topology. Then run the DevSpace local/public/auth/metadata/DNS/tunnel matrix:
local `/healthz` 200, public `/healthz` 200, unauthorised public `/mcp` 401
before Owner approval, OAuth metadata 200, exact DNS/route identity, and a
fresh Cloudflare/`cloudflared` connection readback. Keep the resulting
`endpointStatus` (`ready`, `degraded`, `down`, `unverified`, or `blocked`) and
`observedAt` in the task-local receipt without copying any credential or raw
provider payload.

Before the endpoint-dependent step calls DevSpace `open_workspace`, run the
workspace path preflight from `devspace-chatgpt-mcp-setup.md`. Pass the exact
absolute project checkout, record `workspacePathStatus` and `matchedRoot`, and
keep a `blocked_root` result scoped to the local handoff. A path authorization
failure is independent of tunnel health; a successful public matrix does not
authorize a path outside `allowedRoots`.

Use the status as a scoped gate:

| Endpoint status | Endpoint-dependent cloud/local step | Unrelated cloud work |
| --- | --- | --- |
| `ready` | May continue after the account, route, and public matrix agree. | Allowed. |
| `degraded` | Continue only when the task explicitly accepts the recorded transport fallback and public probes still pass. | Allowed. |
| `down`, `unverified`, or `blocked` | Stop the dependent connector, remote-tool, or transport claim; resume from the first unverified DevSpace/Cloudflare phase. | May continue when it does not depend on the endpoint. |

Matching or cloning a project proves only local materialization. It cannot
replace the Cloudflare readback, and a Dashboard `Down` label cannot be
silently promoted to `ready`. External Cloudflare writes, credential entry,
and ChatGPT Owner/OAuth approval remain at their existing user-presence
boundaries.

## Local validation intake

Later, a local Agent or operator processes the recorded backlog after the
project-resolution step above:

1. read the manifest lineage and report before running commands;
2. resolve or materialize the exact local project and retain the device-local
   handoff receipt;
3. when the local or remote step depends on DevSpace/MCP, consume a fresh
   endpoint readiness receipt from the DevSpace/Cloudflare workflow;
4. restate the initial need, desired outcome, constraints, assumptions, and
   non-goals in its own words;
5. inspect every `DEC-*`, material rejected alternative, and evidence reference;
6. verify every `REQ-*` still maps to the current changed paths, `AC-*`, and
   `VAL-*` after reconciling current main;
7. compare the actual diff and behavior with the original need, not only with
   the implementation plan;
8. stop acceptance on a missing requirement, unexplained scope change, stale
   assumption, unjustified decision, or test-passing solution drift;
9. fetch each exact PR head in dependency order;
10. reconcile current main without overwriting unique work;
11. run the listed repository-native, simulator, device, browser, GPU, or private
   project checks;
12. repair failures on the owning branch and update the lineage when the repair
    changes a material decision, assumption, requirement, or scope;
13. propagate parent corrections to dependent branches;
14. record exact evidence and tested SHA;
15. promote only fully proven packets to `locally-accepted`;
16. merge exact accepted heads in order;
17. read back merged PR and current-main inclusion.

A passing command chain cannot override requirement drift. A later local failure
does not invalidate an earlier truthful cloud report that said the evidence was
deferred. It blocks acceptance, triggers repair, and only invalidates dependent
claims that actually relied on the failed behavior.

## Recovery matrix

| Failure | Cloud-development result | Acceptance result | Recovery |
| --- | --- | --- | --- |
| Branch create failed | blocked | blocked | refresh base/permissions; create no feature files |
| Branch exists, PR create failed | blocked | blocked | preserve branch; repair real PR creation |
| PR exists, head moved | stale | blocked | read back and revalidate new head and lineage |
| Initial need or why-now context is missing | blocked for material handoff | blocked | reconstruct a bounded self-contained origin before more material scope is claimed |
| DEC/REQ mapping is stale or incomplete | blocked | blocked | repair lineage and cross-references against current scope |
| Cloud-observable test failed | blocked | blocked | repair the source-level cause |
| Local-only check unavailable | normally allowed | blocked for protected claim | record exact backlog and owning REQ-*; continue unrelated cloud work |
| Local result is indispensable to next source decision | dependent work blocked | blocked | pause only that work until local evidence exists |
| Parent PR local validation pending | stacked Draft allowed | child merge blocked | branch from exact parent head and record dependency and inherited lineage |
| Parent head changes | child evidence and inherited lineage stale | child merge blocked | restack, remap affected requirements, and rerun cloud checks |
| Local tests pass but original need is not satisfied | cloud report may remain truthful | blocked | repair or explicitly reframe with authorized requirement evidence; never accept on tests alone |
| PR closed unmerged | abnormal | blocked | restore, supersede by merged PR, or record explicit no-value decision |
| Branch deleted after merge | normal cleanup | use durable evidence | verify through PR, merge identity, main inclusion, and main files |

## Invalid completion evidence

None of these satisfies GitHub delivery or final acceptance:

- a file under `/mnt/data`, `/tmp`, a notebook, or session sandbox;
- a generated report not committed to the PR branch;
- a branch name not read back remotely;
- a connector write receipt without PR metadata;
- a guessed PR number or constructed URL;
- a compare/branch link presented as a PR;
- a PR body that describes motivation while the committed packet has no
  authoritative lineage;
- a source URL without a self-contained initial-request summary;
- a raw transcript or hidden chain of thought used as the required handoff;
- unmapped `DEC-*`, `REQ-*`, changed paths, `AC-*`, or `VAL-*`;
- an unavailable local check represented as pass;
- passing tests that do not satisfy the original requirement;
- a dependent later phase represented as proof of its parent;
- “local testing later” without exact commands, owning requirements, and
  protected claims;
- a promise to open a PR later.

## Completion

The cloud portion of this workflow is complete when all of the following hold.
Local acceptance, merge, release and product-effectiveness claims remain
separate. Make the **Cloud closeout decision** explicit in the report:

- the expected remote files exist on the current PR head;
- a real PR is independently read back;
- actual PR number and canonical URL are reported;
- base/head/head-SHA/state match the described delivery;
- a new material cloud packet uses schema v2 and contains a self-contained
  origin, desired outcome, constraints, assumptions, non-goals, decisions, and
  requirement mappings;
- every declared changed path, acceptance criterion, and executed/deferred
  validation is reachable from at least one requirement;
- actual PR scope and material decisions match the lineage;
- all currently available required cloud checks passed and no authorized cloud
  implementation, correction or required durable artifact remains unfinished;
- local-required checks are explicit, locally runnable, and tied to owning
  requirements;
- local intake checks requirement fidelity before technical acceptance;
- local deferral does not block unrelated cloud development;
- any dependent PR is correctly stacked and merge-blocked;
- final acceptance claims remain protected by their required evidence;
- merge/main claims, when made, have current remote readback;
- no raw transcript, hidden chain of thought, sandbox artifact, or branch-only
  link substitutes for the committed packet and real PR.
