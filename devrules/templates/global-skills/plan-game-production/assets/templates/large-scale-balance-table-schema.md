---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Large-scale balance table schema

Project: `{{PROJECT_NAME}}`<br>
Project ID: `{{PROJECT_ID}}`<br>
Generated: `{{GENERATED_DATE}}`<br>
Schema status: `{{SCHEMA_STATUS}}`<br>
Schema version: `{{SCHEMA_VERSION}}`

## Authority and generated outputs

- Editable source: `{{EDITABLE_SOURCE_PATH}}`
- Generated CSV root: `{{GENERATED_CSV_ROOT}}`
- Generated JSON root: `{{GENERATED_JSON_ROOT}}`
- Schema validator: `{{SCHEMA_VALIDATOR}}`
- Formula validator: `{{FORMULA_VALIDATOR}}`
- Current data version: `{{DATA_VERSION}}`
- Current data hash: `{{DATA_HASH}}`
- Rollback target: `{{ROLLBACK_TARGET}}`

## Table registry

| Table | Primary purpose | Primary key | Required authority | Generated consumers | Owner hat | Validation | Audit evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `large-scale-parameters.csv` | Parameter values, formulas, bounds, and evidence | `ParameterID` | `{{PARAMETERS_AUTHORITY}}` | `{{PARAMETERS_CONSUMERS}}` | `{{PARAMETERS_OWNER}}` | `{{PARAMETERS_VALIDATION}}` | `{{PARAMETERS_AUDIT}}` |
| `parameter-families.csv` | Grouped ownership and numerical domains | `ParameterFamilyID` | `{{FAMILIES_AUTHORITY}}` | `{{FAMILIES_CONSUMERS}}` | `{{FAMILIES_OWNER}}` | `{{FAMILIES_VALIDATION}}` | `{{FAMILIES_AUDIT}}` |
| `parameter-impact-matrix.csv` | Parameter and discipline/system impact edges | `ImpactID` | `{{IMPACT_AUTHORITY}}` | `{{IMPACT_CONSUMERS}}` | `{{IMPACT_OWNER}}` | `{{IMPACT_VALIDATION}}` | `{{IMPACT_AUDIT}}` |
| `experience-curves.csv` | Target versus observed player-experience curves | `CurveID` | `{{CURVES_AUTHORITY}}` | `{{CURVES_CONSUMERS}}` | `{{CURVES_OWNER}}` | `{{CURVES_VALIDATION}}` | `{{CURVES_AUDIT}}` |
| `economy-flows.csv` | Resource sources, sinks, conversions, and caps | `FlowID` | `{{ECONOMY_AUTHORITY}}` | `{{ECONOMY_CONSUMERS}}` | `{{ECONOMY_OWNER}}` | `{{ECONOMY_VALIDATION}}` | `{{ECONOMY_AUDIT}}` |
| `reward-drops.csv` | Reward pools, expected value, variance, and seeds | `RewardTableID` | `{{REWARDS_AUTHORITY}}` | `{{REWARDS_CONSUMERS}}` | `{{REWARDS_OWNER}}` | `{{REWARDS_VALIDATION}}` | `{{REWARDS_AUDIT}}` |
| `monetization-conditions.csv` | Conditional commercial eligibility and fairness | `OfferID` | `{{MONETIZATION_AUTHORITY}}` | `{{MONETIZATION_CONSUMERS}}` | `{{MONETIZATION_OWNER}}` | `{{MONETIZATION_VALIDATION}}` | `{{MONETIZATION_AUDIT}}` |
| `tuning-experiments.csv` | Reproducible parameter-family experiments | `ExperimentID` | `{{EXPERIMENT_AUTHORITY}}` | `{{EXPERIMENT_CONSUMERS}}` | `{{EXPERIMENT_OWNER}}` | `{{EXPERIMENT_VALIDATION}}` | `{{EXPERIMENT_AUDIT}}` |
| `numeric-version-manifest.csv` | Effective versions, hashes, migration, rollback | `VersionID` | `{{VERSION_AUTHORITY}}` | `{{VERSION_CONSUMERS}}` | `{{VERSION_OWNER}}` | `{{VERSION_VALIDATION}}` | `{{VERSION_AUDIT}}` |
| `large-scale-simulation-scenarios.csv` | Reproducible scenarios, baselines, and tolerances | `SimulationID` | `{{SIMULATION_AUTHORITY}}` | `{{SIMULATION_CONSUMERS}}` | `{{SIMULATION_OWNER}}` | `{{SIMULATION_VALIDATION}}` | `{{SIMULATION_AUDIT}}` |
| `large-scale-telemetry-events.csv` | Event schema, metrics, experiments, privacy, retention | `EventID` | `{{TELEMETRY_AUTHORITY}}` | `{{TELEMETRY_CONSUMERS}}` | `{{TELEMETRY_OWNER}}` | `{{TELEMETRY_VALIDATION}}` | `{{TELEMETRY_AUDIT}}` |
| `large-scale-dataset-registry.csv` | Dataset authority, hash, drift, and rollback | `DatasetID` | `{{DATASET_AUTHORITY}}` | `{{DATASET_CONSUMERS}}` | `{{DATASET_OWNER}}` | `{{DATASET_VALIDATION}}` | `{{DATASET_AUDIT}}` |
| `large-scale-qa-cases.csv` | Parameter-set QA, metrics, tolerances, and evidence | `TestID` | `{{QA_AUTHORITY}}` | `{{QA_CONSUMERS}}` | `{{QA_OWNER}}` | `{{QA_VALIDATION}}` | `{{QA_AUDIT}}` |

