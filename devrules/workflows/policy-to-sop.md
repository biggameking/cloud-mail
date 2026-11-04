---
description: Convert an authoritative policy, standard, regulation, or internal rule into a traceable operational procedure without inventing legal approval or external authority.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
sync_module: work-system-assets
---

# Policy to SOP

## Activate when

A trusted request asks to convert policy, regulation, standards, contractual
requirements, internal rules, or an existing procedure into an SOP, checklist,
decision table, control plan, or executable operating process.

This workflow structures operational meaning. It does not provide legal advice,
approve a policy, change permissions, assign real organizational authority,
train staff, or activate the resulting process.

## Primary and composed owners

- **Primary office procedure:** this workflow.
- **Source inspection:** current file/PDF/document owner.
- **Current legal or regulatory facts:** current legal/research owner when
  high-stakes or temporally unstable information is involved.
- **Organization/project truth:** current project or policy owner.
- **Document artifact:** current document/PDF owner.
- **Forms, tables, or checklists:** current document/spreadsheet owner.
- **Communication/training/calendar rollout:** separate connected-service or
  project operations owner.

## Required inputs

- authoritative policy, standard, regulation, contract, or internal rule;
- source identity, jurisdiction, version, effective date, and amendments;
- intended scope, actors, systems, locations, and exclusions;
- process owner, decision owner, and approval owner when known;
- required evidence, records, retention, privacy, security, and audit controls;
- required format, output directory, and classification;
- whether the request is a draft interpretation or an approved operating SOP.

## Procedure

### 1. Verify source authority and completeness

Identify the controlling source and any dependencies, appendices, referenced
standards, definitions, exceptions, or later amendments. Record missing pages,
attachments, tables, diagrams, jurisdiction, version, and effective date.

For legal, regulatory, compliance, financial, medical, employment, safety, or
other high-stakes requirements, use current authoritative sources and preserve
uncertainty. A supplied document may be stale or incomplete.

### 2. Build the requirement map

For every material requirement, record:

- stable requirement ID;
- exact source locator;
- requirement statement;
- mandatory, optional, conditional, prohibited, or unclear status;
- actor or responsible role;
- trigger and deadline;
- evidence/record required;
- exception or escalation rule;
- interpretation status and reviewer.

Do not omit a requirement simply because it is hard to operationalize. Mark it
unresolved and identify the needed decision owner.

### 3. Separate source from interpretation

Classify each operational statement as:

```text
explicit source requirement
accepted organizational interpretation
implementation choice
recommended control
unresolved legal/policy interpretation
```

Never present a model inference as authoritative policy wording. Preserve exact
required wording where necessary, but avoid copying large unnecessary portions
of copyrighted or confidential sources.

### 4. Define roles and authority

Map each step and decision to a role, not an invented person. Record who performs,
reviews, approves, escalates, and retains evidence. Highlight conflicts of
interest, separation-of-duty needs, and any role that remains unassigned.

The SOP cannot grant a real role permission it does not already possess.

### 5. Design executable steps

Use `templates/work/policy-to-sop.md` or accepted project authority. Each step
must include actor, trigger, inputs, action, decision rule, expected output,
evidence, time limit, failure/exception path, and next step.

Prefer clear decision tables for conditional rules. Avoid vague verbs such as
“handle appropriately”, “ensure compliance”, or “review as needed” unless the
pass condition and evidence are defined.

### 6. Define controls, records, and retention

For each control, specify frequency/trigger, performer, pass condition, failure
response, record, classification, storage owner, retention, and access/deletion
rules. Reuse existing security, privacy, data, and audit owners.

Do not create a new private data store, credential, permission, or monitoring
service from the SOP document alone.

### 7. Model exceptions and escalation

List credible exceptions, ambiguous inputs, unavailable systems, late actions,
failed controls, emergencies, and source conflicts. Specify who may decide,
what evidence is needed, temporary limits, and when normal procedure resumes.

### 8. Validate with scenarios

Run a tabletop or synthetic fixture covering:

- normal happy path;
- boundary condition;
- missing input;
- conflicting requirement;
- missed deadline;
- failed control;
- privacy/security concern;
- exception and escalation;
- version/effective-date change.

A readable SOP is not necessarily executable. Record gaps revealed by the
scenario and revise the smallest responsible section.

### 9. Produce and inspect the artifact

Call the current document/PDF owner. Verify requirement coverage, role/step
consistency, decision tables, cross-references, evidence fields, exception paths,
change history, openability, and every rendered page/table.

### 10. Separate approval and rollout

Document approval, training, communication, access changes, calendar reminders,
system configuration, or operational activation are separate actions. Prepare a
rollout plan, but execute only through current owners with actual authority and
readback.

## Artifact contract

Minimum outputs:

```text
SOP identity and source authority
requirement-to-control traceability map
definitions and prerequisites
roles and responsibility
numbered executable procedure
decision tables
exceptions and escalation
controls and quality checks
records/privacy/retention
change history
validation and rollout status
```

## Done criteria

- controlling sources and versions are explicit;
- every material requirement is used, excluded with reason, or unresolved;
- source requirements and interpretations are distinguishable;
- steps specify actor, trigger, input, rule, output, evidence, and exception;
- roles and actual authority are not fabricated;
- scenario/tabletop checks cover normal and failure paths;
- editable and delivery artifacts pass semantic, structural, and rendered QA;
- approval, rollout, communication, permission, and system changes remain
  separate and accurately reported.

## Stop conditions

Stop when controlling authority, jurisdiction, version, effective date, or
material referenced sources are unknown; legal/policy interpretation is decisive
but unresolved; the requested procedure would require unauthorized access or
unsafe action; or approval/rollout is requested without its real owner.

## Recovery

Preserve the source inventory, requirement map, accepted interpretations,
unresolved questions, latest SOP draft, scenario results, artifact paths, and
exact review/approval action required. Do not hide ambiguity by completing a
fictional procedure.

## Observability

Record bounded source/version IDs, requirement/control IDs, scenario outcomes,
artifact identities, review decisions, and rollout receipts. Do not retain raw
confidential policy text, personal data, credentials, or private paths in shared
telemetry.
