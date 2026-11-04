---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Industrial package mode

## Contents

1. Purpose and trigger
2. Authority model
3. Operating procedure
4. Applicability and genericity
5. Completion contract

## 1. Purpose and trigger

Use this optional delivery profile when the user asks for an industrialized game documentation package, formal project dossier, full PRD, direct-development specification set, or reproducible Markdown/CSV/JSON/Office/PDF/ZIP delivery.

The profile adds specification, data, validation, and packaging depth to the existing production system. It does not replace the Skill's operating modes, canonical-source rules, state machine, stage gates, or evidence policy. It never converts `Candidate` material into accepted product evidence.

For a new empty planning root, preview and then apply:

```powershell
python scripts/init_game_production.py <root> --name "<project name>" --project-id <project-id> --industrial-package
python scripts/init_game_production.py <root> --name "<project name>" --project-id <project-id> --industrial-package --apply
```

`--industrial-package` implies `--complete-package --production-system`. The standalone behavior of those two existing flags remains unchanged.

For a large or highly coupled project that needs fine-grained design ownership and cross-system numerical governance, use `--large-scale-disciplines`. It implies the industrial profile but remains optional; read `large-scale-discipline-decomposition.md` before resolving or materializing its capability lanes.

For an existing project, use `Adopt`: map existing authorities and data locations before adding the industrial profile. Do not run the initializer over it.

## 2. Authority model

The industrial layer uses five artifact classes:

| Class | Purpose | Authority rule |
| --- | --- | --- |
| Canonical prose | Product intent, rules, boundaries, discipline decisions | Keep the existing unique authority under the project's mapped domain roots |
| Authoring data | Requirements, parameters, content, QA, telemetry, simulation | One editable register per data family; prose links to IDs instead of copying rows |
| Generated exports | JSON, schemas, spreadsheets, compiled documents | Rebuild from canonical prose/data; never edit as a second truth |
| Evidence | Test, simulation, playtest, visual, device, release, and review records | Repository-local identity and source references required for verified claims |
| Deliverables | DOCX/XLSX/PDF/ZIP or other agreed handoff artifacts | Generated from declared sources and tracked in the deliverable register |

`docs/industrial-package/README.md` is a derived navigation view. `industrial-package.json` declares the profile, mapped roots, conditional lanes, required registers, and requested output formats. Neither replaces domain authorities or `project-state`.

## 3. Operating procedure

1. Confirm the operating mode, target planning root, stable project ID, requested recipients, delivery formats, and actual conditional lanes.
2. Map each existing fact family to one editable source. Record conflicts and unresolved inputs before compiling documents.
3. Deepen the existing project brief into the product PRD contract. Deepen each applicable discipline document using the discipline specification contract; keep non-applicable lanes explicit with rationale.
4. Populate requirements first. Link every normative section, parameter, content unit, work package, UI/asset reference, test, and evidence record through stable IDs.
5. Define parameter formulas, units, ranges, source, sensitivity, and validation method. A value without source or validation status is provisional.
6. Define content scope, production status, variants, dependencies, data path, asset references, acceptance, and evidence without inventing content counts.
7. Define risk-based QA cases, telemetry events when applicable, and simulation scenarios for balance/economy/progression or other modelable risks. Preserve seeds, inputs, scripts, outputs, and limitations.
8. Complete industrial traceability. Every `Committed` or `Complete` row must reach a test, evidence reference, and gate decision. `Planned`, `Blocked`, and `Excluded` rows remain visible and do not pass a content gate.
9. Generate requested Office/PDF deliverables only from declared sources. Record generator, validation command, hash, owner, and status in `deliverable-register.csv`.
10. Run structure, content, and delivery validation in order. Package only after the delivery gate passes. Keep the SHA-256 manifest and package-integrity report with the handoff.

## 4. Applicability and genericity

Never import a source project's identity into the Skill. The following are project inputs, not defaults:

- project/repository names, acronyms, ID prefixes, absolute paths, brands, lore, rules, content counts, balance values, dates, budgets, team size, engine, platforms, stores, monetization, networking, and stage decisions;
- document titles or folder layouts that already have accepted equivalents in an adopted repository;
- results from another game's tests, simulations, market research, or release process.

Use named games only as optional reference lenses. For example, deterministic readability may be discussed through *Into the Breach*, data-driven deck construction through *Slay the Spire*, layered loops through *Hades*, factory-system observability through *Factorio*, input precision/accessibility through *Celeste*, or population pacing through *Vampire Survivors*. These comparisons are illustrative; they never supply requirements, values, or evidence for the target project.

Engine examples such as Godot, Unity, or Unreal are conditional. Do not emit engine-specific file paths, import settings, APIs, or build commands until the target project has accepted that engine.

Define every document-type abbreviation locally when the target project actually uses it. Never turn an unrelated project's acronym into a default project ID, repository namespace, role prefix, or file prefix.

## 5. Completion contract

The industrial package is structurally ready only when its profile manifest, required paths, headers, identifiers, safe relative paths, and placeholders validate.

It is content-ready only when required registers contain meaningful records, accepted or verified claims have repository-local evidence, committed traceability chains are closed, and blocked/excluded scope is explicit.

It is delivery-ready only when requested artifacts exist, their containers and signatures validate, source references resolve, hashes are recorded, and the delivery register agrees with the package. This still does not prove gameplay feel, visual quality, performance on target hardware, store acceptance, legal clearance, or release readiness unless those gates have their own accepted evidence.
