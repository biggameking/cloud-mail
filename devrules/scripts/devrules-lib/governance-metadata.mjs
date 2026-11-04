import fs from 'node:fs/promises';
import path from 'node:path';

import {
  ALLOWED,
  GOVERNANCE_FIELDS,
  HARDENED_ENFORCEMENT,
  MATURITY_REQUIRED_FIELDS,
  RULE_MATURITY,
  classifyGovernanceOwnership,
  migrateGovernanceDocument,
  normalizeRelativePath,
  parseGovernanceMetadata,
} from './governance-metadata-contract.mjs';

export { classifyGovernanceOwnership, parseGovernanceMetadata } from './governance-metadata-contract.mjs';

async function listMarkdownFiles(dirPath) {
  const files = [];
  let entries = [];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return files;
    throw error;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('._')) continue;
    const entryPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) files.push(...await listMarkdownFiles(entryPath));
    else if (entry.isFile() && entry.name.endsWith('.md')) files.push(entryPath);
  }
  return files;
}

async function collectGovernanceTargets(devrulesRoot, { includePrefixes = [] } = {}) {
  const targets = [];
  const prefixes = includePrefixes
    .map((entry) => normalizeRelativePath(entry).replace(/\/$/, ''))
    .filter(Boolean);
  const alwaysReadme = path.join(devrulesRoot, 'always-readme.md');
  try {
    await fs.access(alwaysReadme);
    targets.push(alwaysReadme);
  } catch {
    // A partial project instance can still be audited for the areas it has.
  }
  for (const area of ['rules', 'workflows', 'profiles', 'templates']) {
    targets.push(...await listMarkdownFiles(path.join(devrulesRoot, area)));
  }
  for (const relativePath of [
    'design-readme.md',
    'hooks/README.md',
    'registry/README.md',
    'scripts/README.md',
  ]) {
    const filePath = path.join(devrulesRoot, relativePath);
    try {
      await fs.access(filePath);
      targets.push(filePath);
    } catch {
      // Partial project instances may omit optional operating surfaces.
    }
  }
  return [...new Set(targets)]
    .filter((filePath) => {
      const relativePath = normalizeRelativePath(path.relative(devrulesRoot, filePath));
      // A managed global Skill is an opaque, independently validated module
      // resource. Its SKILL.md uses the host Skill frontmatter contract, while
      // references and copyable project templates may intentionally have no
      // devrules governance header. The directory-level README and module
      // manifest remain inside their respective devrules audits.
      if (!/^templates\/global-skills\/[^/]+\//.test(relativePath)) return true;
      return prefixes.some((prefix) => relativePath === prefix || relativePath.startsWith(`${prefix}/`));
    })
    .sort((left, right) => left.localeCompare(right));
}

const TEMPLATE_OVERREACH_PATTERNS = [
  {
    code: 'model-parameter-default',
    pattern: /\breasoning\.(?:mode|effort)\s*:/i,
    message: 'shared Agent guidance must not prescribe provider reasoning request parameters',
  },
  {
    code: 'session-start-write',
    pattern: /SessionStart[^\n]{0,160}(?:automatically\s+run|runs?)\s+`?ensure-agent\s+--apply/i,
    message: 'SessionStart must remain read-only unless automatic repair is explicitly opted into',
  },
  {
    code: 'maturity-default',
    pattern: /Default initialization targets (?:maturity )?Level 3/i,
    message: 'shared initialization must not force the full adoption profile by default',
  },
  {
    code: 'ios-key-default',
    pattern: /physical\s+database primary key must remain an application-generated immutable internal\s+`user_id`/i,
    message: 'shared iOS guidance must not choose a product identity/key architecture',
  },
  {
    code: 'simulator-model-default',
    pattern: /(?:default|must use|standardize on)[^\n]{0,80}iPhone\s+17/i,
    message: 'shared device guidance must not choose a fixed simulator model',
  },
  {
    code: 'design-score-default',
    pattern: /(?:>=|≥)\s*85[^\n]{0,80}(?:pass|通过)|(?:below|低于)\s*70[^\n]{0,80}(?:rollback|不允许)/i,
    message: 'shared design guidance must not impose fixed universal score thresholds',
  },
];

async function templateOverreachFindings(devrulesRoot, targets) {
  const findings = [];
  for (const filePath of targets) {
    const relativePath = normalizeRelativePath(path.relative(devrulesRoot, filePath));
    const content = await fs.readFile(filePath, 'utf8');
    for (const rule of TEMPLATE_OVERREACH_PATTERNS) {
      if (!rule.pattern.test(content)) continue;
      findings.push({
        code: rule.code,
        message: `${relativePath}: ${rule.message}.`,
      });
    }
  }
  return findings;
}

function metadataIssues(relativePath, content) {
  const metadata = parseGovernanceMetadata(content);
  const issues = [];
  if (!Object.keys(metadata).length) {
    return [{ code: 'frontmatter', message: `${relativePath} is missing YAML frontmatter.` }];
  }
  if (metadata.scope) {
    issues.push({ code: 'legacy-scope', message: `${relativePath} still uses scope; v3 separates ownership from activation.` });
  }
  for (const field of GOVERNANCE_FIELDS) {
    if (!ALLOWED[field].has(metadata[field])) {
      issues.push({ code: 'metadata', message: `${relativePath} missing valid ${field} metadata.` });
    }
  }
  if (metadata.governs && metadata.governs !== 'agent' && metadata.activation === 'always') {
    issues.push({ code: 'overreach', message: `${relativePath} cannot make ${metadata.governs} governance always-on.` });
  }
  if (metadata.governs && metadata.governs !== 'agent' && metadata.decision_owner === 'devrules') {
    issues.push({ code: 'overreach', message: `${relativePath} cannot make devrules the decision owner for ${metadata.governs} choices.` });
  }
  if (metadata.governs && metadata.governs !== 'agent' && metadata.enforcement === 'hard') {
    issues.push({ code: 'overreach', message: `${relativePath} cannot encode a hard product, device, release, or service choice; use a safety gate or advisory.` });
  }
  if (metadata.side_effects && metadata.side_effects !== 'none' && metadata.activation === 'always') {
    issues.push({ code: 'side-effect', message: `${relativePath} cannot run ${metadata.side_effects} side effects from an always-on rule.` });
  }
  if (metadata.side_effects === 'external' && !['project', 'user'].includes(metadata.decision_owner)) {
    issues.push({ code: 'side-effect', message: `${relativePath} external side effects require a project or user decision owner.` });
  }
  if (/^(?:devrules\/)?(?:rules|workflows)\//.test(relativePath) && Object.hasOwn(metadata, 'status')) {
    issues.push({ code: 'delivery-status-in-authority', message: `${relativePath} carries a delivery status; rules and workflows hold authority only, so record progress in the delivery packet or status document.` });
  }
  return issues;
}

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function assessRuleMaturityMetadata(relativePath, metadata, { now = new Date() } = {}) {
  const findings = [];
  const advisories = [];
  const hardened = HARDENED_ENFORCEMENT.has(metadata.enforcement);
  if (!metadata.maturity) {
    if (hardened) {
      advisories.push({
        code: 'maturity-legacy-unclassified',
        path: relativePath,
        message: `${relativePath} is a grandfathered ${metadata.enforcement} contract without maturity evidence; review it when behavior next changes.`,
      });
    }
    return { findings, advisories };
  }
  if (!RULE_MATURITY.has(metadata.maturity)) {
    findings.push({
      code: 'maturity-invalid',
      message: `${relativePath} has invalid maturity metadata; use experimental, validated, or proven.`,
    });
    return { findings, advisories };
  }
  if (metadata.maturity === 'experimental' && hardened) {
    findings.push({
      code: 'maturity-overreach',
      message: `${relativePath} cannot enforce experimental guidance as ${metadata.enforcement}; keep it advisory until evidence validates promotion.`,
    });
    return { findings, advisories };
  }
  if (!hardened) return { findings, advisories };

  for (const field of MATURITY_REQUIRED_FIELDS) {
    if (!String(metadata[field] || '').trim()) {
      findings.push({
        code: 'maturity-evidence',
        message: `${relativePath} ${metadata.enforcement} maturity ${metadata.maturity} requires ${field}.`,
      });
    }
  }
  if (metadata.review_after && !isIsoDate(metadata.review_after)) {
    findings.push({
      code: 'maturity-review-date',
      message: `${relativePath} review_after must be an ISO date (YYYY-MM-DD).`,
    });
  } else if (metadata.review_after) {
    const nowDate = new Date(now);
    const today = Number.isNaN(nowDate.getTime())
      ? new Date().toISOString().slice(0, 10)
      : nowDate.toISOString().slice(0, 10);
    if (metadata.review_after < today) {
      advisories.push({
        code: 'maturity-review-expired',
        path: relativePath,
        message: `${relativePath} maturity review expired on ${metadata.review_after}; reassess evidence and enforcement without blocking unrelated work.`,
      });
    }
  }
  if (metadata.escape_scope && metadata.escape_scope !== 'rule-applicability') {
    findings.push({
      code: 'maturity-escape-scope',
      message: `${relativePath} escape_scope must be rule-applicability; an escape cannot bypass safety, authority, Production, destructive-action, credential, or privacy boundaries.`,
    });
  }
  return { findings, advisories };
}

function maturityRecommendations(advisories) {
  const groups = new Map();
  for (const advisory of advisories) {
    if (!groups.has(advisory.code)) groups.set(advisory.code, []);
    groups.get(advisory.code).push(advisory);
  }
  return [...groups.entries()].map(([code, entries]) => ({
    level: 3,
    code,
    message: `${entries.length} rule maturity review item(s): ${entries
      .slice(0, 3)
      .map((entry) => entry.path)
      .join(', ')}${entries.length > 3 ? `, and ${entries.length - 3} more` : ''}.`,
  }));
}

export async function auditGovernanceMetadata(devrulesRoot, { templateMode = false, now = new Date() } = {}) {
  const findings = [];
  const maturityAdvisories = [];
  const targets = await collectGovernanceTargets(devrulesRoot);
  for (const filePath of targets) {
    const relativePath = normalizeRelativePath(path.relative(devrulesRoot, filePath));
    const content = await fs.readFile(filePath, 'utf8');
    const metadata = parseGovernanceMetadata(content);
    findings.push(...metadataIssues(relativePath, content));
    const maturity = assessRuleMaturityMetadata(relativePath, metadata, { now });
    findings.push(...maturity.findings);
    maturityAdvisories.push(...maturity.advisories);
    if (templateMode && metadata.ownership === 'local') {
      findings.push({
        code: 'local-template-ownership',
        message: `${relativePath} declares local ownership inside the shared template; move it to the owning project repository.`,
      });
    }
  }
  if (templateMode) findings.push(...await templateOverreachFindings(devrulesRoot, targets));
  const reviewRecommendations = maturityRecommendations(maturityAdvisories);
  if (!findings.length) {
    return {
      findings,
      maturityAdvisories,
      issues: [],
      recommendations: reviewRecommendations,
    };
  }
  if (templateMode) {
    return {
      findings,
      maturityAdvisories,
      issues: findings.map((finding) => ({ severity: 'error', message: finding.message })),
      recommendations: reviewRecommendations,
    };
  }
  return {
    findings,
    maturityAdvisories,
    issues: [],
    recommendations: [
      {
        level: 3,
        message: `${findings.length} governance metadata finding(s) remain; run the explicit v3 migration before relying on automatic routing.`,
      },
      ...reviewRecommendations,
    ],
  };
}

export async function migrateGovernanceTree(devrulesRoot, { apply = false, includePrefixes = [] } = {}) {
  const actions = [];
  const prefixes = includePrefixes.map((entry) => normalizeRelativePath(entry).replace(/\/$/, ''));
  for (const filePath of await collectGovernanceTargets(devrulesRoot, { includePrefixes: prefixes })) {
    const relativePath = normalizeRelativePath(path.relative(devrulesRoot, filePath));
    if (prefixes.length && !prefixes.some((prefix) => relativePath === prefix || relativePath.startsWith(`${prefix}/`))) continue;
    const current = await fs.readFile(filePath, 'utf8');
    const migrated = migrateGovernanceDocument(current, relativePath);
    if (!migrated.changed) continue;
    const route = classifyGovernanceOwnership(relativePath, current);
    actions.push({
      action: 'write',
      path: relativePath,
      mode: apply ? 'apply' : 'dry-run',
      ownership: route.ownership,
      ownershipSource: route.source,
      ownershipReason: route.reason,
    });
    if (apply) await fs.writeFile(filePath, migrated.content, 'utf8');
  }
  return { apply, actions };
}
