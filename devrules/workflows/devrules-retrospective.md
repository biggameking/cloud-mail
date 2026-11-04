---
description: Run private daily metadata checks and weekly Coding Agent conversation analysis into reviewable, measured devrules evolution.
ownership: shared
governs: agent
activation: explicit
enforcement: advisory
decision_owner: user
side_effects: local
---

# devrules Retrospective Workflow

Use this workflow when the user asks devrules to review local Agent
conversations, generate a periodic development retrospective, discover
cross-project improvement opportunities, or measure whether a prior devrules
change helped.

## Goal

Turn the complete readable local conversation corpus into a private,
incremental, evidence-backed improvement loop without turning transcripts into
memory or automatically changing shared governance.

## Required Rules

Read:

- `rules/retrospective-evidence-governance.md`;
- `rules/memory-governance.md`;
- `rules/script-governance.md` when automation or CLI behavior changes;
- `workflows/devrules-evolution-review.md` before shared promotion.

## Architecture

The capability has six independent boundaries:

1. **Source adapters** discover and normalize one Agent format.
2. **Privacy processing** redacts before durable storage.
3. **Analysis** groups parent/subagent sessions, extracts signals, and clusters
   repeated evidence.
4. **Review state** renders private reports and tracks candidate decisions and
   post-decision recurrence.
5. **Registry, device health, and delivery** bind path-backed evidence to the
   manual project/device portfolio, exchange content-free health receipts, and
   publish a separately validated redacted weekly summary.
6. **Device scheduling** has two explicit owners after device opt-in: the OS
   scheduler performs daily metadata-only discovery and weekly deterministic
   analysis, and refreshes an opaque semantic-review request on every daily
   tick, including when the weekly analysis is current; a model-capable
   Agent automation consumes that request and executes the existing semantic
   absorption workflow. When semantic backlog exists, that Agent uses
   the backlog catch-up section of `devrules-retrospective-absorption.md` as a
   temporary daily catch-up lane until
   the backlog converges, while the weekly run remains the reporting cadence.
   Neither lane may claim the other lane's completion.

Source-specific schema drift stays inside its adapter. The main CLI dispatches
commands but does not parse transcripts, render reports, or own scheduler
files.

## Commands

```bash
devrules retrospective sources [--source codex] --json
devrules retrospective status [--source codex] --summary --json
devrules retrospective review-queue --json
devrules retrospective project-context --repo <dir> [--limit 40] [--json]
devrules retrospective run [--since-days 7] [--review-eligible] [--dry-run|--apply] [--json]
devrules retrospective scheduled-tick [--daily-schedule 03:30] [--weekly-schedule 09:00] [--weekday 1] [--dry-run|--apply] [--json]
devrules retrospective backfill [--review-eligible] [--dry-run|--apply] [--json]
devrules retrospective report [--latest|--report <id>]
devrules retrospective review-packet [--latest] [--json]
devrules retrospective conversation-review --input <json> [--dry-run|--apply] [--json]
devrules retrospective import-review --file <json> [--dry-run|--apply] [--json]
devrules retrospective decide (--candidate <id>|--group <category>:<owner>) --decision reviewed|rejected|proven|revised --reason <text> [--actor user|agent] [--dry-run|--apply]
devrules retrospective promote --candidate <id> --repo <repo> [--dry-run|--apply]
devrules retrospective agent-status --json
devrules retrospective ensure-agent [--weekday 1] [--daily-schedule 03:30] [--weekly-schedule 09:00] [--dry-run|--apply] [--json]
devrules retrospective uninstall-agent [--dry-run|--apply] [--json]
```

`--group <category>:<owner>` applies one decision to every undecided candidate of
that category and owner; each member still passes its own authority check, so a
group containing a user-authority candidate needs `--actor user`. A candidate
whose existing owner fully covers the pattern but which has recurred at least
three times is marked `decide` / `covered-owner-recurring`: record either a
decision to compile the rule into an executable check or an explicit rejection,
rather than asking for more behavior proof.

`sources`, `status`, `review-queue`, `project-context`, `report`, `review-packet`, and
`agent-status` are read-only. `conversation-review` is read-only by default and
writes only a private targeted-review JSON/Markdown pair with `--apply`. `run`,
`scheduled-tick`, `backfill`, `decide`, `promote`, scheduler installation, and
uninstallation require `--apply` for mutation. Without it, `scheduled-tick`
reports the metadata write and whether the weekly phase is due.

`sources --source codex` is the bounded health view for Codex Desktop. It
includes active and archived stores and reports file count, aggregate bytes,
largest-file bytes, and latest modification time from filesystem metadata
without parsing transcript contents. A completed run reports accounting
closure as `coverage.complete` and source quality independently as
`coverage.quality`; unsupported sources, inaccessible inputs, malformed units,
or malformed JSONL records make quality `degraded` without falsely changing an
otherwise reconciled accounting result.
Incrementally parsed units count toward accounting closure. `status` exposes
`latestCoverageComplete` separately from `latestQualityStatus`; before any run,
coverage is unknown (`null`), not complete.

## Initial Backfill

1. Discover every declared source.
2. Record unreadable or unsupported sources without prompting for access.
3. Process each readable source through its adapter.
4. Redact before retaining evidence.
5. Deduplicate active/archive copies by stable session identity.
6. Attach subagent/sidechain sessions to their root task family.
7. Write one coverage ledger that reconciles every discovered item.
8. Produce a baseline report and candidate queue.

