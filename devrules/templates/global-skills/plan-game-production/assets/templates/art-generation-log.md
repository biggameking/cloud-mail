---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: "{{PROJECT_PREFIX}}-ART-GENERATION-LOG"
title: "{{PROJECT_NAME}} Art Generation and Review Log"
status: Candidate
owner: "Unassigned person — Art-production hat"
authority: "Art generation and review evidence log"
updated: "{{GENERATED_DATE}}"
---

# {{PROJECT_NAME}} Art Generation and Review Log

Record actions and evidence, not chat history.

| Date/time | BatchID | BoardID | From | To | Output | Evidence | Reviewer | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |

Canonical board transitions (and no others):

| From | Allowed next status |
| --- | --- |
| `Planned` | `BriefReady`, `Rejected`, `Archived` |
| `BriefReady` | `InProgress`, `NeedsRework`, `Rejected`, `Archived` |
| `InProgress` | `ReviewNeeded`, `NeedsRework`, `Rejected` |
| `ReviewNeeded` | `Accepted`, `NeedsRework`, `Rejected` |
| `NeedsRework` | `BriefReady`, `InProgress`, `Rejected`, `Archived` |
| `Accepted` | `Imported`, `Archived` |
| `Imported` | `Archived` |
| `Rejected` | `Archived` |
| `Archived` | none |

`Accepted` requires newly recorded `review:<path-or-id>` human-review evidence. `Imported` retains it and additionally requires newly recorded `in-engine:<path-or-id>` evidence plus `QAStatus=Passed`. A non-empty `BlockedReason` blocks continuation. A failed board remains failed; do not promote an entire batch from filenames or generation logs.
