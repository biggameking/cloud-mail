---
description: Professional graphic-design and provenance gate for original model-generated logos and app icons without creative compositing.
ownership: shared
governs: product
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: owner-mandate:logo-app-icon-generation-2026-08-09
review_after: 2027-02-09
escape_condition: task does not create or materially redesign an original logo or app icon, or only packages an already approved brand master without changing its design
escape_scope: rule-applicability
decision_owner: user
side_effects: none
---

# Logo And App Icon Generation

This rule governs original logo, brand-mark, launcher-icon, and app-icon design.
It is graphic-design work, not ordinary UI icon selection or marketing-image
composition. The final creative form must originate from an image-generation
model and remain traceable to one selected master per asset family.

## Surface Contract: App Icon Is Not A Bare Logo

Resolve the requested surface before choosing a visual direction. If the user
identifies the product's “logo” as its App Icon, the primary deliverable is the
complete launcher icon, not a standalone mark, wordmark, material study, or
neutral-canvas specimen. The concept preview must visibly be a rounded
rectangle and must be judged as an icon surface.

For a product-software App Icon, the default simplicity budget is:

- one dominant silhouette or one inseparable symbol;
- at most one supporting relationship or accent;
- one to three meaningful color roles;
- no text or wordmark unless explicitly requested;
- no scene, device mockup, photorealistic object render, micro-texture, or
  decorative particles; and
- recognition at 32–64 px, in one color, and under a brief glance.

Use clarity, memorability, and optical balance in that order. Depth, lighting,
texture, and material are optional finishing treatments. They must never be
used to compensate for a weak symbol or to make a simple icon look elaborate.
The technical master may remain square and unmasked for platform packaging,
but the review candidate must show the rounded-rectangle App Icon composition.

## Product Type First

Classify the product before visual exploration:

| Type | Primary design objective | Controlled latitude |
| --- | --- | --- |
| Product/software | Simple, clear, information-dense, instantly recognizable, and memorable after brief exposure. One core silhouette and memory hook remain stable across platforms; platform variants normally change only scale, safe area, background treatment, optical correction, or other required details. | Restrained depth, color, or texture only when it strengthens the single idea and survives small/monochrome use. |
| Game | Express the game's genre, world, mood, central mechanic, faction, character, or signature artifact with richer craft and emotional impact. | More detail, material, dimensionality, lighting, and display lettering are allowed, but the mark still needs a readable silhouette, focal hierarchy, small-size recognition, and a platform-safe icon crop. |

Do not apply game-style spectacle to ordinary software merely to look premium.
Do not flatten a game's distinctive world into a generic software glyph.

## Universal App-Icon Invariants

These gates apply to every product type when the deliverable is an app icon.
Product-specific reasoning chooses the subject, metaphor, palette, and degree
of richness; it never waives the icon contract:

- The deliverable is one standalone square image, not a board, screenshot,
  mockup, or collection of alternatives.
- The declared outer silhouette is explicit. When it is a rounded rectangle
  with `full-bleed` mode, that surface touches all four file edges. An inset
  card, empty moat, white/black matte, or second square is a boundary failure.
- One dominant visual idea and one readable silhouette carry the identity. Do
  not turn product features into a pile of symbols or assembled primitives.
- The raw model output has clean, continuous edges. White/black halos, fuzzy
  eraser-like pixels, unexplained blur or fringing, broken alpha, and pixel
  noise are hard failures, not retouching tasks.
- A polish pass begins only after a standalone base direction passes the raw
  integrity gate. It may adjust one finish variable, such as a restrained
  gradient, gloss, or surface depth, but may not re-conceptualize the mark.

The order is therefore: product truth → identity direction → explicit
boundary contract → independent model generation → raw integrity gate →
professional visual gate → bounded polish → technical packaging. Skipping the
raw gate or repairing its failures with code produces a false acceptance.

## Downstream Artifact And Preview Boundary

The generated standalone file, a permitted technical derivative, and its
presentation preview are different roles:

- Canvas, editor, thumbnail, comparison board, checkerboard transparency
  preview, and screenshot are presentation-only. They are never a creative
  source, parent, selected master, installable asset, or hash authority.
- A preview that contains UI chrome, a checkerboard grid, white/black matte,
  fuzzy alpha, eraser-like pixels, blur, halo, or a mismatched crop is a hard
  rejection. Do not copy, crop, re-encode, or repair it into the asset tree.