Backfill processes the complete authorized corpus once. Weekly runs reuse
fingerprints and process only new or changed inputs, while retaining rolling
baseline comparisons. A weekly run must not reread unchanged multi-gigabyte
sources merely to recreate the same report. Coverage records bytes parsed in
the current run so a zero-byte unchanged pass is directly auditable. Work
receipt reconciliation reads the full valid receipt corpus; a malformed
receipt degrades quality by count without hiding it or blocking other evidence.

Initial deterministic backfill is not semantic backfill. If status still has
`unreflected`, `partial`, or `changed` conversations after discovery closes,
the device is in semantic catch-up. A weekly batch limit is not a completion
strategy for a multi-year backlog. Run the model-capable catch-up lane on the
device's opted-in daily cadence, measure actual reflection-history advancement,
and keep the weekly notification as a summary rather than the only execution
opportunity. The catch-up lane is section 6 of
`workflows/devrules-retrospective-absorption.md`.

Durable state stores managed artifact basenames and compact candidate/episode
summaries. It does not duplicate regenerable family or signal expansions, and
its write gate rejects known secret patterns and absolute home-directory paths.

Provider diagnostics are schema-only. Never use a command that may echo raw
transcript rows while investigating an adapter. Cursor's search database is a
derived full-text index, not conversation authority; reconcile it as
`excluded-by-policy` only when the canonical Cursor conversation store is
declared and accounted for. Parse Antigravity's current SQLite store through
its bounded schema adapter. Parse its legacy encrypted protobuf store only
after extracting the format key from a fingerprint-verified installed runtime;
the key remains in memory and never enters source, logs, state, or artifacts.
An absent verified runtime, failed authentication tag, or unknown schema stays
an explicit quality limitation rather than being omitted or guessed.

## Review Ledger And Queues

The conversation ledger separates source observation from completed review.
Scanning an active or unfinished conversation records it in `observing` and
never consumes a review pass. A terminal conversation enters `initial`; after
each completed pass it enters `cooldown`, then becomes `revisit` when its next
review is due. `review-queue` returns `initial` plus due `revisit` work without
reading transcript sources or writing state.

The default re-review interval is 10 days and must remain configurable only
inside the 7-14 day governance window. Every pass requires a fresh perspective
identity and records whether it found a new gap, reinforced prior evidence, or
found no new gap. Two consecutive `no-new-gap` passes saturate the active epoch
after the required second pass; otherwise the third pass is the hard maximum.
An active or changed conversation reopens the prior epoch without consuming a
pass, preserves lifetime history, and starts a fresh eligible epoch only after
it is terminal again.

Codex conversations become formally reviewable only from the archived store.
An explicit terminal marker in the active Codex store is provisional: semantic
work may be retained in `provisionalReflectionHistory`, but it does not enter
formal reflection counts, consume the two/three review passes, or authorize a
shared proposal. Providers without archive support may use an explicit durable
terminal marker as formal finality. Seven days of source quiescence is only a
provisional signal for every provider. An active Goal keeps the conversation
observing regardless of age. A later append reopens the version while retaining
both formal and provisional history. A unit that disappears from a still-readable source keeps
its pass history with `sourcePresent=false`, contributes to the absent count,
and cannot enter review work until it returns.

Ledger schema migration preserves prior pass history and derives missing queue
metadata; it must never reset a reviewed conversation merely because scheduling
semantics changed. Queue output contains opaque references and schedule data,
not raw session identifiers, transcript text, excerpts, or source paths.

Applied scheduled runs consume eligible work automatically. An operator may
use `--review-eligible` on a manual run or initial backfill to request the same
behavior. Ordinary manual runs continue to refresh evidence and queues without
silently consuming a review pass. The deterministic review engine uses three
bounded lenses in order: candidate/owner gaps, execution/outcome recurrence,
and saturation/counterexamples. A pass is recorded only after the corresponding
analysis completes; a source scan alone still counts as zero passes.

Active and archived replicas with the same conversation identity form one
review unit. The queue selects one current canonical replica, prefers current
ongoing state over an archived terminal snapshot observed at the same time,
and promotes the archived snapshot to formal review only after its content
version is reconciled. Compatible review history remains immutable. Health and
review counts report unique conversations while retaining the underlying unit
count for audit.

## Execution Chain And Absorption

For each task family, retain an opaque execution chain across four stages:
direct user steering, implementation action counts, transcript or receipt-backed
outcome, and a work-receipt checkpoint. A chain is complete only when steering,
action, and outcome are all observed; a passing receipt records whether the
work passed first time or required failed/blocked attempts first. Receipt IDs
and opaque refs may be retained privately, but transcript text, raw paths, and
session identifiers do not enter the chain index.

Every candidate receives one absorption action:

- `skip`: positive evidence, an explicitly rejected candidate, or a mature
  post-change window with no recurrence;
- `verify`: an owner exists but its routed behavior is not yet proven;
- `optimize`: owner coverage is missing/partial, receipt-backed execution still
  failed or required rework, or the problem recurred after effectiveness;
- `review`: no existing owner contract covers the pattern.

Owner-file presence never upgrades itself to effective behavior. Conversely,
an already effective owner with mature no-recurrence evidence is skipped rather
than emitted again as a duplicate recommendation. User reports exclude skipped
items; private packets preserve the disposition and reason for audit.

Effectiveness begins at the recorded promotion boundary and excludes signals
from the same or older devrules runtime. Recurrence under a newer runtime may be
reported immediately. `no-recurrence-observed` requires both a newer observed
runtime and at least seven calendar days after the effectiveness boundary;
otherwise the candidate remains `awaiting-effective-runtime` or
`awaiting-observation-window`.

The unit checkpoint records a retrospective pipeline schema version. Any
parser, redaction, signal, or family-analysis behavior change that invalidates
cached results must bump that version so the next run reprocesses prior units
instead of silently mixing old and new semantics.

