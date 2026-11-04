---
description: Evidence-led, conversion-first production of App Store screenshot campaigns and App Previews from real product behavior.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
evidence_basis: retrospective:app-store-creative-v6-v12-2026-08-01
review_after: 2026-11-01
escape_condition: The task does not create or audit Apple App Store screenshots, promotional posters, custom product-page art, or App Previews.
escape_scope: rule-applicability
---

# Apple App Store Product Page Creative

Use this workflow to turn a shipped Apple product into a high-conversion,
evidence-bound screenshot campaign and App Preview. It owns creative strategy,
asset capture, poster composition, preview editing, and local visual acceptance.
`apple-app-store-launch.md` remains the release coordinator,
`apple-app-store-aso.md` owns audience/search intent and localization, and
App Store Connect uploads, submission, pricing, regions, and release remain
separately authorized provider actions.

The target is not a decorated compliance screenshot. It is a truthful product
poster that makes the right user understand the product, desire the outcome,
and trust the evidence quickly enough to continue, download, try, or pay.

## Contract Card

- **Trigger**: Create, redesign, automate, or audit App Store screenshots,
  screenshot posters, custom product-page creative, or an App Preview.
- **Inputs**: Current code/tests/docs, a real runnable product, release truth,
  audience and job, available captures, visual references, current first-party
  Apple specifications, locale, and rights/provenance facts.
- **Outputs**: Creative plan, pain-point-to-proof copy alignment, claim-to-
  evidence ledger, asset-gap and capture plan, a complete storyboard sized by
  the confirmed copy matrix (6–8 is only a planning recommendation, within the
  current Apple allowance), visual system,
  high-resolution posters, locale/device matrix, contact sheet, preview shot
  ledger, provenance manifest, hashes, and visual self-audit.
- **Hard gates**: Product truth before claims; an approved copy matrix before
  rendering; exact copy/storyboard/output page parity; one conversion job and
  one headline/subhead promise per page; first-three comprehension;
  hero/claim causal fit; authentic UI; strict locale matching; rights;
  full/contact/thumbnail review; at least one internal critique-and-repair
  round; no provider mutation.
- **Key commands**: `devrules apple creative init|render|audit`; use the
  `capture` audit stage for page-scoped raw-UI collection.
- **Done when**: The current stage passes the mechanical, semantic, visual,
  narrative, authenticity, rights, and reproducibility gates below.
- **Stop when**: A claim is unshipped, a required state cannot be captured, UI
  would need to be fabricated, rights are unclear, the product changes beneath
  the capture baseline, or an external Apple write is needed.

## Authority And Artifact Boundary

Keep four authorities distinct:

1. Product code, tests, documentation, and real runtime behavior prove what the
   app does.
2. `docs/app-store/creative/<campaign-id>/creative-plan.json` owns the local
   campaign story, assets, composition, review, and freeze state.
3. The release launch plan owns approved release claims and candidate-bound
   screenshot references.
4. App Store Connect is provider state and is never changed by this workflow.

Creative drafts may use a moving but recorded product baseline. Candidate
assets must later be recaptured or rebound to the exact release build under the
launch workflow. A beautiful draft is not candidate proof, and a candidate-
accurate screenshot is not automatically effective creative.

## Why Earlier Campaigns Failed

This workflow codifies a recurring V6–V12 product-page creative failure pattern
that generalizes beyond one app:

- The work optimized for format compliance and truthful screenshot evidence,
  then mistook script success for marketing quality.
- The story began with the few screenshots already available instead of a full
  feature audit, so images repeated and important capabilities disappeared.
- Four quiet caption-and-crop pages became an arbitrary template even though
  the product needed a broader 6–8 page story.
- Thin typography, centered horizontal strips, accidental empty space, card
  outlines, and repeated tilted piles weakened hierarchy.
- Screens were cropped until app text touched poster edges, creating neither a
  believable phone nor an intentional full-bleed result.
- Scattered chips such as shape/size/spacing labels were decoration without a
  readable information structure.
