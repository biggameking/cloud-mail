---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# {{PROJECT_NAME}} industrial package

Status: Candidate<br>
Profile: Industrial<br>
Project ID: `{{PROJECT_ID}}`<br>
Generated: {{GENERATED_DATE}}

This is a derived navigation view, not a canonical design authority.

## Authority order

1. [`../game/00_governance/canonical-docs.md`](../game/00_governance/canonical-docs.md)
2. Domain authorities under `docs/game`
3. Execution orchestration under `docs/execution-plan`
4. Material engineering under `docs/design-materials`
5. Authoring registers under `data/authoring`
6. Machine state under `project-state`
7. Evidence and validation reports
8. Generated deliverables

## Profile and registers

- Profile: [`../../industrial-package.json`](../../industrial-package.json)
- Product goals: [`../../data/authoring/product-goals.csv`](../../data/authoring/product-goals.csv)
- Requirements: [`../../data/authoring/requirements.csv`](../../data/authoring/requirements.csv)
- Parameters: [`../../data/authoring/parameters.csv`](../../data/authoring/parameters.csv)
- Content: [`../../data/authoring/content-register.csv`](../../data/authoring/content-register.csv)
- QA cases: [`../../data/authoring/qa-cases.csv`](../../data/authoring/qa-cases.csv)
- Telemetry: [`../../data/authoring/telemetry-events.csv`](../../data/authoring/telemetry-events.csv)
- Simulations: [`../../data/authoring/simulation-scenarios.csv`](../../data/authoring/simulation-scenarios.csv)
- Dataset registry: [`../../data/dataset-registry.csv`](../../data/dataset-registry.csv)
- Source register: [`../../data/source-register.csv`](../../data/source-register.csv)
- Gate decisions: [`../../data/authoring/gate-decisions.csv`](../../data/authoring/gate-decisions.csv)
- Deliverables: [`../../deliverables/deliverable-register.csv`](../../deliverables/deliverable-register.csv)

## Validation sequence

```powershell
python tools/validate_game_production_workspace.py .
python tools/validate_industrial_package.py . --gate structure
python tools/validate_industrial_package.py . --gate content
python tools/validate_industrial_package.py . --gate delivery
python tools/build_industrial_package.py . --apply
```

The fresh scaffold is expected to pass the structure gate and remain incomplete at content and delivery gates until real project data and evidence are supplied.
