// Selftest for the execution-guarantee M1 surface: the Pi fast-path evidence
// matcher (hooks/pi-routing-fast-match.mjs), the routing state machine
// (hooks/pi-routing-state-machine.mjs), and their integration with the real
// routing core (scripts/devrules-lib/routing-command.mjs).
//
// Run: node scripts/pi-routing-fast-match-selftest.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MUTATION_TOOLS,
  PI_EVENT_MAP,
  buildFastIndex,
  extractToolPaths,
  fastIndexNodeCount,
  matchCommandEvidence,
  matchPathEvidence,
  normalizeRepoRelativePaths,
  nodesForEvent,
} from '../hooks/pi-routing-fast-match.mjs';
import { createRouteStateMachine } from '../hooks/pi-routing-state-machine.mjs';
import { globToRegExp } from '../hooks/cursor-routing-core.mjs';
import { compactRoutingResult, executeRoutingQuery } from './devrules-lib/routing-command.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadRegistry() {
  const shared = JSON.parse(fs.readFileSync(path.join(repo, 'hooks', 'hooks.json'), 'utf8'));
  const localPath = path.join(repo, 'hooks', 'hooks.local.json');
  const local = fs.existsSync(localPath)
    ? JSON.parse(fs.readFileSync(localPath, 'utf8'))
    : { hooks: [] };
  return { ...shared, hooks: [...shared.hooks, ...(local.hooks || [])] };
}

function nodeById(registry, id) {
  return registry.hooks.find((node) => node.id === id) || null;
}

// 1. Registry load and index build.
const registry = loadRegistry();
const index = buildFastIndex(registry);
assert.ok(fastIndexNodeCount(index) > 60, `fast index should cover the catalog, got ${fastIndexNodeCount(index)}`);
assert.ok(MUTATION_TOOLS.has('edit') && MUTATION_TOOLS.has('write'), 'mutation tool set must include edit/write');

// 2. Known-case path evidence: entitlements must reach the account-data gate.
const entitlementsHits = matchPathEvidence(index, ['IosApp/IosApp.entitlements']);
assert.ok(
  entitlementsHits.has('ios-account-data-model-gate'),
  `entitlements path should prefilter ios-account-data-model-gate, got ${[...entitlementsHits]}`,
);

// 3. Parity with the canonical glob matcher: node-level hits (any pattern
// of the node may match, mirroring matchSignals' `.some()` semantics) must be
// identical between the cached fast index and the canonical matcher.
const probePaths = [
  'IosApp/IosApp.entitlements', 'IosApp/Persistence.swift', 'src/main.ts', 'a/b/c.tsx',
  'Package.swift', 'ios/View.swift', 'wrangler.toml', 'supabase/migrations/1.sql',
  'assets/logo.png', 'README.md', 'deep/nested/dir/file.docx', 'game/project.godot',
  '.build/debug/bin', 'dist/bundle.js',
];
for (const node of registry.hooks) {
  if (!(node.pathPatterns || []).length) continue;
  const canonical = probePaths.filter((candidate) =>
    (node.pathPatterns || []).some((pattern) => {
      try { return globToRegExp(pattern).test(candidate); } catch { return false; }
    }));
  const fast = probePaths.filter((candidate) => matchPathEvidence(index, [candidate]).has(node.id));
  assert.deepEqual(
    fast.sort(), canonical.sort(),
    `path parity drift for ${node.id}`,
  );
}

// 4. Command evidence (case-insensitive regex semantics).
const simctlHits = matchCommandEvidence(index, 'xcrun SimCTL boot booted-device');
assert.ok(simctlHits.has('idle-resource-maintenance'), `simctl command should prefilter idle-resource-maintenance, got ${[...simctlHits]}`);
assert.ok(matchCommandEvidence(index, '').size === 0, 'empty command must not match');

