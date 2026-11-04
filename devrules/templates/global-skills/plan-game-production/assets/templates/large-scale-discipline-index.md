---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Large-scale discipline index

Project: `{{PROJECT_NAME}}`<br>
Project ID: `{{PROJECT_ID}}`<br>
Generated: `{{GENERATED_DATE}}`<br>
Index status: `{{INDEX_STATUS}}`<br>
Index version: `{{INDEX_VERSION}}`

## Reading order

1. Read `{{PRODUCT_AUTHORITY_PATH}}` for player outcomes and product constraints.
2. Read `{{DECOMPOSITION_REGISTER_PATH}}` for lane applicability, ownership, and materialization state.
3. Read family authorities before lane specifications.
4. Read the numerical center for parameters, curves, simulations, telemetry, datasets, and rollback.
5. Read execution, tests, and evidence only for the lanes in the current gate scope.

## Authority map

| Layer | Authority path | Editable? | Purpose | Owner | Status |
| --- | --- | --- | --- | --- | --- |
| Product | `{{PRODUCT_AUTHORITY_PATH}}` | `{{PRODUCT_EDITABLE}}` | Player outcome and product trade-offs | `{{PRODUCT_OWNER}}` | `{{PRODUCT_STATUS}}` |
| Family | `{{FAMILY_AUTHORITY_PATH}}` | `{{FAMILY_EDITABLE}}` | Broad domain intent and cross-lane context | `{{FAMILY_OWNER}}` | `{{FAMILY_STATUS}}` |
| Lane | `{{LANE_AUTHORITY_PATH}}` | `{{LANE_EDITABLE}}` | Independent rule, data, or gate boundary | `{{LANE_OWNER}}` | `{{LANE_STATUS}}` |
| Numerical | `{{NUMERICAL_AUTHORITY_PATH}}` | `{{NUMERICAL_EDITABLE}}` | Horizontal parameter and evidence governance | `{{NUMERICAL_OWNER}}` | `{{NUMERICAL_STATUS}}` |
| Execution | `{{EXECUTION_AUTHORITY_PATH}}` | `{{EXECUTION_EDITABLE}}` | Work, dependency, and state transition | `{{EXECUTION_OWNER}}` | `{{EXECUTION_STATUS}}` |

## Family coverage

| Family ID | Family title | Lane count | Required | Review | Deferred | Not applicable | Family authority | Next decision |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `systems` | Systems | 3 | `{{SYSTEMS_REQUIRED}}` | `{{SYSTEMS_REVIEW}}` | `{{SYSTEMS_DEFERRED}}` | `{{SYSTEMS_NA}}` | `{{SYSTEMS_AUTHORITY}}` | `{{SYSTEMS_NEXT_DECISION}}` |
| `combat` | Combat | 5 | `{{COMBAT_REQUIRED}}` | `{{COMBAT_REVIEW}}` | `{{COMBAT_DEFERRED}}` | `{{COMBAT_NA}}` | `{{COMBAT_AUTHORITY}}` | `{{COMBAT_NEXT_DECISION}}` |
| `balance` | Balance | 5 | `{{BALANCE_REQUIRED}}` | `{{BALANCE_REVIEW}}` | `{{BALANCE_DEFERRED}}` | `{{BALANCE_NA}}` | `{{BALANCE_AUTHORITY}}` | `{{BALANCE_NEXT_DECISION}}` |
| `levels-content` | Levels and content | 5 | `{{LEVELS_REQUIRED}}` | `{{LEVELS_REVIEW}}` | `{{LEVELS_DEFERRED}}` | `{{LEVELS_NA}}` | `{{LEVELS_AUTHORITY}}` | `{{LEVELS_NEXT_DECISION}}` |
| `uiux` | UI and UX | 5 | `{{UIUX_REQUIRED}}` | `{{UIUX_REVIEW}}` | `{{UIUX_DEFERRED}}` | `{{UIUX_NA}}` | `{{UIUX_AUTHORITY}}` | `{{UIUX_NEXT_DECISION}}` |
| `narrative-localization` | Narrative and localization | 5 | `{{NARRATIVE_REQUIRED}}` | `{{NARRATIVE_REVIEW}}` | `{{NARRATIVE_DEFERRED}}` | `{{NARRATIVE_NA}}` | `{{NARRATIVE_AUTHORITY}}` | `{{NARRATIVE_NEXT_DECISION}}` |
| `operations-commercial` | Operations and commercial | 5 | `{{OPS_REQUIRED}}` | `{{OPS_REVIEW}}` | `{{OPS_DEFERRED}}` | `{{OPS_NA}}` | `{{OPS_AUTHORITY}}` | `{{OPS_NEXT_DECISION}}` |
| `technical-data` | Technical and data | 6 | `{{TECH_REQUIRED}}` | `{{TECH_REVIEW}}` | `{{TECH_DEFERRED}}` | `{{TECH_NA}}` | `{{TECH_AUTHORITY}}` | `{{TECH_NEXT_DECISION}}` |

