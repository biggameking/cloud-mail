---
description: Create original professional logos and app icons through a model-generated, single-master, critique-and-refinement workflow.
ownership: shared
governs: product
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: owner-mandate:logo-app-icon-generation-2026-08-09
review_after: 2027-02-09
escape_condition: task does not create or materially redesign an original logo or app icon, or only packages an approved unchanged master
escape_scope: rule-applicability
decision_owner: user
side_effects: local
---

# Logo And App Icon Generation Workflow

Use this workflow for a new or materially redesigned logo, brand mark, wordmark,
launcher icon, or app icon. Read `rules/logo-app-icon-generation.md` first.
Ordinary interface icons, an authorized existing logo, App Store screenshot
creative, and general UI styling keep their existing owners.

## Independent Contract

Inputs include the product definition, audience, type (`product-software` or
`game`), brand/name truth, primary use contexts, current visual authority,
rights constraints, target platforms, image-generation/editing capability, and
current official platform packaging requirements.

Outputs include a focused brief, independently generated candidates, one
selected direction, one generated master per accepted asset family, critique
and edit lineage, provenance manifest, faithful vector/raster exports,
platform icon packages, and a concise usage note.

Failure states include coded or library-built placeholders, candidate collage,
mixing fragments, untraceable sources, product/game strategy mismatch,
unreadable lettering, weak small-size recognition, platform-mask mistakes,
and claiming exact platform compliance without current evidence.

Done means the single-master/provenance gate, professional visual criteria,
product-type criteria, platform packaging, and target-size inspection all pass.

## Authority Reset Before Generation

Run this phase before writing a prompt or asking the image model for a new
candidate:

1. Locate the asset family's one current brief/authority and list every
   document or asset that could be selected as a prompt or visual reference.
   Classify each as active, reopened, superseded, or archive-only; a
   generation log is historical evidence by default, not an active brief.
2. If the user has rejected the current identity or asked for a redesign,
   change the lifecycle to reopened, remove the old brief/master/recipe from
   active references, and set the selected master to none. Do this before
   concept exploration so the old direction cannot silently return.
3. Keep the old record reversibly with an
   ARCHIVE ONLY / NOT ACTIVE AUTHORITY marker, date, rejection reason, and a
   link to the new authority. Rewrite stale “current/final/approved” wording
   when it would mislead a later task; do not erase useful lineage.
4. Run the deterministic authority check when available:

   node devrules/scripts/logo-app-icon-authority-audit.mjs --brief <current-brief.md> --history <historical-record.md> --json

   A failed audit, multiple active briefs, or a history path in the active
   reference list blocks model generation until repaired.

## Product Identity Reasoning Before Generation

Read `templates/design/product-identity-reasoning.md` before Phase 0 and use it
as the product-neutral reasoning frame for software, developer tools, consumer
apps, creator/media products, marketplaces, games, and physical or place-based
products. The current product UI may be a strong visual authority, but it is
reference evidence rather than a logo source: extract its visual DNA (tone,
contrast, material, rhythm, shape language, and density) in words, then design
an identity mark with its own silhouette and memory hook. Do not turn a button,
tab, badge, status glyph, navigation symbol, feature illustration, or screen
fragment into the logo merely because it appears in the UI.

Resolve the product surface before generating anything. If the user means the
product's “logo” as its App Icon, set the deliverable to `app-icon` and keep
the visual target as one simple rounded-rectangle icon: one dominant symbol,
one to three meaningful color roles, no wordmark, no scene, no tiny details,
and no photorealistic object render. The review candidate must show the actual
icon surface, not a bare mark floating on a neutral page. A square unmasked
source can be retained for platform packaging, but it is not a substitute for
the rounded-rectangle visual brief. Clarity and small-size recall outrank
material, lighting, and decorative finish.

When sibling logos or approved project references are supplied, inspect the
actual assets and record a small reference-calibration note before generation:
object/metaphor, silhouette, color roles, detail level, and deliberate
absences. Match the reference set's maturity pattern without copying its
shapes or colors. Do not import material, lighting, or complexity when the
reference icons are simple. Flat or gently dimensional construction is valid;
the output must first be a clear icon, not a material study.

