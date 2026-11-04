---
description: Require every material devrules-governed branch, pull request, and cloud GitHub write to carry truthful source-controlled requirement lineage, acceptance, a truthful experience outcome, real remote PR identity, and a non-blocking cloud-development/local-validation split.
ownership: shared
governs: agent
activation: always
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: scripts/self-iteration-delivery-selftest.mjs, scripts/self-iteration-delivery-experience-selftest.mjs
review_after: 2026-12-19
escape_condition: No material branch or PR handoff and no cloud repository write is involved; local direct-main finalization retains its existing contract.
escape_scope: rule-applicability
compile:
  pi:
    mode: enforce
    escape: "Direct, fully validated updates committed to the authoritative main branch remain governed by the normal finalization contract. A cloud direct-main write additionally requires the user's explicit bounded exception; normal cloud development is PR-first and requires a delivery packet."
---

# Self-iteration Branch and PR Delivery Contract

This rule governs changes to `devrules` itself and every repository that adopts
devrules. It keeps source-controlled delivery truth separate from the execution
environment used to produce that delivery.

A pull request description is review metadata, not the acceptance owner. Every
material branch carries one versioned delivery packet so the exact submitted
code, initial user need, reviewable decisions, requirement mappings, claims,
cloud-observable proof, deferred local proof, rollback procedure, and dependency
order travel together. GitHub remote metadata owns whether a branch, pull
request, or merge actually exists.

## Core principle

Requirement continuity and evidence continuity are both required:

```text
initial user need and why now
  -> desired outcome, constraints, assumptions, and non-goals
  -> reviewable DEC-* decisions and rejected alternatives
  -> REQ-* mappings to changed paths, AC-* criteria, and VAL-* checks
  -> final PR
  -> lineage-first local review and technical acceptance
```

A test-passing PR is not accepted when it solves the wrong problem, silently
changes a material assumption, or leaves part of the initial need unmapped.

Cloud development and final acceptance are separate gates:

```text
Cloud Development Continuation Gate
  -> permits more implementation in the same Draft PR
  -> permits a dependent stacked Draft PR

Acceptance / Merge / Release Gate
  -> permits ready-for-review promotion
  -> permits merge, release, or runtime-complete claims
```

A check can be required for final acceptance without stopping cloud development.
In a delivery manifest, `validation.deferred[].blocking = true` means the check
blocks the protected acceptance, merge, release, or exact runtime claim. It does
**not** mean that an Agent must stop unrelated cloud implementation, planning,
documentation, source integration, or a correctly declared dependent Draft PR.

Local-only evidence blocks cloud development only when its result is itself a
required input to continue safely—for example, when the next source decision
cannot be made without knowing whether a migration destroys user data. Lack of
a simulator, real device, complete checkout, private runtime, GPU, platform SDK,
or local credential is not by itself such a source blocker.

## Activation

This contract is mandatory when either condition is true:

1. a feature, behavior, enforcement rule, integration, migration, or material
   refactor is handed off through a pull request or shared non-main branch; or
2. any tracked repository mutation is performed through a cloud connector,
   hosted Agent, API-only session, browser-backed GitHub lane, or remote
   workspace rather than an already verified local source clone.

For normal cloud development, follow `workflows/cloud-github-development.md`.
A real Draft PR is required after the initial bounded change and before further
implementation continues. Branch-only cloud delivery is abnormal.

Newly scaffolded material cloud PRs use Delivery Packet schema version 3. A
schema-v1 or schema-v2 packet remains valid as historical evidence; the validator
warns about its missing experience outcome instead of failing it. If an open v1
cloud PR receives new material implementation after the lineage contract is
adopted, add the lineage before its next user-facing or local-Agent handoff. Do
not rewrite merged history merely to change its schema number.

Tiny editorial corrections may use direct main only when the user explicitly
requests that exact bounded exception and repository policy permits it. Urgency,
small file count, documentation wording, or tool convenience never implies the
exception.

