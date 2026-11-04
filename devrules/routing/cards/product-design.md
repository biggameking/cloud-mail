---
description: Generated leaf card for the product-design routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# product-design leaf card (generated)

Generated from `routing/domains/product-design.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Product architecture, lifecycle, truth, user-facing surfaces, visual explanations, outbound product copy, landing pages, repository showcase pages, search, and design systems.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- product-architecture-gate: A PRD, product brief, requirements document, research package, or redesign defines or materially… → workflows/product-architecture-review.md
- landing-page: A landing page, marketing page, conversion page, launch page, campaign page, or product-site… → workflows/landing-page.md
- ui-design-standards: Any task or edited path changes a user-facing component, page, styling, theming, interaction… → workflows/ui-execution-contract.md
- web-product-readiness: A Web app, SaaS, website, admin platform, or Web-backed product needs whole-lifecycle planning… → workflows/web-product-readiness.md
- web-search-discoverability: A public Web product or content surface needs SEO, AEO, GEO, organic search, crawling, indexing… → workflows/seo-optimization.md
- reference-ui-reproduction: The user provides or identifies a live URL, screenshot, mockup, Figma/design file, or other… → workflows/reference-ui-reproduction.md
- product-development-lifecycle: A product goal is broad enough to span multiple context windows or sessions, or to cover a complete… → workflows/product-development-lifecycle.md
- product-direction-recovery: Product development has lost traceability, is oscillating or repeating an unchanged attempt… → workflows/product-direction-recovery.md
- project-truth-continuity: A task asks to establish, inspect, reconcile, migrate, compact, or recover a project's source of… → rules/project-truth-continuity.md
- apple-app-store-product-page-creative: The user asks to create, redesign, automate, or audit Apple App Store screenshot posters, a… → workflows/apple-app-store-product-page-creative.md
- design-experience-system: The user provides an external repository, URL, design system, Agent UI, dynamic UI framework… → workflows/design-experience-system.md
- logo-app-icon-generation: The user asks to create or materially redesign an original logo, brand mark, wordmark, launcher… → workflows/logo-app-icon-generation.md
- guided-tour-interaction-iteration: A product tour, onboarding walkthrough, coach mark, spotlight, guided demo, or multi-step teaching… → workflows/guided-tour-interaction-iteration.md
- design-reconstruct-image-style: The user provides or identifies an image, screenshot, image URL, or image directory and asks to… → workflows/design-reconstruct-image-style.md
- outbound-product-copy: A product announcement, launch artifact, promotional post, newsletter, or social-media draft needs… → workflows/outbound-product-copy.md
- visual-explainer: The user invokes /eli5 or /visual-explainer, or explicitly asks for a picture-like, large-visual… → workflows/visual-explainer.md
- product-version-control: The project asks for internal development version planning, release trains, or tracing requirements… → workflows/product-version-control.md
- ui-dissatisfaction-diagnosis: The user expresses dissatisfaction with current UI appearance, coherence or repeated visual rework → workflows/design-refactor-existing-project.md
- prd-authoring: A product idea exists but no Approved PRD does, or the human asks to draft, review, or approve a… → workflows/prd-authoring.md
- post-launch-operating-reflux: A launched product needs operating evidence collected, mapped to PRD success criteria, and refluxed… → workflows/post-launch-operating-reflux.md
- project-showcase: The user asks for a repository- or system-level showcase page — a self-contained HTML overview that… → workflows/project-showcase.md
- website-reconstruction: Rebuild the visible website experience from a live URL or identified website, including… → workflows/website-reconstruction.md
