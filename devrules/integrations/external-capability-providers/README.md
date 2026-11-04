---
description: Structural and authority boundary for external capability Provider candidate metadata.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
scope: external-capability-provider-candidates
---

# External Capability Provider candidates

This directory contains a **descriptive, read-only candidate index** for external capability providers. It is not an installation manifest, adoption authority, plugin registry, runtime router, credential store, or production allow-list.

The authoritative project decision remains `memory/external-capability-adoptions.json`. A provider entry may only describe:

- an immutable source revision;
- provider-neutral capability offers;
- host, platform, use-case, and project constraints;
- a semantic-health receipt bound to the exact source revision and content digest;
- explicit non-authority boundaries.

`catalog.json` intentionally keeps unobserved sources at `health.status =
"unknown"` without a content digest. They cannot become execution-ready
candidates. A reviewed, digest-bound, non-expired `healthy` receipt is required
before ordinary discovery may surface one; the UI sourcing lane may only place
an otherwise-compatible unknown source into a non-routable source-review queue.

Use the read-only command:

```bash
node scripts/devrules.mjs capability adoption candidates \
  --repo . \
  --host codex \
  --capability frontend.visual.webgpu-effect@1 \
  --platform browser \
  --use-case visual.dynamic-webgpu-effect \
  --project-constraint approved-visual-direction \
  --project-constraint browser-target \
  --project-constraint runtime-fallback \
  --project-constraint reduced-motion-contract \
  --project-constraint performance-budget \
  --json
```

A returned record is still candidate-only. Continue through `devrules capability adoption plan`; no catalog entry can install, execute, route, grant credentials, mutate global state, or authorize production use.

## Scenario references

- [Spark](spark.md) preserves the native Three.js scene use separately from a
  proposed bounded frame-output Adapter. Its catalog record is unknown-health
  and non-routable, not an installed or adopted renderer. The reference includes
  six scenarios, reusable project fields and the local acceptance entry.

Portable labels in the universal sidecar catalog do not add Host capabilities.
The Spark frame proposal uses the existing procedural-asset contract only;
Gaussian runtime embedding and LoD are not offers under that contract.

## UI source candidates

Beautiful UI, BeUI, Rare UI, Transitions.dev, and shadcn/ui are pinned as
candidate-only component or motion sources. Ordinary compatible web UI work
uses `workflows/ui-execution-contract.md`: project reuse first, bounded source
planning second, exact snapshot inspection third, and explicit project adoption
before any write. Registration never authorizes a CLI, login, Pro-content fetch,
package change, whole-gallery installation, or runtime acceptance claim.
[`ui-component-sources.md`](ui-component-sources.md) records each source's
scenario, acquisition and rights boundary. It is guidance for a selected item,
not a substitute for its actual registry payload or project decision.

## Discovery boundary and research candidates

External provider discovery extends `capability adoption` through
`scripts/devrules-lib/external-capability-provider-*.mjs` and the descriptive
`integrations/external-capability-providers/catalog.json`. It checks source,
health and compatibility to return candidates only; it grants no installation,
execution, credential, network, global, Production, or routing authority.
Malformed catalog containers return structured blocked results without writes.

Spark uses the same descriptive Provider and universal-sidecar catalogs; its
scenario reference is `integrations/external-capability-providers/spark.md`.
Direct Three.js embedding remains a project-dependency decision. The proposed
frame-output offer uses `frontend.visual.procedural-asset@1`; portable scene
and LoD intent labels do not register Host capabilities or authorize execution.
`scripts/external-capability-provider-selftest.mjs` checks the two source pins,
unknown-health exclusion and bounded offer semantics with isolated fixtures.
Fixture eligibility cannot become persisted health or device readiness.
Catalog-digest changes may stale existing private overlays; the device owner
preserves and revalidates those records rather than deleting them.

The image-blaster source candidate and task-local game assessment add optional
asset research evidence; they do not register a Provider or grant adoption.
GameFactory remains a pinned inert research candidate. The isolated A0/A1
Godot trial owns source/engine/visual and practical-benefit evidence; metadata
registration alone cannot promote it into an executable Provider or Skill.

The optional `templates/game/3d/gaussian-scene-profile.md` is selected by the
existing 3D asset-production workflow only for Gaussian scenes. Lyra is pinned
research evidence, not a required backend, global performance gate or collision mesh.
