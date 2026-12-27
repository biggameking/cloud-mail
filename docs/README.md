---
doc_id: DOMAIN-MAIL-DOCS-README
doc_role: navigation
status: Active
owner: engineering
updated: 2026-12-27
---

# Documentation Index

Cloudflare Workers (`mail-worker`) + Vue 3 (`mail-vue`) custom-domain mail & AI Mail Agent platform (`web-app`, tier L).

## Reading Order (Cold-Start <60s)

1. [Project Truth](../devrules/memory/project-truth.md) (L0 active snapshot & remote boundaries)
2. `docs/README.md` (this routing index)
3. [Latest Handoff](handoff/LATEST.md) (Reality Matrix, verified commands, landmines & next WP)
4. [Product Requirements](prd/PRD.md) (L1 intent) → [Execution Roadmap](execution-plan/roadmap.md) (L3 phases & WPs)

## Surface Status

| Surface | Status | Entry / Role |
| --- | --- | --- |
| `mail-worker/` | `Active` | Cloudflare Workers backend (Hono, Drizzle D1, R2, Resend, AI digest, Vitest) |
| `mail-vue/` | `Active` | Vue 3.5 + Element Plus + Pinia + Vite 8 frontend SPA |
| `docs/CUSTOM_DOMAIN_MAIL_IMPLEMENTATION/` | `Active` | Sharded 4-part custom domain implementation spec (`index.md`) |
| `docs/AI_MAIL_AGENT_*.md` & `docs/ACCEPTANCE.md` | `Active` | AI Mail Agent plan, runbook, acceptance & security audit docs |
| `doc/` | `Frozen` | Upstream `maillab/cloud-mail` legacy docs |

## Canonical Directory Map

| Path | Layer | Owner | When to Read |
| --- | --- | --- | --- |
| [prd/PRD.md](prd/PRD.md) | L1 | engineering | Product scope, surfaces & non-goals |
| [execution-plan/roadmap.md](execution-plan/roadmap.md) | L3 | engineering | Milestone plan, WPs & technical risks |
| [handoff/LATEST.md](handoff/LATEST.md) | L3 | engineering | Every cold-start pickup |
| [CUSTOM_DOMAIN_MAIL_IMPLEMENTATION/index.md](CUSTOM_DOMAIN_MAIL_IMPLEMENTATION/index.md) | L2 | engineering | Sharded custom-domain mail architecture & deploy spec |
| [spark/SPARK_PLAN.md](spark/SPARK_PLAN.md) | L4 | engineering | Spark feature plan notes |
| [archive/](archive/) | L4 | engineering | Superseded monolithic specs |

## Quick Verification Commands

```doc-commands
npm --prefix mail-worker test
npm --prefix mail-vue run build
```
