---
description: Rules for canonical project truth, project profile, compaction, decisions, lessons, and evolution suggestions.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Memory Governance

Memory exists to make future work faster and safer. It is not a transcript archive.

Every repository has its own memory. The shared template has only template-review memory. Do not let one project's private state leak into another project's instance or into the template.

## Debug Experience Boundary

`devrules/debug/cases/` owns structured failure episodes: symptoms,
environment, reproduction, hypotheses, attempts, causal status, resolution,
verification, recurrence, counterexamples, and applicability. It is not a
second memory authority. `memory/lessons.md` keeps only concise distilled
patterns with supporting case IDs; `memory/decisions.md` owns accepted project
or architecture decisions; `memory/evolution-suggestions.md` owns reviewed
cross-project candidates. Use `workflows/debug-experience-maintenance.md` for
case lifecycle, search, audit, migration, and distillation.

When the user says "workflow", "rules", "工作流", or "规则", treat the request as devrules workflow/rule-system work by default. Classify whether the learning is project-specific, generally reusable, or explicit shared-template maintenance before writing memory or template files.

## Device-Local Memory Boundary

Some memory content is true only on one machine (exact Simulator UDIDs, absolute
paths, device names, screenshots, scan timestamps, and local lane state).
Machine-local values must never be written into tracked shared memory files:
pushing them rewrites another machine's identity when that device syncs, and
pull-based reconciliation cannot know which side is authoritative.

- Tracked memory (`memory/*.md`, `memory/*.json` except `*.local.*`) holds only
  project facts that are identical on every device.
- Machine-local state belongs in a `*.local.*` sibling (for example
  `memory/project-profile.local.md`, `memory/ios-simulator-device-profile.local.json`)
  that is ignored by Git and never synced. `credential-inventory.local.md`
  follows the same pattern for credentials.
- A tracked profile or registry entry that legitimately needs a per-machine
  value stores the portable selector (name, runtime, bundle IDs) and resolves
  the exact machine identity at runtime; it never stores the resolved UDID or
  absolute path.
- When a memory file already contains a machine-local value, move that value to
  a `*.local.*` sibling or to runtime resolution, keep the portable part in the
  tracked file, and commit the tracked file without the machine identity.

Ownership and authentication remain unchanged; Simulator UDIDs follow
`rules/ios-simulator-ownership.md`.

## Runtime Candidate Layer

For repositories with canonical memory, including this template, the bounded
private cache at `~/.local/share/devrules/project-memory/project-<hash>.json`
holds candidates, never a second truth authority.

- Default loadout: current truth, profile, lessons, unresolved notes. Superseded
  entries, candidate inbox and decisions stay cold; history is evidence only.
  Withhold invalid truth; reconcile Active Snapshot too. Review precedes
  compaction; source histories stay intact.
- Runtime checkpoints and extracted claims are `candidate-only`. Automatic
  capture never edits tracked memory, the managed Historical Candidate Inbox,
  rules, Skills, plans, Goal state, or authorization receipts.
- Canonical assets form a deterministic prompt prefix. Project and anonymous
  thread observations append chronologically after that prefix; growing
  observations must not re-budget, reverse, or rewrite already injected text.
  A bounded reflection may start a new observation epoch, but it retains source
  bundle references and remains candidate-only.
- Private filenames use hashed project identity. State contains no raw path,
  session ID, transcript, email, secret or credential. Files and directories use
  private permissions; writes are atomic, locked, bounded and idempotent.
- Injection and retrieval are exact-project and exact-scope: project candidates
  may be shared inside that project, while a thread-scoped candidate cannot be
  injected or returned by search in another thread. Every result is labelled
  `canonical-*`, `conversation-candidate`, or `candidate-only`. Current user
  instructions and live repository/runtime evidence still win.
- An Agent may later reconcile a consequential candidate through the existing
  reviewed memory/Truth workflow. No runtime callback performs promotion.

The default runtime adapter is Pi-only. Other Agents may implement the same
`memory.project@1` service contract later, but Codex and other hosts retain
their native context behavior until a separately evidenced host projection is
selected.

## Memory Files