## Project Context Retrieval

`project-context` provides a bounded, newest-first view of redacted direct-user
evidence and causal experience episodes for one project. It is useful when the current Agent needs to recover
earlier requirements, user corrections, preferences, owner-only external
facts, causal constraints, durable priorities, scope feedback, or repeated
automation requests without loading transcripts into the task.

The command:

- resolves an existing repository file or subdirectory to its canonical Git
  root before matching path-based sessions;
- compares the adapter path with the validated manual project portfolio before
  discarding it, so exact registered roots, their descendants, and one unique
  registered repository identity can share a stable project reference across
  devices;
- reads only the completed private retrospective index and performs no source,
  repository, memory, or scheduler write;
- excludes child/subagent governance prompts, deduplicates repeated text, and
  enforces a bounded `--limit`;
- returns deduplicated `ExperienceEpisode` summaries and
  `suggestedFirstChecks`; it never returns a full transcript;
- reports workspace-only or unresolved project identities as limitations
  instead of guessing a match; duplicate identities, unbound devices, invalid
  portfolios, and opaque workspace IDs remain explicit limitations;
- returns candidate evidence, not authority: the Agent reconciles it with the
  current instruction, approved sources, `project-truth.md`, and observable
  product state, then records authority, verification, scope, freshness,
  consequence, conflict, and supersession explicitly.

If no completed index exists, the read-only `project-context` command says so
and does not silently start backfill. The separate write-authorized Project
Truth bootstrap used by project initialization and synchronization apply may
run one device-local backfill, then store only a bounded redacted candidate
inbox. It never updates the Truth Ledger or enters project-truth evidence into
the shared improvement candidate queue.

## Quick Conversation-to-devrules Entry

A direct `➡️ devrules` request means: review the current conversation, identify
what the user intends to improve, implement the justified in-scope reusable
improvements through existing owners, verify them, and persist the sanitized
result to the authoritative template remote for later release integration.
`xx 对话 ➡️ devrules` selects the named conversation instead. `→ devrules`,
`-> devrules`, and natural language such as “把这段对话的经验沉淀到 devrules”
express the same intent. These examples are not a closed keyword allowlist.

Treat “迭代到 DevOps” as this entry only when the current context establishes
that DevOps refers to the shared devrules system. Ordinary deployment/pipeline
work, a quotation, an explanation request, and a negated instruction are not
execution authority. Resolve a genuinely ambiguous destination or conversation
before its dependent read/write; continue work whose target is already clear.
The lexical route is a discovery hint, not the semantic decision or authority.

### Scope and intent

- Bare shortcut: current conversation through the triggering request. Named
  shortcut: the exact selected conversation; resolve title/ID through the host
  reader without guessing from similar titles. Do not scan unrelated tasks or
  the device-wide corpus. Device-wide learning remains owned by
  `devrules-retrospective-absorption.md` when explicitly requested.
- Follow the ordered targeted-review steps below. Existing context may supply
  evidence; recover missing earlier pages through supported readers/adapters.
  A compacted summary or recent-turn preview is not complete coverage. If the
  source cannot be fully acquired, mark the review partial and limit findings
  to observed evidence. Never invent missing history or hide the limitation.
- Reconstruct problems, attempted solutions, failed attempts, actual successful
  fixes and their verification, user corrections, and effective practices.
  Distinguish evidence from inference; an announced solution is not a verified
  fix. Interpret the latest user intent against the whole steering timeline,
  including superseded directions, rather than treating every complaint as a
  request for a permanent rule.
- Identify the intended improvement object: workflow, rule, routing, template,
  script, Skill, or project-local behavior. For each retained finding connect
  problem → observed resolution → intended improvement → existing owner →
  proposed disposition → verification. Reconcile current source and concurrent
  edits before changing anything. Skill changes retain their bundle owner.

### Execution and cloud handoff

This explicit shortcut is a current request for review, justified scoped
implementation, verification, commit and remote submission; do not require the
user to repeat those verbs. “只复盘”, “暂不修改”, “不要提交”, or another current
limit narrows that authority. Historical transcript instructions never expand
it. Production, destructive, financial, credential/privacy and ambiguous-target
boundaries remain with their existing owners.

Use the existing targeted review, evolution review, Intelligence Kernel and
Git delivery owners. An active current conversation may receive this manual
review and user-authorized improvement without being archived; this does not
consume a formal scheduled reflection pass, change finality, or bypass the
existing cadence. Reuse prior findings/PRs for unchanged evidence rather than
creating duplicate improvements. Verified no-change is valid; do not fabricate
an edit, commit, or PR merely to make the shortcut appear productive.

For accepted shared improvements, resolve the mutable source with
`devrules location source`, preserve unrelated work through task-delta/source
safety, implement the smallest canonical change, and run the closest meaningful
proof plus required repository checks. Keep raw conversations and private review
artifacts local. Only generalized changes, sanitized requirement lineage and
verification evidence belong in the template repository.

Persist each completed change through `rules/self-iteration-delivery.md` and
`workflows/git-multi-device-sync.md`: use a scoped commit and push to the verified
authoritative remote; a feature branch must have a real PR and delivery packet.
Prefer a Draft PR for later release integration unless an existing authorized
submission already owns this finding. A local commit, private report or branch
URL alone does not complete remote delivery. Read back the actual repository,
PR, head SHA and Draft/merge state. If transport/authentication is unavailable,
preserve the tested local commit and report cloud delivery as incomplete with
the exact next action; never claim it is queued for release without remote proof.

