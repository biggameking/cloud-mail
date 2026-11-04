#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ensureMemory } from './devrules-lib/instance-bootstrap.mjs';
import {
  PROJECT_TRUTH_CANDIDATES_END,
  PROJECT_TRUTH_CANDIDATES_START,
  PROJECT_TRUTH_END,
  PROJECT_TRUTH_START,
  parseProjectTruthLedger,
} from './devrules-lib/project-truth.mjs';
import { REQUIRED_MEMORY } from './devrules-lib/repo-init-assets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => fs.readFile(path.join(root, relativePath), 'utf8');
const noHistoryOptions = {
  historyBootstrap: false,
  projectContextProvider: async () => ({
    status: 'not-run',
    lastCompletedRunAt: null,
    summary: {},
    evidence: [],
  }),
};

const [
  rule,
  lifecycle,
  memoryGovernance,
  feedbackWorkflow,
  ledgerTemplate,
  instanceTemplate,
  currentTruth,
  routingText,
] = await Promise.all([
  read('rules/project-truth-continuity.md'),
  read('workflows/product-development-lifecycle.md'),
  read('rules/memory-governance.md'),
  read('workflows/devrules-feedback-update.md'),
  read('templates/devrules/project-truth.md'),
  read('templates/devrules/devrules-instance.md'),
  read('memory/project-truth.md'),
  read('routing/domains/product-design.json'),
]);

const normalizedRule = rule.replace(/\s+/gu, ' ');

assert.match(normalizedRule, /enforcement:\s*advisory/);
assert.match(normalizedRule, /compact product anchor and\s+trustworthy unmet requirements/i);
assert.match(normalizedRule, /rigid state machine[\s\S]*numeric\s+drift threshold[\s\S]*fixed retry quota/i);
assert.match(normalizedRule, /Initiative anchor[\s\S]*Phase goal[\s\S]*Work plan/i);
assert.match(normalizedRule, /micro-adjust the phase goal[\s\S]*traceable to the initiative anchor/i);
assert.match(normalizedRule, /Conversation automation[\s\S]*grants no project authority/i);
assert.match(normalizedRule, /external facts[\s\S]*local-only data[\s\S]*causal constraints/i);
assert.match(normalizedRule, /Legacy `product-intent\.md` is migration evidence/i);
assert.match(normalizedRule, /Code existence[\s\S]*is not sufficient/i);
assert.match(normalizedRule, /Human or owner participation[\s\S]*protected external[\s\S]*material product choices/i);
assert.match(normalizedRule, /semantic warning signs, not fixed counters/i);
assert.match(normalizedRule, /do not automatically turn the conflict into a\s+user checkpoint/i);
assert.match(
  rule,
  /current approved evidence yields one coherent answer[\s\S]*update or supersede affected long-lived sources[\s\S]*resume dependent implementation/i,
);
assert.match(normalizedRule, /product-owner input is needed only when[\s\S]*material product choice/i);

assert.match(lifecycle, /rules\/project-truth-continuity\.md/);
assert.match(memoryGovernance, /memory\/project-truth\.md/);
assert.match(memoryGovernance, /private conversation indexes remain outside Git/i);
assert.match(feedbackWorkflow, /direct requirement\/correction[\s\S]*memory\/project-truth\.md/i);
assert.match(ledgerTemplate, /source of truth/i);
assert.match(ledgerTemplate, /ownership:\s*seed/);
assert.match(ledgerTemplate, /external-fact[\s\S]*observed-fact/);
assert.match(ledgerTemplate, /unresolved core-source conflicts[\s\S]*Highest-priority gaps/i);
assert.match(instanceTemplate, /project-truth\.md/);
assert.match(currentTruth, /PT-001/);
assert.match(currentTruth, /each accepted real macro phase hands compact accepted state to a fresh task/i);
assert.match(currentTruth, /Same-task continuation, in-place compaction, and recovery handoff are strategies only inside the current phase/i);
assert.equal(parseProjectTruthLedger(currentTruth).issues.length, 0);

const routing = JSON.parse(routingText);
const lifecycleRoute = routing.nodes.find(({ id }) => id === 'product-development-lifecycle');
assert(
  lifecycleRoute?.read.some(({ target }) => target === 'devrules/rules/project-truth-continuity.md'),
  'product lifecycle route must load project truth continuity guidance',
);
assert(REQUIRED_MEMORY.includes('project-truth.md'));
assert(!REQUIRED_MEMORY.includes('product-intent.md'));

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-truth-'));
try {
  const firstActions = [];
  await ensureMemory(repo, ['src'], [], [], ['javascript'], true, firstActions, noHistoryOptions);

  const truthPath = path.join(repo, 'devrules', 'memory', 'project-truth.md');
  const initialized = await fs.readFile(truthPath, 'utf8');
  assert.match(initialized, /^# Project Truth/m);
  assert.match(initialized, /not a transcript/i);
  assert.match(initialized, new RegExp(PROJECT_TRUTH_START));
  assert.match(initialized, new RegExp(PROJECT_TRUTH_END));
  assert(
    firstActions.some((action) => action.path === truthPath && action.action === 'write'),
    'initialization must create project-truth.md',
  );

  const projectOwned = `# Project Truth

Project-owned truth text must survive initialization repair.
`;
  await fs.writeFile(truthPath, projectOwned, 'utf8');
  const secondActions = [];
  await ensureMemory(repo, ['src'], [], [], ['javascript'], true, secondActions, noHistoryOptions);
  const repaired = await fs.readFile(truthPath, 'utf8');
  assert.equal(repaired.startsWith(projectOwned.trimEnd()), true);
  assert.equal(repaired.split(PROJECT_TRUTH_CANDIDATES_START).length - 1, 1);
  assert.equal(repaired.split(PROJECT_TRUTH_CANDIDATES_END).length - 1, 1);
  assert(
    secondActions.some((action) => action.path === truthPath && action.action === 'write'),
    'repair must preserve project-owned truth while adding the managed candidate inbox',
  );

  const migrationRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-truth-migration-'));
  try {
    const legacyPath = path.join(migrationRepo, 'devrules', 'memory', 'product-intent.md');
    await fs.mkdir(path.dirname(legacyPath), { recursive: true });
    const legacy = '# Product Intent Ledger\n\nOwner-only database migration reason must survive.\n';
    await fs.writeFile(legacyPath, legacy, 'utf8');
    const migrationActions = [];
    await ensureMemory(migrationRepo, [], [], [], [], true, migrationActions, noHistoryOptions);
    const migrated = await fs.readFile(
      path.join(migrationRepo, 'devrules', 'memory', 'project-truth.md'),
      'utf8',
    );
    assert.match(migrated, /Legacy Product Intent Import/);
    assert(migrated.includes(legacy.trim()), 'legacy product intent must be preserved losslessly');
    assert.equal(await fs.readFile(legacyPath, 'utf8'), legacy, 'legacy source must not be deleted or rewritten');
  } finally {
    await fs.rm(migrationRepo, { recursive: true, force: true });
  }
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

console.log('project truth continuity selftest: PASS');
