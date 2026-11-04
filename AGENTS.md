# AGENTS.md

<!-- DEVRULES:ENTRY-START -->
## devrules Priority Context

If `devrules/always-readme.md` exists on this device, read it before applying the project-specific guidance below. When the device-local devrules instance is absent, continue with this repository's tracked guidance; do not fetch a private template or block ordinary open-source work. A device owner may initialize devrules separately.

When installed, devrules is the authoritative shared engineering context. This entry file is an Agent adapter and may add only repository- or tool-specific instructions. The managed block may be updated by `devrules/scripts/devrules.mjs`; preserve the surrounding official Agent entry content.

<!-- DEVRULES:ROUTING-START -->
## devrules Routing Card (generated)

Generated from `devrules/routing/root.json`; do not edit by hand.
Match the current prompt, file, or command to the smallest domain below.
A runtime receipt normally selects the leaf and dependency closure. Without one,
read only the matched domain's leaf card below (one line per leaf), choose the leaves that fit, and record the choice with `node devrules/scripts/routing-query.mjs --repo <repo> --prompt "<task>" --select <leaf-id> --json`.
Do not scan the generated flat hook registry or full domain manifests during normal routing.

- core-engineering -> devrules/routing/cards/core-engineering.md: Universal engineering changes, architecture, diagnosis, Git safety, and task feedback.
- long-horizon-coordination -> devrules/routing/cards/long-horizon-coordination.md: Cross-domain goal continuity, delegated project judgment, bounded phases, evidence gates, and resumable handoffs.
- devrules-system -> devrules/routing/cards/devrules-system.md: devrules initialization, template evolution, synchronization, scripts, registries, and memory.
- product-design -> devrules/routing/cards/product-design.md: Product architecture, lifecycle, truth, user-facing surfaces, visual explanations, outbound product copy, landing pages, repository showcase pages, search, and design systems.
- apple-platform -> devrules/routing/cards/apple-platform.md: Apple application architecture, Swift/Xcode, Simulator, previews, accounts, and packaging diagnostics.
- developer-services -> devrules/routing/cards/developer-services.md: External developer accounts, credentials, Google Cloud/Vertex AI, Supabase, Cloudflare, Apple APIs, software registration, Web payments, and subscriptions.
- operations-release -> devrules/routing/cards/operations-release.md: Narrow destructive, financial, and device safety gates plus Production mutation, release readiness, backups, and resource maintenance.
- browser-automation -> devrules/routing/cards/browser-automation.md: In-app browser execution, exact-session Chrome exceptions, and browser-route repair.
- game-development -> devrules/routing/cards/game-development.md: Game production, Godot architecture, balance, playtests, saves, assets, export, and promotion preparation.
- content-localization -> devrules/routing/cards/content-localization.md: Personal voice writing, internationalization, multilingual adaptation, and structured content document output.
- repeatable-automation -> devrules/routing/cards/repeatable-automation.md: Proven repeated actions, batch manifests, resumable execution, and reconciliation.
- network-operations -> devrules/routing/cards/network-operations.md: Proxy, VPN, DNS, TUN, Mihomo/Clash, mobile tunnel, egress, AI provider eligibility, and network-performance troubleshooting.
- trading-domain -> devrules/routing/cards/trading-domain.md: Trading domain boundary: markets, venues, instruments, sources, research, execution, risk, reconciliation and monitoring. devrules keeps engineering practice and hands the domain rules off to the user's trading authority.

Always: for executable changes read `devrules/workflows/code-change.md` and use the closest sufficient proof; run `node devrules/scripts/code-health.mjs audit --repo .` only when the repository declares it as a gate or touched files show health pressure.
<!-- DEVRULES:ROUTING-END -->
<!-- DEVRULES:ENTRY-END -->

## Repository Context

Add project-specific Codex guidance here. Keep existing official entry content in this file and let devrules provide the shared engineering context system.
