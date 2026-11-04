---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Large-scale discipline specification

Project: `{{PROJECT_NAME}}`<br>
Project ID: `{{PROJECT_ID}}`<br>
Generated: `{{GENERATED_DATE}}`<br>
Discipline ID: `{{DISCIPLINE_ID}}`<br>
Family: `{{FAMILY_ID}}`<br>
Capability: `{{CAPABILITY}}`<br>
Status: `{{STATUS}}`<br>
Version: `{{VERSION}}`

## Authority and ownership

- Parent authority: `{{PARENT_AUTHORITY}}`
- Canonical path: `{{CANONICAL_PATH}}`
- Proposed path: `{{PROPOSED_SPEC_PATH}}`
- Materialization status: `{{MATERIALIZATION_STATUS}}`
- Applicability: `{{APPLICABILITY}}`
- Applicability rationale: `{{APPLICABILITY_RATIONALE}}`
- Owner hat: `{{OWNER_HAT}}`
- Reviewer hats: `{{REVIEWER_HATS}}`
- Decision owner: `{{DECISION_OWNER}}`
- Review cadence: `{{REVIEW_CADENCE}}`

This specification is authoritative only for the boundary stated below. Parent and sibling authorities remain authoritative for their own decisions.

## Purpose and player outcome

{{PURPOSE}}

Player or production outcome references: `{{PLAYER_OUTCOME_REFS}}`

Requirement references: `{{REQUIREMENT_REFS}}`

## Scope and exclusions

### In scope

- `{{IN_SCOPE_1}}`
- `{{IN_SCOPE_2}}`
- `{{IN_SCOPE_3}}`

### Candidate or deferred

- `{{CANDIDATE_SCOPE_1}}`
- `{{CANDIDATE_SCOPE_2}}`

### Excluded

- `{{EXCLUDED_SCOPE_1}}`
- `{{EXCLUDED_SCOPE_2}}`

## Authority boundary

### Owns

{{AUTHORITY_OWNS}}

### Defers

{{AUTHORITY_DEFERS}}

### Cross-boundary decisions

| Decision | This authority | Other authority | Resolution rule | Decision record |
| --- | --- | --- | --- | --- |
| `{{BOUNDARY_DECISION}}` | `{{THIS_SIDE}}` | `{{OTHER_SIDE}}` | `{{RESOLUTION_RULE}}` | `{{DECISION_RECORD}}` |

## Inputs and outputs

| Input or dependency | Source authority | Required state | Contract or schema | Output or consumer | Failure handling |
| --- | --- | --- | --- | --- | --- |
| `{{INPUT_ID}}` | `{{INPUT_AUTHORITY}}` | `{{INPUT_STATE}}` | `{{INPUT_SCHEMA}}` | `{{OUTPUT_CONSUMER}}` | `{{INPUT_FAILURE}}` |

## Rules and state model

### Actors, resources, and state

| Entity or resource | Owner | State | Transition trigger | Guardrail | Observable feedback |
| --- | --- | --- | --- | --- | --- |
| `{{ENTITY_ID}}` | `{{ENTITY_OWNER}}` | `{{ENTITY_STATE}}` | `{{TRIGGER}}` | `{{GUARDRAIL}}` | `{{FEEDBACK}}` |

### Normative rules

1. `{{RULE_1}}`
2. `{{RULE_2}}`
3. `{{RULE_3}}`

Rules must be deterministic enough that two implementers can derive the same behavior. If a rule depends on another authority, reference its ID rather than copying its text.

### Edge cases and recovery

| Case ID | Trigger or condition | Expected behavior | Recovery | Telemetry or evidence |
| --- | --- | --- | --- | --- |
| `{{EDGE_CASE_ID}}` | `{{EDGE_CASE_TRIGGER}}` | `{{EDGE_CASE_EXPECTED}}` | `{{EDGE_CASE_RECOVERY}}` | `{{EDGE_CASE_EVIDENCE}}` |

## Data and interface contract

| Field or interface | Type | Required | Unit or enum | Range or clamp | Source | Consumer | Versioning | Null/failure behavior |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `{{FIELD_NAME}}` | `{{FIELD_TYPE}}` | `{{FIELD_REQUIRED}}` | `{{FIELD_UNIT}}` | `{{FIELD_RANGE}}` | `{{FIELD_SOURCE}}` | `{{FIELD_CONSUMER}}` | `{{FIELD_VERSIONING}}` | `{{FIELD_NULL_BEHAVIOR}}` |

Generated exports: `{{GENERATED_EXPORTS}}`<br>
Editable source: `{{EDITABLE_SOURCE}}`<br>
Schema or formula version: `{{SCHEMA_VERSION}}`<br>
Schema or formula hash: `{{SCHEMA_HASH}}`

## Numerical relationship

