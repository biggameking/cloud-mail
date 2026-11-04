---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
doc_id: {{PROJECT_PREFIX}}-EXEC-003
title: {{PROJECT_NAME}} acceptance and evidence contract
status: Candidate
depth: Operational
owner: Unassigned person — QA hat
updated: {{GENERATED_DATE}}
---

# Acceptance and evidence

Each acceptance statement names an observable expected result and an evidence destination.

Evidence records:

- WorkItemID, PackageID and gate criterion;
- build/commit/content/asset identity where applicable;
- environment, device and tool versions;
- steps, inputs, seed and changed variable family;
- expected and actual results;
- raw path/digest and limitations;
- defects, reviewer and invalidation trigger.

Structural validation proves only structure. Automated correctness, manual play, usability, visual/audio review, licensing, engine import, performance and device runs remain separate evidence types.
