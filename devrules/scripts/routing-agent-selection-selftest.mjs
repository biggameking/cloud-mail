#!/usr/bin/env node
// Behavior: generated leaf cards, Agent leaf selection recorded in the route
// receipt, bounded card injection for uncertain/unresolved prompt routing, the
// opt-in shadow log, and the replay benchmark that compares both approaches.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  compactWhen,
  formatLeafCardAdvisory,
  LEAF_CARD_INJECT_BYTES,
} from '../hooks/fractal-routing-cards.mjs';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { buildContext } from '../hooks/codex-global-code-health-context.mjs';
import {
  auditRoutingCatalog,
  compileLeafCards,
  compileRoutingCatalog,
  loadRoutingCatalog,
} from './devrules-lib/routing-catalog.mjs';
import { executeRoutingQuery, parseRoutingArgs } from './devrules-lib/routing-command.mjs';
import { ROUTING_SHADOW_LOG_ENV, summarizeRoutingShadowLog } from './devrules-lib/routing-shadow-log.mjs';
import { buildSelectionTasks, scoreSelections } from './routing-selection-benchmark.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-agent-selection-'));
const ids = (routes) => routes.map(({ id }) => id);

try {
  // Cards: one per domain, one line per leaf with its id and primary target,
  // and a small fraction of the manifest they replace.
  const catalog = await loadRoutingCatalog(root);
  const cards = compileLeafCards(catalog);
  assert.equal(cards.length, catalog.domains.length);
  let cardBytes = 0;
  let manifestBytes = 0;
  for (const domain of catalog.domains) {
    const card = cards.find(({ relPath }) => relPath === `routing/cards/${domain.id}.md`);
    const lines = card.content.split('\n').filter((line) => line.startsWith('- '));
    const leaves = catalog.nodes.filter((node) => node.domain === domain.id);
    assert.equal(lines.length, leaves.length, `${domain.id} card must list every leaf once`);
    for (const leaf of leaves) assert.ok(lines.some((line) => line.startsWith(`- ${leaf.id}`)), leaf.id);
    cardBytes += Buffer.byteLength(card.content);
    manifestBytes += (await fs.stat(path.join(root, domain.manifest))).size;
    assert.ok(Buffer.byteLength(card.content) <= 6_500, `${domain.id} card must stay compact`);
    assert.equal(await fs.readFile(path.join(root, card.relPath), 'utf8'), card.content, `${card.relPath} is stale`);
  }
  assert.ok(cardBytes * 10 < manifestBytes, `cards ${cardBytes}B must stay under a tenth of manifests ${manifestBytes}B`);
  assert.match(cards.find(({ relPath }) => relPath.endsWith('/operations-release.md')).content,
    /- release-readiness \[protected\]: .+ → workflows\/release\.md/);
  assert.equal(compactWhen('Short. Second sentence.'), 'Short');
  assert.ok(compactWhen('x '.repeat(200)).length <= 101);

  // The audit fails a stale or orphan card and compile --apply repairs both.
  await fs.cp(path.join(root, 'routing'), path.join(temp, 'routing'), { recursive: true });
  await fs.mkdir(path.join(temp, 'hooks'), { recursive: true });
  await fs.copyFile(path.join(root, 'hooks', 'hooks.json'), path.join(temp, 'hooks', 'hooks.json'));
  assert.equal((await auditRoutingCatalog(temp)).status, 'pass');
  await fs.appendFile(path.join(temp, 'routing', 'cards', 'trading-domain.md'), 'hand edit\n');
  await fs.writeFile(path.join(temp, 'routing', 'cards', 'retired-domain.md'), '# retired\n');
  const stale = await auditRoutingCatalog(temp);
  assert.equal(stale.status, 'error');
  assert.equal(stale.leafCardsCurrent, false);
  assert.ok(stale.issues.some((issue) => issue.startsWith('routing/cards/trading-domain.md is stale')));
  assert.ok(stale.issues.some((issue) => issue.startsWith('routing/cards/retired-domain.md has no routing domain')));
  await compileRoutingCatalog(temp, { apply: true });
  assert.equal((await auditRoutingCatalog(temp)).status, 'pass');

  // Lexical mode without a choice is unchanged: no selection record, no cards.
  const functionalBug = '修复登录页按钮点击没反应的bug';
  const lexical = routeFractalContext(root, { prompt: functionalBug });
  assert.deepEqual(ids(lexical.routes), ['before-edit-route', 'failure-root-cause']);
  assert.equal(lexical.receipt.assessment.status, 'direct');
  assert.equal(lexical.receipt.agentSelection, null);
  assert.equal(lexical.leafCards, undefined);

  // Hint mode turns prompt-regex matches into hints and asks for a choice.
  const hinted = routeFractalContext(root, { prompt: functionalBug, promptSelection: 'hint' });
  assert.deepEqual(hinted.routes, []);
  assert.deepEqual(hinted.receipt.assessment, { status: 'uncertain', reason: 'agent-selection-required', advisory: true });
  assert.deepEqual(hinted.receipt.agentSelection.hints.map(({ id }) => id), ['before-edit-route', 'failure-root-cause']);
  assert.equal(hinted.receipt.leafCards.domains[0], 'core-engineering');
  assert.ok(hinted.receipt.leafCards.bytes <= LEAF_CARD_INJECT_BYTES || hinted.receipt.leafCards.injected.length === 1);

  // An Agent choice replaces prompt-regex selection, keeps the chosen leaf's
  // obligations identical to the lexical route, and records the comparison.
  const chosen = routeFractalContext(root, { prompt: functionalBug, selectedRoutes: ['failure-root-cause'] });
  assert.deepEqual(ids(chosen.routes), ['failure-root-cause']);
  const lexicalRoute = lexical.routes.find(({ id }) => id === 'failure-root-cause');
  const { hit: chosenHit, ...chosenObligations } = chosen.routes[0];
  const { hit: lexicalHit, ...lexicalObligations } = lexicalRoute;
  assert.deepEqual(chosenObligations, lexicalObligations);
  assert.equal(chosenHit, 'prompt,outcome-phase,agent-selected');
  assert.equal(chosen.receipt.assessment.reason, 'agent-selected');
  assert.equal(chosen.receipt.agentSelection.agreement, 'disagree');
  assert.deepEqual(chosen.receipt.agentSelection.removed, ['before-edit-route']);
  assert.equal(chosen.leafCards, undefined);

  // A chosen leaf outside the gated domains is loaded with its dependencies;
  // an unknown id stays visible as uncertainty instead of vanishing.
  const crossDomain = routeFractalContext(root, { prompt: functionalBug, selectedRoutes: ['release-readiness', 'no-such-leaf'] });
  assert.ok(ids(crossDomain.routes).includes('release-readiness'));
  assert.deepEqual(crossDomain.receipt.agentSelection.unknown, ['no-such-leaf']);
  assert.equal(crossDomain.receipt.assessment.reason, 'unknown-agent-selection');

  // Hard signals keep selecting in hint mode and survive `--select none`.
  const release = routeFractalContext(root, { prompt: 'Prepare and publish the next stable release.', promptSelection: 'hint', selectedRoutes: ['none'] });
  assert.ok(ids(release.routes).includes('release-readiness'), 'explicit protected invocation stays hard');
  const pathRoute = routeFractalContext(root, { relPaths: ['routing/domains/core-engineering.json'], promptSelection: 'hint', selectedRoutes: ['none'] });
  assert.ok(pathRoute.routes.length > 0, 'a path signal stays hard');
  assert.ok(pathRoute.receipt.agentSelection.hardSelected.length > 0);
  const none = routeFractalContext(root, { prompt: '今天的天气怎么样？', selectedRoutes: ['none'] });
  assert.deepEqual(none.routes, []);
  assert.equal(none.receipt.assessment.reason, 'agent-selected-none');

  // Lexical unresolved prompt routing injects the candidate domain's card.
  const unresolved = routeFractalContext(root, { prompt: '继续写这部长篇小说的下一章。', recoveryMode: 'on-anomaly' });
  assert.equal(unresolved.receipt.assessment.status, 'unresolved');
  assert.deepEqual(unresolved.receipt.leafCards.injected, ['content-localization']);
  const advisory = formatLeafCardAdvisory(unresolved.leafCards);
  assert.match(advisory, /--select <leaf-id>/);
  assert.match(advisory, /^- personal-voice-writing: /m);
  assert.match(buildContext(root, '继续写这部长篇小说的下一章。'), /Leaf cards \(content-localization\)/);
  assert.doesNotMatch(buildContext(root, functionalBug), /Leaf cards/);

  // CLI: --select is validated, bound into the compact receipt, and the shadow
  // log is written only after device opt-in and never contains prompt text.
  assert.throws(() => parseRoutingArgs(['--repo', root, '--select', 'Bad Id']), /--select/);
  assert.throws(() => parseRoutingArgs(['--repo', root, '--prompt-selection', 'semantic']), /--prompt-selection/);
  const logPath = path.join(temp, 'shadow', 'routing.jsonl');
  const args = parseRoutingArgs(['--repo', root, '--prompt', functionalBug, '--select', 'failure-root-cause']);
  executeRoutingQuery({ ...args, shadowEnv: {} });
  await assert.rejects(fs.access(logPath));
  executeRoutingQuery({ ...args, shadowEnv: { [ROUTING_SHADOW_LOG_ENV]: logPath } });
  executeRoutingQuery({ ...parseRoutingArgs(['--repo', root, '--prompt', functionalBug]), shadowEnv: { [ROUTING_SHADOW_LOG_ENV]: logPath } });
  const logText = await fs.readFile(logPath, 'utf8');
  assert.equal(logText.trim().split('\n').length, 1, 'only an Agent choice is logged');
  assert.ok(!logText.includes('登录'), 'the shadow log never stores prompt text');
  const summary = summarizeRoutingShadowLog(logText);
  assert.deepEqual([summary.records, summary.disagree], [1, 1]);
  assert.deepEqual(summary.removedByAgent, [{ id: 'before-edit-route', count: 1 }]);

  // Benchmark: tasks carry no labels, and an Agent that echoes the regex
  // hints reproduces the lexical router exactly on the whole corpus.
  const tasks = buildSelectionTasks(root);
  assert.ok(tasks.tasks.every((task) => !('mustInclude' in task) && !('mustExclude' in task)));
  const echo = Object.fromEntries(tasks.tasks.map(({ id, hints }) => [id, hints]));
  const report = scoreSelections(root, { selections: echo });
  assert.equal(report.disagreementCount, 0);
  assert.deepEqual(report.agent, report.lexical);
  assert.equal(report.matchesOrBeats, true);
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

console.log('routing agent selection selftest: PASS');