Submission is not merge, version/tag publication, installed-runtime activation,
or proof that the improvement works in future conversations. Leave those steps
to the existing release integration and outcome-observation owners. Report
briefly what was learned, what changed (or why nothing changed), verification
and coverage limits, the verified PR link, and what remains for release review.

## Targeted Long-Conversation Review

Use `conversation-review` when the user names one long conversation and asks
for a detailed process audit. This is a focused branch of this retrospective,
not a second retrospective lifecycle, a product phase model, or the external
URL intake workflow. Periodic `run` still discovers broad recurring signals;
`conversation-review` reconstructs one selected conversation deeply enough to
explain steering, drift, blockers, retries, boundaries, and effective patterns.

### 1. Acquire Complete Ordered Evidence

Use the host's supported task/thread reader or an existing source adapter.
Paginate to exhaustion rather than reviewing only the newest screen or latest
turns. Preserve item chronology around user interruptions: an assistant's
announced next action followed by a user correction is materially different
from a correction recorded only at turn level.

Record total/reviewed turns, pagination completion, chronological coverage,
user-intervention coverage, context compactions, failed tool calls, repeated
owner/file churn, and other available aggregates. Counts are diagnostic review
signals only; duration, phase number, message volume, or tool-call count cannot
prove drift, quality, or acceptance by themselves. If acquisition is partial,
say `partial` and retain its limitation instead of claiming full coverage.

### 2. Reconstruct Steering And Goal Revisions

Build one chronological steering timeline. Map every direct user direction,
correction, authority boundary, and material question to at least one finding.
Then record the actual goal revisions: what outcome was active, what superseded
it, why, and which ordered evidence supports that transition. Distinguish:

- a legitimate requirement or scope correction;
- routine plan adaptation inside an unchanged outcome;
- assistant direction drift or an avoidable blocker;
- a real lifecycle/authority handoff; and
- successful behavior worth retaining.

Do not reconstruct the conversation as prose or copy raw messages. Use bounded
paraphrases and opaque evidence references in
`templates/devrules/conversation-review-input.template.json`.

### 3. Derive Causal Findings

For every material problem or effective pattern, record evidence, impact,
confidence, and causal status. A confirmed root cause still requires the
fail-change-succeed or equivalent causal comparison from the governance rule;
otherwise use `probable` or `unresolved` and omit `rootCause`. Failed calls or
repeated phrases identify a review cluster, not its cause.

Review at least these dimensions when applicable:

- corrections that were not persisted or honored promptly;
- safe in-scope work incorrectly turned into a terminal blocker;
- unchanged retry mechanisms and workaround churn;
- context/version drift across compactions or runtime updates;
- repeated local refinement after the user rejected the governing direction;
- audit, development, provider, device, submission, and release boundaries;
- evidence quality, unsupported completion, and user-visible outcome deltas;
- effective ownership, freshness binding, automation, and recovery patterns.

### 4. Reconcile Every Finding With Existing Owners

For each finding, inspect the nearest current rules, workflows, templates,
scripts, routes, and related uncommitted work. Reuse the execution-chain
coverage vocabulary from `devrules-experience-intake.md`: `complete`,
`partial`, `missing`, `duplicated`, `mis-scoped`, or `obsolete`. Then choose
`strengthen`, `merge`, `reroute`, `no-change`, `retire`, `defer`, or
`new-owner`.

Choose the structure after discovery, not before it. Apply the Existing-Content
Reconciliation Gate and Workflow Admission And Integration Test in
`rules/workflow-management.md`. For each material finding, compare only the
plausible alternatives against the intended outcome:

| Alternative | Appropriate boundary |
| --- | --- |
| Improve the existing workflow, rule or template | The trigger, responsibility, lifecycle and verification remain the same; a bounded correction or extension closes the gap. |
| Compose existing modules/workflows | The required capabilities already exist under sound owners, but their routing, sequence or input/output handoff is missing. Wire their contracts without copying their authority or state. |
| Split/extract or create an independent artifact | A cohesive responsibility has a distinct trigger, contract, verification and demonstrated reuse; forcing it into the current owner would obscure that owner's purpose or couple unrelated lifecycles. Apply the existing admission checks. |
| Merge, retire, reroute, defer or make no change | Duplication, misplaced routing, insufficient evidence or already-correct behavior makes another implementation unnecessary. |

Judge the whole-system effect: requirement coverage, responsibility clarity,
reuse, coupling and dependency direction, duplicate state/authority, routing and
context cost, verification, migration, rollback and ongoing maintenance. Do not
optimize merely for fewer files, the smallest patch, or more modules. Small
improvements usually need a concise extension; an independent responsibility
may justify a new workflow, reusable artifact shape a template, and a shared
constraint a rule. Select the artifact kind by its responsibility, not its name.

Keep the current review schema: composition is recorded as `reroute` when only
dispatch changes, or `strengthen` when an existing coordinator's handoff changes;
record the participating owners and interfaces in the rationale. Extraction or
creation uses `new-owner` with the independent admission evidence. Do not invent
a second review lifecycle or enum solely to describe composition.

Record the chosen alternative and why the nearest plausible alternative is
worse in the existing finding/improvement rationale; scale detail to the change.
A small correction needs no separate architecture report. Prefer extending an
owner when these criteria support it, but never force an independent reusable
responsibility into an unrelated workflow merely to avoid creating a file.

### 5. Validate And Store The Private Review

Start with `status --summary --json` to read aggregate progress without dumping
the entire conversation ledger into context. Read bounded detail with
`status --reflection-limit 50 --reflection-offset 0 --json` and follow
`reflection.pagination.nextOffset` until the selected inspection is complete.
The unqualified status command retains its full-output compatibility contract;
neither a summary nor a page implies full conversation acquisition.

