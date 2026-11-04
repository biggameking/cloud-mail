---
description: Convert an accepted brief, report, or proposal into a source-bound presentation through existing slide, chart, image, and visual-quality owners.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
sync_module: work-system-assets
---

# Brief to Presentation

## Activate when

A trusted request asks to convert an accepted brief, memo, report, proposal,
research package, or decision record into a presentation, slide deck, PPTX, or
presentation-ready narrative.

Do not make this workflow primary when the real task is to implement or debug a
presentation renderer, fix PPTX export code, build a slideshow application, or
release software. Engineering remains primary in those cases.

## Primary and composed owners

- **Primary office procedure:** this workflow.
- **Source brief/report authority:** current document, research, project, or
  product truth owner.
- **Charts and data:** current spreadsheet/chart owner.
- **Images, diagrams, and visual assets:** current image/design owner.
- **PPTX or slide artifact generation:** current presentation owner.
- **Rendered-slide inspection:** current visual-quality owner.
- **Upload, sharing, presenting, or publication:** separate connected-service or
  publication owner.

This workflow owns narrative conversion and acceptance criteria, not the slide
file format or visual rendering engine.

## Required inputs

- accepted source brief/report and its version/digest;
- audience, delivery setting, duration, and presenter;
- decision or action expected from the audience;
- required slide count/range and aspect ratio;
- visual/design authority, brand assets, and accessibility constraints;
- required charts, images, diagrams, demos, media, appendix, and speaker notes;
- source/licence information for visual assets;
- required editable/delivery formats and exact output paths;
- classification and external-delivery status.

## Procedure

### 1. Validate the source brief

Confirm the source artifact is accepted for presentation use and identify:

- thesis and intended decision;
- material claims and evidence;
- recommendation and alternatives;
- assumptions, uncertainty, and counterevidence;
- content that must remain verbatim;
- content too detailed for the main narrative;
- stale or unresolved items.

Do not use an old or contradictory draft without explicitly resolving the
source-of-truth conflict.

### 2. Define audience and delivery constraints

Record audience knowledge, objections, decision authority, viewing distance,
room/device, duration, interaction mode, locale, accessibility needs, and whether
the deck must stand alone without narration.

These constraints determine information density, chart detail, notes, appendix,
and visual scale.

### 3. Design the narrative arc

Use `templates/work/presentation-brief.md` or project-native authority. Build a
coherent sequence such as:

```text
context
problem or opportunity
evidence
options
recommendation
implementation or next action
close
```

Each slide should answer one audience question and advance the decision. Do not
convert every source heading into a slide or distribute paragraphs arbitrarily.

### 4. Create the slide plan

For each slide, define:

- purpose;
- assertion-style headline;
- minimum supporting evidence;
- visual or diagram;
- source references;
- speaker notes;
- transition from the previous slide;
- appendix or backup status;
- acceptance check.

Move audit detail, dense tables, methodology, and secondary evidence to an
appendix rather than deleting it when it remains necessary.

### 5. Prepare data and visual assets

For every chart, image, diagram, screenshot, icon, video, or external asset,
record source, date/version, licence/permission, crop/resolution, alt text, and
slide use.

Charts must preserve correct units, scales, periods, labels, and source notes.
Do not invent visual evidence, imply exact data through decorative graphics, or
use unlicensed assets merely because they are available online.

### 6. Draft concise slide content

Prefer one clear message, a small number of support points, and visuals that
carry actual explanatory value. Keep material caveats near the affected claim or
in speaker notes/appendix with a visible cue.

Do not remove uncertainty, risk, source attribution, or required policy wording
to make a slide visually cleaner.

### 7. Generate the slide artifact

Call the current presentation owner. Apply the accepted project/brand/design
authority; WorkRules does not impose a universal visual style. Ensure editable
objects remain editable when required and that charts, images, notes, links, and
appendices are embedded or referenced according to the artifact contract.

### 8. Verify semantic consistency

Check every slide against the source brief:

- headline and support do not overstate the evidence;
- numbers, dates, units, names, and recommendations agree;
- alternatives and risks are not misleadingly omitted;
- source citations are reachable;
- speaker notes do not contradict slide content;
- appendix detail is complete enough to answer expected scrutiny.

### 9. Render and inspect every slide

Render the deck and inspect each slide at delivery size. Check:

- clipping, overflow, line breaks, and safe margins;
- legibility, hierarchy, contrast, and whitespace;
- chart labels, units, axes, legends, and source notes;
- image resolution, cropping, attribution, and alt text;
- consistent alignment and component treatment;
- notes, links, media, animations, and transitions when applicable;
- empty, duplicate, hidden, or stale slides;
- exported PPTX/PDF openability and fidelity.

A syntactically valid PPTX is not completion evidence without rendered review.

### 10. Rehearse decision delivery

When requested, verify timing, transitions, speaking notes, likely questions,
backup slides, and explicit ask/next action. Record presentation risks such as
missing data, unsupported claims, inaccessible media, or audience-specific
confidentiality.

### 11. Separate external delivery

Uploading, sharing, inviting attendees, presenting, or publishing is a separate
action. Prepare recipient, channel, access level, deadline, and attachment/link
package, then use the existing connected-service owner only with its required
authority and readback.

## Artifact contract

Minimum outputs:

```text
presentation brief and audience constraints
narrative arc
slide-by-slide plan
source/asset/chart register
editable slide deck
requested delivery export
speaker notes and appendix when required
semantic and rendered-slide verification record
external delivery status
```

## Done criteria

- source brief, audience, thesis, and decision ask are explicit;
- each slide has one purpose, evidence, and source binding;
- claims and numbers match the accepted source;
- visual assets and charts have provenance and licence status;
- editable and delivery artifacts open correctly;
- every rendered slide passes legibility, layout, attribution, and accessibility
  checks;
- notes/appendix and expected questions are covered where requested;
- upload/share/presentation/publication remains separate unless independently
  authorized and read back.

## Stop conditions

Stop when the source brief is unresolved or stale, a material claim lacks
support, required visual rights are unknown, key data cannot be reconciled, the
presentation owner cannot generate or render the target format, or external
delivery lacks recipient/access/authority details.

## Recovery

Preserve the accepted source identity, narrative arc, slide plan, asset register,
latest verified deck, rendered slide evidence, failed slide IDs, and smallest
next correction. Repair the responsible slide or owner rather than regenerating
the complete deck without cause.

## Observability

Record bounded deck/slide IDs, source/evidence references, asset/licence status,
render checks, artifact identities, and delivery receipts. Do not record raw
private source text, confidential speaker notes, personal data, credentials, or
absolute private paths in shared telemetry.