| File | Write when | Keep it |
| --- | --- | --- |
| `memory/project-profile.md` | Stack, commands, source roots, entry points, or verification change. | Short and current; portable values only (see Device-Local Memory Boundary). |
| `memory/project-truth.md` | A durable requirement or preference, owner-declared external fact, observed project reality, causal constraint, decision, non-goal, inference, meaningful goal revision, or satisfaction gap changes. | The single compact current truth authority; traceable and reconciled, never a transcript. |
| `memory/decisions.md` | A durable technical, product, workflow, or architecture choice is made. | Stable, dated, scoped. |
| `memory/interaction-log.md` | A recent interaction contains useful context that has not yet been distilled. | Temporary and compactable. |
| `memory/lessons.md` | A reusable debugging or implementation lesson is learned. | Pattern-focused. |
| `memory/evolution-suggestions.md` | A lesson may improve the template system across projects. | Human-reviewable. |
| `memory/*.local.*` | A machine-local fact that must not sync (exact UDID, absolute path, local lane state). | Ignored by Git; never promoted to the template. |

## What To Record

Record:

- Durable user preferences.
- Owner-declared external facts, local-only state, and causal context that code
  or provider inspection cannot reconstruct reliably.
- Durable product outcomes, direct requirements, corrections, active non-goals,
  and current unmet product gaps.
- Meaningful phase-goal revisions that future work must understand.
- Architecture decisions and why they were made.
- Non-obvious project constraints.
- Repeated failure modes and root causes.
- Cross-project patterns worth standardizing.
- User feedback that changes how Agents should work in this repository.
- Initialization or audit findings that future Agents should not rediscover.

Do not record:

- Secrets, keys, tokens, passwords, cookies, private URLs with credentials.
- Long raw logs.
- One-off implementation chatter.
- Information already obvious from code or README anchors.

## Feedback Updates Within The Request Boundary

After a development interaction, decide whether durable context exists. Write it
only when the current request already authorizes repository changes or the user
explicitly asks for a memory update. For a read-only answer, review, diagnosis,
or plan, report the proposed durable note without writing it.

| Signal | Destination |
| --- | --- |
| Durable product outcome, direct requirement or correction, owner-declared external fact, user preference, causal constraint, meaningful goal revision, satisfaction evidence | `memory/project-truth.md` |
| Generated repository map or command | `memory/project-profile.md` |
| Historical decision rationale that supports a truth claim | `memory/decisions.md` |
| Material failure episode and its investigation evidence | `debug/cases/<case-id>.json`; distill after resolution or recurrence |
| Repeated error, root cause, reusable debugging lesson | `memory/lessons.md`, containing the concise pattern and supporting Debug case IDs |
| In-progress state that another Agent may need before it is distilled | `memory/interaction-log.md` |
| Repeatable improvement that belongs in the shared template after human review | `memory/evolution-suggestions.md` during ordinary project work; template `memory/decisions.md` during explicit template maintenance |

Skip memory updates when the interaction was purely mechanical, obvious from code, or too noisy to help future work.

## Write Decision Matrix

Use this matrix before writing memory:

| Memory value | Write | Do not write |
| --- | --- | --- |
| Future Agent can avoid search or a known failure | Yes | No |
| It changes how this project should be edited, tested, or released | Yes | No |
| It is a one-off task note with no future use | No | Yes |
| It contains secrets, tokens, personal data, or private URLs with credentials | No | Yes |
| It is already captured in README anchors or stable code comments | Usually no | Yes unless the anchor should be updated |
| It applies to many repositories | Write an evolution suggestion during ordinary project work; update the shared template during explicit template maintenance | Do not copy project-local private details into the template |

Memory writes should be small. A useful memory update is usually one dated
section or one ledger entry, not a copied transcript. For project truth, update
or relate an existing claim when the user clarifies the same reality;
automation-derived evidence remains a candidate until an Agent explicitly
reconciles it.

## Immediate Interaction Protocol

At the end of a non-trivial interaction whose write boundary includes project
documentation or memory:

1. Check whether the user stated or corrected a durable product requirement,
   non-goal, acceptance expectation, workflow preference, or assumption.
2. Reconcile project truth with `memory/project-truth.md`; distinguish direct,
   owner-declared, observed, inferred, and satisfaction evidence, and record
   scope, freshness, consequence, conflicts, or supersession.
3. Check whether a command, platform lane, entry point, or verification path was discovered.
4. Check whether a failure produced a reusable root cause.
5. Check whether unresolved state needs continuation context before it becomes a durable decision.
6. Write the smallest matching memory entry, or skip the write when no durable
   context exists or the current request is read-only.

Tracked-memory reconciliation is Agent-mediated. It does not require a daemon
or background watcher. A host callback may capture bounded private candidates,
but the Agent remains responsible for deciding what is worth promoting into
repository memory.

## Template Boundary

