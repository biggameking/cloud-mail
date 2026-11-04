import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeRel } from './fs-actions.mjs';
import { collectRouteHints, parseSkillFrontmatter, ROUTE_HINTS_FILE, ROUTE_PATTERN_KEYS } from './skills-inventory.mjs';
import { readSkillsManifest } from './skills-manifest.mjs';
import { buildSkillsProfileStatus } from './skills-profiles.mjs';
import { builtinRouteHints, compileRouteHints } from '../../hooks/skill-dispatch.mjs';
import { safeInstructionPath } from './skills-dispatch-index.mjs';

export function removeLegacyRouteFrontmatter(content) {
  const text = String(content || '');
  const match = text.match(/^---(\r?\n)([\s\S]*?)(\r?\n)---((?:\r?\n|$)[\s\S]*)$/);
  if (!match) return { ok: false, reason: 'SKILL.md has no frontmatter block' };
  const eol = match[1];
  const lines = match[2].split(/\r?\n/);
  const kept = [];
  let removed = false;
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^route-(?:positive|fallback|negative):/.test(lines[index])) {
      kept.push(lines[index]);
      continue;
    }
    removed = true;
    while (index + 1 < lines.length && (/^[ \t]/.test(lines[index + 1]) || !lines[index + 1].trim())) index += 1;
  }
  return { ok: true, removed, content: `---${eol}${kept.join(eol)}${eol}---${match[4]}` };
}

function normalizedRouteHints(route) {
  const payload = { schemaVersion: 1 };
  for (const field of ['positive', 'fallback', 'negative']) {
    const raw = route?.[field];
    const patterns = Array.isArray(raw)
      ? raw.map((line) => String(line).trim()).filter(Boolean)
      : (typeof raw === 'string' && raw.trim() ? splitRouteAlternations(raw) : []);
    if (patterns.length) payload[field] = patterns;
  }
  return payload;
}

