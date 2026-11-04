---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# 3D production execution

Use the project's accepted 3D asset contract and registers. If the project uses
devrules seeds, follow `game-3d-asset-production.md` and
`templates/game/3d/`. Do not infer missing art direction, scale, topology,
material, rig, animation, LOD, collision, export, import, or budget decisions.

For every changed asset, preserve the graph from reference or authored origin
to editable DCC source, derived export, engine import, and runtime consumer.
Record exact DCC/exporter/engine/importer versions and deterministic settings.
Keep generated imports out of source authority.

Validate only applicable surfaces, but include representative runtime evidence:

- scale, axis, pivot, transforms, naming, hierarchy, and variants;
- topology, normals/tangents, UVs, silhouette, deformation, and mesh budgets;
- material/shader compatibility, texture channels, color space, resolution,
  compression, transparency, and provenance;
- skeleton identity, rest pose, skinning, clips, loops, root motion, events,
  retargeting, and deformation when rigged;
- LOD transitions, collision shape/layers, physics/navigation/occlusion use,
  memory, draw calls, loading, and frame cost;
- camera, lighting, gameplay readability, accessibility, platform, and reimport
  behavior in the declared representative scene/build.

An external generator, DCC add-on, shader library, rigging system, exporter, or
automation repository requires a validated and locked project binding. Its
successful command output is still only candidate asset evidence.
