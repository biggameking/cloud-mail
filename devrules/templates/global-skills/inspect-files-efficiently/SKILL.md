---
name: inspect-files-efficiently
description: Read, inspect, search, summarize, compare, or review local TXT, Markdown, HTML, DOCX, PPTX, XLSX, PDF, and EPUB files with semantic-first bounded extraction. Use when understanding file content is the goal; avoid page-by-page screenshots unless OCR or visual layout evidence is actually required.
metadata: {"ownership":"shared","governs":"agent","activation":"conditional","enforcement":"advisory","decision_owner":"project","side_effects":"local"}
---

# Inspect Files Efficiently

Use the local `devrules content` interface to obtain structured text and stable
locators before loading pixels. Treat rendering as a targeted verification
step, not the default reading mechanism.

## Workflow

1. Resolve the exact local file and keep confidential files in their approved
   location. Never upload a file or pass a URL to an optional parser.
2. For a small file or a direct full-content request, run:

   ```sh
   devrules content inspect --file "/absolute/path/to/file"
   ```

3. For a large or unfamiliar file, inspect its compact structure first:

   ```sh
   devrules content outline --file "/absolute/path/to/file"
   ```

4. Read only the relevant unit or range returned by the outline:

   ```sh
   devrules content read --file "/absolute/path/to/file" --select "slide:4-6"
   ```

   Valid locators include `page:N`, `slide:N`, `sheet:N`, `chapter:N`,
   `document:N`, exact unit ids, and exact unit labels. Prefer the smallest
   selection that answers the task.
5. Ask the semantic quality gate whether pixels are needed:

   ```sh
   devrules content verify --file "/absolute/path/to/file" --concern content
   ```

   Use `--concern layout` only when typography, placement, clipping, charts,
   signatures, visual hierarchy, or final delivery appearance matters.
6. If verification is required, render or inspect only the returned targets.
   Do not silently treat a failed parser as permission to screenshot every page.

## Engine policy

- `--engine auto` is the default. It uses the zero-dependency native FileIR
  parser first and the pinned local Xberg fallback only when native semantic
  content is unavailable.
- Use `--engine native` for a strict dependency-free or diagnostic run.
- Use `--engine xberg` only when explicitly comparing engines or forcing the
  installed local fallback. Never enable remote URL ingestion, plugins, hosted
  analyzers, model downloads, or OCR implicitly.
- If the optional engine is absent, keep the native result and report the
  limitation. Dependency installation is a separate `--apply` action, not part
  of reading a file.

## Format guidance

- DOCX: preserve headings, tables, comments, footnotes, and tracked-change
  warnings. Render only when pagination or visual markup matters.
- PPTX: inspect slide order, text, tables, and speaker notes semantically. Use
  selected-slide screenshots for layout or image-heavy slides.
- XLSX: inspect sheet names, cell values, formulas, cached values, and merged
  ranges. Use the spreadsheet workflow when recalculation or workbook editing
  is required.
- PDF: prefer an existing searchable text layer. Use the pinned local fallback
  when the native PDF executable is unavailable. OCR or page images are needed
  only for scanned/image-only pages or visual-layout questions.
- EPUB/HTML/Markdown/text: preserve chapter or heading structure and hidden
  content boundaries; semantic reading should normally be sufficient.

## Delivery boundary

This skill governs content understanding. When creating or editing a document,
continue to use the relevant Documents, PDF, Presentations, or Spreadsheets
skill and perform its required final visual QA. Do not use semantic extraction
alone as proof that a delivered artifact has correct layout.
