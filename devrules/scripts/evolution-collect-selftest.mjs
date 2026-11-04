#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { commandEvolutionCollect } from './devrules-lib/memory-evolution.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-evolution-collect-'));
const workspace = path.join(tempRoot, 'workspace');
const templateRoot = path.join(tempRoot, 'template');
const fingerprint = 'problem-network-vpn';

function suggestion(candidateId) {
  return `# Evolution Suggestions

<!-- DEVRULES:RETROSPECTIVE-CANDIDATE:${candidateId} -->
<!-- DEVRULES:EVOLUTION-METADATA:{"schemaVersion":1,"candidateId":"${candidateId}","problemFingerprint":"${fingerprint}","category":"failure","theme":"git-release","signature":"network-vpn"} -->
## Candidate

- Suggested template change: Check VPN state before changing code.
`;
}

function debugSuggestion(candidateId) {
  return `# Evolution Suggestions

<!-- DEVRULES:DEBUG-CANDIDATE:${candidateId} -->
<!-- DEVRULES:EVOLUTION-METADATA:{"schemaVersion":1,"candidateId":"${candidateId}","problemFingerprint":"${fingerprint}","category":"failure","theme":"debug-experience","signature":"network-vpn"} -->
## Debug candidate

- Suggested template change: Search confirmed local cases before changing code.
`;
}

async function createRepo(name, remote, content) {
  const repo = path.join(workspace, name);
  await fs.mkdir(path.join(repo, '.git'), { recursive: true });
  await fs.writeFile(path.join(repo, '.git', 'config'), `[remote "origin"]\n\turl = ${remote}\n`);
  await fs.mkdir(path.join(repo, 'devrules', 'memory'), { recursive: true });
  await fs.writeFile(path.join(repo, 'devrules', 'memory', 'evolution-suggestions.md'), content);
  return repo;
}

try {
  await fs.mkdir(path.join(templateRoot, 'memory'), { recursive: true });
  await fs.writeFile(
    path.join(templateRoot, 'memory', 'evolution-suggestions.md'),
    '# Template Evolution Suggestions\n',
  );
  await createRepo(
    'alpha',
    'https://example.invalid/owner/alpha.git',
    `${suggestion('candidate-a')}\n${suggestion('candidate-a-duplicate')}`,
  );
  await createRepo(
    'beta',
    'https://example.invalid/owner/beta.git',
    suggestion('candidate-b'),
  );
  await createRepo(
    'gamma',
    'https://example.invalid/owner/gamma.git',
    debugSuggestion('debug-candidate-c'),
  );

  const result = await commandEvolutionCollect({
    'data-dir': path.join(tempRoot, 'evolution-queue'),
    root: workspace,
    recursive: true,
    apply: true,
    json: true,
  }, { templateRoot });
  assert.equal(result.deduplicatedProblemCount, 1);
  assert.equal(result.collectedCount, 3);
  const collected = await fs.readFile(
    path.join(templateRoot, 'memory', 'evolution-suggestions.md'),
    'utf8',
  );
  assert.equal((collected.match(new RegExp(`## Problem ${fingerprint}`, 'g')) || []).length, 1);
  assert.match(collected, /Independent project evidence: 3/);
  assert.doesNotMatch(collected, new RegExp(tempRoot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(collected, /Source:\s*\//);

  const before = collected;
  await commandEvolutionCollect({
    'data-dir': path.join(tempRoot, 'evolution-queue'),
    root: workspace,
    recursive: true,
    apply: true,
    json: true,
  }, { templateRoot });
  assert.equal(
    await fs.readFile(path.join(templateRoot, 'memory', 'evolution-suggestions.md'), 'utf8'),
    before,
  );
  const suggestionPath = path.join(templateRoot, 'memory', 'evolution-suggestions.md');
  const manual = '\n## External audit\n\nKeep this reviewed candidate verbatim.\n';
  await fs.writeFile(suggestionPath, `# Suggestions\n<!-- DEVRULES:COLLECTED-EVOLUTION-START -->${manual}<!-- DEVRULES:COLLECTED-EVOLUTION-END -->\n`);
  const retained = await commandEvolutionCollect({ 'data-dir': path.join(tempRoot, 'evolution-queue'), root: workspace, apply: true, json: true }, { templateRoot });
  assert.equal(retained.retainedPriorContent, true);
  const afterRetain = await fs.readFile(suggestionPath, 'utf8');
  assert.ok(afterRetain.includes(manual), 'collection must not erase manually supplied audit candidates');
  await commandEvolutionCollect({ 'data-dir': path.join(tempRoot, 'evolution-queue'), root: workspace, apply: true, json: true }, { templateRoot });
  assert.equal(await fs.readFile(suggestionPath, 'utf8'), afterRetain, 'preservation must be idempotent');
  const edited = afterRetain.replace('Independent project evidence: 3', 'Independent project evidence: 3 (human note)');
  await fs.writeFile(suggestionPath, edited);
  const drift = await commandEvolutionCollect({ 'data-dir': path.join(tempRoot, 'evolution-queue'), root: workspace, apply: true, json: true }, { templateRoot });
  assert.equal(drift.retainedPriorContent, true);
  assert.match(await fs.readFile(suggestionPath, 'utf8'), /\(human note\)/, 'edited generated content remains recoverable');
  console.log('evolution collect selftest: PASS');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