// 5. Dormant catalog events mapped by PI_EVENT_MAP resolve to real nodes.
const mappedEvents = PI_EVENT_MAP.map((entry) => entry.catalogEvent);
assert.deepEqual(mappedEvents, ['before_edit', 'after_code_change', 'on_failure'], 'M1 maps exactly the three generic lifecycle events');
assert.ok(nodesForEvent(index, 'after_code_change').has('code-health-change'), 'after_code_change must resolve code-health-change');
assert.ok(nodesForEvent(index, 'on_failure').has('failure-root-cause'), 'on_failure must resolve failure-root-cause');
assert.ok(nodesForEvent(index, 'before_edit').has('before-edit-route'), 'before_edit must resolve before-edit-route');

// 6. Tool-input path extraction.
assert.deepEqual(extractToolPaths('edit', { path: 'IosApp/IosApp.entitlements', edits: [{ oldText: 'a', newText: 'b' }] }), ['IosApp/IosApp.entitlements']);
assert.deepEqual(extractToolPaths('write', { path: 'src/new.swift', content: 'x' }), ['src/new.swift']);
const bashPaths = extractToolPaths('bash', { command: 'git add IosApp/Info.plist && xcodebuild -project App' });
assert.ok(bashPaths.includes('IosApp/Info.plist'), `bash token extraction should find Info.plist, got ${bashPaths}`);
assert.ok(extractToolPaths('bash', { command: 'curl https://example.com/a/b' }).length === 0, 'URLs must not be treated as repo paths');
assert.ok(extractToolPaths('read', { path: 'notes about prose with spaces' }).length === 0, 'prose must not be treated as paths');
assert.deepEqual(
  normalizeRepoRelativePaths(['/work/repo/src/main.ts', '/work/outside.ts'], { repoRoot: '/work/repo', cwd: '/work/repo' }),
  ['src/main.ts'],
  'absolute POSIX paths must normalize inside the active repository and reject outside paths',
);
assert.deepEqual(
  normalizeRepoRelativePaths(['C:\\work\\repo\\src\\main.ts', 'C:\\work\\outside.ts'], { repoRoot: 'C:\\work\\repo', cwd: 'C:\\work\\repo' }),
  ['src/main.ts'],
  'absolute Windows paths must normalize inside the active repository and reject outside paths',
);

// 7. Fast-path budget aligned with the M1 acceptance criterion: one
// tool_call batch (extractToolPaths caps at 16 paths) must stay under 5ms.
const batchPaths = Array.from({ length: 16 }, (_, i) => `src/module${i}/file${i % 7}.swift`);
const started = process.hrtime.bigint();
const iterations = 200;
for (let i = 0; i < iterations; i += 1) matchPathEvidence(index, batchPaths);
const perBatchMs = Number(process.hrtime.bigint() - started) / 1e6 / iterations;
assert.ok(perBatchMs < 5, `fast path budget exceeded: ${perBatchMs.toFixed(3)}ms per 16-path batch`);
console.log(`  perf: 16-path tool_call batch against ${fastIndexNodeCount(index)} nodes averages ${perBatchMs.toFixed(3)}ms`);

// 8. Integration: evidence flows through the REAL routing core into the
// sticky block. This is the M1 acceptance chain without a live Pi session.
const realQuery = ({ prompt, relPaths, command, events }) => {
  const { result } = executeRoutingQuery({
    repo,
    prompt,
    relPaths,
    command,
    events,
    maxRoutes: undefined,
    facts: {},
  });
  return compactRoutingResult(result);
};
const render = (sticky) => [
  sticky.routes.map((route) => `SELECT ${route.id}`).join('\n'),
  sticky.requiredReads.length ? `Read in dependency order: ${sticky.requiredReads.join(', ')}` : '',
].filter(Boolean).join('\n');
const machine = createRouteStateMachine({ query: realQuery, render });

