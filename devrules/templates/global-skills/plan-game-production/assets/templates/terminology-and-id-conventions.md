---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Terminology and identifier conventions

Status: Candidate<br>
Project ID: `{{PROJECT_ID}}`

## Rules

- Define project vocabulary before using abbreviations in normative documents.
- Keep identifiers stable after external references exist; supersede rather than silently reuse.
- Use the project-selected prefix only inside the target project. The Skill does not provide a game-specific prefix.
- Keep file paths relative and repository-local in profiles, registers, manifests, and evidence.
- Define document-type abbreviations locally only when the target project actually uses them. Never reuse an unrelated project's acronym as a project identity or default prefix.

## Default identifier families

| Family | Example shape | Owner |
| --- | --- | --- |
| Product goal/pillar | `PILLAR-001` | Product authority |
| Requirement | `REQ-001` | Requirements register |
| Rule | `RULE-001` | Discipline authority |
| Parameter | `PAR-001` | Parameter register |
| Content | `CONTENT-001` | Content register |
| Work package | `PKG-001` | Execution plan |
| Test | `TEST-001` | QA register |
| Telemetry event | `EVT-001` | Telemetry register |
| Simulation | `SIM-001` | Simulation register |
| Evidence | `EVID-001` | Evidence index or referenced artifact |
| Trace chain | `TRACE-001` | Traceability register |

These shapes are generic defaults and may be mapped to an accepted existing convention during `Adopt`.

## Project glossary

| Term | Definition | Status | Authority | Notes |
| --- | --- | --- | --- | --- |
| Candidate term | Candidate definition | Review | Candidate | Replace with project vocabulary |