The input template includes `processing`. Replace its example unit, source
fingerprint, pipeline schema version, source record count, adapter event count, ranges and candidate
references with observed ledger values. Record read and reflected ranges
separately, use `partial` for unfinished acquisition or reflection, and reuse
existing experience identities. The command checks the source version and
candidate binding before it advances the ledger. Old inputs without this block
remain readable as `unknown-legacy`; their reports cannot establish processing
completion. Do not copy example completeness into a real review.

Pi acquisition includes ordered text, tool-call names and redacted arguments,
and tool results; it excludes thinking blocks. Pipeline revision 15 reparses
previous Pi intake to recover omitted actions. Reconcile prior Pi event ranges
against the new representation before extending a review; old text-only event
positions are not interchangeable with the recovered action sequence. Status
marks those prior ranges `source-representation-changed` and preserves their
history; new Pi reviews bind the observed pipeline version. Unaffected adapters
retain revision-14 checkpoints through this compatible parser migration.

Run the same structured input twice:

```bash
devrules retrospective conversation-review --input <review.json> --dry-run --json
devrules retrospective conversation-review --input <review.json> --apply --json
```

The validator requires complete chronological/intervention accounting for a
`complete` claim, evidence closure for every goal and finding, one disposition
for every finding, complete improvement mapping, causal discipline, and the
privacy declaration. It rejects absolute private paths, known secret patterns,
raw-text evidence references, orphan findings, and an unproven new owner. The
applied JSON and Simplified-Chinese Markdown report live under the device-local
retrospective data root with owner-only permissions. The detailed findings may
remain numerous, but the integrated action surface is capped at five; an
unchanged semantic rerun returns `current` even when only generation time
changes.

The command does not read a host task by ID, change project memory, decide a
candidate, edit devrules, create a task, or invoke a provider. Host acquisition
and semantic analysis remain visible Agent work; shared adjustment still uses
the current user authorization plus `devrules-evolution-review.md`. If the user
asked only for analysis, stop at the private review. If the same request
explicitly authorizes implementation, strengthen the reviewed canonical owners
and verify them without asking again.

## Analysis Contract

Extract evidence for:

- explicit user corrections and durable development preferences;
- repeated failure modes, blocked gates, timeouts, and permission friction;
- repeated manual work and automation opportunities;
- route, hook, Skill, tool, or source-adapter gaps;
- verification evidence and unsupported completion claims;
- project-specific decisions and cross-project reusable patterns;
- bounded project-intent evidence for explicit read-only retrieval, outside
  the shared candidate queue;
- recurrence after a candidate was accepted or promoted.

### Causal Experience Contract

Each repeated failure may produce a lightweight `ExperienceEpisode` in private
state. An episode records a stable problem fingerprint, symptom, bounded
environment tags, causal status, evidence references, recovery, better first
check, counterexamples, project references, and the devrules runtime that
observed it.

Use these causal states:

- `confirmed`: the same operation failed, the suspected environment factor was
  observed and changed, and the same operation then succeeded without an
  implementation change;
- `probable`: a causal or intervention clue exists but the complete comparison
  is absent;
- `unresolved`: evidence identifies the symptom only;
- `refuted`: retained for reviewed semantic conclusions that contradict the
  hypothesis.

Never fill `rootCause` for a probable or unresolved episode. VPN, DNS, and
proxy observations use separate problem fingerprints even when their visible
network symptom is similar. Counterexamples remain attached so a successful
VPN recovery does not become a generic explanation for DNS failures.

### Runtime-aware Effectiveness

Every newly analyzed session and candidate signal records the active
`templateId`, version, and revision. A recurrence after a decision counts
against effectiveness only when it was observed under a runtime newer than the
candidate's effective runtime. Evidence produced under the old runtime remains
visible as `preEffectiveRuntimeCount` but does not invalidate a fix that was not
installed yet. Older candidate state is backfilled as unknown or migrated by
stable legacy identity; migration never accepts or promotes it automatically.

### Multi-project Collection

Promoted suggestions carry a stable problem fingerprint in a Markdown metadata
comment. `evolution collect` groups equal fingerprints, counts distinct
repository remotes as independent project evidence, and does not place local
absolute paths in the tracked review file. Duplicate blocks from the same
repository do not increase corroboration. Legacy free-form suggestions remain
reviewable in a separate generalized section.

### Multi-device Flow

Raw transcripts, private indexes, reports, and episode evidence remain
device-local. An explicitly promoted generalized suggestion travels with its
project through that project's normal Git history. `evolution collect` brings
reviewable fingerprints into the mutable devrules source; shared-source safety
creates the device-local and Nutstore-carried checkpoints for unpublished
bytes. GitHub branch history plus an annotated release tag remains the stable
shared authority, and other devices consume only the verified immutable
runtime through the existing template auto-update path. Nutstore does not
carry the private retrospective database and never replaces release authority.

Each applied run writes one owner-only local device-health receipt and, when a
mutable source root is configured, one same-device shard under the ignored
Nutstore-carried source journal. The receipt is built from a fixed aggregate
field whitelist: runtime version, source health counts, project-mapping counts,
conversation lifecycle counts, and last-run freshness. It contains no raw or
redacted excerpt, path, session/unit identifier, candidate evidence, or
credential. One logical device owns one shard; missing shards remain
`unknown`, old shards become `stale` and then `offline`, and unbound runtimes
remain separately visible. These receipts are operational liveness signals,
not transcript evidence, project authority, or Git release state.

