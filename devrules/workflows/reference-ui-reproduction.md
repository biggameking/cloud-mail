---
description: Reproduce a user-provided live URL, reference image, or structured design in production UI through an evidence-backed visual comparison loop.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Reference UI Reproduction

Use this workflow when the user asks to reproduce, restore, clone, or implement
a UI from a live URL, screenshots, mockups, Figma, design files, or another
explicit visual reference. The objective is observable similarity in the real
product, not a loosely inspired redesign.

For a whole-website URL task, `website-reconstruction.md` composes route/state
discovery, assets, shared foundation and project implementation around this
existing comparison loop. It does not replace this workflow or turn screenshot-
only tasks into a website migration. Reports/specs are intermediate inputs;
the website task still produces real project code and function checks.

## Source And Scope

1. For a live URL, follow `rules/browser-execution-lane.md`, capture the exact
   route, viewport, visible states, assets, and responsive behavior, and bind
   later comparisons to that captured reference. Treat dynamic content,
   authentication, personalization, and unavailable states as explicit limits.
2. Prefer structured design data over pixels when both exist: inspectable Figma
   or design-file properties, exported assets, tokens, and component metadata
   are the primary source; screenshots remain the visual acceptance reference.
3. For image-only input, record the target viewport or device and extract an
   observable specification before editing: regions, geometry, spacing,
   typography, colors, radii, borders, shadows, assets, states, and visible
   content. Mark ambiguous details instead of inventing product behavior.
4. Follow the repository's production component, routing, asset, and design
   conventions. Change only the requested surface unless the reference provides
   new evidence that a shared primitive must change.
5. When platform conventions conflict with the reference, preserve correctness,
   accessibility, and real product behavior, then report the visible difference.

## Tool And Capability Selection

- This workflow is the only owner of the reproduction loop and its evidence.
  The required `ui-visual-quality` Skill contributes visual judgment,
  rendered-evidence discipline, and the cross-check verdict; for exact
  reproduction it points back here, so it adds no second loop.
  `ui-fidelity-engineering` may replace it when its complete runtime is
  available for stricter capture, diff, and branch-evidence tooling.
- A host- or description-triggered reproduction Skill (for example a
  device-local `reference-ui-reproduction`) is only an entry point. Its
  activation never replaces this workflow's steps, the required Skill, or the
  evidence below.
- Use the source's native connector or inspector for structured design files.
  If that capability is unavailable, continue from supplied exports or images
  and state the reduced precision; do not claim structured-design parity.
- Use the target platform's real preview or runtime: browser for Web, simulator
  or device for mobile, Canvas only through the real application root, and the
  repository's established preview path for desktop.
- Use image generation only for missing raster assets the user authorizes or
  when the reference clearly requires an original asset. It does not replace
  layout implementation or visual verification.

## Implementation Loop

1. Establish the exact comparison target: reference, viewport/device, scale,
   representative state, content, appearance mode, and any accepted crop.
2. Capture the current production surface when it exists.
3. Implement the largest structural differences first, then typography,
   spacing, color, decoration, and small details.
4. Render the production surface at the target conditions and capture a fresh
   screenshot.
5. Compare reference and implementation side by side. Use an aligned overlay or
   pixel/image diff when the captures are compatible. Distinguish deterministic
   implementation differences from font rendering, antialiasing, dynamic
   content, or platform chrome.
6. Fix the largest remaining user-visible mismatch and repeat the capture and
   comparison. Stop only when the agreed similarity is reached or every
   remaining difference has a concrete constraint or product reason.

Numeric similarity scores are diagnostic aids, not universal acceptance gates.
The evidence must still identify the largest differences and show that the real
production surface—not a disconnected mock—was inspected.

## Baseline Authority And Calibration

A comparison baseline is an approved observation, not whatever image the
current implementation happened to produce. Bind every baseline to its source
authority, source revision or capture time, route/surface, state, viewport or
device, scale, renderer/platform, appearance, locale, fonts/assets, and declared
dynamic regions. A candidate render must never silently replace its own
baseline. When no approved reference exists, a current production capture may
be recorded as a provisional regression anchor, but it cannot by itself prove
that the design direction is correct.

Use a layered acceptance policy instead of one global image threshold:

1. **Product invariants** independently verify the real production route,
   authentic content, critical text/assets, clipping and overflow, responsive
   states, interaction, accessibility, and system boundaries. A visual score
   cannot compensate for a failure here.
2. **Region-specific comparison** applies strict or pixel-sensitive matching to
   stable critical geometry and identity assets, layout-sensitive matching to
   content regions whose pixels may vary, and explicit masks or dynamic-region
   policies only where variation is expected. Ignoring a region is the last
   resort and needs a stated reason.
