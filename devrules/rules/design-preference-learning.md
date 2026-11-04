---
description: Explicit scoped preference learning with private storage and preserved user authority.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: local
---

# Design Preference Learning

Use `design.preference-learning@1` only for an explicit preference task. Ordinary UI edits, exact reproduction, temporary instructions and candidate selection do not authorize learning or persistence.

Current user instructions take precedence over current approved project authority; both take precedence over stored guidance. Resolve task, project and user-domain scopes exactly. Global hypotheses and shared candidates never auto-apply. Model inference remains a candidate; unresolved conflicts require alternatives or a user decision. A confidence value is an uncalibrated policy heuristic, not a measured probability, actor credential or conflict winner.

The sole implemented contract set is `design-hub/preference-schema-registry.json`. Use policy, observation, resolution and store modules declared by `modules/design-preference-learning/module.json`; do not reintroduce a parallel synthesis schema. Exact Phase4 replay binds candidate, critique, board, decision and attributed mechanism. A selection alone does not establish which mechanism the user liked. Reusing the same decision digest counts once, even when attribution or session labels change. Confirmation must bind a supported decision, user, project and authority.

The supported scope ladder is `task`, `project`, `user-domain`, `global-hypothesis`, `shared-candidate`. Broader evidence and explicit user confirmation are required by policy. One product's identity or rejected color treatment cannot become a universal design rule. Real cross-product semantic review is required; hashes and synthetic fixtures cannot demonstrate absence of brand leakage.

All observation, promotion and resolution APIs evaluate caller-supplied declarations. Replay proves structural consistency, not actor identity, a real independent review, truthful attribution or permission to write. The calling agent must establish actual user authority from the active task and inspect relevant private input before making those claims. Never copy private UI, screenshots, raw product text, secrets or absolute paths into shared Git or reports. Pseudonymous references and digests can still be sensitive.

Planning is read-only. Store apply is a separate explicit user-authorized action for the exact user, private root and event, protected by the reviewed plan digest. The store rejects Git-repository roots, symlinks, foreign locks, stale plans and cross-user corrections. Record writes require a user-owned event. No automatic global application, shared-rule promotion, project writes, dependencies, network, training, embeddings or background work is authorized.

Logical delete removes active use while retaining private history for audit and subsequent physical purge. Physical purge requires a user request, exact plan and `user-requested-physical-purge` event; it removes only the target record's history and unshared observation references. It leaves a content-free tombstone event. Reusing tombstoned record IDs is forbidden.

Owned event writes are exclusive, fsynced and verified. Purge rollback preserves foreign replacements and reports failures. A crash or incomplete rollback retains a lock and requires deliberate owner recovery; never auto-clear locks or hide errors. This is not a distributed transaction, a signed audit log or a guarantee of Windows directory-fsync durability. No deployed private schema migration is claimed.

Source acceptance requires accepted parent38 on main, affected/full regressions,
module/strict/delivery checks, and read-only integration with two actual project
contexts. Explicit fixture observations, confirmations and disposable store
contents verify scope isolation, conflict/correction/deletion and privacy
contracts; they are not real user preferences or evidence of brand-independent
usefulness. Actual user-owned records and semantic review protect later real
persistence, cross-product generalization and effect claims. Their absence does
not block implementation merge and never authorizes inventing those records.