## Field contract

### Parameter fields

| Field | Type | Required | Unit/enum | Null behavior | Validation |
| --- | --- | --- | --- | --- | --- |
| `ParameterID` | string | Yes | stable ID | forbidden | uniqueness and reference resolution |
| `ParameterFamilyID` | string | Yes | family ID | forbidden | family exists |
| `ValueType` | enum | Yes | numeric or declared scalar type | forbidden | type parser |
| `Value` | scalar/expression | Yes | unit declared separately | forbidden | value/formula evaluation |
| `FormulaID` | string | Conditional | formula registry ID | required when derived | formula resolution |
| `Precision` | integer/decimal | Yes | declared precision | default prohibited | numeric contract check |
| `Rounding` | enum/expression | Yes | declared policy | default prohibited | deterministic rounding check |
| `Clamp` | expression | Yes | lower/upper or policy | explicit none allowed | bound validation |
| `DependsOn` | references | Conditional | parameter IDs | empty when independent | DAG check |
| `Guardrail` | expression/reference | Yes | metric/range | explicit none requires rationale | guardrail check |
| `Baseline` | scalar/reference | Yes | version or value | forbidden | baseline resolution |
| `Rollback` | scalar/reference/procedure | Yes | version or value | forbidden | rollback resolution |
| `EffectiveVersion` | string | Yes | manifest ID | forbidden | manifest lookup |
| `Evidence` | references | Yes | evidence IDs/paths | forbidden | evidence lookup |

### Experience and economy fields

Experience curves require segment, observation window, denominator, horizontal axis, vertical metric, target shape/range, observed value and evidence, metrics, simulations, and guardrails. Economy flows require source/sink/conversion type, amount formula, unit, frequency, caps or prerequisites, affected curves, telemetry, simulation, version, owner, and evidence.

### Reward and commercial fields

Reward/drop tables require eligibility, pools, weight and quantity formulas, expected value, variance, pity/guarantee behavior, seed policy, progression references, commercial references when applicable, telemetry, simulation, version, owner, and evidence. Commercial conditions require applicability, eligibility expression, prices/currencies, entitlement flow, region/platform/consent, exclusion/fairness rules, experiment and telemetry references, compliance evidence, version, owner, and status.

### Audit fields

Every generated table must be reproducible from one editable authority and carry a version, schema/formula hash where applicable, validation result, owner, status, and evidence. Audit evidence must identify the exact source version, command or procedure, inputs, output hash, reviewer, and date.

## Formula contract

| Formula ID | Expression | Inputs and units | Output and unit | Precision | Rounding | Clamp | Dependencies | Guardrail | Test |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `{{FORMULA_ID}}` | `{{FORMULA_EXPRESSION}}` | `{{FORMULA_INPUTS}}` | `{{FORMULA_OUTPUT}}` | `{{FORMULA_PRECISION}}` | `{{FORMULA_ROUNDING}}` | `{{FORMULA_CLAMP}}` | `{{FORMULA_DEPENDENCIES}}` | `{{FORMULA_GUARDRAIL}}` | `{{FORMULA_TEST}}` |

## Version, drift, and rollback

- Parameter set hash: `{{PARAMETER_SET_HASH}}`
- Formula/schema hash: `{{FORMULA_SCHEMA_HASH}}`
- Dataset hash: `{{DATASET_HASH}}`
- Drift metric and threshold: `{{DRIFT_METRIC_THRESHOLD}}`
- Drift report: `{{DRIFT_REPORT_PATH}}`
- Migration path: `{{MIGRATION_PATH}}`
- Rollback target and procedure: `{{ROLLBACK_TARGET_PROCEDURE}}`

## Acceptance

- IDs, types, units, ranges, enums, defaults, keys, references, null behavior, and ordering validate.
- Formulas resolve, evaluate deterministically, and connect to player-visible or operational outcomes.
- Targets, seed values, and provisional baselines remain distinct from observed evidence.
- Simulation, telemetry, dataset, and QA contracts resolve to the declared version and hash.
- Drift and rollback evidence is saved before a numeric version is accepted.
- The accepting reviewer is `{{ACCEPTING_REVIEWER}}` and the evidence bundle is `{{EVIDENCE_BUNDLE}}`.
