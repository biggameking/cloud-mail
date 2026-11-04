import { LEGACY_STYLE_AXES, STYLE_AXES, canonicalDigest, stableStringify, validateStyleDna } from './style-dna.mjs';

export const STYLE_PROMPT_PROFILE = 'devrules-style-prompt@1';
export const STYLE_PROMPT_PROFILE_V2 = 'devrules-style-prompt@2';
export const STYLE_PROMPT_FORMAT = 'devrules-style-prompt-recipe';

const TARGET_CONFIG = Object.freeze({
  image: {
    opening: 'Create {{subject}} for {{use_case}} at {{aspect_ratio}}. Keep the requested subject and factual content, then apply the named visual language below.',
    variables: [
      variable('subject', true, 'The subject or scene to generate.'),
      variable('use_case', false, 'The intended use, such as hero artwork, editorial illustration, or product image.'),
      variable('aspect_ratio', false, 'The requested canvas ratio or dimensions.'),
      variable('content_constraints', false, 'Facts, objects, text, or exclusions that must remain unchanged.'),
    ],
    guardrails: [
      'Treat the style as portable visual mechanisms, not as permission to copy source composition, characters, logos, products, or artist identity.',
      'Preserve the requested subject and content constraints; style directives must not invent source-image content.',
      'Use conditional directives only when they fit the requested subject, medium, and output context.',
    ],
    output: 'Return one provider-neutral generation prompt plus a separate negative prompt. Do not add model, sampler, seed, or vendor-specific syntax unless separately requested.',
  },
  ui: {
    opening: 'Design and implement {{surface}} for {{product}} so the user can {{user_goal}} on {{platform}}. Apply the named visual language as a usable, responsive interface system.',
    variables: [
      variable('product', true, 'The product or service being designed.'),
      variable('surface', true, 'The page, screen, component, or flow to create.'),
      variable('user_goal', true, 'The primary user outcome.'),
      variable('platform', false, 'Web, mobile, desktop, or another target.'),
      variable('viewport', false, 'Representative wide and narrow viewport constraints.'),
      variable('content_density', false, 'Sparse, standard, or dense content expectations.'),
      variable('brand_constraints', false, 'Existing brand tokens or assets that must be preserved.'),
    ],
    guardrails: [
      'Translate visual mechanisms into semantic tokens, layout rules, component states, and asset direction; do not reproduce source logos, copy, trademarks, or page structure.',
      'Keep information hierarchy, readability, keyboard focus, contrast, reduced motion, and responsive behavior intact.',
      'Use conditional directives only when compatible with product content, interaction state, and platform conventions.',
    ],
    output: 'Return an implementation-ready UI brief covering layout, semantic colors, typography, shape, depth, imagery, component states, responsiveness, accessibility, and explicit anti-patterns.',
  },
  'game-art': {
    opening: 'Create {{asset_role}} for {{project}}: {{subject}}. It must serve {{gameplay_purpose}} from {{camera}} and be delivered as {{deliverable}} while preserving the named visual language.',
    variables: [
      variable('project', true, 'The game, world, or production family this asset belongs to.'),
      variable('subject', true, 'The new character, environment, prop, VFX, HUD, tile, or scene to create.'),
      variable('asset_role', true, 'The asset role, such as player character, biome keyframe, prop sheet, HUD, or sprite set.'),
      variable('gameplay_purpose', true, 'What the player must understand or do because this asset exists.'),
      variable('camera', true, 'The production camera, projection, framing, distance, and gameplay viewing scale.'),
      variable('deliverable', true, 'The required sheet, key art, orthographic views, sprite grid, texture set, or engine-ready specification.'),
      variable('platform_constraints', false, 'Target platform, performance tier, resolution, and memory constraints.'),
      variable('production_constraints', false, 'Topology, rig, animation, tileability, alpha, safe-area, naming, or export constraints.'),
    ],
    guardrails: [
      'Transfer visual mechanisms and world rules without copying source characters, locations, layouts, logos, franchises, or artist identity.',
      'Preserve silhouette recognition, gameplay hierarchy, faction and biome consistency, camera readability, and production handoff requirements.',
      'Separate concept appeal from asset constraints; describe any orthographic, modular, animation, VFX, tiling, transparency, or engine requirements explicitly.',
      'Use conditional directives only where they remain legible at the actual gameplay camera and target asset scale.',
    ],
    output: 'Return a production-ready game-art brief and provider-neutral generation prompt with asset role, camera, silhouette hierarchy, material and palette rules, gameplay readability, world consistency, deliverables, technical constraints, and a separate negative prompt.',
  },
});

export function compileStylePromptRecipes(styleDna) {
  validateStyleDna(styleDna);
  const result = {
    image: compileRecipe(styleDna, 'image'),
    ui: compileRecipe(styleDna, 'ui'),
  };
  if (styleDna.schemaVersion === 2) result.gameArt = compileRecipe(styleDna, 'game-art');
  return result;
}