## Lane register views

| Discipline ID | Capability | Applicability | Canonical path | Materialization | Owner | Reviewers | Numerical relationship | Open risk | Next validation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `{{DISCIPLINE_ID}}` | `{{CAPABILITY}}` | `{{APPLICABILITY}}` | `{{CANONICAL_PATH}}` | `{{MATERIALIZATION_STATUS}}` | `{{OWNER_HAT}}` | `{{REVIEWER_HATS}}` | `{{NUMERICAL_RELATIONSHIP}}` | `{{OPEN_RISK}}` | `{{NEXT_VALIDATION}}` |

The row above is a view placeholder. Populate it from the decomposition register; do not edit this index as an independent authority.

## Numerical center

| Register | Path | Owner | Current version | Hash or schema | Gate status | Rollback target |
| --- | --- | --- | --- | --- | --- | --- |
| Parameter families | `{{PARAMETER_FAMILIES_PATH}}` | `{{PARAMETER_FAMILIES_OWNER}}` | `{{PARAMETER_FAMILIES_VERSION}}` | `{{PARAMETER_FAMILIES_HASH}}` | `{{PARAMETER_FAMILIES_GATE}}` | `{{PARAMETER_FAMILIES_ROLLBACK}}` |
| Parameter impacts | `{{PARAMETER_IMPACTS_PATH}}` | `{{PARAMETER_IMPACTS_OWNER}}` | `{{PARAMETER_IMPACTS_VERSION}}` | `{{PARAMETER_IMPACTS_HASH}}` | `{{PARAMETER_IMPACTS_GATE}}` | `{{PARAMETER_IMPACTS_ROLLBACK}}` |
| Experience curves | `{{EXPERIENCE_CURVES_PATH}}` | `{{EXPERIENCE_CURVES_OWNER}}` | `{{EXPERIENCE_CURVES_VERSION}}` | `{{EXPERIENCE_CURVES_HASH}}` | `{{EXPERIENCE_CURVES_GATE}}` | `{{EXPERIENCE_CURVES_ROLLBACK}}` |
| Simulations | `{{SIMULATIONS_PATH}}` | `{{SIMULATIONS_OWNER}}` | `{{SIMULATIONS_VERSION}}` | `{{SIMULATIONS_HASH}}` | `{{SIMULATIONS_GATE}}` | `{{SIMULATIONS_ROLLBACK}}` |
| Telemetry | `{{TELEMETRY_PATH}}` | `{{TELEMETRY_OWNER}}` | `{{TELEMETRY_VERSION}}` | `{{TELEMETRY_HASH}}` | `{{TELEMETRY_GATE}}` | `{{TELEMETRY_ROLLBACK}}` |

## Gate checklist

- `{{STRUCTURE_GATE_STATUS}}` — catalog, counts, IDs, and unique paths validate.
- `{{CONTENT_GATE_STATUS}}` — required lanes have owners, rules, data, tests, and evidence.
- `{{NUMERICAL_GATE_STATUS}}` — parameter, formula, curve, simulation, telemetry, dataset, and rollback chain validates.
- `{{DELIVERY_GATE_STATUS}}` — generated exports and package artifacts reproduce from declared authorities.

## Open decisions

| Decision ID | Lane or register | Question | Owner | Due gate | Evidence required | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `{{DECISION_ID}}` | `{{DECISION_SCOPE}}` | `{{DECISION_QUESTION}}` | `{{DECISION_OWNER}}` | `{{DECISION_GATE}}` | `{{DECISION_EVIDENCE}}` | `{{DECISION_STATUS}}` |

## Change log

| Change ID | Date | Summary | Impacted authorities | Evidence | Decision |
| --- | --- | --- | --- | --- | --- |
| `{{CHANGE_ID}}` | `{{CHANGE_DATE}}` | `{{CHANGE_SUMMARY}}` | `{{IMPACTED_AUTHORITIES}}` | `{{CHANGE_EVIDENCE}}` | `{{CHANGE_DECISION}}` |
