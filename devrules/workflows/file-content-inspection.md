---
description: Read local documents and data files through semantic extraction first, escalating only ambiguous visual content to targeted rendering.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# File Content Inspection

## Goal

Answer questions about local files with the smallest truthful representation.
Semantic reading must not render pages, slides, or sheets unless pixels carry
meaning that the available parsers cannot preserve.

## Modes

- `semantic`: extract structured local content and return an outline or selected
  units. This is the default for reading, searching, summarizing, and Q&A.
- `visual`: render only the page, slide, sheet, chart, image, or region needed to
  resolve a named layout or visual question.
- `delivery`: inspect semantics and run the format owner's complete visual QA
  before a created or edited artifact is delivered.

Do not use a successful semantic parse as evidence that layout is correct. Do
not use screenshots as the primary representation of machine-readable text.

## Contract

Every semantic inspection produces `devrules-content-ir` schema version 1 with:

- source identity and SHA-256;
- ordered units with stable source locators;
- typed blocks for text, lists, tables, notes, comments, formulas, images, and
  metadata;
- lossless table spans where the parser exposes them;
- parser identity, warnings, quality status, and visual-escalation reasons;
- `parser.localOnly=true`.

Markdown is a compact projection for model reading. The structured IR remains
the authority when Markdown cannot represent merged cells, formulas, comments,
notes, or source locations.

## Routing

1. Validate the path, file identity, size, type signature, and archive safety.
2. Use a bundled or platform-native semantic adapter without network access.
3. Normalize the result into FileIR and validate it before returning content.
4. Return an outline first for large inputs; select only relevant locators.
5. Mark partial, unsupported, image-only, or structurally ambiguous results
   explicitly. Never silently omit known unsupported content.
6. Escalate only the affected locators to a higher-fidelity local parser, OCR,
   or visual rendering.

The executable entrypoints are:

- `devrules content outline --file <path>` for a bounded map before reading;
- `devrules content read --file <path> --select <locator>` for exact units;
- `devrules content inspect --file <path>` for a complete semantic projection;
- `devrules content verify --file <path> --concern content|layout` to decide
  whether targeted rendering is justified;
- `devrules content dependency status --engine xberg` to audit the optional
  pinned local fallback before use.

The native adapters are Tier 0. Xberg 1.0.12 is an opt-in, pinned Tier 1
fallback installed only with `content dependency install ... --apply`. It runs
locally with OCR and model/network access disabled. Heavy layout/OCR stacks are
Tier 2 and require an explicit task-specific decision; they are not defaults.

Legacy Office conversion is local, disables macros and external links, and
parses the converted OOXML result. External parser plugins, URL fetching, cloud
conversion, persistent confidential caches, and model/VLM calls are disabled
by default.

## Acceptance

- Common TXT, Markdown, HTML, DOCX, digital PDF, PPTX, XLSX, and EPUB semantic
  reads render zero pages, slides, or sheets.
- Every returned unit and block has a usable source locator; selected reads are
  deterministic.
- Headings, ordered content, tables, comments, notes, formulas, and sheet/slide
  boundaries are preserved when present and supported.
- Unsupported or low-confidence features create warnings and an explicit
  escalation plan; silent omission count is zero.
- Scanned or visually encoded content triggers targeted fallback instead of a
  whole-document screenshot loop.
- The benchmark records elapsed time, peak output size, extracted characters,
  rendered-unit count, and estimated prompt tokens. After a screenshot baseline
  exists, a 70% token reduction is a review target rather than an invented hard
  correctness limit.
- Inspection performs no remote requests and writes no persistent confidential
  cache by default.
- Artifact creation and editing retain their owning format skill's visual QA.
