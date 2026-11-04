#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCodexCli } from './devrules-lib/codex-command.mjs';
import {
  applyCodexSubagentProfiles,
  auditCodexSubagentProfiles,
  planCodexSubagentProfiles,
  readCodexSubagentContextPolicy,
  readTopLevelTomlValues,
  setCodexSubagentContextPolicy,
} from './devrules-lib/global-codex-subagent-profiles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function applyActions(actions) {
  for (const action of actions) {
    await fs.mkdir(path.dirname(action.path), { recursive: true });
    await fs.writeFile(action.path, action.content, 'utf8');
  }
}

function profile(values = '') {
  return `name = "worker"\nmodel = "gpt-5.6-luna"\nmodel_reasoning_effort = "max"\n${values}developer_instructions = """\nmodel_context_window = "must-not-change"\n"""\n`;
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-subagents-'));
  const codexHome = path.join(tempRoot, 'codex');
  const agents = path.join(codexHome, 'agents');
  const configRoot = path.join(tempRoot, 'config');
  const deviceA = { configRoot, deviceId: 'device-a' };
  const deviceB = { configRoot, deviceId: 'device-b' };
  try {
    await fs.mkdir(agents, { recursive: true });
    await fs.writeFile(path.join(codexHome, 'models_cache.json'), `${JSON.stringify({
      models: [{
        slug: 'gpt-5.6-luna', max_context_window: 872000,
        supported_reasoning_levels: ['xhigh', 'max'].map((effort) => ({ effort })),
      }],
    })}\n`, 'utf8');

    const workerPath = path.join(agents, 'worker.toml');
    const verifierPath = path.join(agents, 'verifier.toml');
    const customPath = path.join(agents, 'docs-summarizer.toml');
    const workerContext = 'model_context_window = 872000\nmodel_auto_compact_token_limit = 700000\nmodel_auto_compact_token_limit_scope = "total"\n';
    await fs.writeFile(workerPath, profile(workerContext), 'utf8');
    await fs.writeFile(verifierPath, `name = "verifier"\nmodel = "gpt-5.6-luna"\nmodel_reasoning_effort = "max"\nmodel_context_window = 640000\nmodel_auto_compact_token_limit = 500000\nmodel_auto_compact_token_limit_scope = "total"\n`, 'utf8');
    await fs.writeFile(customPath, `name = "docs-summarizer"\nmodel = "gpt-5.6-sol"\nmodel_reasoning_effort = "medium"\n`, 'utf8');

    const statePath = path.join(codexHome, '.devrules', 'codex-subagent-profiles.json');
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    await fs.writeFile(statePath, `${JSON.stringify({
      schemaVersion: 1,
      profiles: {
        worker: {
          path: workerPath,
          values: {
            model: 'gpt-5.6-luna',
            model_reasoning_effort: 'max',
            model_context_window: 872000,
            model_auto_compact_token_limit: 700000,
            model_auto_compact_token_limit_scope: 'total',
          },
        },
      },
    }, null, 2)}\n`, 'utf8');

    const implicit = await readCodexSubagentContextPolicy(deviceA);
    assert.equal(implicit.explicit, false);
    assert.equal(implicit.mode, 'model-default');
    const implicitActions = [];
    const implicitPlan = await planCodexSubagentProfiles(ROOT, codexHome, implicitActions, deviceA);
    assert.equal(implicitPlan.results.find(({ name }) => name === 'worker').status, 'context-default-planned');
    assert.equal(implicitPlan.results.find(({ name }) => name === 'verifier').contextStatus, 'user-custom-preserved');
    assert.equal(implicitPlan.results.find(({ name }) => name === 'docs-summarizer').status, 'user-custom-preserved');
    await applyActions(implicitActions);
    const defaultWorker = readTopLevelTomlValues(await fs.readFile(workerPath, 'utf8'));
    assert.equal(defaultWorker.model_context_window, undefined, 'an unselected device must remove prior devrules context overrides');
    assert.equal(defaultWorker.model, 'gpt-5.6-luna', 'model convergence remains independent from context preference');
    assert.equal(readTopLevelTomlValues(await fs.readFile(verifierPath, 'utf8')).model_context_window, 640000,
      'implicit default must preserve unowned manual context values');
    assert.match(await fs.readFile(workerPath, 'utf8'), /model_context_window = "must-not-change"/,
      'top-level removal must not alter multiline instructions');

    const implicitApply = await applyCodexSubagentProfiles(ROOT, codexHome, { ...deviceA, apply: true });
    assert.equal(implicitApply.status, 'pass');
    assert.equal(implicitApply.actions.length, 0, 'implicit model-default must be idempotent');

    const enabledPolicy = await setCodexSubagentContextPolicy('extended', { ...deviceA, apply: true });
    assert.equal(enabledPolicy.explicit, true);
    assert.equal(enabledPolicy.mode, 'extended');
    if (process.platform !== 'win32') assert.equal(enabledPolicy.permissions, 0o600);
    const enabled = await applyCodexSubagentProfiles(ROOT, codexHome, { ...deviceA, apply: true });
    assert.equal(enabled.status, 'pass');
    for (const target of [workerPath, verifierPath]) {
      const values = readTopLevelTomlValues(await fs.readFile(target, 'utf8'));
      assert.equal(values.model_context_window, 872000);
      assert.equal(values.model_auto_compact_token_limit, 700000);
    }
    assert.match(await fs.readFile(customPath, 'utf8'), /gpt-5\.6-sol/,
      'an explicit context choice must not overwrite a custom model/effort profile');
    assert.equal((await readCodexSubagentContextPolicy(deviceB)).explicit, false,
      'a device preference must not leak to another device id');
    assert.equal((await readCodexSubagentContextPolicy(deviceB)).mode, 'model-default');
    const secondEnable = await applyCodexSubagentProfiles(ROOT, codexHome, { ...deviceA, apply: true });
    assert.equal(secondEnable.actions.length, 0, 'release apply must be idempotent on an opted-in device');

    const statusOutput = [];
    const cliStatus = await runCodexCli([
      'subagents', 'context', 'status',
      '--codex-home', codexHome,
      '--template-root', ROOT,
      '--config-root', configRoot,
      '--device-id', 'device-a',
      '--json',
    ], { stdout: (value) => statusOutput.push(value) });
    assert.equal(cliStatus.exitCode, 0);
    assert.equal(cliStatus.result.contextPolicy.mode, 'extended');
    assert.match(statusOutput.join(''), /"mode": "extended"/);

    const cliDisable = await runCodexCli([
      'subagents', 'context', 'disable',
      '--codex-home', codexHome,
      '--template-root', ROOT,
      '--config-root', configRoot,
      '--device-id', 'device-a',
      '--apply', '--json',
    ], { stdout: () => {} });
    assert.equal(cliDisable.exitCode, 0);
    const disabled = cliDisable.result;
    assert.equal(disabled.status, 'pass');
    for (const target of [workerPath, verifierPath]) {
      const values = readTopLevelTomlValues(await fs.readFile(target, 'utf8'));
      assert.equal(values.model_context_window, undefined, 'explicit disable must restore the active model defaults');
      assert.equal(values.model_auto_compact_token_limit, undefined);
      assert.equal(values.model_auto_compact_token_limit_scope, undefined);
    }
    const checks = await auditCodexSubagentProfiles(ROOT, codexHome, deviceA);
    assert.equal(checks.every(({ ok }) => ok), true);
    assert.match(checks[0].detail, /explicit model-default/);

    const cliEnable = await runCodexCli([
      'subagents', 'context', 'enable',
      '--codex-home', codexHome,
      '--template-root', ROOT,
      '--config-root', configRoot,
      '--device-id', 'device-a',
      '--apply', '--json',
    ], { stdout: () => {} });
    assert.equal(cliEnable.exitCode, 0);
    assert.equal(cliEnable.result.contextPolicy.mode, 'extended');
    assert.equal(readTopLevelTomlValues(await fs.readFile(workerPath, 'utf8')).model_context_window, 872000,
      'the reversible CLI must reconverge extended context immediately');

    const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    assert.equal(state.schemaVersion, 2, 'legacy state must migrate in place');
    assert.equal(state.profiles.worker.baseValues.model, 'gpt-5.6-luna');
    assert.equal(state.profiles.worker.contextValues.model_context_window, 872000);
    console.log('global Codex subagent profiles self-test: PASS');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

await main();