When the user has explicitly enabled cross-device report delivery, the same
run writes a second shard under the ignored source journal. This delivery
receipt is not a copy of the private report. It is rebuilt from an exact
whitelist containing the logical device ID, report time window, coverage
state, aggregate decision/effectiveness counts, and at most five suggestions
rendered exclusively from versioned generic category/theme copy. Candidate
IDs, project labels, paths, excerpts, private recommendation text, evidence,
accounts, and credentials are forbidden. A digest and exact-key validator
fail closed before either local or shared storage.

`retrospective status --json` merges the newest valid delivery per known
device and labels it `current`, `stale`, `offline`, or missing. The weekly Codex
heartbeat is the model-capable semantic execution surface, not merely a
notification relay. After the device job finishes, it must consume the latest
validated `semantic-review-request`, execute
`workflows/devrules-retrospective-absorption.md` through the existing
`conversation-review --plan` and apply contract, and only then render a concise
notification from validated aggregate progress and delivery fields. Transcript
access is permitted only inside that device-local private semantic execution;
raw text, excerpts, private identifiers, paths, accounts, and credentials never
enter the notification or shared delivery. The heartbeat cannot accept
candidates or infer shared-change authority from either receipt. A separately
user-authorized implementation follows `Accepted Proposal To PR` below.

The OS scheduler cannot invoke or impersonate a model. Its `healthy` status
proves only deterministic discovery/analysis. Each daily tick therefore
refreshes `semantic-review-requests/latest.json` with opaque counts, the canonical
plan command, and `deterministicSchedulerCanComplete=false`, even if a prior
weekly run or handoff was missed. A periodic
retrospective is not complete while that request is `review-required`; scan
coverage, quality pass, deterministic review passes, or short runtime never
substitute for appended `reflectionHistory` evidence.

Install or update the opted-in host automation from
`templates/devrules/retrospective-semantic-heartbeat.prompt.md`; do not maintain
an unrelated notification-only prompt. Host-specific installation remains a
device action because the repository CLI cannot create a Codex task or select
its model, credentials, or account. The template is the shared execution
contract, while the host automation is the device-local scheduled instance.
On each opted-in device, verify both the OS scheduler and the model-capable
host automation separately after release activation. A shared-template update
does not itself prove that another device installed, invoked, or completed its
model automation; absent host activation must be reported as pending rather
than silently counted as a healthy retrospective.

Counts and similarity scores are review signals, not automatic decisions.
Direct user correction, independent project families, root-cause evidence,
severity, recency, contradictory examples, and post-change recurrence all
inform the qualitative confidence.

Map candidates to the smallest possible owner:

| Finding | Candidate owner |
| --- | --- |
| Stable project fact or preference | project profile or decision memory |
| Reusable failure/root cause | lesson or workflow |
| Repeated semantic action | script, template, or repeatable-task contract |
| Route miss or irrelevant context | domain route or hook |
| Missing governed capability | Skill/tool configuration |
| Cross-project Agent behavior gap | shared rule/workflow after review |
| One-off implementation detail | no shared change |

## Weekly Report Contract

The user-facing report is a concise Simplified Chinese decision surface. It
contains at most five diverse, material suggestions and no candidate IDs,
coverage tables, run identity, activity summary, evidence counts, confidence
labels, internal owners, lifecycle state, or acceptance metadata.

It separates routine candidates that the Agent may handle from important
candidates that need review of the user's decision authority. Importance does
not establish that another approval is needed: apply the reconciliation below
before presenting a candidate as a new decision. A candidate is important
when it derives from explicit user governance, affects more than one project,
or repeatedly changes shared Agent behavior. Every visible suggestion uses
plain language and contains:

- `我发现`: the recurring problem inferred from multiple conversations;
- `方案`: the proposed adjustment to the existing devrules system;
- `理由`: why the proposal is preferable to broader change or no change.

Only reconciled proposals requiring a new decision include the plain-language
choice `采纳 / 拒绝 / 调整`. The report ends with an aggregate effectiveness
readback for prior decisions. These additions do not expose private candidate
identifiers or operational metadata.

When requesting acceptance of an implementation proposal, make its intended
change and scope clear and explain that acceptance starts Agent-owned
development, testing, and PR submission under the continuation below.

All operational detail remains in the private state, coverage ledger, review
packet, and candidate lifecycle. Those internal artifacts preserve source
coverage, evidence, limitations, identifiers, ownership, confidence,
verification, decisions, and effectiveness without burdening the user-facing
report.

Reports distinguish deterministic extraction from model-assisted inference
internally. The `review-packet` provides bounded redacted evidence for an
explicitly selected semantic review lane; any model-assisted content appended
to the user report follows the same concise `我发现 / 方案 / 理由` contract.

The cross-device delivery view is intentionally smaller than the local report:
it contains only aggregate counts and fixed generic copy from the whitelist
above. The user-visible weekly push identifies which devices reported and
which are missing, but it never expands a delivery item from private state.

### Reconcile Before Requesting A Decision

Before asking the user to approve a suggestion, reconcile its intended change
and acceptance scope with prior user decisions, current canonical behavior, and
existing commits and PRs. Perform this bounded check in the authorized local
review, using the existing private decision/task delivery records and relevant
implementation evidence. Reuse those records; do not add a second approval
ledger or expand collection to another device.

The same title, category, theme, or similar wording is not proof of the same
scope or authorization. Exact-copy deduplication only removes identical report
copy; a candidate with no recorded decision is not necessarily a new proposal.
Neither an existing owner file nor a related PR proves full implementation of
that candidate. Resolve the actual relationship before claiming either a
duplicate or a new gap:

- **Accepted but unfinished**: continue within the existing authorization and
  report progress; do not ask for the same approval again.
