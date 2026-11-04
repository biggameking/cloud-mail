#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const output = path.resolve(here, '..', 'design-hub/knowledge', 'style-presets.json');
const write = process.argv.includes('--write');

const definitions = JSON.parse(fs.readFileSync(path.join(here, 'design-lib', 'style-preset-definitions.json'), 'utf8'));

const everyTarget = ['image', 'ui', 'game-art'];
const common = {
  image: {
    adaptations: ['Preserve the caller-owned subject, facts, exact required copy, and requested aspect ratio as authoritative.'],
    constraints: ['Do not reproduce source-specific identity, logos, protected characters, or trade dress.', 'Do not use a style label as a substitute for composition, color, material, camera, and quality instructions.'],
    acceptance: ['The requested subject and factual content remain correct.', 'At least four named visual mechanisms are plainly visible.', 'No source identity or unauthorized content appears in the result.'],
  },
  ui: {
    adaptations: ['Encode the portable language as semantic tokens, reusable components, responsive rules, and complete interaction states.'],
    constraints: ['Meet contrast, focus, keyboard, reduced-motion, overflow, and responsive requirements.', 'Do not turn decorative imagery into fake controls or flatten product logic into a screenshot.'],
    acceptance: ['The product flow remains usable at wide and narrow viewports.', 'The style is recognizable through tokens and components rather than copied content.', 'Primary actions, states, labels, and focus remain immediately clear.'],
  },
  'game-art': {
    adaptations: ['Declare camera, gameplay purpose, asset role, platform, renderer, scale, and production deliverable before visual polish.'],
    constraints: ['Do not infer game rules, faction meaning, scale, or engine limits that the project has not supplied.', 'Do not sacrifice silhouette, value grouping, team or state color, collision clarity, or performance for surface resemblance.'],
    acceptance: ['The asset role and gameplay purpose remain readable at the intended camera distance.', 'The named visual mechanisms form a repeatable asset family.', 'Production constraints, variants, and handoff requirements are explicit.'],
  },
};

const presets = definitions.map((definition) => ({
  schemaVersion: 1,
  format: 'devrules-visual-style-preset',
  profile: 'devrules-visual-style-preset@1',
  id: definition.id,
  labels: { en: definition.en, zh: definition.zh },
  aliases: definition.aliases,
  description: definition.description,
  suitableFor: definition.suitable,
  avoidFor: definition.avoid,
  classifications: {
    visualStyles: [definition.style],
    techniques: definition.techniques,
    moodIntents: definition.moods,
    keywordFamilies: definition.keywords,
  },
  portableStyle: {
    summary: definition.description,
    mechanisms: definition.mechanisms.map(([id, axis, instruction]) => ({ id, axis, instruction, targets: everyTarget })),
    exclusions: [
      'Do not copy source subject matter, composition coordinates, text, logo, character identity, or brand identity.',
      'Do not imitate a named living artist or claim authorship, endorsement, or provenance that is not supplied.',
      'Do not apply surface treatment where it harms target semantics, accessibility, gameplay readability, or production feasibility.',
    ],
  },
  targetFit: Object.fromEntries(everyTarget.map((target) => {
    const definitionTarget = target === 'game-art' ? 'game' : target;
    return [target, {
    status: definition.status?.[target] ?? 'supported',
    rationale: definition.fit[definitionTarget],
    adaptations: [definition.adapt[definitionTarget], ...common[target].adaptations],
    constraints: common[target].constraints,
    acceptance: common[target].acceptance,
    preferredRecipes: definition.recipes[definitionTarget],
  }];
  })),
  sourceBasis: { kind: 'original-preset', reference: 'devrules-visual-taxonomy@1' },
}));

const catalog = {
  schemaVersion: 1,
  format: 'devrules-visual-style-preset-catalog',
  profile: 'devrules-visual-style-preset-catalog@1',
  rights: {
    mode: 'original',
    identityPolicy: 'portable-mechanisms-only',
    artistImitation: 'disallowed',
  },
  purpose: 'Original named semantic presets for image, implementable UI, and production-aware game art. Presets are not evidence-backed reconstructions until attached to a reviewed Style DNA workspace.',
  presets,
};

const content = `${JSON.stringify(catalog, null, 2)}\n`;
if (write) {
  fs.writeFileSync(output, content, 'utf8');
  process.stdout.write(`[design-generate-style-presets] wrote ${presets.length} presets to ${output}\n`);
} else {
  if (!fs.existsSync(output)) throw new Error(`missing generated catalog: ${output}`);
  if (fs.readFileSync(output, 'utf8') !== content) throw new Error(`generated catalog is stale: ${output}`);
  process.stdout.write(`[design-generate-style-presets] OK — ${presets.length} presets are byte-current\n`);
}
