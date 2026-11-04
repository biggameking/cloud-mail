---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Discipline quality standards

## Contents

1. System and product
2. Balance and data
3. Combat and levels
4. UI/UX and content
5. Art, audio, and narrative
6. Engineering and QA

## 1. System and product

- Express the player outcome and observable behavior, not only feature nouns.
- Map actions → rules/state → feedback → resource/value change → next decision.
- Assign state ownership and lifecycle; identify interfaces only where boundaries exist.
- Include failure, recovery, exploits, observability, scope exclusions, and testable acceptance.
- Simple content does not need a ceremonial state machine or formula; include fields only when they reduce ambiguity.

## 2. Balance and data

- Name one human-authored source and treat exports as generated artifacts.
- Define keys, types, units, enums, ranges, defaults, foreign keys, ordering, and null behavior.
- Make formulas legible and connect them to design intent and player-visible outcomes.
- Provide seed values only as provisional test values unless evidence supports acceptance.
- Tune one variable family at a time with a fixed baseline/seed when practical.
- Define simulations, guardrails, target ranges, rollback values, and drift validation.
- In a large-scale project, group parameters into owned families; maintain parameter-to-parameter and parameter-to-discipline impact edges, target-versus-observed experience curves, reproducible tuning experiments, dataset/formula hashes, and version rollback. Economy flows, reward/drop rules, and commercial conditions use their own structured contracts only when applicable.
- Never hand-edit multiple formats or let runtime choose whichever data file is newest.

## 3. Combat and levels

Combat/interaction:

- actor roles, target rules, timing, hit/resolution order, resources, damage/effects, feedback;
- encounter pressure dimensions, counterplay, readability, degenerate strategies;
- fixed-seed scenarios and expected telemetry;
- relationship to progression, economy, level space, assets, UI, audio, performance, and save.

Levels/content:

- player goal, teaching sequence, path/space metrics, encounters, resources, checkpoints, failure/recovery;
- reusable content template and data keys;
- accessibility, camera/input, pacing and completion evidence;
- distinguish a content budget from a list of every possible candidate.

## 4. UI/UX and content

- Start from top player tasks and information priorities.
- Specify entry/exit, input parity, focus/navigation, loading/empty/error/blocked states, confirmation and recovery.
- Make failure cause and corrective action readable without developer explanation.
- Cover text scale, contrast, motion, color independence, remapping, subtitles and relevant platform accessibility.
- Test with representative screens, input devices and novice users; screenshots alone are not usability evidence.

## 5. Art, audio, and narrative

Art:

- style pillars, silhouette/scale/perspective, palette/material, readability, animation/VFX budgets;
- editable master, export, import, provenance, license, owner and in-engine acceptance;
- derive assets from accepted content/system IDs and stage scope.

Audio:

- feedback role, priority/masking, dynamic states, loudness, looping, spatial behavior, accessibility;
- source/editable/export formats, license/provenance and in-build mix acceptance.

Narrative (when relevant):

- player-facing purpose, structure, state/flags, branching cost, content schema, tools;
- localization, voice, accessibility, save compatibility and test coverage.

Do not suppress narrative in a narrative-led game. Prioritize the discipline that carries the product promise.

## 6. Engineering and QA

Engineering:

- follow the selected engine's native patterns; do not inject Godot/Unity/Unreal concepts generically;
- separate deterministic domain rules from rendering, UI, persistence, platform and tooling;
- define module/state ownership, data pipeline, save schema/migrations, debug tools, performance scenario, build/export path;
- add abstractions only for current duplication or changing boundaries;
- prototype dangerous technology before production architecture.

QA:

- reproduce with build/commit, environment, steps, inputs/seed, expected and actual result;
- classify severity and risk; map focused regression and affected contracts;
- verify saves, performance, input, accessibility, localization, licenses, install/export, backup/rollback as stages require;
- distinguish automated correctness, manual play, usability, visual/audio review and release smoke;
- never convert missing evidence into a pass.
