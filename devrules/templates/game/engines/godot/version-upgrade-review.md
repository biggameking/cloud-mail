---
title: Godot Version Upgrade Review
description: Form for evaluating Godot, export-template, renderer, or add-on upgrades before adoption.
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
last_reviewed: 2026-07-13
---

# Godot Version Upgrade Review

## Proposal

- Current → candidate version:
- Engine / export templates / renderer / add-on:
- Required benefit or resolved blocker:
- Release and rollback constraints:
- Review owner and decision point:

## Impact Inventory

| Area | Known change/deprecation | Project usage | Migration | Verification |
| --- | --- | --- | --- | --- |
| Scripts/API | | | | |
| Scenes/resources/imports | | | | |
| Rendering/shaders/physics/audio | | | | |
| Input/platform/plugins | | | | |
| Saves/data | | | | |
| Export/package/signing | | | | |

## Trial Evidence

- Clean import procedure on the configured default branch; if the documented
  Git-topology exception applies, identify the minimal isolated branch/copy:
- Automated/headless checks:
- Core-loop and representative scene checks:
- Visual/physics/audio comparison:
- Save migration and golden fixtures:
- Performance baseline comparison:
- Export matrix results:

## Decision

- Adopt / Defer / Reject:
- Blocking issues and owners:
- Scene/resource rewrite and merge policy:
- Rollback proof:
- Canonical version and documentation updates:
