---
description: Boundary for explicit external harness and tool integrations.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: external
---

# Integrations

## Directory Map

- `book-to-skill/` — pinned, explicit, offline document-extraction adapter for the shared Knowledge Compiler; never a Skill-generation, installation, promotion, projection, or publication authority.
- `deepseek-harness/` — bounded integration with the DeepSeek harness contract.
- `external-capability-providers/` — descriptive, candidate-only metadata for reviewed external capability Providers; never an installer, runtime router, or adoption authority.
- `external-capability-protocol/` — versioned request, binding, Adapter, realization, match, invocation-plan, and receipt contracts for project-adopted external capabilities; read-only planning and zero execution authority.
- `external-capability-sidecars/` — Git-tracked universal sidecar intent; current-device installation, path, availability, health and enablement remain in a private device overlay.

- `hermes-host/` — explicit native Hermes host entry, bounded canonical routing, namespaced entry Skill, ownership-safe profile installation, and truthful host capability evidence; no new model, memory, task-supervision or publication authority.
- `workbuddy-host/` — explicit WorkBuddy (Tencent) host entry. WorkBuddy command hooks speak the Claude Code protocol, so this surface projects the shared routing, safeguard and liveness runtime into `~/.workbuddy/hooks` and registers it in `~/.workbuddy/settings.json`; it installs no second runtime and holds no new model, memory, task-supervision or publication authority.

An integration activates only through routing or an explicit workflow. Its
adapter must declare credentials, network/external effects, dry-run/readback,
failure semantics, and fallback boundaries. Integrations cannot become a second
routing, lifecycle, evidence, or model-control authority.