## PR-first invariant

For every normal cloud GitHub write:

1. read back the exact repository, base branch, and current base SHA;
2. create one task branch from that exact SHA;
3. create the delivery packet or first bounded source-controlled change;
4. capture a faithful initial-request summary, why the change is needed now,
   desired outcome, constraints, material assumptions, and non-goals;
5. record the initial `DEC-*` decisions and `REQ-*` mappings; update them when
   evidence changes the implementation path or scope;
6. open a real Draft PR before continuing material implementation;
7. independently read back the PR after creation;
8. continue all writes on that PR head branch;
9. classify every acceptance claim by evidence lane;
10. run every cloud-observable check available in the current environment;
11. record local-only checks with exact commands, expected evidence, owner, and
    the requirement and claim/action they protect;
12. decide the Cloud Development Continuation Gate independently from the final
    Acceptance Gate;
13. read back final repository/base/head/head-SHA/PR-number/URL/state before
    reporting the result.

A guessed number, constructed URL, compare link, branch URL, connector mutation
receipt, or branch-create response is not PR evidence. If PR creation or readback
fails, stop additional feature writes except bounded recovery of the already
created branch and packet.

Sandbox files under `/mnt/data`, `/tmp`, notebooks, temporary workspaces, or
session storage do not update GitHub until their exact bytes are committed to a
remotely read-back branch and real PR.

## Requirement and decision lineage

Schema-v2 and later `manifest.json` own the machine-readable lineage. `report.md`
and the PR body project that same information for human review; they do not
create a second authority.

### Origin

The packet records:

- the origin kind, such as direct user request, issue, PRD, incident, research,
  maintenance, or follow-up;
- a faithful, self-contained, privacy-safe restatement of the initial request;
- why the PR is needed now;
- the desired observable outcome;
- material constraints, assumptions, and non-goals; and
- stable source references when available.

A source link supplements but never replaces the self-contained restatement.
The local Agent may not have access to the original conversation, issue, private
repository, or external page.

### Reviewable decisions

Each material decision receives one unique `DEC-*` identity and records:

- lifecycle stage and the question being resolved;
- the chosen direction;
- reviewable rationale;
- material rejected alternatives and why they were rejected; and
- evidence references where available.

Store inspectable conclusions and decision basis. Do not require or persist a
raw private transcript, hidden chain of thought, private scratchpad, secrets, or
irrelevant personal content. The lineage is a review contract, not an export of
internal deliberation.

### Requirement mapping

Each retained requirement receives one unique `REQ-*` identity and records its
statement and disposition: `implemented`, `deferred`, `excluded`, or
`unchanged`. It maps to:

- one or more known `DEC-*` decisions;
- changed paths when implementation is claimed;
- one or more known `AC-*` acceptance criteria; and
- one or more known executed or deferred `VAL-*` validations.

For schema v2 and later, validation fails closed when:

- a `DEC-*`, `AC-*`, or `VAL-*` reference is unknown;
- an implemented requirement has no changed path;
- a declared changed path is not explained by an implemented requirement;
- an acceptance criterion or executed/deferred validation is not reachable from
  at least one requirement;
- the decision list lacks both an intake/framing decision and a downstream
  architecture/implementation/validation/handoff decision; or
- the report omits a declared `DEC-*` or `REQ-*` identity.

The mapping is not a claim that the reasoning is correct. It makes omissions and
scope drift visible so cloud and local Agents can challenge them.

## Experience outcome

Schema v3 requires every packet to declare what the change taught. There are
exactly two honest answers:

- `produced` — at least one reusable lesson, each referencing an entry that
  actually appears in the packet repository's `memory/lessons.md`; or
- `none` — one substantive sentence stating why the change produced no reusable
  lesson.