- A truthful but unattractive conversion image, a color claim paired with an
  unrelated hero, and an animation claim represented by static words all
  failed the same causal test: the picture did not prove the headline.
- The closing page used leftover imagery instead of ending on aspiration,
  display, share, or export.
- The owner saw raw first renders before a thumbnail-scale internal critique;
  accepted pages were regenerated while unrelated pages were being repaired.

The corrective principle is simple: close truth, story, asset, and hero-fit
gaps before the first composition pass; then show the owner a repaired
candidate, not the renderer's first attempt.

### Iteration Evidence

| Observed feedback across V6–V12 | Reusable rule established here |
| --- | --- |
| V6–V10 were increasingly correct as release evidence but remained quiet, repetitive, and under-featured | Separate candidate accuracy from conversion acceptance; audit the whole product and story before selecting a page count |
| The same owner-provided captures reappeared across pages | Build an asset-gap matrix and capture new real states autonomously; generated art is limited to inputs and decoration |
| Repeated tilted screenshot piles and card outlines made the deck feel templated | Use three or more composition grammars, deliberate density rhythm, and no three-page repeated pile |
| Poster 1 had a large unfocused black middle between headline and a small lower image | Negative space must frame a hero; extend or rebuild the strongest image rather than preserving an empty band |
| Poster 2's truthful pixelized portrait looked uncanny | Truth does not waive the asset-fitness gate; recapture with a more recognizable, desirable source/result |
| Shape/size/spacing words floated as unrelated chips | A page has one promise; related controls form one semantic rail/grid or disappear |
| A color page exposed enlarged controls without a coherent phone or visible color effect | Show a complete device or intentional full bleed, and require the hero to display the claimed effect |
| A pure-white closing page with a lone smile felt abrupt | End on a completed outcome, display, share, or export aspiration rather than leftover UI |
| V12 pages 1 and 2 became the owner's quality bar | Freeze accepted pages and compare all remaining pages against one or two reference-bar pages |
| “Light up color” initially used an unrelated Mona Lisa hero and extra small copy | Headline and image must pass the causal test; support copy cannot repair semantic mismatch |
| “Animate every frame” initially showed static words/timeline and did not read as drawing or motion | Use authentic hand-drawn art plus visibly different ordered frames; reserve playback quality for the preview |
| Poster 7 passed after a hand-drawn rocket changed between real frames while the timeline and full phone remained coherent | Still-image motion proof is a meaningful state delta, not an animation label |

This evidence also sets the acceptance behavior: once most pages pass, repair
only the active pages and prove every accepted page hash remains unchanged.

## Stage 0 — Scope, Safety, And Current Apple Policy

Record locale, device class, campaign intent, product baseline, release
relationship, and `localOnly: true` / `providerMutation: false`.

Use the browser execution lane and current first-party Apple sources. Record
URLs, check dates, validity windows, screenshot dimensions/count/type/alpha
rules, preview dimensions/duration/codec/frame-rate rules, and review-guideline
requirements. Do not make volatile Apple limits permanent devrules authority.

Screenshots and previews must accurately show the app in use. Text, narration,
and graphic overlays may organize the story, but must not fabricate UI,
controls, ratings, awards, customers, or live effects. Preview product footage
comes from the app itself; editorial movement must be identified as editing.

## Stage 1 — Product Truth And Claim Inventory

Start structural discovery with CodeGraph when available, then inspect the
focused code bodies, tests, product documents, and real runtime states that
prove each marketable capability. Do not derive the campaign from an old
marketing draft or memory.

For each potential claim record:

| Field | Requirement |
| --- | --- |
| User outcome | What becomes easier, faster, more expressive, or more fun |
| Shipped mechanism | Exact implemented feature or flow |
| Evidence | Code symbol/file, focused test, document, and runtime capture |
| Availability | Free, paid, conditional, device-specific, or not shipped |
| Visual proof | The state or transition a user can understand in a still/video |
| Risk | Ambiguity, rights, privacy, purchase disclosure, or stale build |