When the user requests multiple directions, quantity does not relax the
professional gate. Generate complete standalone candidates first; a numbered
board is a presentation derivative made only after the candidates survive the
first rejection pass. A board, hand-built SVG, coded primitive set, screenshot,
or model-generated collage cannot satisfy the standalone-candidate contract.

The active user's explicit constraints outrank stale project app-icon recipes,
old generation logs, and inherited “approved” descriptions when they conflict.
Treat named motifs, exact object counts, material effects, and geometry recipes
as historical context until the user explicitly re-approves them for this run.
Do not feed conflicting recipes into the prompt just because they live in the
project design-authority set.

## Iteration Integrity Contract

Keep these asset roles separate throughout the task:

| Role | Purpose | May be used as a creative source? |
| --- | --- | --- |
| Review board | Contact sheet, numbered comparison board, screenshot, or mockup for selection and discussion. | No. It is presentation-only. |
| Canvas/editor/preview | In-app rendering, checkerboard transparency view, thumbnail, or screenshot for presentation. | No. It is presentation-only and never a source, parent, asset, or acceptance proof. |
| Standalone candidate/master | One complete model-generated image with known dimensions, boundaries, and lineage. | Yes. It is the only creative source for refinement. |
| Technical derivative | A faithful export, resize, crop, color/alpha conversion, safe-area adaptation, or platform package from one standalone master. | No new creative changes. |
| Accepted checkpoint | The latest standalone candidate that passed the visual gate. | Yes, as the baseline for the next bounded refinement. |

The role must be recorded in the brief or provenance evidence. A direction
selected from a board is not yet a selected master. If the chosen tile cannot
be traced to its original standalone file, return to Phase 2 and regenerate a
complete standalone master; never crop a board or screenshot and install the
result as the product asset.

The working baseline advances only after the standalone visual gate passes.
A technically valid export, asset-catalog compile, or successful build cannot
promote a visually failed candidate or replace the last accepted checkpoint.

## Optional Native IP Mascot Lane

When product truth selects a very simple, cute, personified mascot as the logo
direction, read `templates/design/logo-ip-mascot-profile.md`. Use its project-
grounded exploration and QA contract and, when useful, compile one independent
prompt per candidate from `logo-ip-mascot-plan.template.json`:

```bash
node devrules/scripts/logo-ip-mascot-prompt.mjs \
  --file <project-relative-plan.json> --json
```

The compiler is the local, model-neutral mechanism. It does not call a model or
approve artwork. If the host already exposes the external `ip-as-logo` skill
and the current task selects it, it may replace only the direction/prompt/raw-
candidate step. Record its exact revision or digest, retain the native brief,
and continue through every phase below. Never install or update the external
skill automatically as part of ordinary logo production.

## Phase 0: Brief And Product-Type Decision

1. Read the product truth, existing brand authority, and the product identity
   reasoning framework. Do not infer a game
   merely from playful visuals or treat a game as ordinary software because it
   ships through an app store.
2. Record one product type and the evidence:
   - `product-software`: prioritize clarity, simplicity, one memory hook, and a
     stable cross-platform core shape;
   - `game`: identify the genre/world/mechanic/character/artifact that the mark
     must signal, plus the small-size focal subject.
3. Distill one sentence each for product promise, target audience, desired
   recall, primary contexts, three or fewer useful brand traits, forbidden
   clichés, and elements that must not appear.
4. Confirm whether the deliverable is a symbol, wordmark, lockup, app icon, or
   coordinated family. If the user says “App Icon”, do not branch into a
   standalone wordmark or neutral-canvas brand specimen. The concept preview
   must be a visible rounded rectangle with one dominant focal form. Typography
   is excluded unless explicitly requested; a later technical master may be
   square and unmasked for platform packaging.
5. Decide whether the optional `ip-mascot` profile applies. Record the mascot
   subject or metaphor, its product connection, one defining feature, intended
   semantic color roles, and whether lower-corner emergence is useful. Do not
   force this profile onto an abstract symbol, wordmark, game emblem, or a
   product whose brand authority points elsewhere.