`none` is a first-class answer and costs nothing beyond that sentence. The
failure mode this field exists to prevent is a *manufactured* lesson, not an
honest admission that a small change taught nothing — so a real reason is
required, but no lesson is. The field is evaluated by the delivery validator,
not by prose, because the rule surface already claims machine enforcement; a
declaration nothing checks would join the documents that claim a gate and have
none.

A lesson that is claimed must be verifiable in the file that is supposed to hold
it, resolved from the packet's own repository root. An absent or unreadable
lessons file fails the packet rather than passing by default: a claimed lesson
no one can check is a formality, and this contract is not decorative.

A reference is the complete `## ` heading title of one lesson or a stable
`LRN-YYYYMMDD-NNN` id written inside it; a fragment such as “Root cause” does
not identify a lesson. Packets created from 2026-09-28 must also cite a lesson
that their own change added or modified, proven against
`memory/lessons.md` at `source.baseCommit`; reusing an older lesson is not
producing one.

## Evidence-lane classification

Every criterion and validation is classified before implementation as one of:

| Lane | What it proves | Typical evidence |
| --- | --- | --- |
| `cloud-observable` | source, contract, ownership, remote identity, static structure, deterministic metadata | GitHub readback, source diff, schema inspection, connector-observable state |
| `local-required` | behavior that needs a complete checkout, local runtime, simulator/device, private repository, platform SDK, real browser, GPU, or local credential | repository-native commands, screenshots, traces, device logs, exact local Git state |
| `release-only` | Production, signing, store, rollout, or post-merge behavior | release workflow evidence after explicit authorization |

Unavailable local evidence must never be converted to `pass`. It is recorded as
`deferred`, with the exact future command, protected claim, and owning `REQ-*`.
The Agent then continues all cloud work that does not logically depend on that
result.

## Cloud Development Continuation Gate

Cloud development may continue when all of the following are true:

- a real Draft PR exists and its identity has been read back;
- repository, base, head, and remote head SHA are current;
- the source-controlled packet matches current scope and changed paths as far as
  the cloud environment can observe;
- the origin, decisions, and requirement mappings reflect all material scope
  changes made so far;
- every available cloud-observable validation has passed;
- no observed source, security, data-loss, ownership, requirement, or contract
  failure makes further implementation unsafe;
- every unavailable local check is listed with exact instructions and does not
  provide an indispensable design input for the next bounded work item;
- claims remain no stronger than the current evidence;
- dependent work records its parent PR and exact parent head.

A pass of this gate may be reported as:

```text
cloud implementation complete for the stated scope
requirement lineage recorded and mapped
local validation deferred
cloud development continuation allowed
not locally accepted, not merge-ready, not released
```

It may not be reported as runtime-verified, device-verified, pixel-perfect,
locally accepted, merge-ready, merged, released, or Production-ready.

## Dependent and stacked cloud work

A prior phase that still has local validation deferred does not block cloud
implementation of a later phase. The later phase must use a dependent Draft PR:

1. branch from the exact current parent PR head;
2. set the PR base to the parent branch when GitHub supports it, otherwise record
   the dependency and exact parent head in the child packet and PR body;
3. keep the child Draft and merge-blocked;
4. treat parent outputs as provisional where local evidence is still missing;
5. inherit or reference the applicable parent requirement lineage and add the
   child-specific initial need, decisions, and mappings;
6. do not claim parent runtime behavior as proven;
7. invalidate and restack child cloud evidence whenever the parent head changes;
8. merge and locally accept the stack in dependency order.

Multiple local-only validation backlogs may be executed later in one coordinated
local session. Consolidation does not weaken any criterion: each PR retains its
own exact requirements, commands, evidence, and acceptance identity.

## Canonical delivery packet

Each independently acceptable change owns:

```text
delivery/changes/<change-id>/
├── manifest.json
└── report.md
```

- `manifest.json` is the machine-readable requirement-lineage and acceptance
  authority.