Reject planned, ambiguous, and visually unprovable claims from the current
campaign. Rank the remainder by audience value, differentiation, visual power,
and funnel importance—not editor-menu order.

## Stage 1A — Copy Strategy And Locale Gates

Build the copy brief before opening the poster renderer. Start from the user's
pain and the moment it occurs, not from whichever screenshot happens to be
available. Every storyboard page has one row with this alignment:

```text
pain point -> scenario -> user need -> shipped feature -> proof surface
            -> headline -> subhead
```

Record the row in the creative plan as `painPoint`, `scenario`, `userNeed`,
`shippedFeature`, `proofSurface`, `headline`, and `subhead`. Also record
`copyStatus` (`draft`, `in-review`, or `approved`) and `evidenceStatus`
(`planned`, `capture-needed`, `ready`, or `candidate-bound`). The page's
`conversionJob` remains the single reason it exists in the sequence.

#### Copy Selection Rubric: Pain First, Feature Second

Do not choose a headline because a screen already exists. For every candidate
story, answer these questions in order before polishing the words:

1. **What hurts?** Name the recurring friction in the user's language, not the
   internal architecture or menu label.
2. **When does it happen?** Describe the concrete moment, job, or life context
   in which the user feels the pain.
3. **What do they need?** State the outcome they want to regain: clarity,
   control, speed, confidence, separation, portability, or another observable
   improvement.
4. **What shipped feature solves it?** Bind the promise to an implemented
   mechanism and its availability; planned or inferred features stay out.
5. **What will prove it?** Select the strongest real product state that makes
   the promise understandable without explanatory rescue copy.
6. **How should it read?** Make the headline express the user outcome and the
   subhead make the scenario or mechanism believable. Keep one conversion job
   per page.

Reject a candidate when it describes an internal noun users do not recognize,
repeats another page's outcome, has no vivid scenario, relies on a future
feature, or cannot be shown by a complete current product state. At copy review,
the reviewer should be able to say who the page is for, what moment it addresses,
what changes for that user, and why the selected screenshot proves it. This
rubric is a creative decision gate, not a request for more decorative copy.

#### Copy Freeze Is The Page Contract

When the owner confirms the campaign copy, freeze the complete ordered matrix
before opening the renderer. Record its stable story-row IDs in
`copy.confirmedStoryIds` and require `storyboard.pages` to contain those exact
IDs in the same order, with orders `1..N`. The confirmed matrix—not the number
of captures currently available, the number of pages that happen to be ready,
or a device-specific mapping—is the authority for page identity and order. The
page count is derived from that matrix; 6–8 is a recommendation, never a fixed
campaign requirement.

Keep every confirmed row in the storyboard while evidence is being collected.
`planned` and `capture-needed` are visible blockers on those rows; they are not
permission to delete, renumber, merge, or silently skip the corresponding
story. A shorter campaign is valid only when the owner changes the approved
matrix and records the new count and rationale before rendering.

The approval state must describe the actual decision: an owner-confirmed matrix
is `copy.status=approved` with `copy.approval.copy=approved`. A stale
`pending`/`in-review` marker is not harmless bookkeeping; it means the source
copy has not entered the rendering contract.

#### Retrospective: Why An Approved Eight-Page Story Became Six Outputs

A prior run confirmed eight copy rows but produced six localized posters. The
copy itself was not the primary translation problem. The process broke at four
authority boundaries:

1. The copy artifact retained all eight rows, but the renderer's hand-written
   page list selected only six rows.
2. The six `ready` capture states were treated as the campaign's page count,
   so missing evidence silently changed the story instead of remaining a gap.
3. Copy approval metadata was left pending even after the owner had confirmed
   the copy, so no gate could distinguish an approved story from an unfinished
   draft.
4. No final parity check compared confirmed copy IDs/orders with rendered orders
   and output files, so a successful six-page command looked like completion.

The corrective rule is therefore structural: bind the confirmed story IDs and
order before capture, derive the count from that matrix, keep blocked rows in
the manifest, compare exact ordered sets after rendering, and call a subset an
`incomplete`/`partial` evidence preview only. Never let asset availability
rewrite an approved marketing story.

