// Fast-path evidence matcher for the Pi routing extension (execution
// guarantee M1). Pure and side-effect free so the extension, the installer
// copy, and selftests all exercise the same module.
//
// Contract: this matcher is a conservative PREFILTER, not a selector. It
// replicates the per-node signal semantics of hooks/fractal-routing-runtime.mjs
// (path globs via the canonical globToRegExp, command regexes, exact event
// names) while ignoring domain gates and route budgets. Every hit therefore
// only schedules an authoritative `devrules routing query` receipt; the CLI
// remains the only selection authority. Ignoring gates makes the fast path a
// superset of CLI selection, which is the safe direction for a prefilter.

import { globToRegExp } from './cursor-routing-core.mjs';

// Pi tools that mutate repository state. Path evidence from these surfaces
// is a strong routing signal (catalog event: before_edit / after_code_change).
export const MUTATION_TOOLS = new Set(['edit', 'write', 'multiedit']);

// Catalog lifecycle events the extension can derive from Pi surfaces without
// Agent cooperation. Keep this table explicit: it is the documented mapping
// between dormant catalog events and host hooks.
export const PI_EVENT_MAP = Object.freeze([
  {
    catalogEvent: 'before_edit',
    piSurface: 'tool_call',
    derive: 'mutation tool (edit/write/multiedit) submitted path evidence',
  },
  {
    catalogEvent: 'after_code_change',
    piSurface: 'turn_end',
    derive: 'turn completed with >=1 successful mutation tool execution',
  },
  {
    catalogEvent: 'on_failure',
    piSurface: 'turn_end',
    derive: 'turn ended with an error stop reason or failed tool result',
  },
]);

const MAX_EXTRACTED_PATHS = 16;

function regexHit(pattern, value) {
  try {
    return new RegExp(pattern, 'i').test(value);
  } catch {
    return false;
  }
}

// Combine anchored glob sources into one alternation so each path pays one
// regex test per node instead of one per pattern (semantics identical to
// matchSignals' `.some()` because every alternative keeps its anchors).
function combineAnchored(sources) {
  const valid = sources.filter(Boolean);
  if (!valid.length) return null;
  try {
    return new RegExp(valid.join('|'), 'i');
  } catch {
    return null;
  }
}

// Build the in-memory prefilter index from a compiled hooks registry
// (`hooks/hooks.json` shape). Local registries should be merged by the caller.
export function buildFastIndex(registry) {
  const nodes = new Map();
  for (const node of Array.isArray(registry?.hooks) ? registry.hooks : []) {
    if (!node?.id) continue;
    const pathPatterns = Array.isArray(node.pathPatterns) ? node.pathPatterns : [];
    const commandPatterns = Array.isArray(node.commandPatterns) ? node.commandPatterns : [];
    if (!pathPatterns.length && !commandPatterns.length && !node.event) continue;
    nodes.set(String(node.id), {
      id: String(node.id),
      target: node.target || '',
      event: node.event ? String(node.event) : '',
      pathMatcher: combineAnchored(pathPatterns.map((pattern) => {
        try {
          return globToRegExp(pattern).source;
        } catch {
          return null;
        }
      })),
      commandRegexes: commandPatterns,
    });
  }
  return { schemaVersion: 1, nodes };
}

export function fastIndexNodeCount(index) {
  return index?.nodes?.size || 0;
}

// Nodes whose pathPatterns match any given repo-relative path.
export function matchPathEvidence(index, relPaths) {
  const hits = new Set();
  if (!index?.nodes?.size || !Array.isArray(relPaths)) return hits;
  const candidates = relPaths.map(String).filter(Boolean);
  if (!candidates.length) return hits;
  for (const node of index.nodes.values()) {
    if (!node.pathMatcher) continue;
    for (const candidate of candidates) {
      if (node.pathMatcher.test(candidate)) {
        hits.add(node.id);
        break;
      }
    }
  }
  return hits;
}

// Nodes whose commandPatterns match a shell command string.
export function matchCommandEvidence(index, command) {
  const hits = new Set();
  const value = String(command || '');
  if (!index?.nodes?.size || !value) return hits;
  for (const node of index.nodes.values()) {
    if (!node.commandRegexes.length) continue;
    if (node.commandRegexes.some((pattern) => regexHit(pattern, value))) hits.add(node.id);
  }
  return hits;
}

