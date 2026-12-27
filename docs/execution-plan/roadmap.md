---
doc_id: DOMAIN-MAIL-ROADMAP
doc_role: execution-plan
status: Active
owner: engineering
updated: 2026-12-27
---

# Domain Mail — Execution Roadmap

## Current Progress Summary

- **Implemented**:
  - Core `mail-worker/` (Hono + Drizzle D1 + R2 + Resend + Vitest) and `mail-vue/` (Vue 3.5 + Element Plus + Vite 8).
  - AI Mail Agent remediation, dependency vulnerability fixes (`4eafa41`), and Day 5 / remediation acceptance docs (`5ab88cc`, `53e746c`).
  - Sharded custom-domain mail implementation spec (`docs/CUSTOM_DOMAIN_MAIL_IMPLEMENTATION/`).
- **Missing / Unverified**:
  - Fresh post-`598847f` local verification of `mail-worker` Vitest suite (`npm --prefix mail-worker test`) and `mail-vue` production build (`npm --prefix mail-vue run build`).
  - Remaining AI Mail Agent production observation/acceptance items (`docs/AI_MAIL_AGENT_ACCEPTANCE.md`).
  - Publishing branch `codex/ai-mail-agent` to `publish` (`biggameking/cloud-mail.git`) if desired (never `origin`).

## Ordered Phases & Atomic Work Packages

| Phase | Atomic WP | Target Paths | Dependencies | Observable Exit / Acceptance Criteria |
| --- | --- | --- | --- | --- |
| Phase 1: Post-Cleanup Baseline Verification | `WP-01` | `mail-worker/`, `mail-vue/` | None | `npm --prefix mail-worker test` (Vitest) and `npm --prefix mail-vue run build` pass cleanly on `codex/ai-mail-agent`. |
| Phase 2: Security & Forwarding Hardening | `WP-02` | `mail-worker/src/`, `docs/SECURITY_AUDIT.md` | `WP-01` | All P0 items in `docs/SECURITY_AUDIT.md` and `docs/CUSTOM_DOMAIN_MAIL_IMPLEMENTATION/` verified via Vitest integration tests. |
| Phase 3: AI Mail Agent Production Acceptance | `WP-03` | `mail-worker/scripts/`, `docs/AI_MAIL_AGENT_ACCEPTANCE.md`, `docs/AI_MAIL_AGENT_RUNBOOK.md` | `WP-01` | Read-only observation script (`verify-ai-observation.ps1`) and dry-run deploy (`deploy:dry-run`) pass; 7-day acceptance ledger closed. |
| Phase 4: Fork Sync | `WP-04` | `.git/config` (`publish` remote) | `WP-02`, `WP-03` | Verified commits pushed to `publish` (`biggameking/cloud-mail.git`) only; `origin` (`maillab/cloud-mail.git`) untouched. |

## Priority Queue & Known Technical Risks

1. **P0 (Remote Safety)**: `origin` is 3rd-party `maillab/cloud-mail.git` — pushing to `origin` is strictly forbidden.
2. **P1 (Post-Cleanup Regression)**: Commit `598847f` performed bulk workspace cleanup; `mail-worker` Vitest and `mail-vue` build must be re-run before any deploy.
3. **P2 (Secret Hygiene)**: Wrangler configs and `.env` / Cloudflare secrets must remain out of git history.
