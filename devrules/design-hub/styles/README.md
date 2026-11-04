---
description: Contract and lifecycle for reusable named Design Pack templates.
ownership: shared
governs: product
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# Named Design Pack Library

`design-hub/styles/` is the shared template-owned catalog of portable visual languages.
Each pack combines human design intent with machine-enforced tokens and a real
offline preview. Packs do not contain product routes, business logic, customer
data, credentials, copied source code, or unlicensed brand assets.

## Design Pack v2 contract

A published directory is named by a stable kebab-case id. `style.json` is the
package manifest and declares every portable or generated file:

```text
<style-id>/
├── style.json                 identity, suitability, rights, sources, file map
├── DESIGN.md                  rationale, rules, negative constraints
├── design.tokens.json         DTCG 2025.10 primitive and semantic tokens
├── evidence.json              immutable receipts and editorial decisions
├── application.md             fit, target mapping, exclusions, QA
├── preview/recipe.json        representative preview content and sections
└── dist/                      deterministic generated artifacts
    ├── variables.css
    ├── resolved.tokens.json
    ├── preview.css
    ├── preview.html
    ├── preview-dark.html      optional dark-token preview when declared
    └── manifest.json          source and artifact content hashes
```

An image-derived pack opts into the reconstruction capability without changing
the v2 schema. It declares all three capability profiles and adds this governed
chain:

```text
intake/image-source-manifest.public.json  hashes and dimensions; no image bytes,
                                          paths, exact prompts, or parameter values
intake/image-style-analysis.json          per-image claims, regions, portability,
                                          targets, confidence, and boundary terms
style-dna.json                            deterministic multi-image consensus
prompts/image-generation.json             provider-neutral image prompt recipe
prompts/ui-generation.json                implementation-oriented UI prompt recipe
dist/prompts/image.md                     copy-ready generated image prompt
dist/prompts/ui.md                        copy-ready generated UI prompt
```

The public source manifest binds the analysis to exact input hashes while
keeping embedded generator prompts review-only. Style DNA requires one of twelve
explicit axes, an observable description, a portable mechanism, target adapters,
regional evidence, confidence, and a `core`, `conditional`, `content`, `identity`,
or `unknown` portability decision for every claim. Core consensus needs a strict
majority by default. Content, identity, low-confidence claims, and outliers are
recorded under exclusions and never enter generated prompts.

`templates/devrules/image-source-manifest.schema.json` governs the public intake,
and `image-style-analysis.schema.json` is the authored observation contract.
`style-dna.schema.json` and `style-prompt-recipe.schema.json` describe the
deterministic outputs. Building renders both prompts and binds their source
and artifact hashes into `dist/manifest.json`; editing DNA or either recipe by
hand makes validation fail. Existing v2 packs without these capabilities remain
valid and require no migration.

`DESIGN.md` must point to `design.tokens.json` through `tokenSource`. Generated
preview HTML has no scripts, inline styles, remote fonts, images, or network
dependencies. Every preview CSS variable must resolve from the generated token
CSS. A pack that declares `files.previewDark` gets a second deterministic preview
with the `.dark` token scope active. A source or artifact edit makes the manifest
stale until the pack is rebuilt.

Schema v1 remains readable and applicable for compatibility, but new and revised
published packs use v2. `catalog.json` is generated from valid published packs;
it includes token format, rights mode, preview path, suitability, and a digest.

## Rights modes

- `original`: independently authored values, examples, and assets.
- `reference-only`: sources informed high-level principles; source bytes and
  identity are excluded. Every evidence source needs an immutable revision.
- `licensed-reuse`: reuse is supported by an explicit reviewed license record.

Finding a LICENSE file never chooses a mode automatically. Fonts, trademarks,
icons, images, and code may have separate terms.

## External absorption lifecycle

Follow `workflows/design-absorb-external-source.md` when a repository, URL, or
content corpus is supplied for absorption:

```bash
# 1. Read-only, bounded inventory. No source code is executed and nothing is written.
node devrules/scripts/design-style-library.mjs absorb \
  --source <isolated-source> --source-url <url> --revision <revision> \
  --id <candidate-id> --json

# 2. Write only a deterministic report and synthesis checklist to an empty workspace.
node devrules/scripts/design-style-library.mjs absorb \
  --source <isolated-source> --source-url <url> --revision <revision> \
  --id <candidate-id> --out <review-dir> --apply
```

Image sources use the bounded, non-executing intake lane. A file or directory may
be repeated; PNG, JPEG, and WebP signatures are inspected, symlinks are ignored,
and local absolute paths and source bytes are never persisted:

