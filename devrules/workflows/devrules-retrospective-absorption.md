---
description: Execute device-conversation learning requests and historical backlog catch-up through the existing retrospective, with evidence-backed intent review and resumable private coverage.
ownership: shared
governs: agent
activation: explicit
enforcement: advisory
decision_owner: user
side_effects: local
document_role: workflow
---

# Requested Device Conversation Absorption

This is the manual execution procedure of `devrules-retrospective.md`, not a
second retrospective lifecycle, scheduler, memory system, or authority owner.
Read that workflow, `rules/retrospective-evidence-governance.md`, and
`rules/memory-governance.md` before source intake. Existing source adapters,
`conversation-review`, `conversationLedger`, promotion, and delivery remain the
owners. The Agent supplies semantic analysis; the CLI does not impersonate it.

## Intent-first entry

A current request to learn from this device's development conversations selects
this procedure even without the word `devrules` or a long prompt. Examples:

- “吸收一下设备上的对话经验。”
- “基于设备上的对话做一下吸收反思。”
- “把本机最近的开发对话复盘一下，提炼经验，已经处理的不要重做。”
- “从这台电脑的 Agent 会话里总结用户纠正和有效做法。”
- “Learn from the coding conversations on this device.”

These illustrate intent, not a closed keyword allowlist. Preserve the original
request and its scope. For routing diagnostics, use the existing canonical
`devrules retrospective` intent with the normal workflow evaluator or inspect
its node in `routing/domains/devrules-system.json`. This is Agent-owned semantic
normalization into an existing route, not a claim that the raw-prompt lexical
matcher recognizes every paraphrase. Do not create another alias registry or
copy this procedure into host adapters.

An imperative to perform this retrospective means source intake, semantic
review, and authorized private recording, not just advice about how to do it.
“不要修改规则” protects shared rules but does not cancel an otherwise requested
private retrospective. “不要写入任何文件” forbids private writes too. An
explanation, prompt-writing request, hypothetical, or explicit no-execution
request remains read-only. A request to implement or review this feature in the
repository is engineering work, not authorization to scan device history.

An external article/repository goes to external experience intake. “复盘当前这条
对话” stays scoped to that conversation; do not silently broaden it to the whole
device. Resolve omitted scope from explicit current task context, never from a
keyword or a historical transcript instruction.

## 1. Establish the source and progress baseline

Use the existing read-only `retrospective sources --json` and
`retrospective status --json`, honoring any selected `--source`. Missing,
inaccessible, unsupported, and malformed sources remain explicit limitations.
Do not claim that ChatGPT cloud can inspect a user's local device. Use supported
local readers or already authorized exports; never guess a private path.

When private recording is authorized, use `retrospective backfill --apply --json`
only when no reliable baseline exists; otherwise use
`retrospective run --apply --json`. Both reuse existing source fingerprints and
parser checkpoints. Do not clear state, create another processed-ID file, or
perform a full dry-run parse followed by the same full apply merely as ceremony.
A read-only request cannot establish a persistent baseline; state that limit.

Do not add `--review-eligible` to this manual procedure. That flag consumes the
existing scheduled deterministic review passes, which are not semantic review
completion. Do not install or change a scheduler. The existing two/three-pass
periodic policy remains unchanged; it does not require another deep reading of
an unchanged, already-completed manual snapshot.

## 2. Plan only pending semantic work

```bash
devrules retrospective conversation-review --plan --limit 20 --json
```

The plan is read-only and uses the existing ledger. Ongoing conversations stay
in the observing list. Codex active-store completion and quiescent sources enter
the provisional lane; archived Codex conversations and explicit-terminal
providers enter the formal lane. Sessions whose first request is a model-bridge
completion or a parent-agent task invocation are listed as skipped
(`machine-originated-session`); their intent belongs to the parent
conversation. It does not fetch transcripts or invoke a model. `counts` covers
the full selected index; lists are bounded, not silently complete. When
`nextAfter` is present, pass it unchanged as `--after <opaque-ref>` for the next
page, keeping the same source selection. The page size is not a completion
quota. Traverse every selected page; do not repeatedly work on a partial item
whose source limitation has not changed.

The plan distinguishes:

| Result | Action |
| --- | --- |
| No baseline or no indexed selected conversations | Establish or inspect the source baseline; do not claim successful empty absorption. |
| No prior formal semantic review | Review an archive-confirmed Codex snapshot or an explicit-terminal non-archive provider snapshot. |
| Provisional completion | Retain a bounded provisional review separately; it cannot close formal reflection or consume review passes. |
| Incomplete review | Resume from the prior private report and source references. |
| Changed source snapshot | Review new/changed evidence with necessary earlier context. |
| Unchanged complete semantic review | Skip deep analysis; preserve previous conclusions and decisions. |
| Source absent or inconsistent | Preserve history, report the limitation, and continue independent items. |