6. Open a compact iteration ledger with `preserve`, `change`, `forbid`, and
   `acceptance test` fields. Bind it to the current accepted checkpoint (or
   mark the checkpoint as `none` for the first generation). Later feedback
   updates this ledger instead of appending the entire prior prompt history.
7. Record whether the current UI is a visual-DNA reference only. If yes, list
   the borrowed properties in words and list the UI forms that are forbidden
   to copy into the mark.

The universal icon gates remain fixed across product branches: standalone
square file, explicit outer boundary, one dominant idea, clean raw edges, and
no shape assembly or artifact residue. Product reasoning chooses meaning and
finish; it does not waive these gates.

For an app icon, make the deliverable an actual square export and separately
lock its visible outer silhouette. A square export is only the canvas. If the
brief calls for a visible rounded-rectangle icon surface, record whether that
surface is the asset's outer boundary or an intentional inner card. When it is
the outer boundary, the candidate must be full-bleed to that rounded contour:
do not place a second opaque square, matte, or decorative outer card behind it.
Do not introduce a platform mask into the reusable master.

Record the boundary contract before generation: export canvas and dimensions;
asset outer silhouette and full-bleed/inset mode; allowed inner container or
`none`; outside-silhouette treatment; separate platform mask and safe area; and
the contrasting-background 1:1 proof used to verify the contour.

For a full-bleed rounded rectangle, explicitly record that the surface reaches
all four file edges and how the outside corners are represented. A clean
transparent or approved same-surface corner is intentional; a white/black
matte, fuzzy spill, or empty outer margin is not.

## Phase 1: Concept Territories

Define a small set of genuinely different concept territories. Each has one
visual idea, semantic rationale, silhouette strategy, likely memory hook,
color/monochrome premise, and explicit anti-reference. Do not create several
minor style variations of the same unexamined symbol.

For product/software, remove feature inventories, tiny details, decorative
containers, generic sparkles, gradients without purpose, default letter-in-a-
box solutions, photorealistic scenes, and competing objects. For an App Icon,
also enforce one dominant silhouette and a visible rounded-rectangle surface.
For games, permit richer material and drama only when it communicates the
game's actual identity and keeps one dominant focal structure.

For the IP mascot profile, three grounded directions with two independent
candidates each are a useful default comparison set. They remain a heuristic:
follow an explicit user quantity, distribution, subject, palette, or
composition, and do not add another confirmation turn when the request already
authorizes generation. Store the reviewed plan in the project's authorized
design/evidence location and compile it with the native tool when repeatable
prompts are useful.

If a comparison board helps the user choose among multiple candidates, create
it only after the standalone files exist. Label it as review-only and exclude
it from every later model reference, crop, export, and production inspection.
If the requested count cannot be produced as credible independent candidates,
return the credible count and explain the gap; never fill the board with
generic UI glyphs, coded placeholders, or repeated minor variations.

## Phase 2: Standalone Model Generation

1. Use the host-selected image-generation capability. Keep devrules
   model-neutral; do not encode a preferred provider or request parameter.
2. Generate one candidate per call as a standalone image with no grid, collage, mockup
   sheet, surrounding UI, device frame, stock glyph, or unrelated decorative
   assets.
3. For an App Icon, ask for a finished rounded-rectangle icon composition with
   a simple controlled background and one dominant symbol; do not ask for a
   logo specimen, poster, standalone object render, or neutral presentation
   canvas. Treat model lettering as untrusted until every character is visually
   verified, and exclude lettering unless the brief explicitly requires it.
4. Before refinement or packaging, verify that the selected file is a complete
   standalone source: known pixel dimensions, intact boundaries, no board
   frame, number, label, neighboring candidate, screenshot distortion, or
   unknown crop. Residual rounded corners, side slivers, stretching, and
   capture artifacts are source failures, not details to repair during export.
