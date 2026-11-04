---
description: Maintain one project truth source for durable requirements, preferences, external facts, project reality, causal constraints, and evidence-bounded recovery.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Project Truth Continuity

Use for non-trivial product work across tasks or phases, corrected assumptions,
goal refinement, or lost direction. Give the Agent a compact product anchor and
trustworthy unmet requirements; let current evidence guide its plan. Continuity
must not become a rigid state machine, numeric drift threshold, fixed retry
quota, or mandatory approval ceremony.

## One Current Authority, Not A Transcript

When project memory is active, use `memory/project-truth.md` as the canonical
curated truth source. It may contain:

- one or a few durable initiative anchors;
- faithful paraphrases of direct requirements and user corrections;
- durable user or owner preferences that influence implementation choices;
- owner-declared external facts that code or provider readback cannot reveal;
- observed project reality, including local-only data and migration state;
- causal constraints explaining why a decision or current state exists;
- clearly labeled inferences that still need confirmation;
- meaningful phase-goal revisions and their evidence;
- current unmet product gaps;
- satisfaction evidence that can be rechecked.

Do not copy raw conversations, long quotes, hidden reasoning, credentials,
personal data, private URLs, or noisy implementation chatter. A source pointer
should be no more specific than needed to recover provenance, such as a date,
task reference, approved product document, issue, or commit.

Conversation automation may propose or display evidence; regex, model, report,
or background extraction grants no project authority. Explicitly reconcile it
with current user instructions, project sources, and observable
product state.

## Mandatory Apply Bootstrap

Every project initialization, template synchronization, batch/workspace apply,
and opted-in template auto-update convergence checks for
`memory/project-truth.md` through the same idempotent bootstrap.

- Dry-run may inspect an existing private index and plan the repository write,
  but never starts private backfill or writes either location.
- On the first write-authorized bootstrap, a missing private index may be
  backfilled once for the process from local Agent records. Source records stay
  untouched and derived state remains in the device-private retrospective
  store.
- The repository receives only a bounded, redacted, exact-project candidate
  inbox. It never receives raw transcripts, source paths, source IDs, session
  IDs, credentials, or automatic Truth Ledger promotion.
- A private-index failure does not erase the mandatory truth file. The file is
  initialized with an explicit unavailable status and the apply receipt exposes
  the limitation.
- A core-orchestration sync block prevents this independent repository write;
  the protected synchronization transaction must be resolved first.
- Repeated apply checks the managed markers and stays lightweight. Refresh
  historical candidates explicitly with
  `devrules truth bootstrap --repo <repo> --refresh --apply`.

Accept the mandatory artifact and optional candidate enrichment separately.
File presence does not prove historical claims are reconciled or current.

`project-profile.md`, `decisions.md`, and `lessons.md` remain supporting owners
for generated repository facts, historical decision rationale, and reusable
experience. They must not become parallel current authorities for the same
claim. Legacy `product-intent.md` is migration evidence after
`project-truth.md` exists.

## Authority And Reconciliation

Apply instruction precedence first. Within the project/product layer:

1. current direct user or named product-owner instruction;
2. the latest approved PRD, roadmap, issue, decision, or other declared product
   source;
3. earlier direct requirements that have not been superseded;
4. Agent inference from code, tests, analytics, or conversation evidence.

The ordering is evidence guidance, not permission to erase history. When a new
instruction clarifies or supersedes an earlier requirement, retain a concise
link between them. When current authorities conflict, do not silently choose
whichever text is convenient and do not automatically turn the conflict into a
user checkpoint. Route affected PRDs, execution plans, visual or design
specifications, architecture sources, acceptance sources, and current behavior
through the core-source coherence gate in
`workflows/product-architecture-review.md`.

The Agent resolves a stale, unsupported, derived, incomplete, or internally
inconsistent claim when current approved evidence yields one coherent answer
inside the initiative anchor and no protected product decision changes. Record
the rationale and relations, update or supersede affected long-lived sources,
and only then resume dependent implementation. Ask the product owner once when
credible options still require a material product choice. Keep unresolved
conflicts visible in the Active Snapshot's highest-priority gaps; keep resolved
detail in the ledger or decision record instead of copying it into `AGENTS.md`,
`CLAUDE.md`, or another high-level entry.

Every consequential truth claim should distinguish:

- **direct evidence:** what the user or authoritative source actually requires;
- **owner-declared fact:** external reality the owner can state even when the
  Agent cannot independently observe it;
- **observed fact:** current repository, runtime, provider, or approved-source
  evidence in a defined scope;
- **inference:** what the Agent believes is implied by product or code evidence;
- **satisfaction evidence:** what demonstrates the requirement is currently
  met.

Code existence, a passing unit test, or a completed checklist is not sufficient
when the requirement describes a user journey, runtime behavior, provider
state, visual result, or commercial outcome that those checks do not observe.

## Three Goal Layers

Keep three layers separate:

