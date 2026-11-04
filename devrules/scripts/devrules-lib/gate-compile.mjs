// Gate-compile library: extract `compile.pi` frontmatter blocks from gate
// rules into the generated `hooks/gate-registry.json` consumed by the Pi
// extension's tool_call guard (execution guarantee M3).
//
// The rule markdown frontmatter stays the single source of truth; the
// registry is its compiled projection. Supported YAML subset (strict):
//   - 2-space indentation, keys `compile:` -> `pi:` -> fields
//   - optional one-level `scope:` map
//   - `protect:` list of maps; first line `- tools: [a, b]`, sibling keys
//     aligned at list indent + 2
//   - inline arrays, single/double-quoted or bare scalar values
// Anything else fails loudly so malformed hints never silently weaken a gate.

import fs from 'node:fs';
import path from 'node:path';

const GATE_REGISTRY_REL = 'hooks/gate-registry.json';
const SCAN_DIRS = ['rules', 'workflows'];

function extractFrontMatter(text, relPath) {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      return { yamlLines: lines.slice(1, i), ruleId: path.basename(relPath, '.md') };
    }
  }
  throw new Error(`${relPath}: unclosed frontmatter`);
}

function unquote(raw) {
  const value = raw.trim();
  if (value.length >= 2 && ((value[0] === '"' && value.at(-1) === '"') || (value[0] === "'" && value.at(-1) === "'"))) {
    return value.slice(1, -1);
  }
  return value;
}

function parseInlineArray(raw) {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner.split(',').map((item) => unquote(item)).filter(Boolean);
}

function scalarValue(raw) {
  const value = raw.trim();
  if (value.startsWith('[')) return parseInlineArray(value);
  if (value === 'true') return true;
  if (value === 'false') return false;
  return unquote(value);
}

// Parse the strict compile-block subset. Returns null when no compile block exists.
export function parseCompileBlock(yamlLines, relPath) {
  let compileStart = -1;
  for (let i = 0; i < yamlLines.length; i += 1) {
    if (yamlLines[i] === 'compile:') { compileStart = i; break; }
    if (/^\S/.test(yamlLines[i])) continue; // sibling top-level keys before compile
  }
  if (compileStart === -1) return null;
  const fail = (line, why) => {
    throw new Error(`${relPath}: unsupported compile syntax at line ${line + 1}: ${why}`);
  };
  const expectIndent = (line, indent) => {
    if (line.startsWith('\t')) fail(line, 'tabs are not allowed');
    const match = /^(\s*)\S/.exec(line);
    if (!match || match[1].length !== indent) fail(line, `expected ${indent}-space indent`);
    return match[1].length;
  };

  // compile: -> pi:
  let i = compileStart + 1;
  if (i >= yamlLines.length || yamlLines[i] !== '  pi:') fail(i, 'expected `pi:` as the only compile child');
  i += 1;

  const pi = { protect: [] };
  let inScope = false;
  let protectEntry = null;
  for (; i < yamlLines.length; i += 1) {
    const line = yamlLines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) break; // next top-level key after compile
    if (![4, 6, 8].includes(indent)) fail(i, `unexpected indent ${indent}`);

    if (indent === 4) {
      inScope = false;
      protectEntry = null;
      const [key, ...rest] = line.trim().split(/:(.*)/s);
      const value = rest.join('').trim();
      if (key === 'protect') {
        if (value) fail(i, 'protect must be a block list');
      } else if (key === 'scope') {
        if (value) fail(i, 'scope must be a block map');
        inScope = true;
        pi.scope = {};
      } else if (['mode', 'escape'].includes(key)) {
        pi[key] = scalarValue(value);
      } else {
        fail(i, `unknown pi field \`${key}\``);
      }
      continue;
    }

    if (inScope) {
      if (indent !== 6) fail(i, 'scope entries must be at 6 spaces');
      const [key, ...rest] = line.trim().split(/:(.*)/s);
      pi.scope[key] = scalarValue(rest.join(''));
      continue;
    }

    // protect list items: dash lines at 6 spaces, sibling keys at 8.
    if (indent === 6) {
      if (!line.trimStart().startsWith('- ')) fail(i, 'protect entries must be `- key: value` at 6 spaces');
      protectEntry = {};
      pi.protect.push(protectEntry);
      const [key, ...rest] = line.trimStart().slice(2).split(/:(.*)/s);
      protectEntry[key] = scalarValue(rest.join(''));
      continue;
    }
    if (!protectEntry) fail(i, 'protect sibling key before any list entry');
    const [key, ...rest] = line.trim().split(/:(.*)/s);
    protectEntry[key] = scalarValue(rest.join(''));
  }

  if (pi.mode !== undefined && !['observe', 'enforce'].includes(pi.mode)) {
    throw new Error(`${relPath}: compile.pi.mode must be observe|enforce`);
  }
  if (pi.scope?.['source-root-only'] !== undefined && typeof pi.scope['source-root-only'] !== 'boolean') {
    throw new Error(`${relPath}: scope.source-root-only must be a boolean`);
  }
  for (const entry of pi.protect) {
    const keys = Object.keys(entry);
    if (!keys.includes('tools') || !Array.isArray(entry.tools) || !entry.tools.length) {
      throw new Error(`${relPath}: every protect entry needs a non-empty tools array`);
    }
    if (entry.mode !== undefined && !['observe', 'enforce'].includes(entry.mode)) {
      throw new Error(`${relPath}: protect.mode must be observe|enforce`);
    }
    const hasMatcher = 'command' in entry || 'path' in entry;
    if (!hasMatcher) throw new Error(`${relPath}: every protect entry needs command or path`);
    if ('command' in entry && 'path' in entry) throw new Error(`${relPath}: command and path are mutually exclusive`);
    if (!entry.remediation) throw new Error(`${relPath}: every protect entry needs remediation text`);
    try {
      if ('command' in entry) new RegExp(entry.command, 'i');
    } catch (error) {
      throw new Error(`${relPath}: invalid command regex: ${error.message}`);
    }
  }
  return pi;
}