`sourceSnapshot` binds the native unit/conversation identity, fingerprint,
parser version, and source record count. It is not a new cryptographic
full-transcript or immutable-prefix guarantee. Never infer append-only content
from a growing count alone. An edit, branch, replacement, or unresolved source
order requires affected-context reinspection. A prior `throughEventRef` is an
opaque reference into the reviewed ordered evidence, not a byte offset.

When a fully inspected finding has no matching existing experience candidate
and its owner and improvement both conclude `no-change`, record it in
`processing.unlinkedFindings` with the finding ID and a brief reason. Keep
`processing.experienceLinks` empty when there is no genuine candidate match.
Every finding must appear in exactly one of these lists. An actionable
improvement still requires a real existing candidate; never borrow an unrelated
candidate merely to satisfy the review validator.

The `resume.reviewFile` is resolved only under the existing private
`conversation-reviews` directory. Reuse its bounded timeline, goals, owner
checks, and findings. If retention removed it, recover needed context from the
authorized source; do not erase the ledger or invent the missing conclusions.
A legacy unbound report is evidence to reconcile, not proof that a currently
observed snapshot was completely reviewed.
Checkpoint-backed plans retain the recorded adapter read/reflection ranges,
including gaps. When a legacy checkpoint's total counts summary turns instead
of adapter events, `resume.resumeReason` explains the mismatch and the plan
withholds its ranges and event cursor. Re-read the original ordered evidence;
do not continue after events that were merely counted. New adapter-event
reviews require `coverage.totalTurns` to equal `processing.eventCount`.
An indexed metadata-only conversation with zero records and events is
`no-retained-events`, not a request to repeat an unchanged source refresh.

## 3. Perform the semantic work, not just signal extraction

Obtain ordered evidence through the existing supported source adapter or host
thread reader. Paginate the chosen snapshot to exhaustion for a complete claim.
Use bounded redacted chunks with necessary overlap and reconcile the cumulative
steering/goal timeline. A keyword packet or the assistant's final summary alone
cannot establish complete coverage.

For each relevant goal revision, compare what the user expected with what the
Agent actually did: discussion, research, planning, implementation,
research-and-implementation, or review. Distinguish an actual mismatch from a
legitimate user revision or insufficient evidence. Connect:

```text
original intent and scope -> actual action -> observable result
 -> direct correction or approval -> changed action -> later result
```

Examine why the user was dissatisfied, not just whether a negative word occurs.
“继续” may be normal staged approval or a premature-stop symptom; the ordered
context decides. Long text, elapsed time, many calls, and user dissatisfaction
are not root-cause proof. Keep effective patterns and counterexamples too.
A probable cause stays probable. Do not invent a new problem or rule simply to
produce a finding; an evidence-backed effective pattern may use `no-change`.

Reconcile findings with the current rules, workflows, templates, route, tools,
project memory, prior candidates, accepted decisions, and relevant pending
changes. Distinguish missing guidance from missed activation, failed execution,
verification gaps, and project-specific facts. Reuse the existing candidate
fingerprint and promotion path instead of emitting the same improvement again.
Already approved in-scope implementation does not require another approval;
unapproved shared policy changes do not inherit authority from old messages.

Use only the already authorized host/model analysis surface and the existing
redaction boundary. This short request does not authorize an extra provider,
bulk raw-transcript upload, new model expense, credential access, or background
worker. If the semantic lane or source is unavailable, record what is pending;
a deterministic report cannot be relabeled as deep reflection.

## 4. Validate and commit one recoverable review

Use `templates/devrules/conversation-review-input.template.json` for the
existing review shape. Maintain its coverage accounting, chronological
interventions, goal revisions, causal status, current-owner audit, improvement
mapping, and privacy declaration. Add one `absorption` object:

| Field | Source and obligation |
| --- | --- |
| `sourceSnapshot` | Exact object from this work item's current plan; never manufacture fingerprints or source counts. |
| `previousReviewId` | Exact plan value, including an empty string for the first linked review. |
| `throughEventRef` | Final retained ordered event in the cumulative reviewed evidence. |
| `rereviewReason` | Empty for normal new/incomplete/changed work; concrete reason for intentionally revisiting unchanged completed work. |
| `intentAssessments` | One entry per reviewed goal; a complete review covers all goal revisions. |