// Splits a single alternation regex (a|b|c) into independent lines at the top
// level, keeping character classes, groups, and escaped pipes intact. The
// engine tests every line independently, so the split preserves routing intent
// while keeping each migrated frontmatter line within the length guard.
export function splitRouteAlternations(source) {
  const text = String(source || '').trim();
  if (!text) return [];
  const parts = [];
  let depth = 0;
  let inClass = false;
  let escaped = false;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (escaped) { escaped = false; continue; }
    if (char === '\\') { escaped = true; continue; }
    if (inClass) { if (char === ']') inClass = false; continue; }
    if (char === '[') { inClass = true; continue; }
    if (char === '(' || char === '{') depth += 1;
    else if (char === ')' || char === '}') depth = Math.max(0, depth - 1);
    else if (char === '|' && depth === 0) {
      const part = text.slice(start, index).trim();
      if (part) parts.push(part);
      start = index + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

async function readSkillRouteState(skillMdPath) {
  const content = await fs.readFile(skillMdPath, 'utf8');
  const frontmatter = parseSkillFrontmatter(content);
  const legacy = collectRouteHints(frontmatter);
  const hasRouteKeys = ROUTE_PATTERN_KEYS.some((key) => frontmatter[key] !== undefined);
  return { content, legacyRoute: legacy?.route || null, hasRouteKeys };
}

export async function commandSkillsRouteMigrate(options, context) {
  const builtins = builtinRouteHints();
  const profile = await buildSkillsProfileStatus(options);
  if (profile.status !== 'active') throw new Error(`Skill dispatch requires a current active profile; observed ${profile.status || 'unknown'}`);
  const authorityRoot = path.resolve(profile.authorityRoot);
  const { manifest } = await readSkillsManifest(authorityRoot);
  if (!manifest) throw new Error('Skill route migration requires a sealed authority manifest.');
  const realAuthorityRoot = await fs.realpath(authorityRoot);
  const manifestById = new Map(manifest.skills.map((skill) => [skill.skillId, skill]));
  const apply = Boolean(options.apply);
  const migrated = [];
  const skipped = [];
  const catalogMissing = [];
  const errors = [];
  for (const skillId of Object.keys(builtins).sort()) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillId)) {
      errors.push(`${skillId}: invalid skill id`);
      continue;
    }
    const governed = manifestById.get(skillId);
    if (!governed) {
      catalogMissing.push(skillId);
      continue;
    }
    let skillMdPath;
    try {
      skillMdPath = safeInstructionPath(authorityRoot, governed.relativePath);
    } catch (error) {
      errors.push(`${skillId}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    let stat;
    try {
      const realSkillRoot = await fs.realpath(path.dirname(skillMdPath));
      if (!realSkillRoot.startsWith(`${realAuthorityRoot}${path.sep}`)) {
        errors.push(`${skillId}: migration target escapes the authority root`);
        continue;
      }
      stat = await fs.lstat(skillMdPath);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        errors.push(`${skillId}: sealed SKILL.md is missing at ${normalizeRel(skillMdPath)}`);
        continue;
      }
      errors.push(`${skillId}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (!stat.isFile()) {
      errors.push(`${skillId}: SKILL.md is not a regular file`);
      continue;
    }
    const routeHintsPath = path.join(path.dirname(skillMdPath), ROUTE_HINTS_FILE);
    const { content, legacyRoute, hasRouteKeys } = await readSkillRouteState(skillMdPath);
    const sidecar = await fs.lstat(routeHintsPath).catch((error) => {
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    if (sidecar && !sidecar.isFile()) {
      errors.push(`${skillId}: ${ROUTE_HINTS_FILE} is not a regular file`);
      continue;
    }
    const sidecarExists = Boolean(sidecar);
    if (sidecarExists && !hasRouteKeys) {
      skipped.push(skillId);
      continue;
    }
    if (sidecarExists && hasRouteKeys) {
      errors.push(`${skillId}: both ${ROUTE_HINTS_FILE} and legacy route frontmatter exist; reconcile the two sources before migration`);
      continue;
    }
    const route = legacyRoute || normalizedRouteHints(builtins[skillId]);
    const compileCheck = compileRouteHints(route);
    if (!compileCheck.ok) {
      errors.push(`${skillId}: route hints do not compile: ${compileCheck.reason}`);
      continue;
    }
    const cleaned = removeLegacyRouteFrontmatter(content);
    if (!cleaned.ok) {
      errors.push(`${skillId}: ${cleaned.reason}`);
      continue;
    }
    if (apply) {
      if (!sidecarExists) await fs.writeFile(routeHintsPath, `${JSON.stringify(normalizedRouteHints(route), null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
      if (cleaned.removed) await fs.writeFile(skillMdPath, cleaned.content, 'utf8');
    }
    migrated.push(skillId);
  }
  const result = {
    schemaVersion: 1,
    status: apply ? (errors.length ? 'partial' : 'ok') : 'dry-run',
    authorityRoot,
    builtinCount: Object.keys(builtins).length,
    migrated,
    skipped,
    catalogMissing,
    errors,
    ...(apply
      ? { nextStep: 'Run `devrules skills manifest seal --apply` to reseal the authority; until then hot skills drift and dispatch index refuses them.' }
      : { nextStep: 'Re-run with --apply to write the route hints, then reseal.' }),
  };
  context.output(result, options, (data) => {
    console.log(`Skill route migrate: ${data.status}; ${data.migrated.length} migrated, ${data.skipped.length} already-hints, ${data.catalogMissing.length} catalog-missing, ${data.errors.length} errors`);
    for (const skillId of data.migrated) console.log(`  + ${skillId}`);
    for (const skillId of data.catalogMissing) console.log(`  ~ ${skillId} (not in authority; builtin remains)`);
    for (const error of data.errors) console.log(`  ! ${error}`);
    console.log(data.nextStep);
  });
  return result;
}
