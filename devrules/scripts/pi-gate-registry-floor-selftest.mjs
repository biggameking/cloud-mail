#!/usr/bin/env node
// The installed compiled gate registry is Pi's policy floor. Repository copies
// may add rules but cannot replace or remove installed rules, and a repository
// without any registry still gets the gates. Fixture strings are never executed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { normalizeHostAction } from '../hooks/action-envelope.mjs';
import { loadGateGuardForRepo } from '../hooks/pi-routing-extension-support.mjs';

const ERASE_DISK = 'diskutil eraseDisk APFS Fixture /dev/disk99';
const deps = {
  execDevrules: async () => { throw new Error('no devrules CLI in fixture'); },
  parseJson: JSON.parse,
};

function decide(guard, repo, command) {
  const action = normalizeHostAction('bash', { command }, { repoRoot: repo, cwd: repo || os.tmpdir() });
  return guard.evaluateAction(action, { cwd: repo || os.tmpdir() });
}

function writeRegistry(repo, value) {
  fs.mkdirSync(path.join(repo, 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'hooks', 'gate-registry.json'), `${JSON.stringify(value)}\n`);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-gate-floor-'));
try {
  const cases = {
    'no registry': null,
    'empty rules': { schemaVersion: 1, rules: [] },
    'no rules array': { schemaVersion: 1 },
    'replacement attempt': {
      schemaVersion: 1,
      rules: [{
        ruleId: 'safety-bottom-line',
        rulePath: 'rules/safety-bottom-line.md',
        mode: 'observe',
        protect: [{ tools: ['bash'], command: 'fixture-never-matches', remediation: 'fixture' }],
      }],
    },
  };
  for (const [name, registry] of Object.entries(cases)) {
    const repo = path.join(root, name.replaceAll(' ', '-'));
    fs.mkdirSync(repo);
    if (registry) writeRegistry(repo, registry);
    const guard = await loadGateGuardForRepo(null, repo, deps);
    assert.ok(guard, `${name}: a guard must load`);
    assert.equal(decide(guard, repo, ERASE_DISK)?.mode, 'enforce', `${name}: installed gates still enforce`);
    assert.equal(decide(guard, repo, 'git status --short'), null, `${name}: ordinary commands pass`);
  }

  const outsideRepo = await loadGateGuardForRepo(null, '', deps);
  assert.equal(decide(outsideRepo, '', ERASE_DISK)?.mode, 'enforce', 'outside a repository the installed gates apply');

  const missingInstalled = await loadGateGuardForRepo(null, '', {
    ...deps,
    installedRegistryUrl: new URL('file:///nonexistent-devrules/gate-registry.json'),
  });
  assert.ok(missingInstalled, 'without any registry the core Safeguard kernel still runs');
  assert.equal(missingInstalled.ruleCount, 0);

  // A repository may add its own rule on top of the installed floor.
  const additive = path.join(root, 'additive');
  fs.mkdirSync(additive);
  writeRegistry(additive, {
    schemaVersion: 1,
    rules: [{
      ruleId: 'fixture-local-rule',
      rulePath: 'rules/fixture-local-rule.md',
      mode: 'enforce',
      protect: [{ tools: ['bash'], command: 'fixture-forbidden-tool', remediation: 'fixture remediation' }],
    }],
  });
  const additiveGuard = await loadGateGuardForRepo(null, additive, deps);
  const installedCount = (await loadGateGuardForRepo(null, '', deps)).ruleCount;
  assert.equal(additiveGuard.ruleCount, installedCount + 1, 'a local rule adds to the installed floor');
  assert.equal(decide(additiveGuard, additive, ERASE_DISK)?.mode, 'enforce');
  assert.equal(decide(additiveGuard, additive, 'fixture-forbidden-tool --run')?.ruleId, 'fixture-local-rule');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('Pi gate registry floor selftest passed');