- After every model return, editor/export step, alpha operation, resize, or
  format conversion, resolve the exact saved standalone path and read back the
  actual file. Record its dimensions, channels/alpha behavior, SHA-256, and
  1:1/target-size visual result against contrasting backgrounds.
- If the preview and saved output disagree, neither is accepted from the
  preview alone: keep the last accepted standalone checkpoint and investigate
  the saved-file lineage. A Canvas screenshot can document a failure, but it
  can never promote or replace the checkpoint.

## Alpha And Edge Integrity

The artifact contract applies to the pixels and alpha data themselves,
regardless of which UI later displays them:

- Unexpected partial transparency, erased-looking holes, irregular alpha
  islands, feathered edges, white/black matte spill, and semi-transparent
  fringes are hard failures. They are not a style, polish detail, or
  recoverable “rough cutout.”
- Background removal, color-key erasing, segmentation, blur, feather, or soft
  mask operations may not be applied unless that exact operation is part of
  the approved technical boundary contract. For a declared full-bleed rounded
  rectangle, only its recorded outer-boundary treatment may create transparent
  pixels; it must not alter the interior mark or leave an irregular halo.
- Inspect the actual saved alpha map over light, dark, saturated, and
  checkerboard backgrounds at 1:1 and target size. Reject transparency or
  fringe outside the declared boundary, checkerboard-colored residue, and any
  erosion that changes the silhouette. A preview can reveal a failure, but it
  is not the acceptance oracle.

## Product-Neutral Identity Reasoning

Before generation, read `templates/design/product-identity-reasoning.md` and
record product truth, identity role, real contexts, one visual mechanism, one
silhouette strategy, and one memory hook. The product type changes the
emphasis: software protects a stable, restrained core shape; games may carry
more world or mechanic signal; developer, consumer, creator/media,
marketplace/service, and physical products each need their own product-owned
behavior or relationship rather than a stock category symbol.

An existing UI is a visual-DNA reference only unless the product explicitly
declares an existing UI mark as brand authority. Borrow tone, contrast,
material, rhythm, shape language, or density in words. Do not copy a button,
tab, badge, status glyph, navigation symbol, feature illustration, screen
fragment, or generic play/arrow/waveform/chat/shield/letter-in-a-box form into
the logo without a product-specific identity rationale and collision review.

When sibling logos or approved project references are supplied, inspect the
actual assets and record the smallest useful calibration: object/metaphor,
silhouette, color roles, detail level, and deliberate absences. Use that
calibration to set the quality bar, not to import surface complexity. A simple
flat or gently dimensional form is valid when it is clear and ownable. For an
App Icon, reject added material, lighting, texture, or extra objects when they
reduce the one-glance silhouette or make the icon read like an illustration.

When multiple options are requested, the requested count is a presentation
quantity, not permission to lower the gate. Every option must be a complete
standalone candidate with its own lineage and visual verdict. A contact sheet,
numbered board, hand-built SVG, coded primitives, screenshot, or model collage
is review-only and cannot become a source asset or satisfy the logo gate.

## Active User Constraint And Authority Conflict

The active user's explicit visual constraints are hard constraints for the
current run. They outrank stale project descriptions, previous generation
logs, screenshots, and inherited “approved” asset notes when those sources
conflict. A project reference that names a particular groove, track, number of
points, vinyl texture, material, letterform, or other geometry is historical
calibration context until the user re-approves that direction. Never copy such
a recipe into a prompt merely because it appears in project authority; record
the conflict and author the current brief from the user's present request.

## Concept Before Geometry

The simplicity budget is a constraint on the finished mark, not a prompt for a
generic glyph. Do not start from a letter, rounded block, wave, step, pulse,
track, blob, or other stock geometric recipe and retrofit product meaning
afterwards. Before writing a visual prompt, name the product-owned action or
relationship in plain language, explain why it belongs to this product, and
define the one visual mechanism that makes that idea memorable. A prompt must
describe the concept and art direction before any shape vocabulary; it must
not hard-code a guessed letterform or a repeated primitive construction.

For a requested set, distribute candidates across genuinely different concept
territories. A mirrored, rotated, recolored, resized, or lightly edited copy
of the same symbol is a refinement or technical derivative, not a new logo
direction. If fewer candidates survive as credible territories, return fewer
and state the gate failure rather than filling the board with variants.

## Raw Candidate Integrity Gate