export function compileGateRegistry(devrulesRoot) {
  const rules = [];
  const generatedFrom = [];
  for (const dir of SCAN_DIRS) {
    const dirPath = path.join(devrulesRoot, dir);
    if (!fs.existsSync(dirPath)) continue;
    for (const file of fs.readdirSync(dirPath).filter((name) => name.endsWith('.md')).sort()) {
      const relPath = `${dir}/${file}`;
      const text = fs.readFileSync(path.join(dirPath, file), 'utf8');
      const front = extractFrontMatter(text, relPath);
      if (!front) continue;
      const pi = parseCompileBlock(front.yamlLines, relPath);
      if (!pi) continue;
      generatedFrom.push(relPath);
      rules.push({
        ruleId: front.ruleId,
        rulePath: `devrules/${relPath}`,
        mode: pi.mode || 'observe',
        ...(pi.scope ? { scope: { sourceRootOnly: pi.scope['source-root-only'] === true } } : {}),
        ...(pi.escape ? { escape: pi.escape } : {}),
        protect: pi.protect.map((entry) => ({
          tools: entry.tools.map(String),
          ...(entry.mode ? { mode: entry.mode } : {}),
          ...(entry.command !== undefined ? { command: entry.command } : {}),
          ...(entry.path !== undefined ? { path: entry.path } : {}),
          remediation: entry.remediation,
        })),
      });
    }
  }
  return {
    schemaVersion: 1,
    description: 'Generated gate-guard projection compiled from rule frontmatter compile blocks; edit the rules, not this file.',
    generatedFrom,
    rules,
  };
}

export function writeGateRegistry(devrulesRoot, { apply = false } = {}) {
  const registry = compileGateRegistry(devrulesRoot);
  const target = path.join(devrulesRoot, GATE_REGISTRY_REL);
  const serialized = `${JSON.stringify(registry, null, 2)}\n`;
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
  const changed = current !== serialized;
  if (apply && changed) fs.mkdirSync(path.dirname(target), { recursive: true }), fs.writeFileSync(target, serialized);
  return { changed, applied: apply && changed, target: GATE_REGISTRY_REL, ruleCount: registry.rules.length };
}
