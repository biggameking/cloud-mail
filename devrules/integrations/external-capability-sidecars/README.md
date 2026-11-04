---
description: Machine-owned synchronized external sidecar intent catalog and its device-local realization boundary.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: local
document_role: structural_index
---

# External Capability Sidecars

`catalog.json` is the Git-tracked authority for **universal sidecar intent**.
It records exact external source identities, portable capability labels and zero
authority. It does not record one device's path, installation, availability,
health or enablement.

Device realization is stored outside Git under the device data root selected by
`devrules capability sidecar ... --data-root <path>` or the device's normal
`~/.devrules/state` root. The private overlay is bound to the shared catalog
digest and to each sidecar's exact source identity/ref/digest.

The catalog and overlay are validated by
`scripts/devrules-lib/external-capability-sidecar-contract.mjs`. The CLI owner is
`scripts/devrules-lib/external-capability-sidecar-command.mjs`. Neither is an
installer or an execution router.

The `emilkowalski-skills` candidate's task fit, limitations and local acceptance
are recorded in [its delivery report](../../delivery/changes/2026-09-05-emil-skills-sidecar/report.md).
Its labels support discovery only; they are not executable routes or proof of
installation, project adoption, automatic activation or measured benefit.

## Source-media research candidates

For ComfyUI source image/video generation, or Xiaomu's reference-role method,
read the [dated candidate assessment and local handoff](../../delivery/changes/2026-09-05-comfyui-source-candidates/report.md).
`comfyui` is a generation-backend candidate; `xiaomu-x-creator` is a
reference-method candidate, not an alternative growth system. These labels
support discovery only; neither candidate may install, execute, route or publish.
The handoff also covers old device-overlay digest reconciliation.

## Source-specific candidate notes

`image-blaster` is a pinned, candidate-only source for optional single-prop,
spatial-previsualization and SFX exploration. Its labels are descriptive, not
registered executable Provider capabilities. Read the
[scenario and asset-role guide](../../delivery/changes/2026-09-05-image-blaster-candidate/source-guide.md)
only for a relevant task. The associated game assessment is task evidence, not a
curated jax Capability Pack or a runtime route. No device state or authority is
created by this entry.

## Source-specific assessment

For `lyra2`, read the [bounded source assessment](../../delivery/changes/2026-09-06-lyra2-gaussian-candidate/source-assessment.md)
before considering a project use. Its camera-video and Gaussian-reconstruction
labels describe candidate discovery only, not executable Provider offers.
The candidate is not installed or health-verified. Model, dependency and input
rights must cover the exact purpose; source-code licensing alone is insufficient.

## Spark candidate

The universal `spark` intent pins the same source as the shared Provider record.
Its Gaussian-scene and LoD labels describe intended uses, not registered Host
capabilities or executable offers. See [Spark scenarios and current limits](../external-capability-providers/spark.md).

Catalog updates change the digest bound by existing private overlays. Preserve
those records and validate their source bindings before any device-local
reconciliation; never delete them to simulate first-time installation. The
Spark reference describes the existing CLI limitation and local handoff.

## Conditional production guidance

[3d-production.md](3d-production.md) explains the pinned Three.js, Blender MCP,
TRELLIS, Infinigen, SAM 3D Objects, Hunyuan3D-2.1 and Recast candidates across
Web, App, game and creative-media use. It contains source-native outputs,
concrete production steps, limitations, a fillable work brief and unexecuted
Agent-judgment replay cases. The catalog remains the only shared intent owner;
the guide does not grant runtime, project, content or publication authority.

Core Skill membership is independent of sidecar registration. Keep useful
external adoption separate from deciding whether the core system must change.
Libraries may enter projects through their normal dependency owner rather than
an invented service wrapper. Other concurrent candidate PRs must be reconciled
by stable ID with the native catalog builder; preserve independent entries and
disabled state, and re-audit device overlays against the new catalog digest.

## Portless named-preview candidate

[portless.md](portless.md) covers the optional named-preview candidate and the
bounded product pilot. Its label is discovery-only; no installation,
health, project adoption or execution is inferred. Existing startup paths and
device-overlay ownership are preserved.

## Jev trial helpers

`jev-desktop/verified-session.mjs` wraps a pinned upstream session for an
optional guarded desktop trial; `verification-selftest.mjs` exercises synthetic
completion, scope and cancellation boundaries. The
`fast-jev-compaction/qualification-selftest.mjs` retains failing qualification
evidence for a reference-only source. These helpers are not catalog activation,
device installation, a real GUI test, or permission to replace Pi context.

## Distribution control plane and repository intake

External sidecar distribution is the preceding intent/realization control plane.
`scripts/devrules-lib/external-capability-sidecar-*.mjs` and
`integrations/external-capability-sidecars/catalog.json` keep unqualified
sidecar intent universal and Git-synchronized while storing installation,
checkout identity, availability, health, and enablement in private device
state. `plan` and `realize` default to dry-run, validate canonical sources and
write targets, and grant no installation, execution, routing, credential,
Production, global-mutation, or publication authority. Provider discovery,
project adoption, and host runtime authorization remain separate downstream
owners. Candidate metadata includes the pinned Emil Skills reference for UI
craft review; discovery does not activate a Skill or change its bundle owner.
ComfyUI generation and Xiaomu reference-method candidates use the same inert
source catalog; their labels do not install, execute or route a backend.

The optional Portless named-preview candidate and product handoff live in
`integrations/external-capability-sidecars/portless.md`. Registration preserves
all existing catalog records and grants no installation, runtime or adoption
authority; device reconciliation and measured product benefit remain separate.

Repository research enters `workflows/repository-sidecar-intake.md` from the
standing metadata-only L0 instruction. The bounded repository CLI and its
intake/store/Sidecar bridge modules persist source-specific reviews, then expose
research recipes to task discovery without changing Provider eligibility.
Shared receipts live under `integrations/external-capability-providers/repository-intakes`;
device-local receipts remain private. Explicit no-save, target-only inspection,
local scope and source exclusions survive repeated intake. Per-record locks and
readback protect writes; partial registration retains provenance and reports
the unresolved existing owner. Realization identity is rechecked when an
unrelated catalog addition refreshes a private overlay pointer in memory.
These source tests establish metadata behavior; actual Agent triggering,
domain outputs and cross-device acceptance remain separate delivery gates.