Each intent assessment has `goalRevisionId`, `expectedMode`, `observedMode`,
`alignment`, a bounded `impact`, and `evidenceRefs`. Modes are `discussion`,
`research`, `planning`, `implementation`, `research-and-implementation`,
`review`, or `unknown`; alignment is `matched`, `mismatched`, `uncertain`, or
`user-revised`. References must resolve into this review, including direct-user
evidence. A Codex child task whose indexed source has a parent-session identity
may instead use `delegated-direction` for its parent-assigned scope when it has
no direct user turn. This is source-bound delegated intent, not a fabricated
user intervention or authority to adopt a shared change. Without that source
provenance, a child-only claim cannot close the review. A known observed mode
also needs action/outcome evidence, not just the request; use `unknown` when it
is unavailable. Uncertainty is valid; guessed
intent is not established fact.

Before saving, refresh the selected source through the existing incremental
run if source activity may have changed during reading. If the indexed snapshot
changed, re-plan and reconcile the affected evidence instead of relabeling old
analysis as current. A cumulative complete claim covers the observed snapshot,
not all future turns of an active thread. Partial acquisition remains `partial`.

```bash
devrules retrospective conversation-review --input <private-review.json> --dry-run --json
devrules retrospective conversation-review --input <private-review.json> --apply --json
```

Validation is cheap and does not repeat source/model analysis. The existing
lock serializes apply. The JSON and Markdown artifacts are written before the
state checkpoint; interrupted writes cannot advance coverage. Retrying the same
semantic input completes missing persistence and returns `current` when already
committed. A changed timestamp alone does not create another completed review.
Changed source or stale previous-review identity fails with a re-plan instruction.

Progress appends to `conversationLedger[unitRef].reflectionHistory` in existing
`state.json`; plan and status project that same history. Legacy `semanticReview`
is read-only migration input, retained without deleting prior bytes. Each entry
contains opaque references, snapshot metadata, coverage and review time, not the
transcript. Numeric adapter ranges and retained event cursors remain distinct;
missing legacy coordinates are not fabricated. Combined processing/absorption
inputs must agree and append only once. An append sequence orders new records
independently of supplied review timestamps. Invalid checkpoints stay visibly
unresolved; canonical-replica turnover alone does not repeat a completed version.
Scheduled pass history, candidate decisions, promotion, and implementation
status are not changed by this command. `progressLinked: false` explicitly
identifies a legacy report-only input, which cannot close a device-absorption
work item. Preserve legacy reports without claiming a retroactive migration.

## 5. Close the requested scope and keep improvement claims honest

Re-plan and reconcile completed, unchanged, partial, and unavailable items.
Do not loop on unchanged partial evidence or silently call a sample the whole
corpus. Finish independent work and report concrete unresolved source limits.
Repeated runs without new evidence should not repeat completed semantic work.

For an explicitly requested re-examination, target only the affected
conversation, with a concrete reason:

```bash
devrules retrospective conversation-review --plan --revisit <conversation-ref> --reason "new counterexample or explicit user review request" --json
```

This only selects work; the Agent must perform a new justified analysis and
carry its reason into the structured input. A date, elapsed interval, or a new
phrasing of the same conclusion is not by itself a reason to redo everything.

Use the existing memory/evolution owners for any authorized adoption. Separate
review completed, suggestion recorded, implementation delivered, verification
passed, and effect observed. A passing review validator establishes structure
and progress consistency, not truthful source acquisition, reasoning quality,
implementation success, or improved future Agent behavior.

Report the important lessons, necessary changes or justified no-change, and
remaining limits in plain language. Keep IDs, detailed evidence, commands, and
owner mappings private. The host end-to-end test must independently check that
brief requests actually reach this procedure; a prose selftest cannot prove
future model compliance or that an installed host loaded the current release.

## 6. Backlog catch-up

Use this lane only after the device has opted in to retrospective semantic
absorption and `retrospective status --summary --json` reports `unreflected`,
`partial`, or `changed` work. It is the historical catch-up lane of
`devrules-retrospective.md`, not another ledger, scanner, scheduler, or rule
promotion path; sections 1–5 above still govern each review.

### Outcome

Reduce the readable historical semantic backlog to steady-state incremental
work. A run succeeds only when it appends truthful private `reflectionHistory`
or proves that every selected item is currently unavailable. Source discovery,
coverage, quality, deterministic review passes, model call count, elapsed time,
and a generated report do not satisfy this outcome.

### Cadence And Stop Conditions

- Run the model-capable catch-up lane daily after the device's deterministic
  source refresh. Keep the user-facing digest weekly unless a failure, a
  high-consequence finding, or a user decision needs attention sooner.
- Plan the next bounded page with
  `retrospective conversation-review --plan --limit 20 --json`. Use `nextAfter`
  to continue across pages; never restart page one merely because one item is
  partial or unavailable.
- Select up to 20 distinct actionable conversations per invocation and work
  through the page, continuing after each applied review. One completed or
  partial item never satisfies a 20-item batch while other readable planned
  work remains. This is a throughput target, not permission to shorten
  evidence. If a long conversation consumes the available window, persist its
  honest partial review and resume cursor, then explicitly report the batch as
  unfinished rather than healthy or complete.