Use a concrete user outcome in the headline. Prefer the nouns users need to
recognize—such as data, records, collections, reminders, or export—over
internal architecture language. The subhead should name the mechanism or
scenario that makes the promise believable; it must not be a second headline,
an unexplained feature list, or a claim the hero cannot show. A planned feature
may have planned copy for roadmap visibility, but it cannot enter the current
claim ledger, evidence set, or final poster output until the real feature and
capture exist.

Use this production order for every campaign:

1. Audit product truth and rank the differentiated user problems.
2. Complete and review the full source-locale copy matrix before rendering.
3. Render one source-locale evidence set (normally English, when that is the
   campaign source locale) using real UI captures only.
4. Review the source-locale poster/contact sheet at full size and thumbnail
   size; repair copy, hero fit, spacing, or screenshot treatment once.
5. After the source-locale creative is accepted, capture each target locale's
   app UI and system UI in that same locale.
6. Batch-render the locale × device matrix only when overlay copy, app UI, and
   system UI match; never wrap translated copy around a source-language UI.
7. Run the independent cross-product verifier and keep every blocked or
   capture-needed page visible in the manifest without silently fabricating it;
   the manifest must retain the full approved page order even for a partial
   evidence preview.

The production sequence is deliberately copy-first and source-locale-first:
copy approval freezes the story matrix; source-locale creative approval freezes
the visual treatment; only then does localized capture and batch rendering open.
Do not ask the renderer to decide which feature matters, and do not let the
number of available screenshots decide how many approved stories survive.

#### Capture Gaps Are Work, Not A Final-Output Failure

Missing or stale raw UI is a page-scoped capture task. It must never be
resolved by deleting that copy row, substituting an older build/device, or
running the final output gate as if it were the capture command. Use the
capture-stage audit to turn the gap into an actionable queue:

```bash
devrules apple creative audit --repo <repo> --campaign <campaign-id> --stage capture
devrules apple creative render --repo <repo> --campaign <campaign-id> --stage capture --apply
```

When the contract is otherwise valid, `capture` returns `capture-needed` with
the exact page ID, order, campaign locale, device class, proof surface, and
required action. That status is not a failed command and does not block
unrelated ready pages or independent copy work. The operator then builds and
installs the current product revision on the declared device, captures the
complete app/system UI for each listed page, records locale and provenance,
marks the page ready, and reruns the capture audit. Each capture record must
include the exact `buildRef` and `deviceRef`, `screenCoverage=complete-screen`,
the page's exact `proofSurface`, and a concrete `featureState`; a poster may
crop the accepted raw screen, but a partial raw screen or generic settings
panel cannot prove a feature-specific row. The capture audit also resolves
accepted `ref` values against the current repository; a missing or stale file
is returned as a recapture queue item. Only after all confirmed rows have
current evidence should `final` be run; `final` remains strict and fails on
any missing, stale, partial, or locale-mismatched page evidence.

The creative capture route and the device resource route are separate gates.
The former reports what evidence is missing; the latter admits the actual
build/install/capture process from a fresh live resource snapshot. A capture
gap is not evidence of RAM, process-slot, disk, or device pressure, and a
resource-pressure result must name its measured limiting signal rather than
being inferred from the existence of a missing screenshot.

The plan must name the `sourceLocale`, use `source-locale-first` localization,
and keep `rawUiPolicy: strict-locale-match`. Copy approval, source-locale image
approval, and localized image approval are separate states. Translation is not
native-speaker approval, and a language matrix is not complete because its file
names exist.

## Stage 2 — Reference And Category Grammar

Analyze every owner-provided reference separately before synthesizing rules.
For current category research, use the in-app browser first and record date,
storefront, source, and observations. Study, do not clone:

- headline mass, line breaks, and reading distance;
- hero scale, depth, device treatment, and negative space;
- what the first three assets communicate without support copy;
- how dense and quiet pages alternate across the deck;
- how stills imply transformation or motion;
- what the preview proves in its silent opening seconds.