5. Record the prompt/reference lineage and hash the original generated file.
6. Inspect the untouched result immediately. If any hard gate fails—especially
   white matte, halo, stray pixels, screenshot residue, shape assembly, or a
   generic UI/category glyph—stop the current generation run before making the
   next call. Revise the brief or prompt first.
7. Reject unusable generations; never salvage them by cutting and combining
   pieces from different candidates or by extracting a tile from a review
   board.
8. For the IP mascot profile, generate every candidate independently rather
   than as a contact sheet or by referencing sibling candidates. An external
   helper's one-pass delivery policy does not waive devrules critique or
   acceptance; keep requested outputs for comparison, then select, reject, or
   refine through the current workflow.
9. For an explicit multi-option request, preserve a candidate manifest mapping
   every board label to one standalone path, prompt lineage, and initial
   verdict. Missing lineage or a failed hard gate removes the candidate from
   the board rather than being hidden by numbering.
10. Run the raw-integrity gate before any crop, resize, alpha cleanup, vector
    trace, or polish. Reject the complete candidate if a pixel field is erased,
    fuzzy, haloed, blurred, frayed, noisy, broken, or contaminated by a board or
    screenshot, or if it contains unexpected partial transparency, irregular
    alpha islands, or a primitive-looking shape collage. Keep the last accepted
    checkpoint unchanged.
11. If the host displays the result in Canvas, an editor, thumbnail, or
    checkerboard preview, use that surface only for inspection or discussion.
    Resolve the underlying standalone file before copying it into the project;
    never save the preview, screenshot, or UI composition as the candidate.

## Phase 3: Graphic-Design Critique

Critique each candidate as a senior graphic designer, not by generic taste:

- idea clarity and ability to retell it;
- product-specific ownership: would the same shape still fit another product
  if only the name and palette changed? If yes, reject it;
- silhouette and negative-space distinctiveness;
- optical center, balance, rhythm, proportion, and focal hierarchy;
- category differentiation and collision risk;
- one-color, inverse, grayscale, blur/squint, and small-size survival;
- short-exposure recognition and memorable visual hook;
- exact lettering and cultural/semantic risks;
- platform crop/safe-area behavior.

Hard-reject a candidate that reads as an ordinary UI icon, button glyph,
feature symbol, category cliché, numbered tile, or decorative badge rather than
an ownable product identity. The fact that it matches the current UI palette
is not evidence that it is a logo.

For the IP mascot profile also inspect `32 × 32` recognition, subject-to-product
connection, one retellable defining feature, rounded silhouette integrity,
paired identifying features where applicable, semantic color separation, and
whether the composition feels intentional rather than accidentally cropped.

For games also test genre/world/mechanic signal and whether visual richness
collapses at icon size. For product/software test whether any detail can be
removed without losing identity and whether the same core shape survives every
target with only restrained optical/platform adjustments.

Select one direction from evidence. A materially different direction is a
product decision; do not silently hybridize candidates.

Record both sides of the verdict: the positive qualities that survived
inspection and the concrete rejection reasons. A negative example stays in
the anti-reference role and is never promoted into a prompt attachment.

### Feedback normalization and iteration budget

For every user correction, update one short record before calling the model:

- `preserve`: the product scene, identity, or visual property that must remain;
- `change`: the highest-priority visual variable to alter in this iteration;
- `forbid`: discarded forms, artifacts, or stale directions that must not return;
- `acceptance test`: the observable condition that makes the result better.

Translate adjectives into observable constraints. For example, “smoother” or
“more平缓” can mean reducing surface noise, material grain, or contrast
variation; it does not mean retaining a broken form and merely changing its
texture. Keep the active prompt and negative constraints compact. Do not carry
the whole history of previous prompts, rejected concepts, and negative lists
into every new call. Unless the user explicitly requests a coordinated
multi-variable change, change one dominant visual variable per iteration.

## Phase 4: Reference-Bound Model Refinement

1. Use reference-bound image-model editing on the selected standalone master,
   with that image as the sole creative reference. Never use the review board,
   a screenshot, or a cropped tile as the model reference.