3. **Perceptual diagnostics** may help rank residual differences, but they do
   not decide product appropriateness, hierarchy, brand coherence, or usability.
4. **Change review** distinguishes a defect from an intentional design change.
   Updating an approved visual direction or accepting a visible deviation uses
   the project/user authority that owns that decision; an Agent-authored status
   word cannot create approval. Deterministic evidence that is fully observable
   by the Agent does not acquire a generic manual-sign-off requirement.

Before turning a tolerance into a project gate, calibrate it against both:

- repeated known-good captures in the controlled environment, which measure
  renderer noise and legitimate variation; and
- seeded known defects representing the failures the gate promises to catch,
  such as shifted alignment, wrong typography, missing identity assets,
  clipping, contrast loss, broken responsive layout, or an incorrect state.

Record the calibration corpus, environment, metric/match mode, false positives,
missed defects, chosen boundary, owner, and review trigger. A threshold that
misses a declared critical seeded defect is not acceptable even if its average
similarity looks high. Recalibrate when the renderer, OS/browser, fonts, device
scale, baseline authority, or comparison algorithm changes. Keep separate
baselines when those environments produce materially different pixels.

This policy follows mature visual-regression practice: Storybook and Chromatic
compare rendered stories with approved baselines and require intentional
changes to be accepted; Playwright keeps project/platform-specific screenshots
and recommends a controlled environment; Applitools exposes strict, layout,
and region-specific match modes instead of one universal tolerance; Percy binds
approval and baselines to the branch/review workflow. WCAG outcomes remain a
separate accessibility gate, and learned perceptual metrics such as LPIPS remain
diagnostics rather than a UI product oracle.

Primary references:

- [Storybook visual testing](https://storybook.js.org/docs/writing-tests/visual-testing)
  and [Chromatic visual tests](https://www.chromatic.com/docs/visual/)
- [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots)
- [Applitools match levels](https://applitools.com/docs/eyes/concepts/best-practices/match-levels)
  and [Percy baseline management](https://www.browserstack.com/docs/percy/visual-testing-workflows/baseline-management/overview)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [LPIPS paper](https://openaccess.thecvf.com/content_cvpr_2018/html/Zhang_The_Unreasonable_Effectiveness_CVPR_2018_paper.html)

## Outcome Evidence And Cross-Validation

The evidence directory is an input store, not the acceptance authority. More
screenshots, reports, receipts, or iterations do not increase fidelity unless
they close a requested surface/state and survive cross-validation. Do not award
completion points for artifact count, elapsed effort, or a self-authored score.

For every required comparison case:

1. declare the exact surface, state, viewport/device, appearance, locale, and
   reference kind before capture;
2. bind reference, current runtime capture, comparison artifact, and metrics or
   structured diagnostic to their current SHA-256 values;
3. record a structured perceptual verdict for composition, typography,
   identity assets, material treatment, and system boundary;
4. run a gate that recomputes artifact hashes, confirms the metrics consumed the
   same reference/current bytes, and verifies that every requested case appears
   exactly once; and
5. treat any missing binding, stale artifact, incomplete scope, failed critical
   region, or unresolved disagreement between diagnostics and the perceptual
   verdict as `fail`, never `approved_with_deviations`.

A reviewer may interpret noisy concept-image diagnostics, but cannot erase them.
Generated concepts may use manual judgment for organic identity or atmosphere;
critical composition, geometry, typography, interaction, data, or system-boundary
failures remain blocking. An exception must point to a structured, project- or
user-authorized deviation with a reason and review trigger. A prose `APPROVED`, a
numeric score, or a manually copied bounding box is candidate evidence only.

## Functional And Accessibility Proof

Visual parity does not waive product correctness. Exercise changed interactions,
navigation, loading/error/empty states in scope, text scaling or responsive
behavior, focus and labels, contrast, touch targets, and reduced motion when
affected. Reuse existing tests and add focused regression coverage only for
observable behavior that could otherwise regress.

## Completion Evidence

Report only what helps acceptance:

- the reference and exact target conditions;
- the production surface and source of design truth used;
- the fresh implementation screenshot and comparison method;
- the cross-validation result binding the exact reference/current/comparison
  hashes, structured verdict, diagnostics, and declared scope;
- the largest mismatches corrected and any remaining visible differences;
- the functional, responsive, and accessibility checks that passed or could not
  run.

Do not call the result exact, pixel-perfect, or fully faithful without a fresh
reference-to-production comparison that supports the claim.
