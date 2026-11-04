---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Specialist and Agent routing

## Contents

1. Authority model
2. Routing matrix
3. Dispatch contract
4. Handoff and memory

## 1. Authority model

```text
User
  ↓
Main conversation: producer + lead system designer
  ├─ Design owner
  ├─ Adjacent reviewer
  └─ QA or engineering reviewer
```

The main conversation integrates canonical facts and stage decisions. Specialists remain professional, bounded, and disposable as processes; continuity comes from repository documents and role memory.

If subagents are unavailable, perform the same roles sequentially and name the active review hat.

For a solo project, `Owner` names the professional hat, not a fictitious staffed team. Use `Solo developer — <discipline hat>` (or the actual named person) so accountability remains honest while reviews can still be performed sequentially.

If the sole developer explicitly delegates routine internal signatures, record the accountable owner, delegation scope, escalation boundary and effective date in the repository. Then a real specialist-agent identity plus professional hat may implement or sign an internal review. Missing additional humans is not a blocker. Keep implementer and accepting reviewer distinct for material-risk work, and never treat the delegation itself as gameplay, quality, license-import or gate evidence. Paid, credentialed, public, destructive or externally binding actions require their own authority.

## 2. Routing matrix

| Work | Required owner | Conditional reviewers |
| --- | --- | --- |
| Product promise, loop, system boundary, stage gate | System design | Product, combat, balance, level, UI/UX, engineering, QA |
| Combat actors, abilities, weapons, enemies, resolution | Combat design | System, balance, level, UI/UX, engineering, QA |
| Economy, progression, costs, outputs, difficulty | Balance design | System, combat, level, QA |
| Maps, encounters, waves, goals, tutorials | Level/content design | System, combat, balance, art, audio, QA |
| HUD, menus, input, feedback, accessibility | UI/UX | System, art, audio, engineering, QA |
| Visual assets, animation, VFX, technical art | Art direction | UI/UX, engineering, QA |
| Music, sound, mix, dynamic audio | Audio design | System, engineering, QA |
| Engine, data, save, performance, tools, export | Engineering | System/domain owner, QA |
| Defect | QA reproduces first | Engineering or domain owner |
| Milestone gate | Lead design + QA | All affected owners |

Do not create a server role for a local-only game. Assign local simulation, save, data, performance, and export to engine engineering.

## 3. Dispatch contract

Every assignment includes:

```text
Task ID:
Stage:
Goal:
Scope:
Out of scope:
Canonical inputs:
Affected contracts:
Write boundary:
Acceptance:
Required evidence:
Expected handoff:
```

Rules:

- one owner and at most two simultaneous reviewers;
- use the registered role ID as the configured agent type, but use only lowercase letters, digits, and underscores for the runtime task/agent name (for example, role `game-system-designer` maps to task name `game_system_designer`);
- count a dispatch as successful only after a real subagent task/thread exists and returns evidence; a main-agent self-report is not dispatch evidence;
- no overlapping file write boundaries;
- specialists cannot resolve canonical conflicts independently;
- governance, shared state, commits, and pushes stay with the main conversation unless explicitly delegated;
- split large teams into design proposal, then technical/QA review;
- do not keep an idle Agent alive merely to simulate organizational continuity.

## 4. Handoff and memory

Required return:

```text
Professional conclusion:
Canonical evidence:
Assumptions:
Impact and displaced scope:
Acceptance evidence:
Risks and counterexamples:
Recommended status:
Proposed memory delta:
```

Store only stable constraints, verified lessons, open risks, and future triggers in role memory. Do not store transcripts, guesses, duplicate product facts, or per-asset process logs. The main conversation reviews memory deltas before writing.
