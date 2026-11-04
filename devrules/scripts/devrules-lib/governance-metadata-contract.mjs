import path from 'node:path';

import {
  isGlobalSkillEntrypoint,
  isGlobalSkillGuidance,
  skillMetadataObject,
} from './governance-skill-metadata.mjs';

export const GOVERNANCE_FIELDS = [
  'ownership',
  'governs',
  'activation',
  'enforcement',
  'decision_owner',
  'side_effects',
];

export const ALLOWED = {
  ownership: new Set(['shared', 'seed', 'local']),
  governs: new Set(['agent', 'product', 'device', 'release', 'external_service']),
  activation: new Set(['always', 'conditional', 'explicit']),
  enforcement: new Set(['hard', 'gate', 'advisory', 'example']),
  decision_owner: new Set(['devrules', 'project', 'user']),
  side_effects: new Set(['none', 'local', 'external']),
};

export const RULE_MATURITY = new Set(['experimental', 'validated', 'proven']);
export const HARDENED_ENFORCEMENT = new Set(['hard', 'gate']);
export const MATURITY_REQUIRED_FIELDS = [
  'evidence_basis',
  'review_after',
  'escape_condition',
  'escape_scope',
];

export const LEGACY_OWNERSHIP = new Map([
  ['universal', 'shared'],
  ['seed', 'seed'],
  ['local', 'local'],
]);

