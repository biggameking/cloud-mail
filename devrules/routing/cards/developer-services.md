---
description: Generated leaf card for the developer-services routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# developer-services leaf card (generated)

Generated from `routing/domains/developer-services.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
External developer accounts, credentials, Google Cloud/Vertex AI, Supabase, Cloudflare, Apple APIs, software registration, Web payments, and subscriptions.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- developer-service-configuration-governance: A task creates, reuses, rotates, audits, connects, or removes developer-account apps, identifiers… → workflows/developer-service-configuration-governance.md
- supabase-project-operations: Supabase account/project selection, keys, database migrations, RLS, Auth, Storage, Edge Functions… → workflows/supabase-project-operations.md
- cloudflare-project-operations: Cloudflare account/token selection, Workers, Pages, domains, routes, Wrangler configuration… → workflows/cloudflare-project-operations.md
- apple-developer-api-automation: A task reads or changes Apple Developer or App Store Connect account state, API keys, .p8… → workflows/apple-developer-api-automation.md
- apple-app-store-launch: The user asks for an Apple App Store formal-candidate launch, Bundle ID or Apple Developer… → workflows/apple-app-store-launch.md
- revenuecat-integration: RevenueCat, subscriptions, premium gates, paywalls, in-app purchases, monetization, RevenueCat MCP… → workflows/revenuecat-integration.md
- web-payment-integration: A Web app, SaaS, website, or API product needs a direct payment processor or merchant of record… → workflows/web-payment-integration.md
- apple-app-review-risk-audit: The user asks for an independent App Store rejection-risk audit, pre-submission risk gate… → workflows/apple-app-review-risk-audit.md
- software-copyright-registration: A real software project needs China computer-software copyright registration intake… → workflows/software-copyright-registration.md
- google-cloud-vertex-ai-operations: Google Cloud or GCP project selection, Vertex AI or Agent Platform API enablement, Gemini through… → workflows/google-cloud-vertex-ai-operations.md
- devspace-chatgpt-mcp-setup [protected]: A task sets up, exposes, or reconnects a local DevSpace MCP server to ChatGPT through a user-owned… → workflows/devspace-chatgpt-mcp-setup.md
