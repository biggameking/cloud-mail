// Enforcement truth audit: reconcile DECLARED enforcement (frontmatter
// `enforcement:` in rules/ and workflows/) with COMPILED enforcement
// (hooks/gate-registry.json, the only machine-enforced projection).
//
// The 2026-09 systems-architecture analysis found that 9 of 13 rules
// declaring `enforcement: hard` do not exist in the compiled gate at all —
// their real strength is prompt text plus LLM diligence. The frontmatter
// label alone systematically overstates enforcement; this audit makes the
// gap visible per document so it can be closed deliberately instead of
// discovered by accident.
//
// Compiled status per document:
//   compiled-enforce   registry entry with mode=enforce and >=1 protect pattern
//   compiled-observe   registry entry with mode=observe and >=1 protect pattern
//   compiled-empty     registry entry with zero protect patterns (declared at
//                      the gate but blocks nothing — e.g. self-iteration-delivery)
//   text-only          no registry entry at all

import fs from 'node:fs';
import path from 'node:path';

export const COMPILED_STATUSES = ['compiled-enforce', 'compiled-observe', 'compiled-empty', 'text-only'];
export const DECLARED_LEVELS = ['hard', 'gate', 'advisory', 'example'];

// Declared levels that claim machine-relevant strength. `hard` and `gate`
// both instruct readers to treat the document as enforced; the audit flags
// them when the compiled projection disagrees.
export const MACHINE_CLAIMING_LEVELS = new Set(['hard', 'gate']);

const FRONTMATTER_ENFORCEMENT = /^enforcement:\s*([a-z]+)\s*$/m;

export function parseDeclaredEnforcement(markdown) {
  const match = FRONTMATTER_ENFORCEMENT.exec(markdown);
  if (!match) return null;
  const value = match[1];
  return DECLARED_LEVELS.includes(value) ? value : null;
}

export function listGovernanceDocs(root, area) {
  const dir = path.join(root, area);
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md' && !entry.name.startsWith('._'))
    .map((entry) => `${area}/${entry.name}`)
    .sort();
}

export function compiledStatusByDoc(registry) {
  const map = new Map();
  for (const rule of registry?.rules || []) {
    // rulePath looks like "devrules/rules/safeguard.md" — strip the leading
    // template-root segment to match repo-relative paths.
    const relative = String(rule.rulePath || '').replace(/^devrules\//, '');
    const protectCount = Array.isArray(rule.protect) ? rule.protect.length : 0;
    const status = protectCount === 0 ? 'compiled-empty' : rule.mode === 'enforce' ? 'compiled-enforce' : 'compiled-observe';
    map.set(relative, { status, mode: rule.mode || null, protectCount });
  }
  return map;
}

/**
 * @param {object} options
 * @param {string} options.root  devrules template root
 * @returns {{documents: object[], summary: object}}
 */
export function auditEnforcementTruth(options) {
  const root = path.resolve(options.root);
  const registryPath = options.registryPath || path.join(root, 'hooks', 'gate-registry.json');
  let registry = { rules: [] };
  let registryPresent = true;
  try {
    registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  } catch {
    registryPresent = false;
  }
  const compiled = compiledStatusByDoc(registry);

  const documents = [];
  for (const area of ['rules', 'workflows']) {
    for (const relativePath of listGovernanceDocs(root, area)) {
      const markdown = fs.readFileSync(path.join(root, relativePath), 'utf8');
      const declared = parseDeclaredEnforcement(markdown);
      const compiledInfo = compiled.get(relativePath) || { status: 'text-only', mode: null, protectCount: 0 };
      const claimsMachine = MACHINE_CLAIMING_LEVELS.has(declared);
      const gap = claimsMachine && (compiledInfo.status === 'text-only' || compiledInfo.status === 'compiled-empty');
      const downgrade = declared === 'hard' && compiledInfo.status === 'compiled-observe';
      documents.push({
        path: relativePath,
        declared,
        compiledStatus: compiledInfo.status,
        compiledMode: compiledInfo.mode,
        protectCount: compiledInfo.protectCount,
        finding: gap ? 'declared-machine-enforced-but-not-compiled'
          : downgrade ? 'declared-hard-but-compiled-observe'
          : 'consistent',
      });
    }
  }

  const byFinding = { 'declared-machine-enforced-but-not-compiled': 0, 'declared-hard-but-compiled-observe': 0, consistent: 0 };
  const byDeclared = Object.fromEntries(DECLARED_LEVELS.map((level) => [level, 0]));
  const byCompiled = Object.fromEntries([...COMPILED_STATUSES, 'unknown'].map((status) => [status, 0]));
  for (const doc of documents) {
    byFinding[doc.finding] += 1;
    if (doc.declared) byDeclared[doc.declared] += 1;
    byCompiled[doc.compiledStatus] = (byCompiled[doc.compiledStatus] || 0) + 1;
  }

  return {
    registryPresent,
    documents,
    summary: {
      total: documents.length,
      machineClaiming: documents.filter((d) => MACHINE_CLAIMING_LEVELS.has(d.declared)).length,
      gaps: documents.filter((d) => d.finding !== 'consistent').length,
      byFinding,
      byDeclared,
      byCompiled,
    },
  };
}
