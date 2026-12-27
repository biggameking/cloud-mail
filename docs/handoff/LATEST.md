---
doc_id: HANDOFF-LATEST
doc_role: handoff
status: Active
owner: antigravity
updated: 2026-12-27
head_sha: 598847f
branch: codex/ai-mail-agent
verified_at: 2026-12-27
---

# Latest Session Handoff

- **Archetype**: `web-app` (tier `l`, Cloudflare Workers `mail-worker` + Vue 3 `mail-vue`)
- **Git State**: branch=`codex/ai-mail-agent`, HEAD=`598847f`, working tree clean prior to docs alignment.

## Reality Matrix

| Component / Surface | State | Entry / Evidence |
| --- | --- | --- |
| `mail-worker/` (Hono + D1 + R2 + AI Digest) | `Untested` | `mail-worker/package.json` (`test: vitest run`); not re-run since `598847f` |
| `mail-vue/` (Vue 3.5 + Element Plus + Vite 8) | `Untested` | `mail-vue/package.json` (`build: vite build --mode release`); not re-run since `598847f` |
| AI Mail Agent Acceptance & Security Docs | `Partial` | `docs/AI_MAIL_AGENT_ACCEPTANCE.md`, `docs/SECURITY_AUDIT.md`, `docs/ACCEPTANCE.md` |
| Custom Domain Implementation Spec | `Working` | Sharded into `docs/CUSTOM_DOMAIN_MAIL_IMPLEMENTATION/index.md` + 4 parts |

## Verification Commands

```doc-commands
npm --prefix mail-worker test
npm --prefix mail-vue run build
```

## Environment Prerequisites

- Node.js + pnpm/npm; Cloudflare Wrangler CLI (`mail-worker/node_modules`)
- Env/Secret names (never commit values): `CLOUDFLARE_API_TOKEN`, `RESEND_API_KEY`, `JWT_SECRET` (configured via Wrangler secrets)

## Invariants & Landmines

- **3rd-Party Origin**: `origin` is `maillab/cloud-mail.git` — **DO NOT push to `origin`**. Use `publish` (`biggameking/cloud-mail.git`) when pushing fork work.
- **No Unverified Deploys**: Always run `mail-worker` `deploy:dry-run` and `vitest run` before production Wrangler deploy.

## Next Atomic Work Package

- **`WP-01`**: Run `npm --prefix mail-worker test` and `npm --prefix mail-vue run build` to verify the `598847f` baseline.

## Writeback Targets

- L0: `devrules/memory/project-truth.md` | L3: `docs/handoff/LATEST.md`, `docs/execution-plan/roadmap.md`
