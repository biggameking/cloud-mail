---
description: Fractal index and governance contract for cross-cutting devrules rules.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
document_role: structural_index
---

# Rules

Rules define reusable decisions, constraints, safety boundaries, ownership, and
evidence semantics. They are selected by `routing/root.json` and
`routing/domains/*.json` or referenced by an exact workflow. Do not read this
whole directory by default.

## Rule Families

- scope, goal-relevance admission, autonomous continuation, first-principles implementation, code health, architecture, and meaningful testing;
- safety, access, external/Production action, thresholds, and publication;
- Git/source topology, multi-device and multi-session coordination, delivery, and release;
- prompts, routing, Skills, capabilities, context, lifecycle, and evidence;
- memory, retrospectives, evolution, automation, and project truth;
- platform, design, browser, network, and service-specific governance.

`goal-first-autonomous-continuation.md` owns whether a proposed condition may
block the current outcome and whether a structured obstacle has exhausted every
safe continuation path. It composes with, rather than replaces, the existing
first-principles, debugging, authorization, evidence, and safety owners.
The rule itself is a short decision card read on every task; its normative
detail lives in `goal-first-autonomous-continuation/` (`blocking-authority.md`,
`continuation-exhaustion.md`, `discovered-problem-closure.md`) and is read when
the card's trigger for that decision applies.

`meaningful-testing.md` owns the falsifiable claim, target failure, independent
oracle, observation boundary, challenge strength, legacy-test ratchet, and
project-test preservation contract. It composes with the selected code,
debugging, compatibility, security, data, platform, and release owners rather
than prescribing a fixed suite stack.

Each leaf frontmatter declares ownership, activation, enforcement, decision
owner, and side effects. The body owns exact semantics.

A new or changed rule updates routing/dependencies and focused tests. Update
`system-map.md` when the change alters a trigger, dependency, precedence,
authority, state, output, side effect, propagation, failure, or recovery path.

### Read-only Intelligence Kernel

`devrules-intelligence-kernel.md` bounds read-only feature deliberation without taking ownership of execution, routing, evidence, memory or release.

### Delegated project judgment

`operator-proxy-decision-authority.md` removes ceremonial internal approval
blocks while preserving inherited task scope, real evidence, and external or
human-only authority. It does not provision a proxy or grant provider access.
