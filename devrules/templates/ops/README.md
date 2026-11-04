---
title: Ops Domain Templates
description: Index for developer-service configuration, production changes, deployment, release readiness, TestFlight packaging, backup/restore, and diagnostics.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - web apps
  - API services
  - serverless functions
  - desktop apps with cloud sync
  - data-heavy products
use_when:
  - A project is preparing deployment, release, rollback, backup, restore, or operational diagnostics.
  - Production behavior must be observable and supportable.
do_not_use_when:
  - The task is a local-only prototype with no persistence or users.
  - A repo has a mature runbook and the task only changes local UI.
outputs:
  - developer-services inventory
  - deployment runbook
  - release checklist
  - TestFlight packaging checklist
  - production change plan and acceptance evidence
  - backup and restore plan
  - observability plan
  - diagnostics surface
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/developer-service-api-credential-automation.md
  - devrules/workflows/release.md
  - devrules/workflows/backup-maintenance.md
  - devrules/workflows/supabase-project-operations.md
  - devrules/workflows/supabase-edge-function-deploy.md
  - devrules/workflows/cloudflare-project-operations.md
  - devrules/workflows/debug-root-cause.md
  - devrules/workflows/apple-developer-api-automation.md
  - devrules/workflows/apple-app-store-launch.md
  - devrules/workflows/apple-app-store-product-page-creative.md
last_reviewed: 2026-07-23
---

# Ops Domain Templates

Operations templates turn "it works locally" into "it can be shipped, observed, backed up, restored, and debugged without guessing."

## Recommended Reading Order

| Task | Read |
| --- | --- |
| Organize developer accounts, apps, identifiers, credentials, products, environments, and shared APIs | `developer-services-inventory.md` |
| Bootstrap, encrypt, inject, validate, or rotate developer-service API credentials | `developer-services-inventory.md`, then the selected provider coordinator; it invokes `devrules/workflows/developer-service-api-credential-automation.md` only for secure value capture/storage/activation |
| Bind a repository to its exact GitHub account and remote before commit/push | `developer-services-inventory.md`, `examples/developer-services-github.json`, then `devrules/workflows/git-multi-device-sync.md` |
| Operate Supabase accounts, projects, schema, Auth, Storage, Functions, or webhooks | `developer-services-inventory.md`, then `devrules/workflows/supabase-project-operations.md` |
| Operate Cloudflare accounts, Workers, Pages, bindings, storage, migrations, or domains | `developer-services-inventory.md`, then `devrules/workflows/cloudflare-project-operations.md` |
| Operate Google Cloud Vertex AI/Gemini projects, ADC, Pi/OpenCode, new-device bootstrap, trial credits, or usage | `developer-services-inventory.md`, then `devrules/workflows/google-cloud-vertex-ai-operations.md` |
| Bind an Apple app to account-level API credentials and project-level IDs | `developer-services-inventory.md`, `examples/developer-service-account-apple.json`, `examples/developer-services-apple.json`, then `devrules/workflows/apple-developer-api-automation.md` |
| Isolate local Xcode/codesign identities and automate project signing | `apple-local-signing.md`, then `devrules/workflows/macos-credential-prompts.md` and `devrules/workflows/ios-build-error-triage.md` |
| Build a release-scoped App Store fact map, metadata/screenshot drafts, evidence ledger, and local readiness report | `devrules/workflows/apple-app-store-launch.md`, then `apple-app-store-launch/README.md` |
| Produce a conversion-first App Store screenshot campaign or App Preview | `devrules/workflows/apple-app-store-product-page-creative.md`, then `apple-app-store-product-page-creative/README.md` |
| Prepare deployment or environment configuration | `deployment-runbook.md` |
| Prepare a production release | `release-readiness.md` |
| Package, upload, process, and distribute an Apple TestFlight build | `devrules/workflows/apple-testflight-release-control.md` as the sole beta coordinator, `devrules/workflows/apple-developer-api-automation.md` as the provider execution lane, then `testflight-packaging.md` as the packaging/distribution leaf |
| Change released data, schema/file format, contracts, deployed clients, migration, rollout, or recovery | `production-change-plan.md`, then `devrules/workflows/production-change.md` |
| Add backup, export, restore, retention, or cleanup | `backup-export-restore.md` |
| Add logs, metrics, health checks, admin diagnostics, or support views | `observability-diagnostics.md` |

## Domain Principles

- Deployment config, secrets, database state, and rollback must be documented together.
- A release is not complete until smoke checks and rollback criteria are known.
- A stateful production change is not complete until compatibility, migration, staged rollout, recovery, observability, and post-release reconciliation pass their gates.
- Backup is not real until restore is tested.
- Diagnostics should explain runtime state without exposing secrets.
- Admin tools should separate observation, repair, and destructive operations.
- External developer-service configuration should be readable from one non-secret project inventory; shared credentials require explicit scope and consumer evidence.
- Multi-account cloud automation must bind credential identity, account,
  project/deployable, environment, and resource targets before any mutation.
- Browser-created automation credentials must move directly into an encrypted
  authority and then activate through an allowlisted API/CLI process; the
  browser session is bootstrap/fallback, not durable authentication.