// Nodes registered for an exact catalog event name.
export function nodesForEvent(index, eventName) {
  const hits = new Set();
  const event = String(eventName || '');
  if (!index?.nodes?.size || !event) return hits;
  for (const node of index.nodes.values()) {
    if (node.event === event) hits.add(node.id);
  }
  return hits;
}

function looksLikePath(value) {
  if (typeof value !== 'string' || !value) return false;
  if (value.length > 512) return false;
  if (/[\n\r]/.test(value)) return false;
  // Repo-relative or bare file paths only: reject prose, URLs, and bare
  // command names (no separator and no extension dot in the last segment).
  const normalized = value.replace(/\\/g, '/');
  if (/^https?:\/\//i.test(normalized) || /\s/.test(normalized)) return false;
  if (!/^(?:[A-Za-z]:)?\/?[\w.@+-]+(?:\/[\w.@+-]+)*$/.test(normalized)) return false;
  const lastSegment = normalized.split('/').pop() || normalized;
  return normalized.includes('/') || lastSegment.includes('.') || lastSegment.startsWith('.');
}

function portablePath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/+/g, '/');
}

function pathFlavor(value) {
  return /^[A-Za-z]:\//.test(portablePath(value)) ? 'windows' : 'posix';
}

function normalizeAbsolute(value, flavor) {
  const normalized = portablePath(value);
  const prefix = flavor === 'windows' ? normalized.slice(0, 2).toLowerCase() + '/' : '/';
  const tail = flavor === 'windows' ? normalized.slice(2) : normalized;
  const parts = [];
  for (const part of tail.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return prefix + parts.join('/');
}

// Convert extracted tool paths to canonical repo-relative evidence. Absolute
// paths are accepted only when they remain inside the active repository.
export function normalizeRepoRelativePaths(values, { repoRoot, cwd = repoRoot } = {}) {
  if (!repoRoot) return [];
  const rootFlavor = pathFlavor(repoRoot);
  const root = normalizeAbsolute(repoRoot, rootFlavor);
  const base = pathFlavor(cwd) === rootFlavor ? normalizeAbsolute(cwd, rootFlavor) : root;
  const comparableRoot = rootFlavor === 'windows' ? root.toLowerCase() : root;
  const comparablePrefix = comparableRoot.replace(/\/$/, '') + '/';
  const seen = new Set();
  const result = [];
  for (const raw of Array.isArray(values) ? values : []) {
    const value = portablePath(raw);
    const hasWindowsDrive = /^[A-Za-z]:\//.test(value);
    if (!value || (hasWindowsDrive && rootFlavor !== 'windows')) continue;
    const absolute = value.startsWith('/') || hasWindowsDrive
      ? normalizeAbsolute(value, rootFlavor)
      : normalizeAbsolute(base + '/' + value, rootFlavor);
    const comparable = rootFlavor === 'windows' ? absolute.toLowerCase() : absolute;
    if (comparable !== comparableRoot && !comparable.startsWith(comparablePrefix)) continue;
    const relative = absolute === root ? '' : absolute.slice(root.replace(/\/$/, '').length + 1);
    if (!relative || relative.startsWith('../') || seen.has(relative)) continue;
    seen.add(relative);
    result.push(relative);
    if (result.length >= MAX_EXTRACTED_PATHS) break;
  }
  return result;
}

// Extract path-ish strings from a tool input payload. Bounded and shallow so
// the tool_call hot path stays cheap; unknown shapes simply yield nothing.
export function extractToolPaths(toolName, input) {
  const values = [];
  const seen = new Set();
  const push = (value) => {
    if (values.length >= MAX_EXTRACTED_PATHS) return;
    if (typeof value === 'string' && looksLikePath(value) && !seen.has(value)) {
      seen.add(value);
      values.push(value);
    }
  };
  const walk = (node, depth) => {
    if (depth > 3 || node == null) return;
    if (typeof node === 'string') {
      push(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        // Only path-bearing keys for object values; strings handled by walk.
        if (/path|file|target/i.test(key)) walk(value, depth + 1);
        else if (typeof value === 'object' && depth < 2) walk(value, depth + 1);
      }
    }
  };
  if (toolName === 'bash') {
    // Argument tokens that look like paths inside a shell command string.
    const command = String(input?.command || input || '');
    for (const token of command.split(/\s+/).slice(0, 64)) {
      const cleaned = token.replace(/^["']|["']$/g, '').replace(/^[-]{1,2}[^-]*=/, '');
      push(cleaned);
    }
    return values;
  }
  walk(input, 0);
  return values;
}