2. Refine the largest issue first: concept clarity, silhouette, proportion,
   negative space, focal structure, color, or exact text. Bind the call to the
   current `preserve/change/forbid/acceptance test` record and record the
   parent hash.
3. Interpret “from scratch” or “重新开始” as a reset of the candidate set or
   concept exploration by default. Retain product type, product scene, current
   brand/UI authority, target context, and explicit prohibitions unless the
   user explicitly asks to discard those anchors too.
4. Review every successor against the last accepted checkpoint. If it is
   worse, visibly drifts, or introduces a rejected artifact, reject it and
   keep the checkpoint as the active baseline. Do not let a worse output become
   the new reference merely because it is the newest file.
5. Stop when further detail no longer improves the acceptance criteria. A
   rejected attempt is evidence for the next bounded decision, not a reason to
   relax the gate.
6. If the user changes only the boundary, centering, crop, scale, or platform
   treatment while the selected interior artwork remains accepted, preserve the
   accepted checkpoint and use a deterministic technical derivation first.
   Re-render the result and compare its outer contour; do not call the image
   model merely to redraw already-approved interior details.
7. After every model, edit, or export operation, read back the actual saved output
   rather than the Canvas surface. Resolve the path, record dimensions,
   channels, and SHA-256, and inspect it at 1:1 and target size on contrasting
   backgrounds. Reject preview residue, matte, fuzzy edge, UI chrome, or crop
   mismatch and restore the last accepted checkpoint.
8. Apply the alpha/edge gate to the saved bytes. Transparent pixels may occur
   only in the declared outside-silhouette region; soft-mask, color-key halo,
   feather, blur, or eraser-like erosion must not change the silhouette. Check
   light, dark, saturated, and checkerboard backgrounds.

### Selected-base polish pass

When the user asks for finish exploration after selecting a base direction:

1. Use the selected standalone base as the sole creative reference. Exclude
   rejected images, anti-references, boards, screenshots, and old masters.
2. Declare exactly one finish variable and keep the ledger's `preserve` and
   `forbid` clauses in the prompt.
3. Generate each variant independently; do not assemble variants or add an
   undeclared shine stripe, shadow, glow, texture, or decorative mark.
4. Re-run raw-integrity, boundary, silhouette, small-size, one-color, inverse,
   and light/dark checks. A failed polish variant never replaces the base.

## Phase 5: Family And Platform Adaptation

- Preserve one approved concept and recognizable core across the family.
- Product/software variants normally differ only in scale, safe area,
  background, color mode, optical correction, and platform-required detail.
- Game variants may use a simplified icon crop or reduced-detail focal form,
  but it must remain recognizably derived from the approved game mark rather
  than becoming a second unrelated identity.
- Generate or model-edit any creative adaptation. Use deterministic tools only
  for permitted technical derivation and packaging.
- If the icon's own creative silhouette is a rounded square or rounded
  rectangle, honor the boundary contract: the rounded shape itself is the
  asset's outer contour when the brief says it is full-bleed. Do not hide an
  inset duplicate inside a square canvas, and do not confuse the asset contour
  with the operating-system mask. Keep the OS mask as a separate packaging
  preview. Deterministic crop/translation/alpha treatment is allowed only as
  a faithful derivative of an accepted master and must be recorded. Do not
  stretch, corner-mask, or crop a circular/irregular source to approximate it.
- Verify current official Apple and Android requirements at execution time.
  Do not bake rounded platform masks into a reusable master. Keep Android
  adaptive foreground/background/monochrome roles inspectable where applicable.

### Desktop/macOS context pass

Run this pass whenever the family ships in a desktop app:

1. Classify each output as Dock/launcher, menu-bar/status, notification or
   document icon, and development/test flavor. Give each context its own
   explicit file/config mapping; do not silently reuse the Dock asset.
2. Measure the artwork alpha bounding box and choose a transparent safe area
   that matches the visual density of neighboring platform apps. For macOS,
   keep the color Dock/App ICNS padded and matte-free; treat an approximately
   80–85% artwork footprint as a starting comparison against a known local
   reference, not as a hard platform rule.
