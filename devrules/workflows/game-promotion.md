---
description: Prepare truthful, evidence-backed game promotion packages for Steam, social channels, building in public, gameplay capture, and edited demo video without silently publishing or changing the game.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Game Promotion And Public Demo

## Placement Decision

The existing game workflows own product truth, production, asset integration,
playtesting, export, and formal release. They do not own the distinct lifecycle
that turns a verified playable build into a truthful public-facing package.
This workflow owns that packaging boundary and hands execution to
`$game-promotion`. `game-asset-integration.md` remains responsible for content
entering the build; `godot-export-release.md` remains responsible for release
artifacts and formal distribution. Steam upload, social posting, paid spend,
and other external publication remain protected actions outside this workflow.

## Trigger

Run when a game or prototype needs Steam store materials, promotional copy,
screenshots, capsule or key art, a gameplay trailer, a screen recording, a
short-form edit, a building-in-public update, or a reusable public-demo
package. A pure gameplay bug, playtest, in-build asset integration, export, or
formal release task stays with its existing game workflow.

## Inputs

- Current playable build or runnable source identity, project stage, and known
  gameplay evidence.
- Audience, channel, language, aspect-ratio, duration, and output brief.
- Approved product facts, feature boundaries, roadmap qualifiers, and claims
  that may be made publicly.
- Existing screenshots, key art, audio, fonts, logos, and their provenance or
  licensing status.
- Capture environment, input script or seed where useful, and the project's
  local capture/render/inspection commands.

## Responsibilities

- **Solo:** Creative chooses the message and hero moment; Engineering or
  Production freezes the build and capture setup; Content assembles copy and
  edits; QA verifies truth, media integrity, language, and rights.
- **Team:** Product/Creative owns the public promise; the game team owns the
  playable evidence; Content owns channel adaptation; Legal/rights owner owns
  asset and music permission; QA owns the final package audit.

## Workflow

1. **Scope the package.** Decide whether the request is local preparation or
   external publication. Name the channels and outputs explicitly. Keep a
   horizontal master as a first-class output when requested; do not create
   vertical variants merely because short-form channels exist.
2. **Freeze truth.** Read the project's canonical product sources and current
   build evidence. Create a claim ledger that separates observed behavior,
   approved plans, measured facts, and creative opinion. Every public claim
   must point to evidence or be clearly qualified as planned/experimental.
3. **Choose the hero.** Select one readable player outcome and the strongest
   moment that demonstrates it. Prefer a short, legible sequence with a clear
   setup, escalation, payoff, and exit over a montage of unrelated features.
4. **Capture raw evidence.** Capture the game window or approved game surface
   only, preserve the raw take, and record the exact build/configuration. Keep
   microphone and external room audio off by default. If sound is needed,
   capture game audio separately or add a cleared track in post; never let
   incidental room noise become the default voice track.
5. **Build the asset matrix.** For each Steam field, screenshot, capsule/key
   art, trailer, social video, still, and copy variant, record the source,
   target channel, current platform specification, crop/aspect ratio, text
   language, owner, and output path. Check current official Steam
   documentation at execution time and record the source/date instead of
   hard-coding volatile requirements here.
6. **Edit and write.** Start from the raw take. Cut dead time, preserve causal
   gameplay context, keep UI readable, and use restrained overlays. Build one
   message spine for the store and posts: hook, player promise, visible proof,
   honest development status, and a next-step CTA. Hand Chinese or other
   platform-specific copy to `$jax-newmedia-writer` when appropriate; do not
   duplicate its writing authority inside this workflow.
7. **Audit the candidate.** Check dimensions, frame rate, duration, crop,
   encoding, audio streams and levels, text safe areas, UI legibility, and
   representative frames. Confirm that no microphone/desktop noise,
   accidental private data, unsupported claim, unlicensed music, or untracked
   third-party asset slipped in. When English-only is part of the brief, scan
   the game UI, overlays, captions, and exported frames for non-English text.
8. **Hand off without publishing.** Return the candidate package, raw-to-edit
   lineage, copy/claim ledger, rights/provenance record, QA evidence, and an
   explicit list of prepared versus not-published outputs. Route actual Steam
   upload, submission, social posting, account access, or paid promotion to
   the project owner and the applicable platform/release workflow.

## Outputs

- Promotion brief and channel/output matrix.
- Truth/claim ledger tied to current product evidence.
- Preserved raw captures and edited masters/variants.
- Steam/store copy, social/building-in-public copy, and captions where in
  scope.
- Screenshot/capsule/key-art/trailer asset manifest with provenance and rights.
- Media metadata, visual/audio/language QA, and a publication-readiness
  handoff that does not imply publication.

## Gates

- The source build, stage, audience, channel, and output boundary are known.
- Public claims are evidence-backed or explicitly qualified.
- Raw capture is preserved and the edited output is traceable to it.
- Microphone/external audio state, music rights, fonts, logos, and third-party
  assets are explicit.
- Current Steam requirements are checked from official sources when Steam is
  in scope; stale or missing platform evidence blocks only the affected
  platform package.
- Media, visual, copy, provenance, and requested language checks pass, and
  external publication remains clearly unperformed unless separately
  authorized.

## Blocked Outcomes

When a gate fails, name the protected action, exact missing evidence, owner,
task-scoped remediation, retry/re-observation boundary, unaffected local work,
and terminal unblock condition. Missing rights, a missing build, or uncertain
platform rules must not be papered over with a substitute track, invented
claim, guessed specification, or silent skip.

## Done Criteria

The requested local promotion package is reproducible from a declared build and
source set, every claim and media output is traceable, the candidate passes the
applicable QA/provenance checks, raw evidence is retained, and the handoff
clearly distinguishes prepared assets from external publication.

## When Not To Use

- Implementing or repairing gameplay, UI, engine, save, performance, or build
  behavior: use the relevant game-production workflow.
- Running a playtest or deciding whether a design hypothesis survives: use
  `game-prototype-playtest.md`.
- Importing content into the game: use `game-asset-integration.md`.
- Exporting, signing, uploading, submitting, or formally releasing a build:
  use `godot-export-release.md` and the applicable release/platform workflow.
- Publishing a post or spending on promotion without explicit external
  authorization.