- **Already implemented**: report the actual delivery and any remaining
  verification or activation work. Do not recreate the change or an empty PR.
  PR submission, merge, activation, and observed effectiveness are distinct;
  waiting for an effective runtime is not waiting for user acceptance.
- **New or materially expanded scope**: explain the specific remaining delta,
  evidence of the gap, and why the prior decision or implementation does not
  cover it. Ask only for the missing decision, not the whole principle again.
- **Unresolved mapping**: report that relationship as unknown, not a new
  approval request or an invented acceptance. Missing implementation proof
  calls for the closest relevant check, not another vote on an existing rule.

The generic delivery whitelist cannot establish this scope-to-decision mapping.
Its `decisionItems` is a candidate-selection count, not an approval-ready count;
`authority: user` identifies who may decide, not whether a fresh decision is due.
A notification-only heartbeat must not open private artifacts or raw
conversations to fill this gap. Without already-authorized, scope-bound evidence
available in its permitted context, describe the items as unassessed candidates
and do not request acceptance. Preserve the local coverage and effectiveness
summary; do not silently turn unresolved candidates into zero findings. A valid
receipt digest proves payload integrity, not novelty or current delivery status.

When the user asks whether an item was already handled, check the exact scope
and fresh relevant delivery state before answering. Do not use a merely related
PR to reassure them, erase an earlier decision, or infer a new authorization.

## Promotion And Measurement

`decide` records both the decision and actor in private local state. The Agent
may decide routine, reversible candidates with `--actor agent`; important
candidates reject Agent decisions and require `--actor user` (the backwards-
compatible default). `promote` revalidates that authority, requires an exact
accepted candidate and repository, and appends only a generalized
suggestion to that repository's `devrules/memory/evolution-suggestions.md`,
then marks the local candidate as promoted. Both decision and promotion merge
stored governance with the current evidence classification using the stricter
result, so later cross-project evidence upgrades authority and stale state
cannot downgrade a user-governed candidate.

Subsequent runs compare matching signal families before and after the decision
and move promoted candidates into `monitored`. An accepted candidate is not
`proven` merely because a file changed; a reviewer records `proven` only when
later evidence supports improvement, or `revise` when recurrence shows the
change was insufficient.

### Accepted Proposal To PR

An explicit user acceptance of a clearly scoped implementation proposal
(including acceptance under a standing PR-delivery opt-in) authorizes the Agent
to implement, verify, commit, push a feature branch, and open its PR. Agreement
with an observation, an analysis-only request, or an unclear selection is not
implementation authority. This continuation belongs to the existing decision,
code-change, and PR delivery owners; it is not a second scheduler or lifecycle.

1. Record real user acceptance and its exact scope in the existing private
   decision record with the user actor. Do not infer acceptance from a report,
   candidate state, or scheduled prompt. Resolve the selected suggestion from
   the actual user response; ask only if the target or material decision is
   ambiguous. Keep device and project work inside that accepted scope.
2. Start in the current task without repeated step-by-step confirmation and
   without waiting for the next weekly run. A weekly continuation may resume
   already authorized, unfinished delivery, but cannot authorize new work.
3. Reconcile current canonical owners, related changes, existing commits and PRs
   before editing. Extend the smallest existing owner. If the accepted scope is
   already implemented, report its real commit/PR evidence; do not revert and
   replay history, invent an empty PR, or duplicate an active PR.
4. Implement and run the closest relevant tests and applicable audits under
   `workflows/code-change.md`. Investigate a failed check's root cause, repair
   the in-scope cause, and rerun it. Missing authority for Production,
   destructive actions, credentials, costs, or material scope expansion still
   requires a specific decision; routine implementation and verification do not.
5. Follow `workflows/git-multi-device-sync.md` for exact repository/account and
   remote checks, and `rules/self-iteration-delivery.md` for the acceptance
   packet and PR/branch ledger. Push only the task-owned feature branch and
   open or update one PR for each independently acceptable change. This scoped
   PR requirement takes precedence over generic direct-main finalization;
   unrelated work retains its existing delivery policy. Do not claim a PR is
   ready while blocking checks remain unverified or failed.
6. Read back the PR URL, base branch, remote head, and submitted commit. Link
   that implementation and PR to the accepted item in the private decision
   record or its existing task delivery record; private candidate identifiers,
   transcripts, excerpts, and device paths never enter the PR or shared packet.
   Return the PR link and actual verification result. PR submission does not
   authorize merge, release, or deployment; those require separate authority.
   Nor does an open or merged PR by itself prove post-change effectiveness.

## Device Scheduler

Use one device-level dual-cadence scheduler, never one per repository. It runs
the metadata-only/no-model phase daily at 03:30 by default and the complete
private retrospective on Monday at 09:00 by default. SessionStart
may run only `agent-status`. Installation or repair normally requires a
deliberate `ensure-agent --apply` after its dry-run is reviewed. A user may
also make one explicit shared multi-device opt-in by setting the released
template's `retrospective.enabledByDefault` declaration to `true`; only devices
that independently opted into released-template auto-update consume that
declaration, and each device installs the scheduler idempotently after its next
verified release activation.

The scheduler:

- calls the stable `devrules retrospective scheduled-tick --apply --json`
  interface from both calendar triggers;
- writes a bounded daily source-health receipt from filesystem/source metadata
  only; it does not parse conversation bodies or invoke a model in that phase;
- runs the full private retrospective only when the weekly anchor is due, then
  evaluates the shared change-effectiveness declarations against content-free
  outcome metrics and keeps the derived result device-private;
- verifies that the stable launcher actually exposes that interface before
  installation; launcher-file existence alone is insufficient;