Project instances may write evolution suggestions, but they must not directly modify the shared template during ordinary project work. Template updates require explicit template-maintenance intent or a direct user instruction to make a rule/workflow generic for all projects.

Use:

```bash
devrules evolution collect --root <parent> --dry-run
devrules evolution collect --root <parent> --apply
```

Collected suggestions are review input. They are not automatically promoted into rules, workflows, scripts, or templates.

When template-maintenance intent is explicit:

1. Update the affected project instance first when the need was discovered inside a concrete project.
2. Abstract the reusable part so it does not contain project-local private commands, URLs, credentials, data, or narrow naming.
3. Update the shared template `devrules/` files intentionally.
4. Record a concise template decision in template-side `devrules/memory/decisions.md`.
5. Run `devrules workspace sync-template --registered --apply` for eligible
   repositories across registered workspace parents. Use
   `devrules batch sync-template --root <parent> --apply` only when one
   workspace parent is intentionally in scope. This sync is baseline-protected
   and incremental; report skipped repositories and any `conflict` actions
   separately.

## Privacy And Scope Boundary

- A repository instance may contain project-specific context only for that repository.
- Shared template memory may contain only reviewed generic evolution suggestions.
- Project-truth memory stores faithful paraphrases and bounded provenance, not
  raw conversations; private conversation indexes remain outside Git.
- Do not copy private implementation details, customer data, API URLs with credentials, or repository-specific secrets into the template.
- If a project lesson contains sensitive details, generalize it before writing an evolution suggestion.

## Decision Format

```markdown
## YYYY-MM-DD - Decision title

- Context: why the decision was needed.
- Decision: what was chosen.
- Scope: files, modules, or workflows affected.
- Consequence: what future Agents should preserve or revisit.
```

## Lesson Format

```markdown
## YYYY-MM-DD - Lesson title

- Symptom: what was observed.
- Root cause: what actually caused it.
- Better next time: the reusable action.
- Applies to: project areas or technology.
```

## Evolution Suggestion Format

```markdown
## YYYY-MM-DD - Suggestion title

- Observed in: repository or project family.
- Pattern: repeated issue or opportunity.
- Suggested template change: rule, workflow, script, or template to adjust.
- Confidence: low | medium | high.
```

## Compaction

Run memory compaction when `interaction-log.md` becomes noisy or older notes have been distilled.

Compaction should:

1. Review durable requirements, preferences, external facts, causal
   constraints, corrections, and current gaps for `project-truth.md`.
   Heuristic matches remain candidate-only unless supplied through an explicit,
   validated `truth reconcile` input.
2. Extract durable decisions into `decisions.md`.
3. Extract reusable lessons into `lessons.md`.
4. Preserve unresolved context in `interaction-log.md`.
5. Move superseded shared-template decisions to `decisions-archive.md` when
   retaining their historical context is useful.
6. Archive or remove stale raw notes.

For Pi, the default context adapter evaluates completed turns after
`agent_settled` and at the next prompt boundary. At low pressure it may prepare
a bounded candidate observation without changing the active context. Context,
message/character, continuity, provider/model-change, and known cache-TTL
signals may later activate that observation without a second summary call. The
adapter retains source messages for recovery, records a cache/compression
receipt, and feeds the structured checkpoint into the runtime candidate layer.
That receipt labels whether usage came from prepared-observation or
activation-summary generation. Pi's native session usage remains authoritative
for cache reads/writes on the main Agent request; the two measurements must not
be combined into one apparent hit ratio.
When an observation epoch exceeds its bounded count or character budget, a
model-derived reflection starts a smaller candidate-only epoch; failure remains
visible and does not trigger a fallback promotion. Pi native threshold/overflow
compaction remains active, but its summary is made memory-aware through the
same contract. A failed structured summary falls back to a conservative
checkpoint and never promotes a claim. The flag
`--devrules-context-auto off` disables this adapter automation for a Pi run;
manual bounded status/search/recovery tools remain available.

Use `devrules truth audit --repo <repo>` before and after material truth
maintenance. Use `devrules truth reconcile --repo <repo> --input
<reviewed-json> --dry-run`, then `--apply`, for an explicit managed-ledger
change. `devrules memory compact` may accept the same reviewed JSON through
`--truth-input`; without it, truth-like lines remain only in the archived
interaction log and command report.

`decisions-archive.md` is historical context only and is never active
authority. Project memory must not create this file unless project policy
explicitly selects an archive.

Last updated: 2026-08-24
