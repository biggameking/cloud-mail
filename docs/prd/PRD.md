---
doc_id: DOMAIN-MAIL-PRD
doc_role: prd
status: Active
owner: engineering
updated: 2026-12-27
---

# Domain Mail (Cloud Mail + AI Mail Agent) — Product Requirements Document

## 1. Product Goal

Provide a self-hosted, Cloudflare-native custom-domain email platform (`mail-worker` + `mail-vue`) extended with an AI Mail Agent pipeline for automated email triage, daily digests (`ai_digest`), forwarding rules, and operator observability.

## 2. Core Capabilities

- **Cloudflare Workers Mail Backend (`mail-worker/`)**: Hono REST API, Drizzle ORM over Cloudflare D1, object/attachment storage via R2 (`@aws-sdk/client-s3`), inbound MIME parsing (`postal-mime`), and outbound delivery via Resend.
- **Vue 3 Web Console (`mail-vue/`)**: Multi-account inbox/compose, admin management, PWA support, i18n (`vue-i18n`), and ECharts analytics.
- **AI Mail Agent (`docs/AI_MAIL_AGENT_PLAN.md`)**: Automated summarization/digest generation, security hardening, and production observation scripts (`mail-worker/scripts/`).

## 3. Explicit Non-Goals

- Pushing fork-specific AI Mail Agent changes to upstream `origin` (`maillab/cloud-mail.git`).
- Committing Cloudflare API tokens, Resend keys, or Wrangler secrets into git.

## 4. Architecture Boundary

- **Backend (`mail-worker/src/`)**: Owns D1 schema, auth middleware, inbound/outbound mail handlers, and AI digest workers.
- **Frontend (`mail-vue/src/`)**: Pure SPA communicating with `mail-worker` over REST; no direct D1/R2 access.
