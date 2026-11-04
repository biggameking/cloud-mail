import fs from 'node:fs/promises';
import path from 'node:path';

export const ROUTE_PATTERN_KEYS = Object.freeze(['route-positive', 'route-fallback', 'route-negative']);
export const ROUTE_HINTS_FILE = 'route-hints.json';
export const ROUTE_PATTERN_LINE_MAX = 200;
export const ROUTE_PATTERN_LINES_MAX = 24;

function unquote(value) {
  const trimmed = String(value || '').trim();
  if (
    trimmed.length >= 2
    && ((trimmed.startsWith('"') && trimmed.endsWith('"'))
      || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) return trimmed.slice(1, -1);
  return trimmed;
}

export function parseSkillFrontmatter(content) {
  const frontmatter = {};
  const match = String(content || '').match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return frontmatter;
  const lines = match[1].split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const keyMatch = lines[index].match(/^([A-Za-z0-9_-]+):(?:\s*(.*))?$/);
    if (!keyMatch) continue;
    const key = keyMatch[1];
    const rawValue = String(keyMatch[2] || '').trim();
    if (!['>', '>-', '>+', '|', '|-', '|+'].includes(rawValue)) {
      frontmatter[key] = unquote(rawValue);
      continue;
    }
    const block = [];
    while (index + 1 < lines.length && /^(?:\s+.*|\s*)$/.test(lines[index + 1])) {
      index += 1;
      block.push(lines[index].replace(/^\s+/, ''));
    }
    frontmatter[key] = rawValue.startsWith('|')
      ? block.join('\n')
      : block.join(' ').replace(/\s+/g, ' ').trim();
  }
  return frontmatter;
}

export function collectRouteHints(frontmatter) {
  const value = frontmatter || {};
  const hasAnyKey = ROUTE_PATTERN_KEYS.some((key) => value[key] !== undefined && value[key] !== '');
  if (!hasAnyKey) return null;
  const route = {};
  const issues = [];
  for (const [key, field] of [['route-positive', 'positive'], ['route-fallback', 'fallback'], ['route-negative', 'negative']]) {
    const raw = String(value[key] ?? '').trim();
    if (!raw) continue;
    const lines = raw.split('\n').map((line) => line.trim()).filter(Boolean);
    if (lines.length > ROUTE_PATTERN_LINES_MAX) issues.push(`${key} exceeds ${ROUTE_PATTERN_LINES_MAX} lines`);
    if (lines.some((line) => line.length > ROUTE_PATTERN_LINE_MAX)) issues.push(`${key} contains a line over ${ROUTE_PATTERN_LINE_MAX} characters`);
    route[field] = lines;
  }
  return issues.length ? { route: null, issues } : { route, issues: [] };
}

export async function readRouteHintsSidecar(skillRoot) {
  const filePath = path.join(skillRoot, ROUTE_HINTS_FILE);
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, route: null, issues: [] };
    return { exists: true, route: null, issues: [`${ROUTE_HINTS_FILE} is invalid JSON: ${error.message}`] };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.schemaVersion !== 1) {
    return { exists: true, route: null, issues: [`${ROUTE_HINTS_FILE} requires object schemaVersion 1`] };
  }
  const allowed = new Set(['schemaVersion', 'positive', 'fallback', 'negative']);
  const issues = Object.keys(parsed)
    .filter((key) => !allowed.has(key))
    .map((key) => `${ROUTE_HINTS_FILE} contains unknown key: ${key}`);
  const route = {};
  for (const field of ['positive', 'fallback', 'negative']) {
    const lines = parsed[field];
    if (lines === undefined) continue;
    if (!Array.isArray(lines) || lines.some((line) => typeof line !== 'string')) {
      issues.push(`${ROUTE_HINTS_FILE} ${field} must be an array of strings`);
      continue;
    }
    const normalized = lines.map((line) => line.trim()).filter(Boolean);
    if (normalized.length > ROUTE_PATTERN_LINES_MAX) issues.push(`${ROUTE_HINTS_FILE} ${field} exceeds ${ROUTE_PATTERN_LINES_MAX} lines`);
    if (normalized.some((line) => line.length > ROUTE_PATTERN_LINE_MAX)) issues.push(`${ROUTE_HINTS_FILE} ${field} contains a line over ${ROUTE_PATTERN_LINE_MAX} characters`);
    route[field] = normalized;
  }
  return { exists: true, route: issues.length ? null : route, issues };
}
