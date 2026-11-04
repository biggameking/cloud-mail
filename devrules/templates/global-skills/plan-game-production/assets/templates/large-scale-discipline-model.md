---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Large-scale discipline model

Project: `{{PROJECT_NAME}}`<br>
Project ID: `{{PROJECT_ID}}`<br>
Generated: `{{GENERATED_DATE}}`<br>
Model status: `{{MODEL_STATUS}}`<br>
Model version: `{{MODEL_VERSION}}`

## Purpose

Use this model to register fine-grained capability ownership for a large or highly coupled project. It is a project-local view of the project-independent catalog at `{{CATALOG_PATH}}`; it does not replace the product brief, family authorities, execution plan, or state authority.

The model keeps every relevant lane visible, records an explicit applicability decision, and provides a safe route to materialize a separate specification only when an independent boundary is justified.

## Operating rules

1. Each lane has one stable `DisciplineID` and one `FamilyID`.
2. Each lane has one editable parent authority path. Generated views never become a competing authority.
3. `Review` lanes require an explicit project decision such as `Required`, `Deferred`, or `Not applicable` before the content gate.
4. A `Required` lane has an owner, reviewers, requirements, tests, evidence, and a named acceptance boundary.
5. Capability hats describe responsibility, not headcount or an HR chart.
6. Materialize a separate spec only after an independent rule boundary, owner, cadence, gate, schema, tool, or rollback need is recorded.
7. Numerical relationships remain cross-family edges; they are not hidden inside one lane's prose.
8. Generated CSV/JSON artifacts are consumers of the declared authority and must carry source and version references.

## Lane record

| Field | Required | Meaning |
| --- | --- | --- |
| `DisciplineID` | Yes | Stable lane identity, normally `DISC-<FAMILY>-NNN`. |
| `FamilyID` | Yes | One of the eight catalog families. |
| `Capability` | Yes | Capability title, not a staffing title. |
| `Purpose` | Yes | Player, production, or operating outcome owned by the lane. |
| `AuthorityBoundary` | Yes | Decisions the lane owns and decisions it explicitly defers. |
| `Applicability` | Yes | Project decision: `Required`, `Review`, `Deferred`, or `Not applicable`. |
| `ParentAuthority` | Yes | One relative path, optionally with an anchor. |
| `CanonicalPath` | Yes | Current editable authority for the project. |
| `ProposedSpecPath` | Yes | Unique candidate path for a materialized lane specification. |
| `MaterializationStatus` | Yes | `Inline` while the parent family document remains authoritative, or `Materialized` after the dedicated specification is created and registered. |
| `OwnerHat` | Yes | Accountable capability hat. |
| `ReviewerHats` | Yes | Review hats separated by the register's collection convention. |
| `DataDomains` | Yes | Stable data-domain labels used for impact routing. |
| `UpstreamRefs` / `DownstreamRefs` | As needed | IDs of authorities, systems, or contracts at the boundary. |
| `NumericalRelationship` | Yes | `Direct`, `Indirect`, or `None`. |
| `ParameterFamilyRefs` | As needed | Numeric families owned or consumed by the lane. |
| `ExperienceCurveRefs` | As needed | Target/observed experience curves affected by the lane. |
| `Status` / `Depth` | Yes | Planning state and specification depth, never gameplay evidence by themselves. |
| `RequirementRefs` / `TestRefs` / `EvidenceRefs` | Required when applicable | Closed traceability links for accepted scope. |

## Applicability decision

### Default

Use the catalog default as a prompt for review, not as an accepted project fact. Multiplayer, social, UGC, PvP, commercial, monetization, live operations, remote configuration, and localization lanes default to `Review`.

### Required

Set `Applicability=Required` only when an accepted outcome, requirement, risk, or release contract activates the lane. Record the rationale, owner, reviewer, authority, and gate.

### Deferred

Use `Deferred` when the lane may become relevant but a known trigger has not fired. Record the trigger, review date or gate, and displaced scope.

### Not applicable

Use `Not applicable` when a project constraint or accepted decision excludes the lane. Keep the row and rationale so future changes cannot silently reactivate it.

## Materialization decision

Use this decision sequence before creating a new file:

1. Identify the parent authority and the exact rule or data boundary.
2. Identify the owner, reviewer, change cadence, and gate that would be independent.
3. Identify affected requirements, systems, parameters, curves, tests, and evidence.
4. Preview the proposed path and verify it is unique and within the approved documentation root.
5. Materialize the spec and update the decomposition register in one controlled change.
6. Record the displaced sections in the parent authority and keep cross-links bidirectional.

If no independent boundary exists, keep the lane as `Inline` and add a focused section or anchor to the parent document instead.

## Numerical routing

Use `{{NUMERICAL_REGISTRY_ROOT}}` for the project-local numerical registers. A lane with a `Direct` relationship must identify parameter families, formula authorities, guardrails, target/observed curves, and regression evidence. An `Indirect` lane records the downstream effect and evidence owner. `None` means no material numerical contract is owned; it does not prohibit qualitative evidence.

## Acceptance

- Structure check: all eight families and thirty-nine catalog lanes are present with unique IDs and paths.
- Applicability check: every lane has an explicit project decision and rationale.
- Authority check: every lane has one parent authority and one canonical path.
- Boundary check: every materialized lane has a distinct owner, reviewer, and acceptance contract.
- Traceability check: required lanes connect outcome, requirement, work/data, test, evidence, and gate.
- Numerical check: parameter, curve, simulation, telemetry, dataset, and QA references resolve where the relationship is not `None`.
- Honesty check: candidate or target values are not presented as observed facts.

## Change record

| Change ID | Date | Changed lanes | Reason | Impact review | Evidence | Decision owner |
| --- | --- | --- | --- | --- | --- | --- |
| `{{CHANGE_ID}}` | `{{CHANGE_DATE}}` | `{{CHANGED_LANES}}` | `{{CHANGE_REASON}}` | `{{IMPACT_REVIEW}}` | `{{EVIDENCE_REFS}}` | `{{DECISION_OWNER}}` |
