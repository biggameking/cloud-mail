---
description: Maintain canonical project truth and distill logs into decisions, lessons, and suggestions.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# devrules Memory Maintenance Workflow

Use this workflow when project memory is becoming noisy or when a durable decision or lesson appears.

For small immediate updates after a task, use `devrules-feedback-update.md` first. Use this workflow when memory needs compaction, distillation, or cleanup.

## Triggers

- A user gives a durable preference.
- A user supplies an external fact or causal constraint the Agent cannot
  reconstruct from the project.
- A technical decision affects future work.
- A bug fix reveals a reusable lesson.
- Debug cases contain repeated, conflicting, superseded, or newly confirmed evidence.
- `interaction-log.md` grows too long.
- Several notes should be converted into decisions or lessons.
- `devrules-feedback-update.md` produced enough notes that compaction is now useful.

## Steps

1. Read `rules/memory-governance.md`.
2. Review `memory/interaction-log.md`.
3. Audit `memory/project-truth.md`, then explicitly reconcile reviewed durable
   requirements, preferences, external facts, causal constraints, conflicts,
   supersession, and current gaps.
4. Move supporting decision history to `memory/decisions.md`.
5. Move reusable lessons to `memory/lessons.md`.
6. Move cross-project improvement ideas to `memory/evolution-suggestions.md`.
7. Leave unresolved current context in `interaction-log.md`.
8. Archive or compact stale raw notes.
9. Run `devrules debug audit --repo <repo>` and
   `devrules debug distill --repo <repo>`. Keep detailed episodes in the Debug
   library and carry only case-linked patterns into lessons, decisions, or
   evolution suggestions.

## Automation

Use the CLI for simple compaction:

```bash
devrules memory compact --repo <repo> --dry-run
devrules memory compact --repo <repo> --apply
devrules truth audit --repo <repo>
devrules truth reconcile --repo <repo> --input <reviewed-json> --dry-run
devrules truth reconcile --repo <repo> --input <reviewed-json> --apply
devrules memory compact --repo <repo> --truth-input <reviewed-json> --apply
```

Review and reconcile useful notes into their existing owner before compaction.
The compactor uses textual heuristics only to identify candidates; it never
promotes a decision or lesson automatically. It removes a whole candidate note
only when the same normalized text already exists in the reviewed decision or
lesson owner. Unmatched notes and unresolved requirements remain. Apply uses
one writer lock, rechecks the source, and preserves the original once in a
content-addressed archive; unchanged retries create no new archive. Truth-like
lines remain candidate-only unless a reviewed JSON input is supplied explicitly. The truth
reconciler validates structure, privacy patterns, duplicate scope/claim pairs,
and relations, and changes only its managed ledger block.

## Done Criteria

- Memory is shorter and more actionable.
- Project truth has one current authority, explicit provenance and freshness,
  no unresolved structural audit issue, and no automatically promoted
  conversation excerpt.
- Decisions include context, decision, scope, and consequence.
- Lessons include symptom, root cause, and better next action.
- No secrets or raw credentials were written.

Last updated: 2026-06-19