- Relationship: `{{NUMERICAL_RELATIONSHIP}}`
- Rationale: `{{NUMERICAL_RATIONALE}}`
- Parameter family references: `{{PARAMETER_FAMILY_REFS}}`
- Impact matrix references: `{{IMPACT_REFS}}`
- Experience curve references: `{{EXPERIENCE_CURVE_REFS}}`
- Guardrail references: `{{NUMERICAL_GUARDRAIL_REFS}}`
- Baseline and rollback: `{{NUMERICAL_BASELINE_ROLLBACK}}`

If the relationship is `Direct`, this authority must define or consume explicit units, precision, rounding, clamps, dependencies, guardrails, baseline, rollback, effective version, and evidence. If it is `Indirect`, document the effect and downstream owner. If it is `None`, state why no material numeric contract is owned.

## Production workflow

| Step | Owner | Input | Output | Validation | Rollback |
| --- | --- | --- | --- | --- | --- |
| `{{WORKFLOW_STEP}}` | `{{WORKFLOW_OWNER}}` | `{{WORKFLOW_INPUT}}` | `{{WORKFLOW_OUTPUT}}` | `{{WORKFLOW_VALIDATION}}` | `{{WORKFLOW_ROLLBACK}}` |

Tools and scripts: `{{TOOLS_AND_SCRIPTS}}`<br>
Import/export boundary: `{{IMPORT_EXPORT_BOUNDARY}}`<br>
Performance or capacity budget: `{{PERFORMANCE_BUDGET}}`

## Tests, telemetry, and simulation

Test references: `{{TEST_REFS}}`<br>
Telemetry references: `{{TELEMETRY_REFS}}`<br>
Simulation references: `{{SIMULATION_REFS}}`<br>
Dataset references: `{{DATASET_REFS}}`

| Evidence type | Scenario or metric | Baseline | Tolerance or guardrail | Seed/configuration | Evidence path | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `{{EVIDENCE_TYPE}}` | `{{EVIDENCE_SCENARIO}}` | `{{EVIDENCE_BASELINE}}` | `{{EVIDENCE_TOLERANCE}}` | `{{EVIDENCE_SEED}}` | `{{EVIDENCE_PATH}}` | `{{EVIDENCE_STATUS}}` |

## Acceptance

- Structural acceptance: `{{STRUCTURAL_ACCEPTANCE}}`
- Behavioral acceptance: `{{BEHAVIORAL_ACCEPTANCE}}`
- Data acceptance: `{{DATA_ACCEPTANCE}}`
- Numerical acceptance: `{{NUMERICAL_ACCEPTANCE}}`
- Usability/accessibility acceptance, if applicable: `{{ACCESSIBILITY_ACCEPTANCE}}`
- Performance/platform acceptance, if applicable: `{{PLATFORM_ACCEPTANCE}}`
- Evidence required: `{{ACCEPTANCE_EVIDENCE}}`
- Accepting reviewer: `{{ACCEPTING_REVIEWER}}`
- Gate decision: `{{GATE_DECISION}}`

File presence or a structural validator PASS does not by itself satisfy behavioral, visual, usability, performance, privacy, or release acceptance.

## Risks and unresolved decisions

| ID | Risk or question | Impact | Uncertainty | Validation | Owner | Gate | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `{{RISK_ID}}` | `{{RISK_QUESTION}}` | `{{RISK_IMPACT}}` | `{{RISK_UNCERTAINTY}}` | `{{RISK_VALIDATION}}` | `{{RISK_OWNER}}` | `{{RISK_GATE}}` | `{{RISK_STATUS}}` |

## Change impact and traceability

| Changed ID | Affected authority/system | Parameter/curve/data impact | Test impact | Evidence impact | Rollback | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| `{{CHANGED_ID}}` | `{{AFFECTED_AUTHORITY}}` | `{{AFFECTED_NUMERICAL}}` | `{{AFFECTED_TESTS}}` | `{{AFFECTED_EVIDENCE}}` | `{{CHANGE_ROLLBACK}}` | `{{CHANGE_DECISION}}` |

Traceability chain: `{{PLAYER_OUTCOME}}` → `{{REQUIREMENT_ID}}` → `{{WORK_PACKAGE_ID}}` → `{{IMPLEMENTATION_OR_DATA_ID}}` → `{{TEST_ID}}` → `{{EVIDENCE_ID}}` → `{{GATE_DECISION_ID}}`.

## Change log

| Change ID | Date | Author hat | Summary | Impact review | Evidence | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| `{{CHANGE_ID}}` | `{{CHANGE_DATE}}` | `{{CHANGE_AUTHOR}}` | `{{CHANGE_SUMMARY}}` | `{{CHANGE_IMPACT_REVIEW}}` | `{{CHANGE_EVIDENCE}}` | `{{CHANGE_DECISION}}` |