Extract portable rules and explicit anti-rules. Protected artwork, brand
identity, UI, reviews, ratings, awards, and claims are never reference assets.

## Stage 3 — Conversion Architecture

Use the smallest page count that tells the full differentiated story. Six to
eight is a default planning recommendation for a feature-rich iPhone campaign,
not a hard requirement. The confirmed copy matrix, current Apple allowance, and
the product story remain the authority; a shorter or longer story is valid when
the confirmed copy supports it. Never fix the count merely because earlier
material had four images or because a ready-capture subset happens to be six.

The first three form a non-negotiable contract:

1. **What it is** — category and desired outcome.
2. **What it does** — the clearest transformation or core workflow proof.
3. **Why it is fun/valuable** — motion, expression, speed, delight, or the
   strongest differentiator.

Every later page gets one conversion job and one primary promise. Cover real
breadth without turning pages into feature inventories. Close on an
aspirational result, display/share/export moment, or completed user outcome.

Map the first three promises to the copy brief as well as the visual story:
what the product is, what it lets the user do, and why the outcome matters.
If the first three rows cannot answer those questions without internal product
terms, rewrite the copy before selecting assets.

At thumbnail size, hide support copy and require a reviewer to answer: “What
is it? What can I make/do? Why should I care?” If the first three cannot answer
in a few seconds, the storyboard fails before rendering.

## Stage 4 — Asset Gap And Capture Plan

Inventory assets against the storyboard rather than forcing the storyboard to
fit existing screenshots. For every page classify the needed hero, UI proof,
supporting detail, rights, and capture state.

The agent should capture additional attractive real product states
autonomously when the project and current authorization allow it. Do not keep
reusing the owner's original images or wait for the owner unless a state needs
credentials, hardware, private content, destructive setup, or a subjective
choice that cannot be inferred safely.

Apply the asset fitness gate before composition:

- recognizable and attractive at thumbnail size;
- strong silhouette, color, contrast, or transformation;
- causally suited to the claim;
- distinct from heroes elsewhere in the deck;
- privacy-safe and free of accidental personal data;
- provenance and rights recorded;
- current enough for the campaign baseline.

Truth is necessary, not sufficient: an ugly, uncanny, muddy, or ghost-like
result must be recaptured with a better input/state rather than promoted as a
hero.

When a real feature has an intentionally conservative default state, improve
the capture through the product's real control and wait for the real state
transition. Never post-process brightness, glow, color, or content in a way
that makes the screenshot imply a product state the captured UI did not
actually render. Bind the capture test/action and settled state to the source
receipt.

AI generation may create decorative backgrounds, textures, safe input art, or
an original illustration that is then imported into the real app. It must not
generate or repair product UI, controls, screenshots, ratings, awards, or
nonexistent output. If a generated input is used to demonstrate a feature,
capture the resulting output again from the real app. Record model/tool,
prompt reference, generation date, intended role, and rights notes. Public-
domain or third-party material needs reliable provenance and license terms.

## Stage 5 — First-Render Readiness Gate

Do not compose until all of the following are true:

- product truth and claim evidence are complete;
- first-three roles and all page conversion jobs are approved internally;
- source-locale copy is approved, and every headline/subhead is mapped to a
  shipped mechanism and a visible proof surface;
- every page has a fit hero or a bounded capture/generation action;
- copy and hero express the same promise;
- the visual system and deck diversity plan are explicit;
- rights/privacy state is known;
- source-locale app UI, system UI, and overlay copy are the same locale;
- the active versus frozen page map is recorded.

Do not compose a final poster for a page whose evidence status is `planned` or
`capture-needed`. Keep it in the storyboard as a visible gap and use the
capture-stage audit to request the exact current capture. A partial evidence
preview may render only the proof pages that are actually ready, but it must
declare the full confirmed story IDs/order, rendered page IDs, blocked page
IDs, and an incomplete status. It cannot advance source-locale creative
approval or be reported as the completed campaign.

