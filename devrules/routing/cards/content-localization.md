---
description: Generated leaf card for the content-localization routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# content-localization leaf card (generated)

Generated from `routing/domains/content-localization.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Personal voice writing, internationalization, multilingual adaptation, and structured content document output.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- i18n-multilingual-adaptation: A project adds multilingual support, changes supported locales, localization resources, app… → workflows/i18n-multilingual-adaptation.md
- short-story-docx-output: A Chinese short story, short web novel, or fiction manuscript is requested as DOCX/Word without… → templates/content/short-story-docx.md
- file-content-inspection: A task asks to read, inspect, summarize, search, compare, or extract semantic content from a local… → workflows/file-content-inspection.md
- personal-voice-writing: The user explicitly asks to calibrate, preserve, imitate, or apply their own authorized writing… → workflows/personal-voice-writing.md
- workrules-office-task: The user requests a bounded office transformation such as evidence to management brief, meeting… → workflows/workrules-office-task.md
