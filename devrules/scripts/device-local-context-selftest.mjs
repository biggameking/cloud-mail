#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  deviceLocalPaths,
  deviceLocalStatusContext,
  resolveDeviceSpeech,
} from '../hooks/device-maintenance-bootstrap-core.mjs';
import {
  confirmSpeechCorrection,
  emptySpeechPreferences,
} from './devrules-lib/speech-preferences.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-device-context-'));
const configRoot = path.join(temp, 'config');
const deviceId = 'fixture-device';
const paths = deviceLocalPaths({ configRoot, deviceId });
const env = {
  ...process.env,
  DEVRULES_DEVICE_CONFIG_ROOT: configRoot,
  DEVRULES_DEVICE_ID: deviceId,
};

function run(file, args = [], input = '') {
  return spawnSync(process.execPath, [file, ...args], {
    cwd: templateRoot,
    encoding: 'utf8',
    input,
    env,
  });
}

try {
  const windowsPaths = deviceLocalPaths({
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Users\\Fixture\\AppData\\Local' },
    deviceId: 'win-fixture',
  });
  assert.equal(windowsPaths.speechPreferencesPath, 'C:\\Users\\Fixture\\AppData\\Local\\devrules\\devices\\win-fixture\\speech-corrections.json');
  const normalizedWindowsPaths = deviceLocalPaths({
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Users\\Fixture\\AppData\\Local' },
    deviceId: '..\\..\\escape',
  });
  assert.equal(normalizedWindowsPaths.deviceId, 'escape');
  assert.equal(normalizedWindowsPaths.root, 'C:\\Users\\Fixture\\AppData\\Local\\devrules\\devices\\escape');

  await fs.mkdir(paths.root, { recursive: true, mode: 0o700 });
  await fs.writeFile(paths.baselinePath, `${JSON.stringify({
    schemaVersion: 1,
    kind: 'devrules-device-baseline',
    deviceId,
    capturedAt: new Date().toISOString(),
  })}\n`, { mode: 0o600 });
  let state = emptySpeechPreferences(deviceId);
  state = confirmSpeechCorrection(state, {
    heard: 'Dee vice evidence',
    canonical: 'device baseline',
    now: '2026-08-02T00:00:00.000Z',
  }).state;
  await fs.writeFile(paths.speechPreferencesPath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });

  const resolved = resolveDeviceSpeech('Please inspect Dee vice evidence now.', { configRoot, deviceId, context: 'routing' });
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.interpretedText, 'Please inspect device baseline now.');
  assert.match(deviceLocalStatusContext({ configRoot, deviceId }), /baseline=current; speech-corrections=valid/);

  state = confirmSpeechCorrection(state, {
    heard: 'alpha phrase',
    canonical: 'beta',
    now: '2026-08-02T00:00:01.000Z',
  }).state;
  state = confirmSpeechCorrection(state, {
    heard: 'beta',
    canonical: 'gamma',
    now: '2026-08-02T00:00:02.000Z',
  }).state;
  await fs.writeFile(paths.speechPreferencesPath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  const nonCascading = resolveDeviceSpeech('alpha phrase', { configRoot, deviceId, context: 'routing' });
  assert.equal(nonCascading.interpretedText, 'beta', 'hook resolver must not cascade through generated canonical text');

  const query = run(path.join(templateRoot, 'scripts', 'routing-query.mjs'), [
    '--repo', templateRoot,
    '--prompt', 'Please inspect Dee vice evidence now.',
    '--json',
  ]);
  assert.equal(query.status, 0, query.stderr);
  const queryResult = JSON.parse(query.stdout);
  assert.equal(queryResult.interpretation.status, 'resolved');
  assert(queryResult.routes.some((route) => route.id === 'device-baseline-and-speech-preferences'), 'speech correction must occur before route matching');

  const hookPayload = JSON.stringify({
    hook_event_name: 'UserPromptSubmit',
    cwd: templateRoot,
    prompt: 'Please inspect Dee vice evidence now.',
  });
  const hook = run(path.join(templateRoot, 'hooks', 'codex-global-code-health-hook.mjs'), [], hookPayload);
  assert.equal(hook.status, 0, hook.stderr);
  const hookContext = JSON.parse(hook.stdout).hookSpecificOutput.additionalContext;
  assert.match(hookContext, /Speech interpretation:/);
  assert.match(hookContext, /device-baseline-and-speech-preferences/);

  const plainRepo = path.join(temp, 'plain-repo');
  await fs.mkdir(plainRepo);
  const initialized = spawnSync('git', ['init', '--quiet', plainRepo], { encoding: 'utf8' });
  assert.equal(initialized.status, 0, initialized.stderr);
  for (const [event, prompt] of [
    ['SessionStart', ''],
    ['UserPromptSubmit', '<codex_internal_context source="goal">Arrange the anthology.</codex_internal_context>'],
    ['UserPromptSubmit', '/goal Arrange the anthology.'],
  ]) {
    const result = run(path.join(templateRoot, 'hooks', 'codex-global-code-health-hook.mjs'), [], JSON.stringify({
      hook_event_name: event, cwd: plainRepo, prompt,
    }));
    assert.equal(result.status, 0, result.stderr);
    const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    if (event === 'SessionStart') {
      assert.match(context, /standing authorization/);
      assert.match(context, /questions\/counts prove no blocker/);
      assert.match(context, /Host limits are not missing consent; preserve safe work/);
    } else {
      assert.doesNotMatch(context, /Before requesting authorization|current Codex task identity/);
      assert.match(context, /Native Codex Goal continuation remains host-owned and opaque to this hook/);
      assert.match(context, /at most one bounded diagnostic/);
      assert.match(context, /Do not repeat unchanged memory, process, simulator, status, or readback probes/);
      assert.match(context, /does not pause the native Goal scheduler/);
    }
    if (event === 'SessionStart') assert.match(context, /not enforced blocking or automatic resumption/);
  }

  const ordinaryPrompt = run(path.join(templateRoot, 'hooks', 'codex-global-code-health-hook.mjs'), [], JSON.stringify({
    hook_event_name: 'UserPromptSubmit', cwd: plainRepo, prompt: 'Fix the implementation after the failed check.',
  }));
  assert.equal(ordinaryPrompt.status, 0, ordinaryPrompt.stderr);
  assert.doesNotMatch(
    JSON.parse(ordinaryPrompt.stdout || '{}').hookSpecificOutput?.additionalContext || '',
    /Native Codex Goal continuation remains host-owned and opaque to this hook/,
    'native Goal anti-loop guidance must not leak into ordinary prompts',
  );

  const beforeBaseline = await fs.readFile(paths.baselinePath, 'utf8');
  const beforeSpeech = await fs.readFile(paths.speechPreferencesPath, 'utf8');
  const session = run(path.join(templateRoot, 'hooks', 'codex-global-code-health-hook.mjs'), [], JSON.stringify({
    hook_event_name: 'SessionStart',
    cwd: templateRoot,
  }));
  assert.equal(session.status, 0, session.stderr);
  assert.match(JSON.parse(session.stdout).hookSpecificOutput.additionalContext, /baseline=current; speech-corrections=valid/);
  assert.equal(await fs.readFile(paths.baselinePath, 'utf8'), beforeBaseline, 'SessionStart must not rewrite the baseline');
  assert.equal(await fs.readFile(paths.speechPreferencesPath, 'utf8'), beforeSpeech, 'SessionStart must not rewrite speech preferences');

  state = confirmSpeechCorrection(state, {
    heard: 'unclear product',
    canonical: 'devrules',
    now: '2026-08-02T00:01:00.000Z',
  }).state;
  state = confirmSpeechCorrection(state, {
    heard: 'unclear product',
    canonical: 'device baseline',
    now: '2026-08-02T00:02:00.000Z',
  }).state;
  await fs.writeFile(paths.speechPreferencesPath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  const ambiguousPrompt = 'inspect Dee vice evidence and unclear product';
  const ambiguous = resolveDeviceSpeech(ambiguousPrompt, { configRoot, deviceId, context: 'routing' });
  assert.equal(ambiguous.status, 'ambiguous');
  assert.equal(ambiguous.interpretedText, ambiguous.originalText);
  assert.equal(ambiguous.changed, false);
  assert.deepEqual(ambiguous.matches, []);
  const ambiguousQuery = run(path.join(templateRoot, 'scripts', 'routing-query.mjs'), [
    '--repo', templateRoot,
    '--prompt', ambiguousPrompt,
    '--json',
  ]);
  assert.equal(ambiguousQuery.status, 1);
  const ambiguousResult = JSON.parse(ambiguousQuery.stdout);
  assert.deepEqual(ambiguousResult.routes, []);
  assert.equal(ambiguousResult.receipt, null);

  const future = `${JSON.stringify({ ...state, schemaVersion: 99 }, null, 2)}\n`;
  await fs.writeFile(paths.speechPreferencesPath, future, { mode: 0o600 });
  const invalid = resolveDeviceSpeech('Please inspect Dee vice evidence now.', { configRoot, deviceId });
  assert.equal(invalid.status, 'invalid');
  assert.equal(invalid.changed, false);
  assert.equal(await fs.readFile(paths.speechPreferencesPath, 'utf8'), future, 'future schema must remain byte-for-byte unchanged');

  const malformed = '{not-json\n';
  await fs.writeFile(paths.speechPreferencesPath, malformed, { mode: 0o600 });
  const malformedResult = resolveDeviceSpeech('Please inspect Dee vice evidence now.', { configRoot, deviceId });
  assert.equal(malformedResult.status, 'invalid');
  assert.match(deviceLocalStatusContext({ configRoot, deviceId }), /speech-corrections=invalid/);
  assert.equal(await fs.readFile(paths.speechPreferencesPath, 'utf8'), malformed, 'malformed speech state must remain byte-for-byte unchanged');

  console.log('device local context selftest: PASS');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