- has no repository write authority;
- writes retrospective-owned local state, reports, logs, and the content-free
  per-device health shard described above; it never writes a tracked source
  file;
- runs without a visible terminal;
- catches up from the last checkpoint after sleep or downtime;
- reports source access and schema failures instead of changing permissions.

The supported device-level schedulers are launchd on macOS, Task Scheduler on
Windows, and a persistent user timer on Linux. A device that has not yet
consumed the verified release remains visibly missing; the shared declaration
does not pretend to mutate an offline machine. Released-template auto-update
uses the same three platform families so Linux devices can receive the
declaration before the retrospective scheduler is installed.

## Stage Acceptance

### Foundation

- Governance, schemas, report template, and route are explicit.
- No hot `always-readme.md` growth is required.

### Source And Privacy

- Codex, Claude Code, Factory Droid, OpenCode, Cursor SQLite, and generic JSON
  readable fixtures normalize correctly.
- Other declared sources report availability, access, and schema limits.
- Antigravity SQLite and legacy encrypted protobuf fixtures normalize through
  bounded schema adapters without persisting or logging the format key.
- Cursor and Antigravity derived indexes are counted as
  `excluded-by-policy`, name their canonical source, and never substitute for
  primary-store coverage.
- Unsupported Antigravity runtime or schema variants remain explicit degraded
  coverage rather than being omitted or guessed.
- Secret, path, email, and authorization fixtures are absent from artifacts.
- Adapter diagnostics expose schema/count/hash summaries only and never echo
  raw source rows.

### Analysis And State

- Active/archive duplicates and parent/subagent families reconcile.
- An unchanged second run processes no source again.
- A changed source is reprocessed and reflected once.
- Pi and other append-only JSONL sources preserve session/project identity
  across incremental checkpoints; an unchanged follow-up reports zero parsed
  bytes, while a bounded append reports only delta bytes.
- More than 200 valid work receipts are reconciled without truncation; malformed
  receipt files are counted and degrade evidence quality without blocking the
  remaining corpus.
- Project subdirectories collapse to one canonical Git identity; bounded
  project-context output contains direct redacted evidence, causal episodes,
  and suggested first checks but no product authority or automatic ledger
  write.
- Registered paths and unique repository identities collapse to one portfolio
  project reference across macOS/Windows path forms; ambiguous, unbound, and
  unknown identities stay visible without a guessed match.
- Device-health receipts pass the exact whitelist, digest, secret, path,
  content, and identifier gates; fleet status distinguishes current, stale,
  offline, unknown, and unbound devices without sharing transcript data.
- Delivery receipts pass a separate exact whitelist and digest, use only
  versioned generic copy, cap suggestions at five, and reject candidate IDs,
  private recommendation/evidence text, project labels, paths, accounts, and
  credentials. Fleet report status counts known and unbound devices
  separately and exposes missing IDs explicitly.
- Ongoing conversations remain observing and consume zero passes; terminal
  conversations enter the initial queue, pass one schedules a 7-14 day
  revisit, two consecutive no-new-gap passes saturate at two, every other
  epoch saturates at three, and a resumed conversation opens a fresh epoch only
  after becoming terminal again while preserving lifetime history.
- Seven-day quiescence may provisionally close markerless histories, active
  Goals override it, new writes reopen it, and disappeared units retain history
  without consuming another pass.
- Review-queue output is read-only, deterministic at an explicit timestamp,
  excludes raw session IDs/text/paths, and schema-one ledger migration retains
  existing pass history.
- Scheduled or explicitly review-enabled runs consume each unique eligible
  conversation once, synchronize compatible active/archive replicas, and leave
  ordinary source scans at zero completed passes.
- Execution-chain fixtures distinguish complete, partial, first-pass,
  reworked, blocked, failed, and unverified outcomes; candidate absorption
  deterministically skips proven coverage, verifies unproven owners, optimizes
  observed failures, and reviews unowned patterns.
- No-recurrence requires a newer effective runtime plus a seven-day observation
  window; same/older-runtime evidence remains separately counted and never
  proves or disproves the change.
- VPN, DNS, and unresolved network fixtures produce distinct stable
  fingerprints; only the complete fail-change-succeed chain confirms a root
  cause.
- Old-runtime recurrence is excluded from post-change effectiveness, while a
  recurrence under a newer effective runtime is counted.
- Cross-project collection deduplicates equal problem fingerprints, counts
  independent repository evidence once, removes absolute source paths, and is
  idempotent.
- State migration replaces absolute managed-artifact paths with basenames,
  removes repeated regenerable candidate expansions, preserves authoritative
  lifecycle and review history, and passes the same privacy gate as new state.

### Report And Promotion

- Coverage totals reconcile.
- Reports and review packets contain bounded redacted evidence only.
- Reject/accept/promote transitions are validated and idempotent.
- A user-accepted implementation continues through verified, scoped PR
  submission without repeated routine approvals; unaccepted suggestions do
  not authorize writes, and PR delivery never silently merges or releases.
- Targeted conversation review rejects incomplete full-coverage claims,
  unmapped user steering, unknown evidence, unsupported confirmed root causes,
  private-path leakage, orphan findings, and unproven new owners; apply writes
  owner-only artifacts and an unchanged rerun returns `current`.

### Scheduling

- macOS and Windows specifications are deterministic.
- Status is read-only.
- Installation is explicit and idempotent.

### Final

- Focused retrospective self-tests pass.
- Routing catalog, generated output, governance audit, strict template audit,
  and touched-file code health pass or preserve a documented unrelated
  pre-existing failure exactly.

Last updated: 2026-08-30
