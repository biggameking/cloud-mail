---
description: Produce truthful, platform-aware product launch and promotional copy without silently crossing into publication.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: none
---

# Outbound Product Copy

Use this workflow for product announcements, launch copy, promotional posts,
newsletter copy, social posts, and platform-specific campaign text when the
requested artifact is content rather than a landing page or a publish action.

## Boundary First

Resolve the effect boundary before drafting:

- `write-only`: create, revise, or review content in the conversation or local
  artifact;
- `publication-requested`: the user separately names a platform, account,
  destination, and send/publish intent; route that effect to its own owner only
  after the content is accepted; or
- `ambiguous`: keep the task write-only and state that no publish action was
  taken.

Words such as “发布文案”, “launch copy”, or “上线公告” describe the artifact.
They do not authorize login, scheduling, posting, deployment, release creation,
or version publication.

## Drafting Contract

1. Resolve the product, audience, platform, desired reader action, format, and
   current evidence. Use reversible assumptions for non-material gaps.
2. Build a small claim ledger: implemented/current, qualified, planned, or
   unsupported. Current prices, dates, availability, metrics, integrations,
   policy, and market facts require fresh authoritative evidence.
3. Draft for the selected platform. Preserve one core message while adapting
   length, structure, hook, evidence density, and call to action.
4. Keep fact, interpretation, and promotional framing distinguishable. Never
   invent tests, customers, quotes, adoption, scarcity, deadlines, or results.
5. When a personal voice profile is explicitly selected, compose
   `personal-voice-writing.md`; voice fidelity cannot weaken claim evidence or
   expand the publication boundary.
6. Review headline/body agreement, link/CTA truthfulness, limitations, and the
   exact next step. Remove FOMO, identity pressure, and generic AI hype.

Use the governed `jax-newmedia-writer` Skill when available. It is a writing
method, not evidence and not publication authority.

## Acceptance

- The artifact fits the named platform and audience without losing the product
  truth.
- Every material claim is supported, qualified, planned, or removed.
- CTA and availability language match the real current user path.
- Writing-only requests selected this workflow and did not activate
  `release-readiness` or an external publishing effect.
- The handoff names what was drafted and explicitly states whether anything was
  published.
