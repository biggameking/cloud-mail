#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runSpeechPreferencesCommand } from './devrules-lib/speech-preferences-command.mjs';
import { confirmSpeechCorrection, emptySpeechPreferences, resolveSpeechText } from './devrules-lib/speech-preferences.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'speech-preferences-selftest-'));
try {
  const configRoot = path.join(tempRoot, 'config');
  const base = { configRoot, homeDir: tempRoot, deviceId: 'device-a', platform: process.platform, now: '2026-08-02T00:00:00.000Z' };
  const dryRun = await runSpeechPreferencesCommand('confirm', { ...base, heard: 'Derose', canonical: 'devrules' });
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.access(configRoot), /ENOENT/, 'dry-run must not create the local preference root');

  const applied = await runSpeechPreferencesCommand('confirm', { ...base, heard: 'Derose', canonical: 'devrules', apply: true });
  assert.equal(applied.status, 'applied');
  assert.equal(applied.entry.confirmationCount, 1);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(applied.paths.root)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(applied.paths.speechPreferencesPath)).mode & 0o777, 0o600);
  }

  const resolved = await runSpeechPreferencesCommand('resolve', { ...base, text: '请检查 Derose 的设备配置' });
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.interpretedText, '请检查 devrules 的设备配置');
  const completeWord = await runSpeechPreferencesCommand('resolve', { ...base, text: 'myDeroseApp 不应被替换，Derose 应替换' });
  assert.equal(completeWord.interpretedText, 'myDeroseApp 不应被替换，devrules 应替换');

  const reconfirmed = await runSpeechPreferencesCommand('confirm', { ...base, heard: 'Derose', canonical: 'devrules', apply: true, now: '2026-08-02T00:00:01.000Z' });
  assert.equal(reconfirmed.entry.confirmationCount, 2);
  const conflict = await runSpeechPreferencesCommand('confirm', { ...base, heard: 'Derose', canonical: 'D-Rose', apply: true, now: '2026-08-02T00:00:02.000Z' });
  const ambiguous = await runSpeechPreferencesCommand('resolve', { ...base, text: 'Derose', now: '2026-08-02T00:00:03.000Z' });
  assert.equal(ambiguous.status, 'ambiguous');
  assert.equal(ambiguous.interpretedText, 'Derose');
  assert.equal(ambiguous.requiresConfirmation, true);

  const context = await runSpeechPreferencesCommand('confirm', { ...base, heard: 'Derose', canonical: 'devrules-context', context: 'devrules', apply: true, now: '2026-08-02T00:00:04.000Z' });
  assert.equal(context.entry.context, 'devrules');
  const contextual = await runSpeechPreferencesCommand('resolve', { ...base, text: 'Derose', context: 'devrules' });
  assert.equal(contextual.status, 'resolved');
  assert.equal(contextual.interpretedText, 'devrules-context');

  await runSpeechPreferencesCommand('retire', { ...base, id: conflict.entry.id, apply: true, now: '2026-08-02T00:00:05.000Z' });
  const unambiguous = await runSpeechPreferencesCommand('resolve', { ...base, text: 'Derose' });
  assert.equal(unambiguous.status, 'resolved');
  assert.equal(unambiguous.interpretedText, 'devrules');
  const listed = await runSpeechPreferencesCommand('list', base);
  assert.equal(listed.entries.find((entry) => entry.id === conflict.entry.id).status, 'retired');
  const audit = await runSpeechPreferencesCommand('audit', base);
  assert.equal(audit.status, 'pass');

  let state = emptySpeechPreferences('device-a');
  state = confirmSpeechCorrection(state, { heard: '开发规则', canonical: 'devrules', now: '2026-08-02T00:00:00.000Z' }).state;
  const chinese = resolveSpeechText(state, '请打开开发规则然后检查');
  assert.equal(chinese.interpretedText, '请打开devrules然后检查');

  const jevPreference = confirmSpeechCorrection(emptySpeechPreferences('device-a'), {
    heard: 'JF', canonical: 'Jev', context: 'routing', now: '2026-08-02T00:00:00.000Z',
  }).state;
  assert.equal(resolveSpeechText(jevPreference, 'JF 模型', { context: 'routing' }).interpretedText, 'Jev 模型');
  assert.equal(resolveSpeechText(jevPreference, 'JF 模型').status, 'unchanged', 'routing correction must not leak into other contexts');
  assert.equal(resolveSpeechText(jevPreference, 'JField', { context: 'routing' }).status, 'unchanged', 'a short alias must match a complete word');

  let cascade = emptySpeechPreferences('device-a');
  cascade = confirmSpeechCorrection(cascade, { heard: 'alpha phrase', canonical: 'beta', now: '2026-08-02T00:00:00.000Z' }).state;
  cascade = confirmSpeechCorrection(cascade, { heard: 'beta', canonical: 'gamma', now: '2026-08-02T00:00:01.000Z' }).state;
  const nonCascading = resolveSpeechText(cascade, 'alpha phrase');
  assert.equal(nonCascading.interpretedText, 'beta', 'generated canonical text must not trigger a second correction');
  assert.equal(nonCascading.matches.length, 1);

  let guarded = emptySpeechPreferences('device-a');
  guarded = confirmSpeechCorrection(guarded, { heard: 'known phrase', canonical: 'accepted term', now: '2026-08-02T00:00:00.000Z' }).state;
  guarded = confirmSpeechCorrection(guarded, { heard: 'unclear', canonical: 'candidate one', now: '2026-08-02T00:00:01.000Z' }).state;
  guarded = confirmSpeechCorrection(guarded, { heard: 'unclear', canonical: 'candidate two', now: '2026-08-02T00:00:02.000Z' }).state;
  const guardedAmbiguity = resolveSpeechText(guarded, 'known phrase plus unclear');
  assert.equal(guardedAmbiguity.status, 'ambiguous');
  assert.equal(guardedAmbiguity.interpretedText, guardedAmbiguity.originalText, 'any selected ambiguity must preserve the complete original text');
  assert.equal(guardedAmbiguity.changed, false);
  assert.deepEqual(guardedAmbiguity.matches, []);

  assert.throws(() => confirmSpeechCorrection(state, { heard: 'full\ntranscript', canonical: 'term' }), /short phrase/);
  assert.throws(() => confirmSpeechCorrection(state, { heard: 'term', canonical: 'value', context: '/private/project' }), /non-path label/);
  assert.throws(() => confirmSpeechCorrection(state, { heard: 'same', canonical: 'same' }), /must differ/);

  const secondDevice = await runSpeechPreferencesCommand('list', { ...base, deviceId: 'device-b' });
  assert.equal(secondDevice.entries.length, 0);
  assert.notEqual(secondDevice.paths.speechPreferencesPath, applied.paths.speechPreferencesPath);
  console.log('speech preferences selftest: PASS');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