- **Initiative anchor:** the stable product outcome, intended users, durable
  constraints, non-goals, and authoritative sources.
- **Phase goal:** the current observable outcome and acceptance boundary.
- **Work plan:** the immediate implementation, diagnosis, and verification
  sequence.

Keep the `Active Snapshot` current with the named current phase, outcome,
highest-priority gaps, and reconciliation date. Do not mirror those values into
configured `AGENTS.md`, `CLAUDE.md`, or other high-level Agent entries. Their
generated domain route reaches this authority only for a matched product
lifecycle, truth maintenance, or direction-recovery task; read the Active
Snapshot first and expand only the relevant ledger relations.

The Agent may change the work plan freely. It may micro-adjust the phase goal
without asking when the new wording:

- remains traceable to the initiative anchor and an active requirement;
- closes the same product gap more precisely;
- follows new implementation or verification evidence;
- does not contradict an active non-goal or direct correction;
- does not expand into a materially different product outcome or protected
  action.

Record only meaningful phase-goal revisions. A short before/after, reason,
evidence, and effect is enough. Do not log ordinary plan edits.

Escalate a revision when it changes the initiative anchor, intended users,
material capability or scope, monetization/legal/privacy position, irreversible
data or provider behavior, public release, or another product-owner decision.
The hard boundary belongs to the consequence, not to an arbitrary amount of
wording change.

## Truth Ledger Guidance

Use `templates/devrules/project-truth.md` as the canonical starting shape.
Stable IDs are required for the managed ledger because explicit relations,
conflicts, and supersession must remain auditable.

Suggested states are:

- `active`: still required and not yet satisfied;
- `clarified`: retained through a more precise requirement;
- `superseded`: intentionally replaced by a newer authority;
- `satisfied`: supported by current, proportionate evidence;
- `stale`: previously useful but its current truth must be reverified;
- `conflict`: current authorities disagree and reconciliation is still open;
  product-owner input is needed only when evidence cannot settle the conflict
  without a material product choice.

Keep the ledger short:

- update an existing row when a correction clarifies the same need;
- add a row when a genuinely distinct product outcome appears;
- summarize evidence instead of copying logs;
- keep current gaps visible even when implementation activity is high;
- prune or archive obsolete detail according to project policy without erasing
  the fact that an authoritative requirement was superseded.

Classify each claim as a requirement, preference, external fact, observed fact,
decision, constraint, non-goal, or inference. Record its authority,
verification basis, scope, state, freshness, compact source pointer,
last-confirmed date, consequence, and relations. A freshness label never
replaces live verification when current state is cheap and safe to inspect.

## Immediate Interaction Protocol

During a write-authorized project interaction:

1. Notice durable direct requirements, corrections, active non-goals, and
   meaningful goal refinements as they occur.
2. Reconcile them with existing truth entries instead of appending duplicates.
3. Update only the smallest affected anchor, requirement, revision, gap, or
   satisfaction-evidence field.
4. Before dependent implementation, reconcile any source conflict through the
   owning product workflow and update or supersede every affected contract.
5. At phase acceptance or task completion, compare the product result with
   active requirements and current gaps before claiming the goal is complete.
6. Before an accepted macro phase hands off, update the `Active Snapshot` with
   the next phase, latest direct corrections, meaningful goal revision, current
   gaps, and reconciliation date. The fresh successor revalidates this compact
   truth together with Git and devrules runtime identity before mutation. Do
   not rewrite high-level Agent entries unless their routing configuration also
   changed.

For a read-only request, do not mutate repository memory. Keep a bounded
proposed delta in the response or private task context so a later authorized
project write can reconcile it. Private conversation indexing may make that
evidence retrievable without turning it into a repository write.

## Direction-Recovery Use

Pause new mutation and reread the compact truth source when:

- the current work no longer maps to an active requirement or acceptance item;
- attempts repeat without materially different evidence;
- the plan and observed product state contradict each other;
- successive changes oscillate between prior approaches;
- a recent user correction is missing from the plan;
- checks pass while a recorded product gap remains.

Compare the initiative anchor, active requirements, current gaps, phase
evidence, and current diff. Choose the nearest unmet outcome, then refine the
work plan or phase goal within authority. Ask the product owner only for a
material conflict or protected decision.

These are semantic warning signs, not fixed counters. A legitimate repeated
verification or a long implementation is not a loop merely because it takes
several attempts.

## Acceptance And Human Involvement

Prefer repeatable checks, Agent-observable runtime evidence, direct inspection,
provider readback, and other proportionate proof. Do not create human sign-off
gates for evidence the Agent can observe reliably.

Human or owner participation remains appropriate for:

- protected external or irreversible actions;
- material product choices or conflicting current authorities;
- subjective acceptance that cannot be made operationally observable;
- evidence that genuinely requires a person's account, device, identity, or
  legal authority.

Record the exact missing evidence rather than converting every advisory
checkpoint into an approval gate.
