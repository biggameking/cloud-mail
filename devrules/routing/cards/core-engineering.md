---
description: Generated leaf card for the core-engineering routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# core-engineering leaf card (generated)

Generated from `routing/domains/core-engineering.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
Universal engineering changes, architecture, diagnosis, Git safety, and task feedback.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- session-start: A new Agent session starts in this repository → always-readme.md
- git-multi-device-sync: Before the first local write in a GitHub-backed repository → workflows/git-multi-device-sync.md
- before-edit-route: Before non-trivial code or documentation edits → workflows/code-change.md
- code-health-change: Production code, tests, scripts, build logic, or executable configuration changed → workflows/code-change.md
- architecture-change-review: A user requests a medium+ feature, broad behavior change, shared capability, or implementation… → workflows/architecture-change-review.md
- failure-root-cause: A test, build, lint, browser check, runtime path, reported product behavior, or repeated repair… → workflows/debug-root-cause.md
- terminal-popup-diagnostics: The user reports flashing terminal windows, visible cmd.exe/PowerShell windows, or dev-server… → workflows/terminal-popup-diagnostics.md
- memory-distill: A durable decision, repeated user preference, repeated failure, or reusable lesson appears → workflows/devrules-feedback-update.md
- post-task-feedback: A completed task reveals a durable project convention, command, source-root fact, reusable lesson… → workflows/devrules-feedback-update.md
- web-application-development: A Web application, SaaS, admin platform, or AI/data Web system needs coordinated delivery guidance… → workflows/web-application-development.md
- security-privacy-review: A task audits or reviews security, privacy, secrets, credentials, sensitive data, permissions… → workflows/security-privacy-review.md
- full-repository-audit: The user explicitly requests a full, comprehensive, or repository-wide code, architecture, or… → workflows/full-repository-audit.md
- product-acceptance: A release candidate needs PRD conformance, product acceptance, critical-journey acceptance, or a… → workflows/product-acceptance.md
- open-source-implementation-reference: A common non-core capability has substantial unfamiliar end-to-end logic, mature public… → rules/open-source-implementation-reference.md
- android-emulator-ownership-handoff: An Android app task ensures, starts, targets, mutates, tests, visually verifies, or hands off an… → workflows/android-emulator-handoff.md
- android-cross-platform-app-development: A native Android app or Android-and-Apple product needs creation, coordinated architecture, fast… → workflows/android-cross-platform-app-development.md
- wechat-mini-program-development: A native, Taro, uni-app, or compiler-driven WeChat Mini Program needs creation, coordinated… → workflows/wechat-mini-program-development.md
- multi-platform-product-development: A product spans desktop and mobile or several platforms and needs shared functionality… → workflows/multi-platform-product-development.md
- code-review: The user asks for an evidence-backed review of a bounded local change, diff, commit range, pull… → workflows/code-review.md
- browser-extension-development: A Chrome, Edge, Firefox, Safari, or cross-browser WebExtension needs creation, coordinated… → workflows/browser-extension-development.md
- debug-experience-maintenance: The user asks to create, search, audit, migrate, distill, or improve a project Debug knowledge… → workflows/debug-experience-maintenance.md
- web-research-acquisition: A task on any Agent surface needs general internet research, public URL fetching, page/document… → workflows/web-research-acquisition.md
- prompt-middle-layer: A user request is complex, is a large or ambiguous voice transcription, or mixes goals and… → rules/prompt-middle-layer.md
- large-feature-reference-reuse: A user requests a large, multi-stage, production-adjacent feature or requirement whose end-to-end… → rules/large-feature-reference-reuse.md
- official-documentation-first: A deep-research task or development-time search involves a service, platform, framework, SDK… → rules/official-documentation-first.md
- external-capability-adoption: A project introduces, updates, audits, observes, supersedes, or removes an external Agent plugin… → workflows/external-capability-adoption.md
- pi-plugin-management: A task on the pi surface needs to dynamically install, configure, audit, update, or remove pi… → workflows/pi-plugin-management.md
- isolated-side-inquiry: The user requests a side question, second line of reasoning, or clarification that must not pollute… → workflows/side-inquiry.md
- structured-review-exchange: A plan or review needs a stable review ID, digest-bound annotations and revision, restart recovery… → workflows/structured-review-exchange.md
- governed-orchestration: A task on any Agent surface needs an explicit bounded fanout or dependency graph with structured… → workflows/governed-orchestration.md
- external-gemini-cli-routing: A task explicitly requests Gemini or fixed Claude Opus outside Codex through Antigravity CLI… → workflows/external-gemini-cli-routing.md
- project-structure-adaptation: An existing project needs structure and Agent-information adaptation while preserving business… → workflows/project-directory-contracts.md
- cloud-github-development: The user requests repository research or delivery through ChatGPT web, hosted agents or a cloud… → workflows/cloud-github-development.md