```bash
node devrules/scripts/design-style-library.mjs absorb-image \
  --source <image-or-directory> --source <another-image> \
  --source-url <canonical-url> --revision <immutable-revision> \
  --id <candidate-id> --json

node devrules/scripts/design-style-library.mjs absorb-image \
  --source <image-or-directory> --id <candidate-id> \
  --out <empty-review-directory> --apply
```

The private intake report may contain exact embedded prompts for review. Never
copy it into a shared pack. Publication uses the redacted public manifest, then
an authored observation file and deterministic Style DNA/prompt compilation.

Continue through the explicit image workspace gates:

```bash
# 1. Generate a redacted public manifest and an explicit draft analysis.
node devrules/scripts/design-style-library.mjs prepare-image \
  --manifest <private-review>/image-source-manifest.json \
  --id <style-id> --name <display-name> --description <portable-description> \
  --out <empty-workspace> --json
node devrules/scripts/design-style-library.mjs prepare-image \
  --manifest <private-review>/image-source-manifest.json \
  --id <style-id> --name <display-name> --description <portable-description> \
  --out <empty-workspace> --apply

# 2. Inspect every image, fill intake/image-style-analysis.json, and change its
#    status from draft to reviewed. Then compile without writing and apply.
node devrules/scripts/design-style-library.mjs synthesize-image \
  --workspace <workspace> --json
node devrules/scripts/design-style-library.mjs synthesize-image \
  --workspace <workspace> --apply

# 3. A reviewed base v2 pack must already cite the image revision and rights.
#    Attach is dry-run first and never silently replaces existing reconstruction files.
node devrules/scripts/design-style-library.mjs attach-image \
  --workspace <workspace> --style <reviewed-v2-pack> --json
node devrules/scripts/design-style-library.mjs attach-image \
  --workspace <workspace> --style <reviewed-v2-pack> --apply
node devrules/scripts/design-style-library.mjs build --style <reviewed-v2-pack> --apply
```

`prepare-image` deliberately emits an invalid-for-synthesis `draft`: each image
starts with no claims. Only a reviewed analysis can compile. `attach-image`
requires the base pack's `sources` to cite the immutable image revision, enforces
reference-only rights when applicable, installs only declared source files, and
leaves deterministic `dist/` generation to `build`.

The report is intake evidence, not a template generator. An agent completes the
rights review, reconciles coherent archetypes, and independently authors each v2
pack. This prevents bulk conversion of implementation accidents or brand identity.

For dynamic web evidence, add `--evidence <design-evidence-bundle.json>`. The
strict bundle references the External Acquisition Receipt and records triggers,
state sequences, motion properties, interruption, and reduced-motion/narrow
fallbacks. It can be used with or without `--source`; directory-only intake
remains backward compatible. A Pack may express an original motion language,
but runtime library selection stays in the target platform adapter.

## Build, validate, catalog, publish, apply

```bash
# Build is dry-run first; --apply writes only the declared dist files.
node devrules/scripts/design-style-library.mjs build --style <id-or-path> --json
node devrules/scripts/design-style-library.mjs build --style <id-or-path> --apply

# Validation checks source contract, DTCG aliases, offline preview, manifest hashes,
# and undeclared CSS variables.
node devrules/scripts/design-style-library.mjs validate --style <id-or-path> --json
node devrules/scripts/design-lint.mjs --design <pack>/DESIGN.md --offline

# Catalog generation is also dry-run first.
node devrules/scripts/design-style-library.mjs catalog --json
node devrules/scripts/design-style-library.mjs catalog --apply

# Discovery accepts stable ids, full bilingual names, name aliases, tags, and use cases.
node devrules/scripts/design-style-library.mjs find --query <name-tag-or-use-case> --json
node devrules/scripts/design-style-library.mjs show --style <id-or-name> --json

# Shared publication refuses an existing id and copies only declared files.
node devrules/scripts/design-style-library.mjs publish --source <reviewed-pack> --json
node devrules/scripts/design-style-library.mjs publish --source <reviewed-pack> --apply

# Project application includes DESIGN.md + DTCG tokens. Reconstruction-capable
# packs also install Style DNA, both structured recipes, and both rendered prompts.
node devrules/scripts/design-style-library.mjs apply --style <id-or-name> --repo <target> --json
node devrules/scripts/design-style-library.mjs apply --style <id-or-name> --repo <target> --apply
```

Building or validating is not visual acceptance. Review desktop and narrow
screenshots with representative content, focus and form states, contrast, overflow,
and reduced motion before publication. Applying creates an editable project fork;
later project decisions belong in the target, not in a silent shared-pack mutation.
