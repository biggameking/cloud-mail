---
title: SEO/AEO/GEO Templates
description: Provider-neutral project records for multi-engine discoverability, technical audits, first-party opportunity analysis, and generative citation observations.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
last_reviewed: 2026-08-20
---

# SEO/AEO/GEO Templates

Choose only the artifact the task needs:

| Artifact | Use for |
| --- | --- |
| `seo-execution-brief.md` | Human decisions, scope, evidence interpretation, ownership, and acceptance across several engines, page families, tools, or windows. |
| `seo-execution-record.template.json` | Machine-readable run state, evidence references, thresholds, joins, GEO observations, actions, and acceptance. |
| `seo-execution-record.schema.json` | JSON Schema 2020-12 shape for editor/tool integration. |
| `examples/seo-execution-record.example.json` | Provider-neutral passing example covering crawl state, evidence tiers, a first-party join, one GEO sample, and a quality-gated published directory submission. |

The brief and record template are project-owned seeds; the schema and example
remain shared references. None is a mandatory reporting format for a focused
metadata correction. When the JSON record is selected, validate semantic
invariants with:

```bash
node devrules/scripts/seo-execution-audit.mjs --record <record.json> --json
```

The brief is provider-neutral. Projects may bind OpenSEO, engine consoles,
crawlers, analytics products, rank providers, or internal tooling through the
capability map without making any provider a shared dependency. Keep raw
provider output in its native artifact and record only stable evidence,
limitations, decisions, and references in the brief.

Each selected capability declares its real effect plus `readOnly`,
`destructive`, `openWorld`, and `paid` annotations and provides structured and
human output modes. Audit runs bind a reconciliation key and retry policy;
paid or externally mutating capabilities cannot claim automatic local replay.
Submission actions additionally bind placement quality, scoped authorization,
attempt identity and time, outcome reconciliation, and observed public-link
attributes. Paid reads bind the estimate time and approved ceiling, then
reconcile actual cost for completed, partial, and failed calls. Existing
non-submission action records remain compatible unless they actually execute a
paid read, where the cost handshake is part of the authority proof.

Do not inherit tool defaults as universal SEO gates. Thresholds and formulas
must cite a current official requirement, product budget, or project-owned
decision and retain their checked-at date.