The raw standalone generation is the creative source and must be inspected
before any presentation board is made. Reject the complete candidate when it
contains stray pixels, halos, white mattes, transparent-edge residue, model
noise, accidental objects, or an unexplained crop on either light or dark
background. Inspect the original file at 32 px and 64 px as well as enlarged;
downscaling or a clean board cannot hide a production failure. Never clean a
failed creative candidate by painting, masking, flipping, rotating, recoloring,
or reconstructing it into an apparently new option. Only accepted standalone
files may be numbered or placed in a comparison board.

## Visible Generation Stop Condition

Image-generation hosts may display each raw result to the user immediately;
there is no private preflight that makes a bad result disappear. Therefore:

- make one independent generation call at a time;
- inspect that untouched result before starting another call;
- on any hard failure, stop the current run, record the failure, and revise the
  brief or prompt before generating again; and
- never continue a batch or build a board around a failed result. If the host
  has already displayed it, label it rejected and exclude it from every board,
  refinement, and production path.

## Optional IP Mascot Profile

When the intended mark is an extremely simplified, cute, personified mascot,
read `templates/design/logo-ip-mascot-profile.md`. The profile supplies a
product-grounded subject-selection method, rounded shape and semantic-color
budgets, lower-corner composition tests, a `32 × 32` recognition check, and a
model-neutral prompt-plan compiler.

Those constraints are one selectable design direction, not universal logo
rules. The user or project may choose a different quantity, palette,
composition, or mascot treatment. An already available external `ip-as-logo`
skill may provide raw directions or candidates, but it never replaces this
rule's product-type decision, source/rights record, single-master invariant,
critique, selection, or final acceptance gate. The native profile remains the
default reusable owner and has no external runtime dependency.

## Single Generated-Master Invariant

- Each final asset family binds to one selected model-generated master. A logo
  family and its app-icon adaptation may use separate masters only when the
  icon is generated or edited deliberately from the same approved concept and
  the relationship is recorded. The provenance field
  `selectedMaster.creativeSourceCount` must equal `1`.
- Generate candidates as independent standalone images. A comparison sheet may
  present them for review, but it is never a creative source.
- Keep a candidate manifest mapping every presented label to its standalone
  file, lineage, and `pass|fail|deferred` visual verdict. Remove failed or
  untraceable candidates from the board instead of hiding the failure with a
  label.
- Treat a contact sheet, numbered board, screenshot, or mockup as
  presentation-only. If the selected tile cannot be resolved to its original
  standalone generated file, the master-selection gate has not passed:
  regenerate the standalone asset instead of cropping the board, retaining its
  frame/labels/corners, or repairing the capture with export tooling.
- Treat the Canvas/editor/preview surface as the same presentation-only role;
  a visible preview is not evidence that the underlying saved file is clean.
- Continue the chosen direction through image-model editing with the selected
  master as reference. Never cut desirable pieces from several candidates and
  assemble them into a new mark.
- If the host has no image-generation or image-editing capability, stop visual
  production at the brief, prompt, and acceptance specification. Do not replace
  the missing capability with SVG paths, Canvas, CSS, Pillow, emoji, an icon
  library, stock art, clip art, or a coded placeholder.

## Outer-Boundary Contract

A square export canvas is not automatically the icon's visible outer shape.
Before generation, record these geometry layers separately in the brief or
provenance record:

- **Export canvas:** the pixel extent and aspect ratio of the delivered file.
- **Asset outer silhouette:** the visible boundary that the user means by
  "the icon" (for example, a full-bleed rounded rectangle, a transparent
  irregular silhouette, or an explicitly inset card).
- **Inner artwork/container:** any panel, card, frame, or second shape inside
  that outer silhouette. `none` is a valid and often correct value.
- **Platform mask:** an OS or store preview mask applied outside the artwork;
  it is not an excuse to add a second frame to the reusable master.
- **Safe area/outside-silhouette treatment:** transparent, same-surface, or
  another explicitly approved treatment, with its visual proof reference.

The phrase "this rounded rectangle is the icon" is an outer-silhouette lock:
the rounded rectangle must be the asset's outer boundary, not a smaller card
floating inside an opaque square. A full-bleed rounded rectangle may still be
exported as a square file, but the square is only the canvas; it must not add
an unapproved opaque moat, matte, or second container around the rectangle.
If an inset card on a square background is intended, record that as an
explicitly different boundary decision and obtain acceptance for it.

Do not infer this contract from a screenshot, a model's framing, or the mere
presence of a rounded shape. Inspect the candidate on a contrasting
background at 1:1 and at target size. If only placement, crop, scale, or the
outer boundary is wrong while the approved interior artwork is correct, prefer
a deterministic crop, translation, alpha-mask, resize, or format derivation
from the accepted master. Do not redraw or recompose the accepted interior to
solve a geometry-only correction. Record the source hash and exact operation;
use model editing only when the creative form itself must change.