- `report.md` is the human-readable projection.
- the PR body summarizes the packet and does not replace it;
- device-local or sandbox artifacts do not replace it;
- the packet remains in repository history after merge.

The packet records the initial request and why now, desired outcome, constraints,
material assumptions, non-goals, ordered decisions, rejected alternatives,
requirement mappings, exact scope, exclusions, changed paths, source identity,
acceptance criteria, executed validations, deferred validations, local
prerequisites, local commands, risks, rollback, merge order, the experience
outcome, and one truthful lifecycle status.

## Status semantics

Valid statuses retain their acceptance meaning:

- `draft`: implementation or packet preparation is still in progress.
- `cloud-validated`: all acceptance criteria were proven in the submitting
  environment and no blocking local validation remains.
- `local-validation-required`: one or more final-acceptance checks require local
  execution or local acceptance remains pending.
- `locally-accepted`: the exact branch head passed every required acceptance
  check and local evidence is recorded.

For source acceptance, a criterion may remain visibly `deferred` only when
every cited validation either passed or explicitly belongs to a nonblocking
`stage-boundary`, `target-release`, or `production-release` gate. At least one
cited validation must remain deferred. An omitted gate or `none` does not
establish this exception. The validator reports the deferred criterion IDs;
source acceptance never proves those later runtime or product outcomes.
Unknown evidence, failed checks and local-merge deferrals still block acceptance.

`local-validation-required` is an **acceptance state**, not a universal stop-work
state. A branch in that status may pass the Cloud Development Continuation Gate
and may have dependent stacked Draft PRs. It must remain explicit that it is not
locally accepted or merge-ready.

An Agent must not label a `draft` or `local-validation-required` delivery as
accepted, merge-ready, merged, released, or runtime-complete. It may state that
the cloud-observable implementation is complete and that continued cloud
implementation is allowed when the continuation gate is satisfied.

## Validation and truthful deferral

Before any handoff, run all checks the current environment can genuinely
observe. Never substitute a self-authored report, file count, commit count, or
model assertion for behavior proof.

For each deferred item record:

- stable validation ID;
- why the current environment cannot execute it;
- exact local command or manual device procedure;
- required operating system/device/runtime;
- expected result and evidence artifact;
- protected requirement, claim, or action;
- local owner;
- whether failure would invalidate dependent work or only require repair before
  merge.

A failed cloud-observable check is a real blocker until repaired. An unavailable
local-only check is a backlog item unless the next work item logically requires
its answer.

## Remote identity and user handoff

Before every user-facing completion or continuation statement, read back:

- exact `owner/repository`;
- base branch and SHA;
- head branch and remote head SHA;
- actual numeric PR number and canonical PR URL;
- open/closed, Draft/ready, and merged/not-merged state;
- current changed-path surface;
- packet status and schema version;
- concise initial-need and requirement-lineage summary;
- cloud-continuation decision;
- deferred local backlog.

The handoff must distinguish:

- sandbox-only implementation — not GitHub delivery;
- branch pushed but PR missing — abnormal/incomplete;
- Draft PR open, cloud work in progress;
- Draft PR open, cloud implementation complete, local validation deferred;
- ready PR open, accepted to the stated level but not merged;
- merged, with merge identity and current-main inclusion.

A branch URL is never the primary completion link. After branch deletion, use
the canonical PR, merged state, merge identity, current-main inclusion, and
expected files on `main`.

## Local acceptance and merge

The local accepting Agent later processes the backlog in dependency order:

1. read `requirementLineage` and `report.md` before running commands; restate the
   initial need, inspect assumptions and rejected alternatives, and verify that
   every current changed path, criterion, and validation remains connected to a
   `REQ-*`;
2. compare the final diff with the initial request and stop on an unexplained
   requirement omission, scope change, stale assumption, or solution drift even
   when tests are expected to pass;
