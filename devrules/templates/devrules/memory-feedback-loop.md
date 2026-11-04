---
title: Memory Feedback Loop
description: Template for turning daily Agent interactions into durable project-local memory.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - repository-local devrules instances
  - multi-agent development sessions
  - long-lived product repositories
use_when:
  - A task produces durable product intent, a user correction, project convention, lesson, or template suggestion.
do_not_use_when:
  - The task was mechanical and produced no future-useful context.
outputs:
  - updated project memory
  - compactable interaction notes
  - evolution suggestions when appropriate
related_rules:
  - devrules/rules/memory-governance.md
related_workflows:
  - devrules/workflows/devrules-feedback-update.md
  - devrules/workflows/devrules-memory-maintenance.md
last_reviewed: 2026-06-19
---

# Memory Feedback Loop

The feedback loop turns daily development interaction into a small set of durable context files.

## End-Of-Task Gate

Before ending a non-trivial task, ask:

| Question | Destination |
| --- | --- |
| Did the user state or correct a durable product requirement, preference, owner-only external fact, causal constraint, non-goal, acceptance expectation, or unmet outcome? | `memory/project-truth.md` |
| Did evidence justify a meaningful phase-goal revision or show that a requirement is satisfied? | `memory/project-truth.md` |
| Did generated inspection change the project map or commands? | `memory/project-profile.md` |
| Does a historical decision rationale support a current truth claim? | `memory/decisions.md` |
| Did the task reveal a stable command, source root, platform lane, or verification path? | `memory/project-profile.md` |
| Did a failure reveal a reusable root cause? | `memory/lessons.md` |
| Is there unresolved state another Agent must continue from? | `memory/interaction-log.md` |
| Would this improve many repositories? | `memory/evolution-suggestions.md` |
| Did the project adopt, update, observe, supersede, or remove an external Agent plugin, package, Skill, MCP server, or connector? | `memory/external-capability-adoptions.json` through `devrules capability adoption`; never an interaction-log entry |

If none apply, skip memory.

Project-truth updates reconcile existing entries instead of appending a
conversation diary. Keep current user, owner-declared, observed, and inferred
evidence distinct; retain scope, freshness, consequence, relations, and a
bounded source pointer; require proportionate evidence before marking a
requirement satisfied.

External capability records use a separate typed lifecycle. Structural facts
may be observed read-only; behavioral events aggregate only into owner-private
device state; a bounded case or aggregate reaches project memory only with
explicit `acceptedAt` and `acceptedBy`. Counts and candidates never authorize
an evolution suggestion or shared promotion.

## Entry Shapes

Decision:

```markdown
## YYYY-MM-DD - Decision title

- Context: why this matters.
- Decision: what future Agents should do.
- Scope: affected files, modules, workflows, or commands.
- Consequence: what to preserve or revisit.
```

Lesson:

```markdown
## YYYY-MM-DD - Lesson title

- Symptom: what was observed.
- Root cause: what actually caused it.
- Better next time: reusable action.
- Applies to: area or technology.
```

Evolution suggestion:

```markdown
## YYYY-MM-DD - Suggestion title

- Observed in: repository or project family.
- Pattern: repeated issue or opportunity.
- Suggested template change: rule, workflow, script, or template to adjust.
- Confidence: low | medium | high.
```

## Compaction

`interaction-log.md` is temporary. Compact it when it becomes noisy:

```bash
devrules memory compact --repo <repo>
devrules memory compact --repo <repo> --apply
devrules truth audit --repo <repo>
devrules truth reconcile --repo <repo> --input <reviewed-json> --apply
```

Compaction reports truth-like candidates but promotes none automatically. A
reviewed `--truth-input` can explicitly reconcile selected claims into
`project-truth.md`; supporting decisions or lessons move to their owners, and
the raw interaction log is archived. Private conversation indexes remain
outside Git.

## Template Boundary

Project memory is local to the repository. The shared template should receive only reviewed, generalized suggestions. Use:

```bash
devrules evolution collect --root <workspace> --apply
```

Collection is not promotion. A human still decides which suggestions become template rules.