## Active Identity Authority And Reopening

A product identity has one current source of truth. A project may retain
rejected candidates, old briefs, generation logs, and shipped assets for
provenance, but those records are not equal authorities and must not be fed
back into a new creative call by accident.

- Keep exactly one active brief/authority for an asset family. Its lifecycle
  must be explicit: active, reopened, superseded, or archived. The brief names
  the current authority path, historical record path, selected master status,
  decision date, and supersession/reopen reason.
- A current user or product decision outranks an older brief, prompt, visual
  recipe, generation log, screenshot, or previously shipped asset. Do not
  average conflicting directions or preserve an old recipe merely because it
  is documented.
- When the user rejects or reopens an identity, demote the old brief and
  master before generating again: remove them from active prompt/reference
  inputs, set the selected master to none until a new candidate passes, and
  start the new brief from the current product truth.
- Preserve useful evidence reversibly. Mark historical material
  ARCHIVE ONLY / NOT ACTIVE AUTHORITY with its date, rejection or
  supersession reason, and the replacement authority. Do not silently delete
  provenance; do not leave words such as “current”, “final”, or “approved”
  on an asset that the user has rejected.
- A generation log is evidence, not a design brief. It must stay outside the
  active authority/reference list. If two active briefs, a historical log, or
  a rejected master can be selected as current input, stop and repair the
  authority map before calling the image model.

### Anti-reference handling

Record an explicit anti-reference when the user identifies a failure pattern
or rejected image. It belongs in the brief and rejection evidence only. Do not
pass it as a model reference, use it as an edit target, or describe it as an
example of the desired style. Convert it into compact negative constraints and
judge new raw outputs against those constraints.

## Prohibited Creative Construction

Final creative artwork must not contain:

- stock marks, icon-library glyphs, emoji, traced third-party logos, or assets
  without documented rights;
- programmatic shape assembly, hand-arranged primitives, clip-art composition,
  photomontage, or collage presented as an original logo;
- fragments combined from multiple generated candidates or unrelated source
  images;
- imitation of a specific protected brand, competitor, artist, studio, or
  distinctive commercial mark;
- baked platform masks, decorative frames, or unnecessary container shapes
  used to disguise a weak core mark. A visible rounded-rectangle icon surface
  is required for App Icon concept review; the unmasked square source is only
  the technical master for later platform packaging.

Raw model output is also subject to a hard integrity gate. Reject and
regenerate a candidate that contains a white matte or halo, fuzzy eraser-like
pixels, unexplained blur/fringing, screenshot/collage residue, labels,
neighboring artwork, or a primitive-looking assembly. Do not clean up a failed
raw candidate by painting over it, cutting in pieces from another candidate,
or rebuilding it from vector primitives.

Uniform clean corner pixels outside a full-bleed rounded rectangle must be
declared as the chosen outside-silhouette treatment, normally transparent or
the approved same-surface. They must never be an accidental white/black matte,
fuzzy spill, or unexamined export artifact.

Permitted technical derivation is limited to a faithful crop of a standalone
master, resize, color-mode or profile conversion, transparent safe-area
padding, background removal, faithful vector tracing, platform-required layer
separation, mask preview, and format export. A crop is not faithful when its
source is a board, screenshot, mockup, or framed tile. These operations may not
invent, rearrange, decorate, or merge creative forms. Every derivative records
its source hash and operation list.

## Professional Design Criteria

Every accepted direction must demonstrate:

1. one explainable, product-specific core idea rather than a feature inventory;
2. a distinctive silhouette and intentional negative space;
3. optical balance, stable focal hierarchy, and controlled detail;
4. recognition at small app-icon/favicon sizes and at brief glance;
5. a credible one-color or monochrome expression;
6. meaningful difference from generic category symbols and the reviewed market;
7. exact, legible spelling when lettering is integral to the mark;
8. consistency between the brand mark and platform icons without forcing
   identical crops where platform behavior differs;
9. accessible contrast and no dependence on fragile micro-detail;
10. an honest provenance record for the generated master and every final file.

The explanation must survive the substitution test: if the product name and
palette were changed, the same shape must not remain equally plausible. Generic
waves, tracks, orbits, spirals, blobs, punctuation, and letter-in-a-box forms
fail unless product truth gives that mechanism a distinctive owned meaning.

