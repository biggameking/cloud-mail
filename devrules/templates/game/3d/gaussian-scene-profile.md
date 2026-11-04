---
title: Gaussian Scene Acceptance Example
description: Optional representation-aware evidence profile for Gaussian backgrounds, walkable scenes and derived meshes.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
last_reviewed: 2026-09-06
---

# Gaussian Scene Acceptance Example

Use only when a project actually consumes a Gaussian scene. This is an optional
form under `game-3d-asset-production.md`, not a new runtime schema, default
asset dependency, global rule or acceptance owner. Ordinary UI and mesh work
do not load it. Keep project facts and evidence in the project-owned copy;
shared rows below are **not-run**, never example approvals.

## Purpose and representation

Record project, AssetID, work/package IDs, user-visible goal, actual purpose,
consumer/build/version, target device profile, interaction requirements and
project-specific resource budget. Identify `gaussian-splat`, `point-cloud`,
`mesh` or `video` from content, not the `.ply` extension. Record each derived
representation separately. A source-code license does not clear models,
dependencies, inputs or the intended use of outputs.

## Reproducible origin

Trace input -> generation recipe/video -> reconstruction recipe -> Gaussian
original -> optional edit/compression -> consumer import -> runtime build.
For an independently captured/authored asset, start at its actual origin;
do not invent a Lyra dependency. Record relevant source and weight revisions,
input/parameter/output digests, tool versions and transformations. A generation
recipe can be source authority where no editable DCC file exists; do not
fabricate one. Retain DCC sources when DCC editing actually occurs.

## Applicable checks

| Check | Evidence required for this project | Initial result |
| --- | --- | --- |
| Representation | Decode actual properties, file dialect and nonempty finite data; distinguish ordinary point clouds and meshes. | not-run |
| Gaussian semantics | Position; scale encoding; quaternion order/normalization; opacity encoding; color or spherical-harmonic layout; exact consumer convention. Do not apply raw-value limits before decoding the dialect. | not-run |
| Coordinates | Units, handedness, axes, origin, transforms, camera convention and initial view. Monocular depth is not certified physical scale. | not-run |
| Appearance | Fixed-camera captures for holes, floaters, exposure/color shifts, transparency sorting, occlusion and view-dependent artifacts. | not-run |
| View coverage | Supported camera region/path and unknown rear/distant surfaces. Revisit a recorded pose and compare landmarks/layout, not only the newest frame. | not-run |
| Consumer | Import and render in the named viewer/engine and exact target build; source-video playback alone does not prove Gaussian rendering. | not-run |
| Resources | Loading, CPU/GPU memory, frame-time distribution and unload/reload cleanup measured on the named profile against the project's budget. No universal FPS or memory quota. | not-run |
| Mesh/UV/rig | Check only actual delivered mesh/UV/rig behavior; otherwise mark not-applicable with a reason, not a failure or invented geometry. | not-run |
| Collision/navigation | When interaction needs it, supply independently traceable proxy geometry and representative movement/physics/navigation evidence. Gaussian visibility alone is insufficient. | not-run |
| Rights and lineage | Exact model/dependency/input/derivative chain covers the actual research, product or distribution purpose. Conversion does not erase upstream restrictions. | not-run |
| User outcome | Representative product/game flow meets the work package goal; file presence, import success and a nice screenshot are not acceptance. | not-run |

## Three usage examples

### Background-only

A legally usable Gaussian background in a fixed-view experience: inspect
representation, appearance, view coverage, consumer performance and cleanup.
Mesh UV, skeleton and collision can be not-applicable with reasons when no
interaction requires them. Result: not-run; no asset is approved by this example.

### Walkable-scene

A player can move through a Gaussian environment: retain every relevant visual
check and provide separate collision/navigation proxy identity, scale/alignment,
blocked-wall, floor, boundary and return-path tests in the actual build. No
proxy or failed movement means the playable claim fails, not that unrelated
planning or art work stops. Result: not-run.

### Derived-mesh

A mesh exported from a Gaussian reconstruction: create a separate derived node
and apply the actual mesh topology/UV/material checks and collision/rig checks
only where required. Do not describe Gaussian PLY as GLB, a Unity package or
an editable mesh without inspecting the conversion. Result: not-run.

## Stage conclusions and recovery

Record separately: input/use review, video generation, Gaussian reconstruction,
target rendering, user outcome and any publication decision. Use observed
pass/fail or not-applicable-with-reason; leave missing evidence not-run.
A successful earlier stage does not approve later stages. Compare actual input,
source/weights, parameters, mode, environment and artifact identities: an old
MP4, `.done` marker or matching file name is not proof of this invocation.
DMD preview and standard output are distinct artifact revisions; do not inherit
one approval across them or promise bitwise deterministic GPU generation.

No target GPU: continue independent documentation, legal-asset viewer or other
platform work. Record the untested target explicitly; do not mark it passed.
No valid license or usable artifact: stop only the affected route and use the
project's already authorized alternative. No automatic provider substitution,
resource purchase, model installation, broad cleanup or state promotion.
Return candidate evidence to the existing project acceptance owner. This
profile grants no execution, adoption, release or publication authority.