export function normalizeRelativePath(value) {
  return String(value || '').split(path.sep).join('/').replace(/^\.\//, '');
}

function splitFrontmatter(content) {
  const normalized = String(content || '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) return null;
  return {
    body: match[1],
    rest: normalized.slice(match[0].length),
  };
}

export function parseGovernanceMetadata(content) {
  const split = splitFrontmatter(content);
  if (!split) return {};
  const metadata = skillMetadataObject(split.body);
  for (const line of split.body.split('\n')) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*?)\s*$/);
    if (!match || match[1] === 'metadata') continue;
    metadata[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
  return metadata;
}

export function classifyGovernanceOwnership(relativePath, content, { intent = '' } = {}) {
  const rel = normalizeRelativePath(relativePath).toLowerCase();
  const metadata = parseGovernanceMetadata(content);
  if (isGlobalSkillGuidance(rel)) {
    return { ownership: 'shared', source: 'path', reason: 'managed global Skill guidance remains installer-owned and identical across surfaces' };
  }
  if (ALLOWED.ownership.has(metadata.ownership)) {
    return { ownership: metadata.ownership, source: 'frontmatter', reason: 'explicit valid ownership metadata' };
  }
  const normalizedIntent = String(intent || '').trim().toLowerCase();
  const intentOwnership = {
    global: 'shared',
    shared: 'shared',
    customizable: 'seed',
    inherited: 'seed',
    seed: 'seed',
    local: 'local',
    'project-local': 'local',
  }[normalizedIntent];
  if (intentOwnership) {
    return {
      ownership: intentOwnership,
      source: 'semantic-intent',
      reason: intentOwnership === 'shared'
        ? 'one template-owned contract must remain identical across projects'
        : intentOwnership === 'seed'
          ? 'projects inherit template evolution while retaining customization'
          : 'the artifact belongs only to one project and never inherits template changes',
    };
  }
  const oldScope = String(metadata.scope || '').toLowerCase();
  if (LEGACY_OWNERSHIP.has(oldScope)) {
    return { ownership: LEGACY_OWNERSHIP.get(oldScope), source: 'legacy-scope', reason: `migrate legacy scope ${oldScope}` };
  }
  if (/(^|\/)(?:local|project-local)(?:\/|[._-])|\.local\.md$|hooks\.local/.test(rel)) {
    return { ownership: 'local', source: 'path', reason: 'project-local path convention' };
  }
  const isTemplate = rel.split('/')[0] === 'templates';
  const isTemplateIndex = isTemplate && /(?:^|\/)readme\.md$/.test(rel);
  if (isTemplate && !isTemplateIndex) {
    return { ownership: 'seed', source: 'path', reason: 'reusable project-customizable template artifact' };
  }
  return { ownership: 'shared', source: 'default', reason: 'portable template-owned rule or workflow' };
}

function inferredGovernance(relativePath, content) {
  const rel = normalizeRelativePath(relativePath).toLowerCase();
  const metadata = parseGovernanceMetadata(content);
  const ownershipRoute = classifyGovernanceOwnership(relativePath, content);
  const globalSkillGuidance = isGlobalSkillGuidance(rel);
  const globalSkillEntrypoint = isGlobalSkillEntrypoint(rel);
  const globalSkillWorkflow = /^templates\/global-skills\/[^/]+\/workflows\//.test(rel);

  const area = rel.split('/')[0];
  const isTemplate = area === 'templates';

  let governs = isTemplate ? 'product' : 'agent';
  if (/(developer-service|cloudflare|supabase|revenuecat|github|app-store)/.test(rel)) governs = 'external_service';
  else if (/(simulator|idle-resource|multi-device|credential-prompt|terminal-popup)/.test(rel)) governs = 'device';
  else if (/(release|production-change|deployment|backup-maintenance|template-promotion|git-multi-device-sync)/.test(rel)) governs = 'release';
  else if (/(product-architecture|ios-account-data|landing-page|design-|game-|i18n|seo-|prisma)/.test(rel)) governs = 'product';
  else if (isTemplate && /templates\/(?:devrules|quality|architecture|security)\//.test(rel)) governs = 'agent';

  const isWorkflow = area === 'workflows';
  const isAlwaysCore = rel === 'always-readme.md';
  const activation = isAlwaysCore
    ? 'always'
    : (['external_service', 'release'].includes(governs) || rel.includes('idle-resource-maintenance') ? 'explicit' : 'conditional');
  const enforcement = isAlwaysCore
    ? 'hard'
    : (isTemplate ? 'example' : (['external_service', 'release'].includes(governs) ? 'gate' : 'advisory'));
  const decisionOwner = isAlwaysCore ? 'devrules' : (governs === 'external_service' ? 'user' : 'project');
  const sideEffects = isAlwaysCore || !isWorkflow
    ? 'none'
    : (['external_service', 'release'].includes(governs) ? 'external' : 'local');

  const inferred = {
    ownership: ownershipRoute.ownership,
    governs,
    activation,
    enforcement,
    decision_owner: decisionOwner,
    side_effects: sideEffects,
    ...Object.fromEntries(GOVERNANCE_FIELDS
      .filter((field) => ALLOWED[field].has(metadata[field]))
      .map((field) => [field, metadata[field]])),
  };
  if (!globalSkillGuidance) return inferred;
  return {
    ...inferred,
    ownership: 'shared',
    governs: 'agent',
    activation: 'conditional',
    enforcement: 'advisory',
    decision_owner: 'project',
    side_effects: globalSkillEntrypoint || globalSkillWorkflow ? 'local' : 'none',
  };
}

export function migrateGovernanceDocument(content, relativePath) {
  const split = splitFrontmatter(content);
  if (!split) {
    const governance = inferredGovernance(relativePath, content);
    const governanceLines = GOVERNANCE_FIELDS.map((field) => `${field}: ${governance[field]}`);
    return {
      changed: true,
      content: `---\n${governanceLines.join('\n')}\n---\n\n${String(content).replace(/^\s*/, '')}`,
      metadata: governance,
    };
  }

  const governance = inferredGovernance(relativePath, content);
  const skillEntrypoint = isGlobalSkillEntrypoint(relativePath);
  const controlledFields = new Set([...GOVERNANCE_FIELDS, 'scope', 'model_support']);
  const existingSkillMetadata = skillEntrypoint ? skillMetadataObject(split.body) : {};
  const kept = [];
  let skippingNestedMetadata = false;
  for (const line of split.body.split('\n')) {
    const match = line.match(/^([A-Za-z0-9_-]+):/);
    if (skillEntrypoint && match?.[1] === 'metadata') {
      skippingNestedMetadata = /^metadata:\s*$/.test(line);
      continue;
    }
    if (skippingNestedMetadata && /^\s+/.test(line)) continue;
    skippingNestedMetadata = false;
    if (!match || !controlledFields.has(match[1])) kept.push(line);
  }
  const descriptionIndex = kept.findIndex((line) => /^description:/.test(line));
  const insertionIndex = descriptionIndex === -1 ? 0 : descriptionIndex + 1;
  const governanceLines = skillEntrypoint
    ? [`metadata: ${JSON.stringify({ ...existingSkillMetadata, ...governance })}`]
    : GOVERNANCE_FIELDS.map((field) => `${field}: ${governance[field]}`);
  kept.splice(insertionIndex, 0, ...governanceLines);

  const next = `---\n${kept.join('\n')}\n---\n${split.rest}`;
  return { changed: next !== String(content).replace(/\r\n/g, '\n'), content: next, metadata: governance };
}