3. Derive the menu-bar asset as a small monochrome alpha mask (black RGB,
   transparent background, roughly 16–18pt glyph in a 22pt slot) and install it
   with the platform's template/is-template API. Check light and dark menu-bar
   contexts and verify the glyph remains legible at actual size.
4. Derive a grayscale or neutral development icon from the same approved
   master. Wire it to a debug/test build configuration and keep production
   configuration explicitly color. A running test bundle should be recognizable
   in the Dock, Finder, crash reports, and process lists without reading its
   name.
5. Record the operation list and hashes in the project evidence/brief. If a
   deterministic tool performs format conversion or ICNS packaging, keep the
   exact command/version so another developer can regenerate the same files.

## Phase 6: Faithful Production And QA

### Visual acceptance gate

Before wiring an asset into the app or running packaging checks, inspect the
standalone master and each proposed derivative at 1:1 and at representative
target sizes. Check the actual canvas, declared outer contour, corners,
outside-silhouette treatment, negative space, optical balance, short-exposure
recognition, light/dark contrast, one-color form, and platform mask preview on
a contrasting background. Explicitly reject an unapproved inset card or
second square, opaque moat/matte, card borders, labels, neighboring content,
residual board corners, side slivers, stretching, visible warping, unwanted
texture/material noise, and semantic drift from the accepted direction.
Compare with the last accepted checkpoint and record a separate
`visual: pass|fail|deferred` verdict.

Only after the visual verdict passes may the workflow enter technical
packaging. A passing `actool`, asset-catalog validation, ICNS export, or build
is a technical result, not visual acceptance; report the two verdicts
separately.

For a template repair motivated by a failed creative result, keep the template
change unsubmitted until a representative output passes this visual gate and
the user confirms that the result is directionally acceptable. A passing test
of the template text or route is not a substitute for the product-design
acceptance decision.

### Technical packaging gate

1. Create a faithful vector trace when the generated geometry supports it.
   Overlay-compare it with the selected master. If trustworthy tracing is not
   available, deliver the high-resolution raster master and mark vector output
   pending; do not redraw a different logo from primitives.
2. Produce required raster/color/alpha formats using only permitted technical
   operations recorded in provenance.
3. Inspect actual outputs at representative small, medium, and large sizes,
   light/dark contexts, one-color/monochrome, and target platform masks.
4. For macOS, inspect the source PNG and extracted highest-resolution ICNS
   pixels: measure the alpha bounding box, confirm transparent RGB is zero (or
   otherwise harmless to the compositor), and reject any visible white matte or
   halo. Inspect the 22pt menu-bar template separately and confirm it is
   monochrome with a compact glyph. Verify the installed debug bundle selects
   the grayscale icon and the production bundle selects color.
5. Validate the provenance manifest with the repository tool when available.
6. Store prompts or sensitive references only in the project-authorized
   evidence location; never expose secrets or private source material.
7. Do not use automatic background removal, color-key erasing, feathered
   transparency, or soft-edge cleanup as a rescue step. If the saved output
   fails the alpha/edge gate, return to the accepted parent or regenerate it.

### Final artifact readback gate

The final acceptance record must identify the exact saved standalone output
path and SHA-256. A Canvas URL, editor session, thumbnail, board, or screenshot
does not satisfy this gate. Read back the bytes after the last operation and
confirm that the packaged file is the one that passed the visual gate. Reject
transparency-grid residue, white/black matte, fuzzy alpha, eraser-like pixels,
UI chrome, or a dimension/channel mismatch and restore the last checkpoint.

## Completion Report

Report product type and rationale, core idea, generated master lineage, the
review-board/standalone-source roles, selected direction and rejected failure
patterns, positive and negative review evidence, anti-reference handling, the
iteration ledger and last accepted checkpoint, final asset paths,
allowed derivation operations, separate visual and technical QA verdicts,
current platform sources consulted, and any unresolved rights/trademark or
vectorization limitation. Do not claim legal clearance from visual review
alone. When the IP mascot lane was used, also report the native plan path,
selected subject/product connection, defining feature, candidate labels, and
any external skill revision or digest used.
