import fs from 'node:fs/promises';
import path from 'node:path';

import { exact, stringArray, assertIntelligencePublicSafe, intelligenceDigest } from './contract-core.mjs';
import { normalizeGrowthSignal } from './growth-signal.mjs';

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const DEFAULT_PATHS = Object.freeze([
  'memory/evolution-suggestions.md',
  'devrules/memory/evolution-suggestions.md',
]);

function normalizeRelative(value) {
  const relative = String(value || '').replaceAll('\\', '/').replace(/^\.\//, '');
  if (!relative || path.posix.isAbsolute(relative) || relative.split('/').includes('..')) {
    throw new Error('legacy growth source must be a safe repository-relative path');
  }
  return relative;
}

async function readBoundedSource(root, relativePath) {
  const relative = normalizeRelative(relativePath);
  const target = path.join(root, relative);
  const state = await fs.lstat(target).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
  if (!state) return null;
  if (!state.isFile() || state.isSymbolicLink()) {
    throw new Error(`legacy growth source must be a regular non-symlink file: ${relative}`);
  }
  if (state.size > MAX_SOURCE_BYTES) throw new Error(`legacy growth source exceeds ${MAX_SOURCE_BYTES} bytes: ${relative}`);
  const canonicalRoot = await fs.realpath(root);
  const canonicalTarget = await fs.realpath(target);
  if (canonicalTarget !== canonicalRoot && !canonicalTarget.startsWith(`${canonicalRoot}${path.sep}`)) {
    throw new Error(`legacy growth source escapes repository root: ${relative}`);
  }
  const bytes = await fs.readFile(canonicalTarget);
  let content;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`legacy growth source must contain valid UTF-8: ${relative}`);
  }
  return {
    relative,
    content,
    digest: intelligenceDigest({ relative, content }),
  };
}

function compact(value, max = 1600) {
  return String(value || '').replace(/<!--[^]*?-->/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function structuredBlocks(content) {
  const markers = [...content.matchAll(/<!-- DEVRULES:(?:RETROSPECTIVE|DEBUG)-CANDIDATE:([A-Za-z0-9_-]+) -->/g)];
  return markers.map((match, index) => {
    const block = content.slice(match.index, markers[index + 1]?.index ?? content.length).trim();
    const rawMetadata = block.match(/<!-- DEVRULES:EVOLUTION-METADATA:([^\n]*?) -->/)?.[1];
    let metadata = {};
    if (rawMetadata) {
      try { metadata = JSON.parse(rawMetadata); } catch { throw new Error('Legacy evolution metadata is invalid JSON'); }
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || (metadata.problemFingerprint !== undefined && typeof metadata.problemFingerprint !== 'string')) throw new Error('Legacy evolution metadata must be an object with a string problemFingerprint');
    }
    return {
      markerId: match[1],
      problemKey: String(metadata.problemFingerprint || '').trim(),
      problem: compact(block),
    };
  }).filter((entry) => entry.problem);
}

function headingBlocks(content) {
  const headings = [...content.matchAll(/^##\s+(.+)$/gm)];
  return headings.map((match, index) => {
    const title = compact(match[1], 300);
    const body = content.slice(match.index, headings[index + 1]?.index ?? content.length);
    return { title, problem: compact(body) };
  }).filter((entry) => entry.title && entry.problem);
}

export async function collectLegacyGrowthSignals(root, input = {}, options = {}) {
  exact(input, ['paths','now'], [], '$.legacyGrowthInput');
  assertIntelligencePublicSafe(input);
  if (input.paths !== undefined) stringArray(input.paths, '$.paths', { max:8, unique:true });
  const now = options.now || input.now || new Date().toISOString();
  const requested = [...new Set((input.paths || DEFAULT_PATHS).map(normalizeRelative))];
  if (requested.length > 8) throw new Error('legacy growth import accepts at most eight source files');
  const sources = [];
  const signals = [];
  const skipped = [];

  for (const relative of requested) {
    const source = await readBoundedSource(root, relative);
    if (!source) {
      skipped.push({ sourceRef: relative, reason: 'missing' });
      continue;
    }
    const structured = structuredBlocks(source.content);
    const blocks = structured.length ? structured : headingBlocks(source.content);
    if (!blocks.length) {
      skipped.push({ sourceRef: relative, reason: 'no-candidate-blocks' });
      sources.push({ sourceRef: relative, sourceDigest: source.digest, candidateCount: 0 });
      continue;
    }
    blocks.forEach((block, index) => {
      const problemKey = block.problemKey || `legacy-${intelligenceDigest({ relative, title: block.title || block.markerId || index }).slice(7, 23)}`;
      signals.push(normalizeGrowthSignal({
        kind: 'legacy-evolution',
        problemKey,
        problem: block.problem,
        scope: 'devrules-self-growth',
        sourceOwner: 'memory-governance',
        sourceRef: relative,
        contextKey: `legacy-context-${intelligenceDigest({ relative, sourceDigest: source.digest }).slice(7, 23)}`,
        evidence: [{
          id: `legacy-evidence-${intelligenceDigest({ relative, index, sourceDigest: source.digest }).slice(7, 23)}`,
          kind: 'repository-authority',
          ref: `file:${relative}`,
          claim: 'Legacy evolution candidate discovered for governed migration into Intelligence Kernel growth coordination.',
          freshness: 'fresh',
          observedAt: now,
        }],
      }, { now }));
    });
    sources.push({ sourceRef: relative, sourceDigest: source.digest, candidateCount: blocks.length });
  }

  return { schemaVersion: 1, createdAt: now, sources, signals, skipped };
}