Run the **claim-image causal test** on each page: hide the headline and ask what
the hero proves; then hide the hero and ask what image the headline promises.
If the answers differ, change the hero or claim before layout work.

## Stage 6 — Visual System And Composition Grammar

Define one coherent system before page production:

- display and support typefaces, weights, size ranges, line length, leading,
  and safe areas;
- campaign palette, contrast rules, background behavior, and color rhythm;
- grid, headline zone, hero zone, footer policy, and vertical fill target;
- device shell, corner radius, crop, perspective, shadow, and screen-edge rules;
- screenshot treatment: the submitted poster canvas stays square; real product
  UI should occupy the project-defined readable hero range (typically about
  60–80%) and only the embedded screenshot receives rounded screen corners, or
  it uses a complete coherent device shell. Use a restrained shadow and no
  arbitrary black frame, left accent rail, or redundant page-number decoration;
- app UI, system UI, and overlay copy must share the same locale on every
  localized page;
- full-bleed, upright device, before/after seam, ordered-frame sequence,
  detail inset, and optional cross-page canvas rules;
- preview typography, transition, crop, zoom, and reduced-motion rules.

### Reusable Poster Base: Code for Mechanics, Configuration for Style

Use a three-layer contract so the same production logic can serve different
projects without flattening their identities:

| Layer | Owns | Must not own |
| --- | --- | --- |
| Workflow text | Stage order, approval states, capture/resource separation, stop conditions, and proof gates | Project-specific colors, slogans, or hand-written page lists |
| Campaign plan/config | Confirmed copy rows, claim/evidence links, locale × device matrix, typography tokens, palette, background behavior, composition grammar, screenshot treatment, and output targets | Hidden rendering decisions or a second page-count authority |
| Deterministic renderer script | Input validation, locale/build/device checks, complete-frame placement, layout math, rounded inner screenshot treatment, background variants, image export, contact sheet, hashes, and manifest | Product claims, copy selection, fabricated UI, or one project's brand assumptions |

The renderer should be real executable code in the project or its approved
marketing-tools area; prose alone cannot make repeated output reproducible.
The workflow and campaign plan describe why a page exists and how it should
look, while the renderer implements the invariant mechanics. A project may
replace the renderer implementation, but it must preserve the input/output
contract and pass the same independent checks.

At minimum, the renderer input contract binds:

```text
confirmed copy/story matrix
product-truth and proof/evidence map
raw-capture manifest (locale, build, device, complete-frame status)
platform/device targets and target locales
project visual tokens (type, palette, background variants, grid, screenshot treatment)
```

At minimum, the renderer output contract contains one record per
`locale × device × confirmed story` with the source hash, final hash, dimensions,
color/alpha status, template ID, background variant, copy ID/order, UI locale,
system UI locale, build reference, device reference, and output path. The
renderer must derive page identity from the confirmed story IDs and derive the
expected output set from the declared matrix; it must never contain a fixed
`6`, `8`, or device-specific hand-written page list as its authority.

Keep project styling configurable rather than forking mechanics: background
glow position and color may vary by story, but the campaign's base palette,
headline hierarchy, readable screenshot coverage, and corner treatment remain
explicit tokens. The submitted canvas stays square; only the embedded real UI
gets rounded corners unless a complete device shell or intentional full-bleed
alternative has been reviewed. Never add a black frame, left accent bar, or
redundant page number to compensate for an unclear layout.

Use repetition in typography, palette, spacing, and image treatment—not one
layout copied eight times. A 6+ page deck normally uses at least three
composition grammars and never repeats one dense pile three pages in a row.

Negative space must frame a focal point. It is not a leftover black/white band
between unrelated elements. Horizontal content must be rebuilt for portrait
using intentional full bleed, perspective, crop, comparison, collage, or
detail layering; never shrink it into a narrow center strip with empty ends.

If a page promises a phone, show a complete coherent device silhouette and
screen. If the output is full bleed, remove the phone intentionally. Never crop
away just enough shell that internal app labels appear pasted to the poster
edge. Tilt and overlap are accents, not the default grammar.