// Turn-start receipt seeds the selected set. The prompt deliberately lacks
// iOS/login signals so the account-data gate is NOT prompt-routed — this is
// the M1 premise: only mid-task evidence can reach it.
const m1Prompt = '把这个页面收尾，继续于下去';
const turnReceipt = realQuery({ prompt: m1Prompt, relPaths: [], command: '', events: [] });
machine.noteTurnReceipt(m1Prompt, turnReceipt);
assert.ok(machine.status().selectedCount > 0, 'turn receipt should register selected routes');
assert.ok(
  !machine.status().stickyRoutes.includes('ios-account-data-model-gate')
    && !(turnReceipt.routes || []).some((route) => route.id === 'ios-account-data-model-gate'),
  'premise: the vague prompt must not route the account-data gate',
);
assert.equal(machine.status().stickyActive, false, 'no sticky block before evidence');

// Mid-task mutation evidence triggers the requery through the real core.
const scheduled = machine.observeEvidence({
  relPaths: ['IosApp/IosApp.entitlements'],
  command: '',
  events: [],
  candidates: matchPathEvidence(index, ['IosApp/IosApp.entitlements']),
});
assert.ok(scheduled, 'novel unselected evidence must schedule a requery');
await new Promise((resolve) => setImmediate(resolve));
await new Promise((resolve) => setImmediate(resolve));
const status = machine.status();
assert.ok(status.requeryCount >= 1, `evidence requery should have run, status=${JSON.stringify(status)}`);
assert.ok(
  status.stickyRoutes.includes('ios-account-data-model-gate'),
  `sticky routes should include the gate, got ${status.stickyRoutes}`,
);
const block = machine.stickyBlock();
assert.ok(block.startsWith('<devrules-evidence-routing'), 'sticky block carries the marker');
assert.ok(block.includes('ios-account-data-model-gate'), 'sticky block names the route');
assert.ok(block.includes('Read in dependency order:'), 'sticky block lists required reads');

// Repeat evidence must not requery (already queried + selected).
const rescheduled = machine.observeEvidence({
  relPaths: ['IosApp/IosApp.entitlements'],
  command: '',
  events: [],
  candidates: matchPathEvidence(index, ['IosApp/IosApp.entitlements']),
});
assert.equal(rescheduled, false, 'already-selected evidence must not requery');
const requeryCountAfterRepeat = machine.status().requeryCount;

// 9. messagesPatch replaces instead of duplicating and appends at the tail.
const firstPatch = machine.messagesPatch([{ role: 'user', content: 'hi' }]);
assert.ok(firstPatch.messages.length === 2 && firstPatch.messages[1].content === block, 'patch appends the sticky block at the tail');
const secondPatch = machine.messagesPatch(firstPatch.messages);
assert.ok(secondPatch.messages.length === 2, 'patch replaces the previous sticky message instead of duplicating');
assert.deepEqual(
  secondPatch.messages.filter((message) => message.content.startsWith('<devrules-evidence-routing')).length,
  1,
  'exactly one sticky message survives a re-patch',
);

// 10. Lifecycle event evidence (on_failure) flows through the same machine.
machine.observeEvidence({
  relPaths: [],
  command: '',
  events: ['on_failure'],
  candidates: nodesForEvent(index, 'on_failure'),
});
assert.equal((await machine.drain()).status, 'pass');
assert.ok(machine.status().requeryCount > requeryCountAfterRepeat, 'on_failure event evidence must trigger its own requery');

// 11. A transient query failure keeps evidence eligible for the next observed
// turn instead of permanently consuming the path.
let transientCalls = 0;
const transientMachine = createRouteStateMachine({
  query: async () => {
    transientCalls += 1;
    if (transientCalls === 1) throw new Error('temporary routing outage');
    return { receiptId: 'retry-ok', routes: [{ id: 'retry-route' }], requiredReads: ['workflows/code-change.md'] };
  },
  render,
});
transientMachine.noteTurnReceipt('retry task', { routes: [] }, { scopeKey: '/repo-a', reset: true });
assert.equal(transientMachine.observeEvidence({ relPaths: ['src/a.ts'], candidates: new Set(['retry-route']) }), true);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(transientMachine.observeEvidence({ relPaths: ['src/a.ts'], candidates: new Set(['retry-route']) }), true, 'failed evidence must be retryable');
await new Promise((resolve) => setImmediate(resolve));
assert.equal(transientCalls, 2);
assert.deepEqual(transientMachine.status().stickyRoutes, ['retry-route']);

