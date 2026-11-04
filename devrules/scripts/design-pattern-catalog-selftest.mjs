#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const library = path.join(root, 'templates', 'ui', 'experience-patterns');
const catalog = readJson(path.join(library, 'catalog.json'));
const levels = new Set(['product-shell', 'scene', 'primitive', 'experimental']);
const maturities = new Set(['reusable', 'research', 'experimental']);
const rightsModes = new Set(['reference-only', 'demo-mit-default', 'license-unresolved']);
const dispositions = new Set(['abstract', 'adapt', 'reference']);
const ids = new Set();

assert(catalog.schemaVersion === 1 && catalog.format === 'devrules-experience-pattern-catalog', 'catalog identity is invalid');
assert(Array.isArray(catalog.entries) && catalog.entries.length >= 8, 'catalog must expose a meaningful multi-level inventory');
assert(isSorted(catalog.entries.map((entry) => entry.id)), 'catalog entries must be sorted by id');

for (const entry of catalog.entries) {
  assert(kebab(entry.id) && !ids.has(entry.id), `invalid or duplicate catalog id: ${entry.id}`);
  ids.add(entry.id);
  assert(levels.has(entry.level) && maturities.has(entry.maturity), `${entry.id} has invalid level or maturity`);
  const target = contained(library, entry.path);
  assert(fs.existsSync(target), `${entry.id} target does not exist: ${entry.path}`);
  const artifact = readJson(target);
  assert(artifact.id === entry.id, `${entry.id} target identity differs from catalog`);
  if (entry.artifactType === 'experience-pack') {
    assert(artifact.format === 'devrules-experience-pack', `${entry.id} must link a real Experience Pack`);
    continue;
  }
  assert(entry.artifactType === 'experience-pattern', `${entry.id} has an unsupported artifact type`);
  validatePattern(artifact, entry, target);
}

for (const level of levels) assert(catalog.entries.some((entry) => entry.level === level), `catalog is missing ${level}`);
assert(catalog.entries.filter((entry) => entry.maturity === 'reusable').length >= 6, 'catalog needs at least six directly reusable entries');

process.stdout.write(`[design-pattern-catalog-selftest] OK — ${catalog.entries.length} curated entries cover product shells, scenes, primitives, and experimental candidates with rights and fallback contracts\n`);

function validatePattern(pattern, entry, file) {
  assert(pattern.schemaVersion === 1 && pattern.format === 'devrules-experience-pattern', `${entry.id} has invalid identity`);
  assert(pattern.name && pattern.level === entry.level && pattern.maturity === entry.maturity, `${entry.id} metadata differs from catalog`);
  assert(pattern.source?.url?.startsWith('https://') && /^\d{4}-\d{2}-\d{2}$/.test(pattern.source?.observedAt ?? ''), `${entry.id} source receipt is incomplete`);
  assert(rightsModes.has(pattern.source?.rightsMode) && dispositions.has(pattern.source?.disposition), `${entry.id} rights or disposition is invalid`);
  for (const key of ['fit', 'notFor']) assert(nonEmptyStrings(pattern[key]), `${entry.id} requires ${key}`);
  for (const key of ['surfaces', 'states', 'triggers', 'invariants']) assert(nonEmptyStrings(pattern.contract?.[key]), `${entry.id} contract requires ${key}`);
  assert(pattern.contract.states.length >= 2 && pattern.contract.outcome, `${entry.id} contract is incomplete`);
  assert(nonEmptyStrings(pattern.implementation?.families) && Array.isArray(pattern.implementation?.optionalDependencies), `${entry.id} implementation boundary is incomplete`);
  for (const key of ['reducedMotion', 'narrow', 'capability']) assert(typeof pattern.fallbacks?.[key] === 'string' && pattern.fallbacks[key], `${entry.id} fallback requires ${key}`);
  const raw = fs.readFileSync(file, 'utf8');
  assert(!/\/(?:Users|Volumes|home)\//.test(raw), `${entry.id} contains a local absolute path`);
  assert(!/[?&#](?:token|key|secret|session)=/i.test(raw), `${entry.id} contains a credential-like URL query`);
}

function contained(base, relative) {
  assert(typeof relative === 'string' && relative && !path.isAbsolute(relative), `invalid catalog path: ${relative}`);
  const resolved = path.resolve(base, relative);
  const delta = path.relative(base, resolved);
  assert(delta !== '..' && !delta.startsWith(`..${path.sep}`) || resolved.startsWith(path.join(root, 'design-hub/experience-packs') + path.sep), `catalog path escapes approved roots: ${relative}`);
  return resolved;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function nonEmptyStrings(value) {
  return Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string' && item.trim());
}

function kebab(value) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value ?? '');
}

function isSorted(values) {
  return JSON.stringify(values) === JSON.stringify([...values].sort((a, b) => a.localeCompare(b)));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
