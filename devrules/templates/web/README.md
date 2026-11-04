---
title: Web Application Templates
description: Index for Web application engineering reference briefs and public-product readiness records.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - web applications
  - SaaS products
  - AI web products
  - admin consoles
  - public websites
use_when:
  - A project is starting or standardizing a reusable Web application.
  - An existing Web product is being prepared for market or launch readiness.
outputs:
  - selected Web brief
  - explicit engineering or market-readiness decisions
  - acceptance and residual-risk evidence
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/web-application-development.md
  - devrules/workflows/web-product-readiness.md
last_reviewed: 2026-07-27
---

# Web Application Templates

Choose one coordinator before opening specialist domains:

| Template | Use for |
| --- | --- |
| `web-application-reference-brief.md` | Engineering a reusable application shell, feature packs, quality/release evidence, and starter rehearsal. |
| `operations-control-plane-brief.md` | Designing a modular operations control plane, domain-kernel projections, universal capabilities, optional packs, privileged actions, and recovery. |
| `web-product-readiness-brief.md` | Market, discoverability, localization, payment, trust, operations, and launch readiness. |

The engineering reference brief is provider/framework neutral. Stack-specific
code remains in a reference implementation. The product-readiness brief may
dispatch SEO, localization, payments, privacy, backup, and release workflows.
Use both only when both engineering standardization and market launch are in
scope.

The operations-control-plane brief is conditional within Web application
engineering. Use its JSON template and schema when a repository maintains
machine-readable architecture evidence. It does not make AI, commerce, content,
growth, workflow, or marketplace packs universal.
