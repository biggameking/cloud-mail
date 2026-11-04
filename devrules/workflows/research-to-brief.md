---
description: Convert bounded, current, cited research into a decision-oriented office brief without duplicating research or document artifact owners.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
sync_module: work-system-assets
---

# Research to Brief

## Activate when

A trusted request asks to turn research, source material, a dossier, market or
policy evidence, or an investigation into a brief, memo, recommendation, or
bounded report for a defined audience or decision.

Do not activate merely because a task contains the words “research” or “report”
when the real task is software implementation, debugging, release, legal advice,
financial execution, or another more specific owner.

## Primary and composed owners

- **Primary office procedure:** this workflow.
- **Source discovery/acquisition:** current browser, file, research, connector,
  or domain-specific owner.
- **Factual verification:** current source-check/evidence owner.
- **Document generation:** current Markdown/DOCX/PDF/HTML owner.
- **Charts/tables:** current spreadsheet/chart owner when needed.
- **External sharing/publication:** separate connected-service or publication
  owner.

This workflow does not fetch, parse, render, upload, or publish by itself.

## Required inputs

- decision or task the brief serves;
- audience and expected action;
- scope, exclusions, depth, time horizon, geography, and evidence cutoff;
- authoritative source set or explicit acquisition plan;
- required format and output location;
- confidentiality and citation requirements;
- project terminology or style authority, when applicable.

## Missing decisions

Before substantial research, resolve or record:

- ambiguous decision question;
- unsupported geographic/time scope;
- required freshness;
- acceptable primary/secondary evidence balance;
- whether recommendations are requested;
- whether a draft or externally approved artifact is needed;
- whether confidential sources may leave the local environment.

Safe local research and drafting should proceed without fictional departmental
approval. Real confidential egress, cost, publication, or external sharing still
requires its actual owner and authority.

## Procedure

### 1. Frame the decision

Write one bounded question and the decision criteria. Record non-goals and what
would make the answer materially different.

### 2. Build the source plan

Separate:

- required primary or official sources;
- corroborating independent sources;
- supplied local files;
- existing project truth;
- claims likely to change and requiring current verification;
- known source gaps or access blockers.

Do not use source quantity as a proxy for coverage. Prefer the smallest source
set that supports the material claims and competing interpretations.

### 3. Acquire through current owners

Use the existing browser/file/connector/domain owner. Retain source identity,
version/date, retrieval time where relevant, and evidence references. Do not put
credentials, cookies, raw private bodies, or unnecessary copyrighted text into
the brief or shared evidence.

### 4. Build the claim map

For each material claim, record:

- claim statement;
- confirmed fact, source claim, synthesis, inference, dispute, or unknown;
- supporting evidence;
- source date/version;
- counterevidence;
- relevance to the decision;
- limitation and confidence basis.

A source summary is not a claim map. Missing evidence remains explicit.

### 5. Compare options

When the task is decision-oriented, compare credible options using the same
criteria. Include cost/effort, dependencies, risk, reversibility, time, and what
new evidence would change the ranking.

### 6. Draft the brief

Use `templates/work/research-brief.md` or the accepted project-native structure.
Lead with the answer, not the research chronology. Keep detailed search notes,
calculations, and excluded evidence in the appendix only when audit value
justifies them.

### 7. Generate the artifact

Call the current format owner for Markdown, DOCX, PDF, HTML, spreadsheet, or
other requested output. The editable source and delivery artifact must have
clear authority and exact paths.

### 8. Verify

Check:

- every material factual claim has reachable evidence;
- current claims meet the evidence cutoff;
- contradictory evidence and uncertainty remain visible;
- options use comparable criteria;
- recommendation follows from stated assumptions;
- citations resolve;
- units, dates, currencies, names, and calculations are consistent;
- the generated file opens and any rendered pages/tables/charts are inspected;
- private or copyrighted material is minimized and correctly classified;
- no external share or publication occurred implicitly.

## Artifact contract

Minimum brief sections:

```text
identity and decision served
executive answer
decision context
key findings
options
recommendation
risks and uncertainty
source and claim map
next actions
bounded appendix
```

## Done criteria

- decision question and audience are explicit;
- source and claim maps cover all material conclusions;
- recommendation, assumptions, and change conditions are explicit;
- required editable and delivery artifacts exist at exact paths;
- semantic, structural, citation, calculation, and visual checks pass;
- unavailable evidence and remaining decisions are reported;
- external sharing/publication is either separately completed with readback or
  clearly unexecuted.

## Stop conditions

Stop when a material claim cannot be verified, source rights/confidentiality do
not permit the requested destination, scope is too ambiguous to support a useful
brief, the current source owner fails, or an external/cost action lacks its
separate authority.

## Recovery

Preserve the framed question, source inventory, claim map, completed sections,
failed source attempts, current artifact paths, validation results, and exact
next evidence/action. Do not repeat identical searches without a new hypothesis.

## Observability

Record bounded query/scope metadata, source/evidence references, claim statuses,
artifact identities, and validation results. Do not record raw private sources,
credentials, personal data, or full prompts/responses in shared telemetry.