Use one dominant headline and one hero. Support copy is optional and must be
dispensable at thumbnail size. Do not scatter unrelated transparent outline
chips; organize related controls into one semantic rail/grid or omit them.
Control surfaces belong only when a still needs them to prove an otherwise
invisible capability.

Mechanism-specific rules:

- **Transformation**: use an attractive, recognizable source/result pair with
  a legible causal seam or sequence.
- **Color/light**: the hero must visibly change or glow and the real control
  state must explain the cause.
- **Drawing**: show authored hand-drawn work, not typed words standing in for
  drawing.
- **Animation**: show ordered, visibly different real frames; a timeline or the
  word “animate” alone does not prove motion.
- **Export/share**: show a desirable completed result plus authentic export or
  share evidence, not an abrupt leftover icon on empty white.

## Stage 7 — Production And Preview Direction

Produce posters at the current accepted device dimensions, RGB, without alpha,
and keep source, editable composition, font, generation, and export steps
reproducible. A common iPhone 6.9 portrait target is 1320×2868 only when the
current Apple snapshot confirms it.

Keep the renderer parameterized by the frozen source copy matrix, locale, device
class, raw capture, and the shared screenshot-treatment contract. It must derive
page identity from the matrix's stable story order rather than a separate
ready-capture list. A full render should produce a machine-readable manifest
for the exact locale × device × page cross-product; a targeted render may
update only active pages and must preserve frozen hashes while retaining every
unrendered row as an explicit blocker.

### Matrix Accounting Across Platforms And Languages

Treat the campaign as three independent axes:

```text
expected outputs = declared device/platform targets
                 × approved locales
                 × confirmed story rows
```

For example, two device targets, ten locales, and eight approved stories mean
`2 × 10 × 8 = 160` final posters. That number is an observed matrix result,
not a hard-coded requirement: if the owner approves a different story count or
the campaign has another device set, the formula changes with it. The verifier
must report totals and missing cells by axis, and must fail closed when a
capture gap, locale mismatch, stale build, or output omission hides a cell.
Always render one source-locale/device reference set first, obtain creative
approval, then expand to the remaining locale/device cells using the same
confirmed story IDs and project visual configuration.

For the App Preview, use 15–30 seconds only when confirmed by the current
policy snapshot. Open with the strongest real result because playback may be
muted. Mirror the campaign story, for example:

```text
input -> transformation -> meaningful adjustment -> color/light
      -> real animation/frame change -> display/export outcome
```

Maintain a shot ledger with source build/device, input, app action, start/end
state, real app motion, editorial motion, on-screen claim, duration, and output
frame range. Marketing crops, transitions, captions, and pacing are permitted;
they must not imply that an editorial transition is a live product effect.

Bind the rendered movie to a machine-readable media-inspection receipt (for
example, an `ffprobe` JSON file) so codec, dimensions, duration, frame rate, and
file size are verified from the output rather than copied from render intent.

Remotion or an equivalent renderer may live in an isolated marketing-tools
directory. It must not add dependencies to the iOS product runtime. The final
preview uses the current Apple-accepted codec, dimensions, duration, file size,
and frame rate—not screenshot dimensions.

## Stage 8 — Internal Critique And Repair

The renderer's first successful output is never the owner-facing final. Run at
least one critique-and-repair round and retain the before/after decision log.

Review each page at:

1. original size for crop, UI truth, typography, device coherence, seams,
   aliasing, and unintended artifacts;
2. App Store/search thumbnail size for focal point and headline recognition;
3. one ordered contact sheet for first-three comprehension, repetition,
   density rhythm, color flow, feature coverage, and closing strength.

Use the strongest one or two pages as the campaign reference bar. Every later
page must meet their hierarchy, polish, and visual desirability—not merely
share their colors. Critique from at least these roles: creative director,
product marketer, visual designer, motion director (when preview is present),
product-truth reviewer, and rights/release reviewer.