For an App Icon, also require one dominant focal form, a visible
rounded-rectangle composition, no competing objects, no accidental lettering,
and a low-detail version that remains recognizable without material effects.

The mark must also be distinguishable from the product's own UI iconography.
Palette similarity is allowed; semantic and silhouette duplication is not.

Game marks may pass with richer detail only when the silhouette, focal subject,
genre/gameplay signal, and small-size crop remain clear. Product/software marks
must preserve one cross-platform core shape and restrained detail.

### Bounded polish gate

After the user selects a base direction, write one short iteration record:
`preserve`, `change`, `forbid`, and `acceptance test`. Generate each polish
variant from that one standalone base, one variant per model call. Accept only
variants that preserve the silhouette, outer boundary, and first-glance
recognition while changing the declared finish variable. A variant that adds
new geometry, restages the composition, or introduces any raw-integrity defect
is rejected and cannot become the next parent.

## Platform Context Variants (Desktop And macOS)

Treat a platform icon family as several user-facing contexts, not one file
reused everywhere:

- **Dock/launcher/app bundle:** use the approved color mark with transparent
  safe-area padding and optical correction. Do not bake a rounded macOS mask or
  a white matte into the artwork. Inspect the real ICNS export on both light and
  dark backgrounds, and compare its visible footprint with neighboring apps;
  an approximately 80–85% artwork footprint is a useful starting point, not an
  OS requirement.
- **macOS menu bar/status item:** derive an independent compact monochrome
  alpha template. Keep the RGB channels black (or the platform's documented
  template color), put the visible glyph in the native slot (normally about
  16–18pt inside a 22pt slot), and use the platform template API/property. Do
  not reuse a colored Dock icon, its rounded background, or a full-size logo.
- **Development/test flavor:** make the build identity visibly distinct from
  production, preferably with a grayscale or neutral app/Dock icon. Select it
  through an explicit debug/test packaging configuration; never rely on a
  developer remembering to change the asset manually. Production and test
  bundles must remain separately inspectable.

For every context, record the source hash and technical derivations (crop,
resize, safe-area padding, color-mode conversion, matte removal, template-mask
extraction, and packaging). Verify transparent pixels have zeroed RGB where the
toolchain can un-premultiply them, and check the final bundle rather than only
the source PNG. These are technical adaptations of one approved master, not new
creative marks.

## Acceptance Gate

Do not call a logo or app icon complete until:

- `templates/design/logo-app-icon-brief.md` or equivalent project authority
  records the product type, core idea, audience, contexts, prohibitions, and
  selected direction;
- the selected master is model-generated and its cryptographic hash,
  generation/edit lineage, source count, and rights notes are recorded;
- any comparison board is recorded as presentation-only, and the selected
  master is a complete standalone source with intact boundaries and known
  dimensions;
- every displayed candidate is mapped to a standalone source and has passed
  the product-fit, identity-form, small-size/use, differentiation, and
  production hard gates; a numbered board alone is insufficient;
- every final asset derives from one recorded master using only permitted
  technical operations;
- the actual saved output passes raw-integrity and alpha/edge inspection, and
  its exact path, dimensions/channels, SHA-256, and contrasting-background
  readback are recorded rather than inferred from a preview;
- the standalone visual verdict passes before technical packaging, and
  packaging/build results are reported separately rather than substituting for
  visual acceptance;
- qualitative small-size, silhouette, monochrome, contrast, optical-balance,
  memorability, differentiation, and exact-text checks pass;
- product/software or game-specific checks pass;
- each desktop context has a deliberate asset: Dock/launcher, menu-bar/status,
  and development/test flavor where applicable;
- macOS app and debug ICNS files have a measured transparent safe area and no
  visible light matte/halo, the menu-bar file is a compact black-alpha template
  installed through the native template API, and the debug build selects the
  grayscale asset through configuration;
- current official platform requirements are verified before packaging; and
- real exported assets are visually inspected in their target masks/sizes.

When the IP mascot profile is selected, acceptance also requires the subject's
product connection, one defining feature, rounded silhouette, semantic color
masses, paired-feature handling where applicable, and actual `32 × 32`
recognition to be recorded and inspected. These checks supplement rather than
relax the general professional criteria above.

The gate protects final creative acceptance only. Briefing, reference research,
standalone candidate generation, critique, and safe iteration may continue
while a candidate has not yet passed.

Use `workflows/logo-app-icon-generation.md` for the execution sequence.
