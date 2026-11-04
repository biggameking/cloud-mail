#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runResidentAudit } from './devrules-lib/resident/audit.mjs';
import { residentPaths } from './devrules-lib/resident/contract.mjs';
import { loadEscalations, openEscalations } from './devrules-lib/resident/escalations.mjs';
import { loadResidentState, saveResidentState } from './devrules-lib/resident/store.mjs';
import { loadResidentPolicy } from './devrules-lib/resident/supervisor.mjs';
import { saveUnderstanding } from './devrules-lib/resident/understanding.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-audit-selftest-')));
const home = path.join(root, 'home');
const paths = residentPaths({ homeDir: home, dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
const runtimeEntry = path.join(root, 'devrules.mjs');
await fs.writeFile(runtimeEntry, '#!/usr/bin/env node\n');
await fs.mkdir(paths.configRoot, { recursive: true });
await fs.mkdir(path.dirname(paths.logPath), { recursive: true });
await loadResidentPolicy(paths);
await fs.writeFile(paths.policyPath, `${JSON.stringify({
  schemaVersion: 1, mode: 'goal-only', enabled: true, runtimeEntry,
  schedule: { intervalMinutes: 5 }, portfolio: { intervalHours: 6 },
  missions: { allowedModels: ['openai-codex/*', 'zai-coding-cn/*'], provider: 'zai-coding-cn', model: 'glm-5.3-flash', fallbackProvider: 'openai-codex', fallbackModel: 'gpt-6-luna' },
  repos: { default: 'goal-only', readOnly: [], assisted: ['alpha'], autoAssistOwned: true },
}, null, 2)}\n`, { mode: 0o600 });
await saveResidentState(paths, await loadResidentState(paths).then(({ state }) => state));
await saveUnderstanding(paths, {
  schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(),
  github: { available: true, total: 1 }, githubRepos: [], localRepos: [], missions: [],
});

const healthyRun = async (command, args) => {
  if (command === 'systemctl') return { ok: true, stdout: 'active', stderr: '' };
  if (command === 'loginctl') return { ok: true, stdout: 'Linger=yes', stderr: '' };
  if (command === 'test') return { ok: true, stdout: '', stderr: '' };
  if (command === 'bash') return { ok: true, stdout: `${JSON.stringify({ ts: new Date().toISOString() })}\n`, stderr: '' };
  return { ok: true, stdout: '', stderr: '' };
};

// -- a healthy device passes every required finding -----------------------------
{
  const audit = await runResidentAudit({ paths, run: healthyRun, alert: true });
  assert.equal(audit.status, 'pass', JSON.stringify(audit.findings));
  assert.equal(audit.healthy, true);
  assert.ok(audit.findings.every((finding) => finding.ok), JSON.stringify(audit.findings.filter((f) => !f.ok)));
}

// -- a stale tick, a dead unit and an expired credential fail the audit ---------
{
  const staleRun = async (command, args) => {
    if (command === 'systemctl' && args.includes('pi-supervisor.service')) return { ok: false, stdout: 'inactive', stderr: '' };
    if (command === 'bash') return { ok: true, stdout: `${JSON.stringify({ ts: new Date(Date.now() - 90 * 60_000).toISOString() })}\n`, stderr: '' };
    return healthyRun(command, args);
  };
  const { state } = await loadResidentState(paths);
  await saveResidentState(paths, { ...state, lastTick: { at: '', actions: 0 }, usageLimit: { at: new Date().toISOString(), until: new Date(Date.now() + 3600_000).toISOString() } });
  const audit = await runResidentAudit({ paths, run: staleRun, alert: true });
  assert.equal(audit.healthy, false);
  const failed = audit.findings.filter((finding) => !finding.ok).map((finding) => finding.id).sort();
  assert.deepEqual(failed, ['tick-freshness', 'unit:pi-supervisor', 'usage-limit'], JSON.stringify(audit.findings));
  const escalations = openEscalations((await loadEscalations(paths, { now: new Date() })).record);
  assert.equal(escalations.filter((entry) => entry.source === 'resident-audit').length, 1, 'one deduplicated alert is filed');
  const again = await runResidentAudit({ paths, run: staleRun, alert: true });
  assert.equal(again.alert, true);
  const after = openEscalations((await loadEscalations(paths, { now: new Date() })).record);
  assert.equal(after.filter((entry) => entry.source === 'resident-audit').length, 1, 'the alert is not duplicated');
}

// -- an allowlist violation is a required failure, not a warning ----------------
{
  const policy = JSON.parse(await fs.readFile(paths.policyPath, 'utf8'));
  await fs.writeFile(paths.policyPath, `${JSON.stringify({ ...policy, missions: { ...policy.missions, provider: 'opencode-go', model: 'glm-5.3-flash' } }, null, 2)}\n`);
  const audit = await runResidentAudit({ paths, run: healthyRun });
  assert.equal(audit.healthy, false);
  assert.ok(audit.findings.some((finding) => finding.id === 'model-policy' && !finding.ok), JSON.stringify(audit.findings));
}

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-audit-selftest: pass');