Fail and repair any page when:

- the headline and hero describe different capabilities;
- the focal point disappears at thumbnail size;
- the page is mostly accidental empty area or unstructured clutter;
- a device/UI crop looks broken or fabricated;
- explanation text is required to understand the mechanism;
- the hero repeats another page without a new conversion purpose;
- typography collides, overflows safe areas, or becomes support-copy noise;
- the deck cannot explain what/does/why within its first three assets;
- rights, privacy, authenticity, or build provenance is incomplete.

## Stage 9 — Mechanical, Freeze, And Reproducibility Gates

Validate file count, dimensions, color mode, alpha, codec/container, duration,
frame rate, hashes, paths, font availability, source references, and deterministic
regeneration instructions. Script exit zero is only mechanical evidence; it
does not satisfy the visual gate.

The verifier must also check that every rendered page has an approved copy row,
that the row's proof surface and raw capture are present, and that the declared
locale matches both the overlay copy and every raw app/system capture. Missing
source-locale approval blocks target-locale rendering; missing page evidence
routes to the capture stage and blocks only that page during composition, so it
must be reported rather than filled with a placeholder. The final output gate
still blocks the whole campaign until every confirmed page has current,
complete evidence.
It must compare the exact ordered sets of confirmed copy story IDs, storyboard
pages, rendered pages, and output files. Any missing, duplicate, reordered, or
unexpected page is a parity error. A partial set may be useful evidence, but it
is never a complete campaign and must not pass the final output gate.

Run a separate read-only verifier after the renderer exits. It must reconstruct
and check the exact locale × device-family × frame cross-product, reject
duplicates and missing records, recompute source/final hashes while sources
remain available, inspect every final media file, and require the generated
review state to remain fail-closed (`uploadAllowed: false`). An Agent may draft
localized copy, but it must never convert its own language review into a
native-speaker approval.

The final report must expose the accounting that a human can audit quickly:
confirmed story count, platform/device count, locale count, expected total,
actual total, and the missing/blocked cells grouped by platform and locale.
For every claimed complete campaign, the exact ordered story IDs and output
paths must agree in every cell; a green renderer exit without this inventory is
not completion evidence.

The verifier must also compare the complete output-file inventory with the
manifest and reject filesystem sidecars or package debris, including `._*`,
`.DS_Store`, and `Thumbs.db`. A generator may remove such debris only inside
its newly created task-owned output directory; it must then run the independent
inventory check again. Filesystem metadata is a release input, not harmless
visual noise.

When the owner accepts pages, freeze their relative paths and SHA-256 hashes.
Targeted iteration must regenerate only active pages, then prove every frozen
hash is unchanged. Never expose already accepted pages to a broad rewrite just
because one page needs repair.

The final local package contains:

```text
creative-plan.json
claim-to-evidence ledger
asset/provenance ledger
capture and generation manifest
storyboard and final copy
visual-system specification
high-resolution posters
ordered contact sheet and thumbnail sheet
App Preview shot ledger, project, and review movie when in scope
visual-self-audit.md
reproducibility receipt with hashes
```

## Stage 10 — Handoff And External Boundary

Record `localOnly: true` and `providerMutation: false`. Hand the accepted local
assets to the launch workflow for exact-build binding, localization/candidate
checks, and separately authorized upload. This workflow never writes App Store
Connect, uploads media, selects a build, submits for review, or releases.

## One-Shot Optimization Contract

“One-shot” means the owner receives the first internally repaired campaign,
not that taste can be guaranteed mathematically. Optimize for it by enforcing:

1. no composition before the first-render readiness gate;
2. new capture/generation for every unresolved hero gap;
3. causal image/claim proof before copy polish;
4. a first-three thumbnail test before rendering all pages;
5. one full internal critique-and-repair pass before owner review;
6. frozen-hash protection after partial acceptance.

Do not ask the owner to choose between avoidable raw variants. Present one
best evidence-backed campaign, the contact sheet, and only the material tradeoff
that could not be resolved from product truth, references, or current policy.