// 12. A new session/repository scope must not inherit route suppression or a
// sticky block from the previous task.
transientMachine.noteTurnReceipt('new task', { routes: [] }, { scopeKey: '/repo-b', reset: true });
assert.equal(transientMachine.status().selectedCount, 0);
assert.equal(transientMachine.status().stickyActive, false);
assert.equal(
  transientMachine.observeEvidence({ relPaths: ['src/a.ts'], candidates: new Set(['retry-route']) }),
  true,
  'the same evidence must be eligible in a new scope',
);

// 13. A new turn in the same repository replaces prompt-selected suppression;
// only routes retained in sticky evidence remain selected across turns.
const multiTurnMachine = createRouteStateMachine({
  query: async () => ({ receiptId: 'rerouted', routes: [{ id: 'previous-prompt-route' }], requiredReads: [] }),
  render,
});
multiTurnMachine.noteTurnReceipt('first task', { routes: [{ id: 'previous-prompt-route' }] }, { scopeKey: '/repo' });
assert.equal(multiTurnMachine.status().selectedCount, 1);
multiTurnMachine.noteTurnReceipt('different task', { routes: [] }, { scopeKey: '/repo' });
assert.equal(multiTurnMachine.status().selectedCount, 0, 'stale prompt routes must not suppress later evidence');
assert.equal(
  multiTurnMachine.observeEvidence({ relPaths: ['src/new.ts'], candidates: new Set(['previous-prompt-route']) }),
  true,
  'same-repository later turns must be able to reactivate a previously prompt-selected route',
);
await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual(multiTurnMachine.status().stickyRoutes, ['previous-prompt-route']);

// 14. A receipt that resolves after its scope was reset must be discarded.
let releaseStaleQuery;
const staleMachine = createRouteStateMachine({
  query: () => new Promise((resolve) => { releaseStaleQuery = resolve; }),
  render,
});
staleMachine.noteTurnReceipt('old task', { routes: [] }, { scopeKey: '/repo-old', reset: true });
staleMachine.observeEvidence({ relPaths: ['src/old.ts'], candidates: new Set(['old-route']) });
await new Promise((resolve) => setImmediate(resolve));
staleMachine.noteTurnReceipt('new task', { routes: [] }, { scopeKey: '/repo-new', reset: true });
releaseStaleQuery({ receiptId: 'stale', routes: [{ id: 'old-route' }], requiredReads: ['old.md'] });
await new Promise((resolve) => setImmediate(resolve));
assert.equal(staleMachine.status().stickyActive, false, 'an in-flight receipt from the previous scope must not reactivate sticky guidance');

// 15. One-shot finalization waits for the last scheduled receipt and reports a
// bounded degraded result when a query cannot settle in time.
let releaseFinalQuery;
const finalMachine = createRouteStateMachine({
  query: () => new Promise((resolve) => { releaseFinalQuery = resolve; }),
  render,
});
finalMachine.noteTurnReceipt('final task', { routes: [] }, { scopeKey: '/repo-final', reset: true });
finalMachine.observeEvidence({ relPaths: ['src/final.ts'], candidates: new Set(['final-route']) });
await new Promise((resolve) => setImmediate(resolve));
assert.equal((await finalMachine.drain({ timeoutMs: 5 })).status, 'degraded');
releaseFinalQuery({ receiptId: 'final', routes: [{ id: 'final-route' }], requiredReads: [] });
assert.equal((await finalMachine.drain({ timeoutMs: 100 })).status, 'pass');
assert.deepEqual(finalMachine.status().stickyRoutes, ['final-route']);

console.log(`  integration: entitlements evidence routed ${status.stickyRoutes.join(', ')}`);
console.log('pi-routing-fast-match-selftest: all assertions passed');