3. fetch the exact parent/child branches and read back each real PR;
4. reconcile each branch with current main without dropping unique work;
5. run each packet's exact local-required commands;
6. repair failures in the owning branch and propagate affected changes forward;
7. update the lineage when a repair changes a material decision, assumption,
   requirement disposition, or scope;
8. record tested implementation SHA and acceptance-only paths;
9. set `localAcceptance.status=pass` and packet status `locally-accepted` only
   when every protected requirement and claim is proven;
10. push and pass exact-identity validation;
11. mark ready and merge only the exact accepted head;
12. rebase/restack and revalidate dependent PRs after each parent merge;
13. perform post-merge current-main readback.

A failed local check never retroactively makes the earlier cloud report
fraudulent if that report clearly said local validation was deferred. It keeps
the PR Draft, requires repair, and invalidates dependent claims only where the
failed behavior is actually relevant.

## Pull-request requirements

A governed PR must expose:

- packet paths, schema version, and current status;
- exact repository/base/head identity and actual PR URL;
- concise initial request, why now, desired outcome, constraints, assumptions,
  and non-goals;
- material `DEC-*` decisions and rejected alternatives;
- `REQ-*` mappings to changed paths, `AC-*`, and `VAL-*`;
- the declared experience outcome and any verifiable lesson references;
- objective, scope, and exclusions;
- cloud-observable validations actually executed;
- deferred local validations with exact commands and protected requirements or
  claims;
- Cloud Development Continuation Gate result;
- dependency/stack relationship, if any;
- merge and post-merge procedure;
- risks, limitations, and rollback.

GitHub Actions remain prohibited as a hidden substitute for the selected local
acceptance lane.

## Invalid interpretations

The following are invalid:

- “the test commands are recorded” therefore the local Agent understands why
  the PR exists;
- “the PR body says why” while the committed packet has no authoritative
  requirement lineage;
- a source URL without a self-contained initial-request restatement;
- a raw transcript or hidden chain of thought presented as required provenance;
- an unstructured rationale that does not map requirements to the final PR;
- “tests pass” therefore a changed or omitted user requirement is acceptable;
- “experience is filled in” therefore a reusable lesson was produced;
- `experience.outcome: none` used as a shrug instead of a reason why nothing was
  reusable, or a lesson reference that is not an exact `memory/lessons.md` lesson produced by this change;
- “local validation deferred” therefore all development must stop;
- “cloud continuation allowed” therefore the PR is accepted or merge-ready;
- “a later phase exists” therefore an unverified parent behavior is proven;
- “the user will test later” without exact commands and protected claims;
- closing an active Draft merely because local validation is delayed;
- merging a child before its parent or against a different parent revision;
- using a sandbox artifact, connector receipt, guessed PR, or branch-only link as
  delivery proof.

## Acceptance

This rule is satisfied when:

- the source-controlled packet exists on the submitted branch;
- a real PR has been independently read back;
- remote repository/base/head/PR identity is current;
- a schema-v2 or later material cloud packet contains a self-contained initial
  request, why now, desired outcome, constraints, assumptions, non-goals,
  reviewable decisions, and complete requirement mappings;
- a schema-v3 packet declares an experience outcome, and every claimed lesson
  resolves to an entry in the packet repository's `memory/lessons.md`;
- every declared changed path, acceptance criterion, and executed/deferred
  validation is reachable from at least one requirement;
- the local intake explicitly checks requirement fidelity before technical
  acceptance;
- every cloud-observable claim is backed by capable evidence;
- every local-only claim is explicitly deferred with executable instructions;
- local deferral does not halt unrelated cloud implementation;
- dependent Draft PRs are stacked and merge-blocked in dependency order;
- no completion claim exceeds available evidence;
- no raw private transcript, hidden chain of thought, secret, or duplicate
  lifecycle was introduced;
- final acceptance and merge still require the exact evidence protected by their
  gates;
- merge claims include merged PR readback, merge identity, current-main
  inclusion, and expected files on `main`.
