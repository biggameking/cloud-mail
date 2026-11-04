---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-HANDOFF-001
title: {{PROJECT_NAME}} other-device start prompt
status: Candidate
depth: Operational
owner: Unassigned person — Production hat
updated: {{GENERATED_DATE}}
---

# Other-device start prompt

Replace `<OWNER>/<REPOSITORY>` only after the private remote is authorized and verified.

## Bootstrap

```text
authenticate to the approved Git host
clone <OWNER>/<REPOSITORY>
enter the repository
inspect branch, upstream, remote and worktree
run: python tools/validate_game_production_workspace.py . --require-git-clean --require-remote
```

## Prompt

```text
You are continuing {{PROJECT_NAME}} ({{PROJECT_ID}}). Use the plan-game-production Skill if installed; otherwise use repository AGENTS.md and canonical documents.

First perform a read-only audit of repository identity, branch/upstream, worktree, remote advancement and recent commits. Read AGENTS.md, project-state/game-production-state.json, the canonical registry, current stage gate, execution-plan index and design-material index. Run the repository-local validator and report the real result.

Select only the active, blocked or first dependency-ready machine-state item, then its smallest ready execution package. Before editing, state Goal, Constraints, Done criteria, write boundary and verification. Do not infer gameplay, build, asset, performance or device acceptance from planning files.

Save evidence before updating status. After changes, rerun validation, inspect the diff and commit/push only within the authorization in this request. Stop on dirty unexpected state, unknown remote history, unresolved conflicts, credentials, signing, paid services, destructive operations or release actions.

Return changed files, validation/evidence, commit SHA, push result, remaining unverified risks and the next safe action.
```

Record the current stage, gate, work item/package IDs, accepted engine/platform constraints and explicit forbidden scope before marking this prompt Accepted.
