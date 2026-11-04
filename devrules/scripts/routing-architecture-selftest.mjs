#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_DIRECT_ROUTE_BUDGET,
  routeFractalContext,
} from '../hooks/fractal-routing-runtime.mjs';
import { resolveDeviceSpeech } from '../hooks/device-maintenance-bootstrap-core.mjs';
import { routingCardCandidatePaths } from './devrules-lib/routing-card-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const benchmark = JSON.parse(await fs.readFile(
  path.join(root, 'scripts', 'routing-benchmark-corpus.json'),
  'utf8',
));
const registry = JSON.parse(await fs.readFile(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
const routingRoot = JSON.parse(await fs.readFile(path.join(root, 'routing', 'root.json'), 'utf8'));
const alwaysReadme = await fs.readFile(path.join(root, 'always-readme.md'), 'utf8');
let cursorCardPath = null;
for (const candidate of routingCardCandidatePaths(root)) {
  try {
    await fs.access(candidate);
    cursorCardPath = candidate;
    break;
  } catch {
    // The template owns its card directly; installed instances use the repo root.
  }
}
assert(cursorCardPath, 'no generated Cursor routing card found at the template or project root');
const cursorCard = await fs.readFile(cursorCardPath, 'utf8');
const hookPath = path.join(root, 'hooks', 'codex-global-code-health-hook.mjs');
const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-routing-architecture-'));

assert.equal(benchmark.schemaVersion, 1);
assert.equal(registry.schemaVersion, 3);
assert.equal(registry.generatedFrom, 'routing/root.json');
assert.equal(routingRoot.schemaVersion, 1);
// The bound exists so adding a domain is a deliberate act rather than a side effect of
// appending a node. It was raised from 12 to 13 for the trading domain, which is a domain
// boundary the catalog was missing: trading has its own authority and its rules were
// otherwise absorbed into the general layer. Raise it again only with the same reasoning.
assert(routingRoot.domains.length > 0 && routingRoot.domains.length <= 13);
assert(Array.isArray(registry.hooks) && registry.hooks.length > 0);

const ids = registry.hooks.map((hook) => hook.id);
assert.equal(new Set(ids).size, ids.length, 'hook ids must remain unique');
for (const hook of registry.hooks) {
  const primaries = [...(hook.read || []), ...(hook.workflows || [])]
    .filter((entry) => entry && typeof entry === 'object' && entry.primary === true);
  assert.equal(primaries.length, 1, `${hook.id} must have exactly one primary route`);
}

function routePrompt(prompt, sessionId = 'routing-architecture-session') {
  const started = performance.now();
  const result = spawnSync(process.execPath, [hookPath], {
    cwd: root,
    input: JSON.stringify({
      hook_event_name: 'UserPromptSubmit',
      cwd: root,
      session_id: sessionId,
      prompt,
    }),
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: tempHome,
      USERPROFILE: tempHome,
      XDG_CONFIG_HOME: path.join(tempHome, 'config'),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const output = result.stdout.trim() ? JSON.parse(result.stdout) : {};
  const context = output.hookSpecificOutput?.additionalContext || '';
  const matched = [...context.matchAll(/(?:Matched routes: |; )?([a-z0-9-]+) ->/g)]
    .map((match) => match[1]);
  return {
    context,
    matched,
    elapsedMs: performance.now() - started,
  };
}

const results = [];
for (const fixture of benchmark.cases) {
  const routed = routePrompt(fixture.prompt, `routing-architecture-${fixture.id}`);
  const interpretation = resolveDeviceSpeech(fixture.prompt, {
    context: 'routing',
    env: { ...process.env, HOME: tempHome, USERPROFILE: tempHome, XDG_CONFIG_HOME: path.join(tempHome, 'config') },
  });
  const runtime = routeFractalContext(root, {
    prompt: interpretation.status === 'ambiguous' ? '' : interpretation.interpretedText,
    maxRoutes: DEFAULT_DIRECT_ROUTE_BUDGET,
  });
  assert.deepEqual(
    routed.matched,
    runtime.routes.map(({ id }) => id),
    `${fixture.id} Codex adapter must preserve the shared runtime selection`,
  );
  for (const expected of fixture.mustInclude) {
    assert(
      routed.matched.includes(expected),
      `${fixture.id} must include ${expected}; got ${routed.matched.join(', ') || '<none>'}`,
    );
  }
  for (const excluded of fixture.mustExclude) {
    assert(
      !routed.matched.includes(excluded),
      `${fixture.id} must exclude ${excluded}; got ${routed.matched.join(', ')}`,
    );
  }
  results.push({ id: fixture.id, ...routed, receipt: runtime.receipt });
}

const sortedLatency = results.map((result) => result.elapsedMs).sort((a, b) => a - b);
const percentile = (values, ratio) => values[Math.min(
  values.length - 1,
  Math.max(0, Math.ceil(values.length * ratio) - 1),
)];
const routingRows = cursorCard.match(/^- [a-z0-9-]+ -> /gm) || [];
const routingRowIds = routingRows.map((row) => row.match(/^- ([a-z0-9-]+) -> /)?.[1]);
assert.deepEqual(
  routingRowIds,
  routingRoot.domains.map((domain) => domain.id),
  'the generated root card must list domains in catalog order and no leaf routes',
);
assert.doesNotMatch(cursorCard, /^- landing-page -> /m);
assert.match(cursorCard, /routing\/root\.json/);
const promptContextBytes = results.map((result) => Buffer.byteLength(result.context));
const flatRegistryBytes = (await fs.stat(path.join(root, 'hooks', 'hooks.json'))).size;
const catalogReadBytes = results.map((result) => result.receipt.catalogBytesRead);
const loadedDomainCounts = results.map((result) => result.receipt.loadedDomains.length);
const evaluatedNodeCounts = results.map((result) => result.receipt.evaluatedNodeCount);
const metrics = {
  entryBytes: Buffer.byteLength(alwaysReadme),
  entryLines: alwaysReadme.split('\n').length,
  rootCardRows: routingRows.length,
  rootCardBytes: Buffer.byteLength(cursorCard),
  hookCount: registry.hooks.length,
  routingDomainCount: routingRoot.domains.length,
  corpusCases: results.length,
  maxPromptContextBytes: Math.max(...promptContextBytes),
  p95PromptRouteMs: Math.round(percentile(sortedLatency, 0.95)),
  flatRegistryBytes,
  maxCatalogBytesRead: Math.max(...catalogReadBytes),
  maxLoadedDomains: Math.max(...loadedDomainCounts),
  maxEvaluatedNodes: Math.max(...evaluatedNodeCounts),
};
// The budget figures below are REVIEW SIGNALS, not hard gates (per
// rules/decision-threshold-governance.md): keeping always-readme near 150 lines
// and the hot-path prompt small is desirable, but a deliberate, meaning-preserving
// authoring decision may exceed them without failing this selftest. Correctness
// invariants (schema match, unique ids, root-card ordering, corpus routes) are the
// hard asserts above.
const reviewSignals = {
  entryBytes: 9_000,
  entryLines: 150,
  rootCardRows: 12,
  maxPromptContextBytes: 1_000,
  maxCatalogBytesRead: flatRegistryBytes - 1,
};
const advisoryGaps = [];
if (metrics.entryBytes > reviewSignals.entryBytes) {
  advisoryGaps.push(`entry ${metrics.entryBytes}B exceeds ${reviewSignals.entryBytes}B review signal`);
}
if (metrics.entryLines > reviewSignals.entryLines) {
  advisoryGaps.push(`entry ${metrics.entryLines} lines exceeds ${reviewSignals.entryLines} review signal`);
}
if (metrics.rootCardRows > reviewSignals.rootCardRows) {
  advisoryGaps.push(`root card ${metrics.rootCardRows} rows exceeds ${reviewSignals.rootCardRows} review signal`);
}
if (metrics.maxPromptContextBytes > reviewSignals.maxPromptContextBytes) {
  advisoryGaps.push(`prompt context ${metrics.maxPromptContextBytes}B exceeds ${reviewSignals.maxPromptContextBytes}B review signal`);
}
if (metrics.maxCatalogBytesRead > reviewSignals.maxCatalogBytesRead) {
  advisoryGaps.push(`catalog read ${metrics.maxCatalogBytesRead}B exceeds the flat-registry review signal ${reviewSignals.maxCatalogBytesRead}B`);
}
for (const gap of advisoryGaps) {
  console.warn(`routing review signal: ${gap}`);
}

console.log(JSON.stringify({
  schemaVersion: 1,
  status: advisoryGaps.length === 0 ? 'target' : 'advisory',
  metrics,
  reviewSignals,
  advisoryGaps,
}, null, 2));
await fs.rm(tempHome, { recursive: true, force: true });