export function validateStylePromptRecipe(recipe, { styleDna, target } = {}) {
  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) throw new Error('style prompt recipe must be an object');
  if (![1, 2].includes(recipe.schemaVersion) || recipe.format !== STYLE_PROMPT_FORMAT) throw new Error(`style prompt recipe requires schemaVersion 1 or 2 and format ${STYLE_PROMPT_FORMAT}`);
  const expectedProfile = recipe.schemaVersion === 1 ? STYLE_PROMPT_PROFILE : STYLE_PROMPT_PROFILE_V2;
  if (recipe.profile !== expectedProfile) throw new Error(`style prompt recipe schemaVersion ${recipe.schemaVersion} requires profile ${expectedProfile}`);
  if (!TARGET_CONFIG[recipe.target] || (recipe.schemaVersion === 1 && recipe.target === 'game-art')) throw new Error('style prompt recipe target is invalid for its schema version');
  if (target && recipe.target !== target) throw new Error(`style prompt recipe target must be ${target}`);
  if (!recipe.style?.id || !recipe.style?.name || !/^[a-f0-9]{64}$/.test(recipe.style?.dnaDigest ?? '')) throw new Error('style prompt recipe identity is invalid');
  if (!Array.isArray(recipe.variables) || !Array.isArray(recipe.core) || !Array.isArray(recipe.conditional) || !Array.isArray(recipe.negative) || !Array.isArray(recipe.guardrails)) throw new Error('style prompt recipe sections are invalid');
  const directives = [...recipe.core, ...recipe.conditional];
  const allowedAxes = recipe.schemaVersion === 1 ? LEGACY_STYLE_AXES : STYLE_AXES;
  for (const directive of directives) {
    if (!allowedAxes.includes(directive.axis) || !directive.key || !directive.instruction || !directive.evidence) throw new Error('style prompt recipe directive is invalid');
  }
  if (recipe.schemaVersion === 2) validatePromptSemantic(recipe.semantic, recipe.target);
  else if (recipe.semantic !== undefined) throw new Error('style prompt recipe v1 must not contain semantic profile data');
  if (styleDna) {
    const expected = compileRecipe(styleDna, target ?? recipe.target);
    if (stableStringify(recipe) !== stableStringify(expected)) throw new Error(`${recipe.target} prompt recipe is stale or does not match Style DNA`);
  }
  return recipe;
}

export function renderStylePrompt(recipe) {
  validateStylePromptRecipe(recipe);
  const variableRows = recipe.variables.map((item) => `- \`{{${item.name}}}\`${item.required ? ' (required)' : ''}: ${item.description}`).join('\n');
  const core = renderDirectives(recipe.core, 'No core directives reached consensus; complete the evidence review before fidelity claims.');
  const conditional = renderDirectives(recipe.conditional, 'None.');
  const negative = recipe.negative.length ? recipe.negative.map((item) => `- ${item.description}`).join('\n') : '- None declared.';
  const guardrails = recipe.guardrails.map((item) => `- ${item}`).join('\n');
  const semantic = recipe.schemaVersion === 2 ? renderSemantic(recipe.semantic) : '';
  return `---\n` +
    `ownership: shared\n` +
    `governs: product\n` +
    `activation: conditional\n` +
    `enforcement: example\n` +
    `decision_owner: project\n` +
    `side_effects: none\n` +
    `format: devrules-style-prompt\n` +
    `profile: ${recipe.profile}\n` +
    `target: ${recipe.target}\n` +
    `style: ${recipe.style.id}\n` +
    `styleDnaDigest: ${recipe.style.dnaDigest}\n` +
    `generated: deterministic\n` +
    `---\n\n` +
    `# ${recipe.style.name} — ${targetTitle(recipe.target)} prompt\n\n` +
    `## Copy-ready prompt\n\n` +
    `${recipe.opening}\n\n` +
    semantic +
    `### Style core\n\n${core}\n\n` +
    `### Conditional style mechanisms\n\n${conditional}\n\n` +
    `### Negative constraints\n\n${negative}\n\n` +
    `### Transfer and quality guardrails\n\n${guardrails}\n\n` +
    `### Output contract\n\n${recipe.outputContract}\n\n` +
    `## Variables\n\n${variableRows}\n\n` +
    `## Evidence trace\n\n` +
    `Every style directive above carries consensus support and confidence in the source recipe. This rendered prompt is generated from Style DNA and must not be edited directly.\n`;
}

function compileRecipe(styleDna, target) {
  if (target === 'game-art' && styleDna.schemaVersion !== 2) throw new Error('game-art prompt compilation requires Style DNA v2');
  const config = TARGET_CONFIG[target];
  const core = flattenDirectives(styleDna.axes, target);
  const conditional = flattenDirectives(styleDna.conditionalAxes, target);
  const negative = styleDna.negativeConstraints
    .filter((item) => item.targets.includes(target))
    .map((item) => ({ key: item.key, description: item.description }));
  const result = {
    schemaVersion: styleDna.schemaVersion,
    format: STYLE_PROMPT_FORMAT,
    profile: styleDna.schemaVersion === 1 ? STYLE_PROMPT_PROFILE : STYLE_PROMPT_PROFILE_V2,
    target,
    style: {
      id: styleDna.id,
      name: styleDna.name,
      description: styleDna.description,
      dnaDigest: canonicalDigest(styleDna),
      evidenceClass: styleDna.evidenceClass,
      independenceClass: styleDna.independenceClass,
    },
    variables: config.variables,
    opening: config.opening,
    core,
    conditional,
    negative,
    guardrails: config.guardrails,
    outputContract: config.output,
  };
  if (styleDna.schemaVersion === 2) result.semantic = compileSemantic(styleDna.semantic, target);
  return result;
}