- Continue daily while actionable backlog remains. Enter steady-state only
  when `unreflected=0`, `partial=0`, and `changed=0` for readable sources.
  `source-absent` remains separately visible and cannot be called complete.
- If actionable backlog fails to decrease across three completed invocations,
  report a catch-up failure with the observed cause. Do not keep emitting
  healthy summaries or repeat unchanged work.
- A missing or stale OS-generated semantic request is a handoff fault, not a
  reason to idle the model lane. Read current status and plan directly, keep
  processing safe local items, and report the handoff fault separately.

Formal backlog consists only of archive-confirmed Codex conversations and
explicit-terminal conversations from providers without archive support.
Provisional work is counted separately and runs after formal changed, partial,
and unreflected work. It never reduces the formal backlog or consumes formal
review-pass limits.

### Selection And Fairness

Select in this order:

1. changed snapshots whose prior conclusion may now be stale;
2. partial reviews that can make new progress;
3. completed conversations containing direct user correction, failed or
   blocked execution, rework, or an outcome mismatch;
4. recent completed and otherwise-unreflected development conversations;
5. the oldest remaining readable backlog.

Reserve part of each run for the oldest backlog so recent high-signal work
cannot starve history indefinitely. Ongoing conversations remain observing.
An empty, probe-only, duplicated-instruction, or request-only record still
receives an evidence-backed disposition: close it quickly as no-change when the
ordered evidence supports that conclusion, or retain partial/unavailable. Do
not silently discard it and do not spend a full deep-review budget inventing a
lesson that is not present. Count probe-only no-change reviews separately from
substantive reviews. Prioritize readable substantive items; easy liveness
checks must not mask a stalled experience backlog. If no substantive item is
readable, record why
before filling the remaining slots with probes.
An archived Codex child whose task payload is unavailable and whose parsed
source has no direct-user intent is `delegated-intent-unavailable`, not an
ordinary readable work item. Preserve it in the unavailable count until an
authorized host reader or source adapter can recover the actual task contract;
an assistant `NEW_TASK` header or encrypted payload is not sufficient to mark
semantic completion. Continue to the next readable item in the batch.

### Semantic Review Contract

For every selected development conversation, exhaust the supported ordered
evidence required by sections 3 and 4 above. Reconstruct:

```text
user goal and scope -> agent actions -> observable result
 -> correction or approval -> changed action -> later result
```

Identify effective patterns as well as failures. A final answer, keyword pack,
tool count, deterministic candidate, or generated summary alone is not enough.
Validate each private review with a dry run before apply. Complete claims cover
the selected source snapshot; partial claims preserve the exact resume point.

### Self-iteration Reconciliation

Every problem finding must be compared with the current rules, workflows,
templates, routing, tools, accepted decisions, and already-open candidates.
Classify the cause before proposing change:

- missing owner or missing contract;
- correct owner but missed routing or activation;
- correct guidance but failed execution;
- verification or evidence gap;
- project-specific fact rather than shared guidance;
- already prevented by the current system;
- insufficient evidence.

Prefer fixing activation, enforcement, verification, or the existing canonical
owner over adding synonymous prose. If the current system already prevents the
problem, record `no-change` and do not ask the user to adopt it again. Cluster
recurring evidence under the existing candidate fingerprint. A single severe
incident may justify a candidate, but severity and causal evidence must be
explicit. Historical frequency alone does not prove the current system still
needs modification.

Semantic review records the lesson privately. Shared rules or remote systems
change only after the user accepts the specific proposal under the existing
retrospective decision and delivery workflow. After delivery, later
conversations must be checked for recurrence or improvement; implementation is
not effectiveness proof.

### Convergence Evidence

At the start and end of each invocation record only content-free counts:

- actionable pending;
- complete, partial, changed, unreflected, and source-absent;
- this run's newly complete and newly partial reviews;
- oldest selected backlog age or ordering position;
- newly clustered proposal/no-change counts.

Also reconcile selected, attempted, completed, partial, unavailable, and
unattempted item counts for this invocation. Attempted must equal completed
plus partial plus unavailable; selected must equal attempted plus unattempted.
An invocation with fewer than 20 attempted items
while at least 20 readable items remain is unfinished unless the record shows
which long item consumed the available window. Never convert an unfinished
batch into `DONT_NOTIFY` or a successful 20-item claim.

The weekly digest reports the delta and the remaining work. Never forecast
completion from a fixed batch size without accounting for incoming volume,
partial work, and unavailable sources. Catch-up is complete only from the
ledger state above, not from effort, runtime, or a successful scan.