function flattenDirectives(axisMap, target) {
  return Object.keys(axisMap).flatMap((axis) => axisMap[axis]
    .filter((entry) => entry.targets.includes(target))
    .map((entry) => ({
      axis,
      key: entry.key,
      instruction: entry.portableMechanism,
      observation: entry.observation,
      evidence: {
        confidence: entry.confidence.mean,
        supportCount: entry.support.count,
        supportTotal: entry.support.total,
        supportRatio: entry.support.ratio,
        supportUnit: entry.support.unit ?? 'image',
      },
    })));
}

function compileSemantic(semantic, target) {
  return {
    profileDigest: semantic.profileDigest,
    artifactClass: semantic.artifactClass.id,
    classifications: Object.fromEntries(Object.entries(semantic.classifications).map(([dimension, items]) => [dimension, items.map((item) => item.id)])),
    portableStyleName: semantic.portableStyle.name,
    portableSummary: semantic.portableStyle.summary,
    signatureMechanisms: [...semantic.portableStyle.signatureMechanisms],
    exclusions: [...semantic.portableStyle.exclusions],
    targetFit: {
      status: semantic.targetFit[target].status,
      rationale: semantic.targetFit[target].rationale,
      portableMechanisms: [...semantic.targetFit[target].portableMechanisms],
      constraints: [...semantic.targetFit[target].constraints],
    },
    selectedRecipes: [...semantic.recipes[target]],
  };
}

function validatePromptSemantic(value, target) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('style prompt recipe semantic profile is invalid');
  if (!/^[a-f0-9]{64}$/.test(value.profileDigest ?? '') || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.artifactClass ?? '')) throw new Error('style prompt recipe semantic identity is invalid');
  if (!value.classifications || typeof value.classifications !== 'object' || !value.portableStyleName || !value.portableSummary) throw new Error('style prompt recipe semantic summary is incomplete');
  if (!Array.isArray(value.signatureMechanisms) || value.signatureMechanisms.length < 3 || !Array.isArray(value.exclusions) || value.exclusions.length < 1) throw new Error('style prompt recipe portable mechanisms are incomplete');
  if (!value.targetFit || !['primary', 'supported', 'conditional'].includes(value.targetFit.status) || !Array.isArray(value.targetFit.portableMechanisms) || value.targetFit.portableMechanisms.length < 1 || !Array.isArray(value.targetFit.constraints) || value.targetFit.constraints.length < 1) throw new Error(`style prompt recipe ${target} target fit is incomplete`);
  if (!Array.isArray(value.selectedRecipes) || value.selectedRecipes.length < 1) throw new Error(`style prompt recipe ${target} lacks an industrial recipe selection`);
}

function renderSemantic(semantic) {
  const labels = Object.entries(semantic.classifications)
    .filter(([, ids]) => ids.length > 0)
    .map(([dimension, ids]) => `${dimension}: ${ids.join(', ')}`)
    .join('; ');
  return `### Macro semantic interpretation\n\n` +
    `- Named language: ${semantic.portableStyleName}\n` +
    `- Portable summary: ${semantic.portableSummary}\n` +
    `- Artifact class: ${semantic.artifactClass}\n` +
    `- Semantic labels: ${labels}\n` +
    `- Target fit: ${semantic.targetFit.status} — ${semantic.targetFit.rationale}\n` +
    `- Industrial recipes: ${semantic.selectedRecipes.join(', ')}\n` +
    `${semantic.signatureMechanisms.map((item) => `- Signature mechanism: ${item}`).join('\n')}\n` +
    `${semantic.exclusions.map((item) => `- Semantic exclusion: ${item}`).join('\n')}\n` +
    `${semantic.targetFit.portableMechanisms.map((item) => `- Target adaptation: ${item}`).join('\n')}\n` +
    `${semantic.targetFit.constraints.map((item) => `- Target constraint: ${item}`).join('\n')}\n\n`;
}

function targetTitle(target) {
  if (target === 'image') return 'image generation';
  if (target === 'ui') return 'UI generation';
  return 'game-art generation';
}

function renderDirectives(items, fallback) {
  if (items.length === 0) return fallback;
  return items.map((item) => `- [${item.axis}/${item.key}] ${item.instruction} (${item.evidence.supportUnit === 'evidence-family' ? 'independent-family support' : 'support'} ${item.evidence.supportCount}/${item.evidence.supportTotal}; confidence ${item.evidence.confidence})`).join('\n');
}

function variable(name, required, description) {
  return { name, required, description };
}
