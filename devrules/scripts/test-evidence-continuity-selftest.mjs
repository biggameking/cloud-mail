#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditProjectTestEvidence } from './devrules-lib/test-evidence-audit.mjs';
import { applyTestEvidenceContinuity, readTestContinuityIdentity } from './devrules-lib/test-evidence-continuity.mjs';
import { parseTestingArgs } from './devrules-lib/testing-command.mjs';

// Real Git/filesystem/CLI observations; no mocked Git, discovery or audit verdict.
const cli = fileURLToPath(new URL('./test-evidence-audit.mjs', import.meta.url));
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-test-continuity-'));
const manifestPath = '.devrules/test-evidence.json';
const source = 'import assert from "node:assert/strict";\nassert.equal(2 + 2, 4);\n';
const record = (match) => ({ match, risk: 'high', claim: 'Public addition returns the independently specified sum.', targetFailure: 'Adding two and two does not return four.', oracle: { source: 'An independently authored arithmetic fixture.', independence: 'The expected literal is not read from production code.' }, observationBoundary: 'The public result is compared with four.', challenge: 'Replacing four with five must make the assertion fail.' });
const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_NO_REPLACE_OBJECTS: '1' } }).trim();
async function write(repo, file, content) { const dest = path.join(repo, file); await fs.mkdir(path.dirname(dest), { recursive: true }); await fs.writeFile(dest, content); }
async function evidence(repo, tests = [record('tests/current.test.mjs')], file = manifestPath) { await write(repo, file, `${JSON.stringify({ schemaVersion: 1, recordType: 'devrules-test-evidence', tests }, null, 2)}\n`); }
async function commit(repo) { git(repo, 'add', '-A'); git(repo, '-c', 'core.hooksPath=.git/no-fixture-hooks', 'commit', '-qm', 'fixture'); return git(repo, 'rev-parse', 'HEAD'); }
let count = 0;
const results = [];
async function fixture() {
  const repo = path.join(temp, String(++count)); await fs.mkdir(repo);
  git(repo, 'init', '-q', '-b', 'main'); git(repo, 'config', 'user.name', 'DevRules fixture'); git(repo, 'config', 'user.email', 'fixture@example.invalid');
  await write(repo, 'tests/current.test.mjs', source); await write(repo, 'tests/legacy.test.mjs', `${source}// independent legacy\n`); await evidence(repo);
  return { repo, base: await commit(repo) };
}
function run(repo, base, extra = []) {
  const args = [cli, '--repo', repo, '--strict', '--json', ...(base ? ['--base', base] : []), ...extra];
  const child = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 20000 });
  assert.ifError(child.error); assert.equal(child.signal, null);
  const audit = JSON.parse(child.stdout);
  return { exit: child.status, audit, codes: audit.issues.map((entry) => entry.code) };
}
async function check(name, prepare, expected, inspect = () => {}) {
  const f = await fixture(); await prepare(f); const observed = run(f.repo, f.base, f.extra || []);
  assert.equal(observed.exit, expected ? 1 : 0, name);
  if (expected) assert.ok(observed.codes.includes(expected), `${name}: ${observed.codes}`);
  await inspect(observed, f); results.push({ name, result: 'pass', expectedIssue: expected || null });
  console.log(`ok ${results.length} - ${name}`);
}
try {
  console.log('TAP version 13');
  await check('untouched legacy remains advisory', async () => {}, null, (r) => assert.ok(r.codes.includes('legacy-test-unreviewed')));
  await check('deleted test is not hidden by current inventory', async ({ repo }) => fs.unlink(path.join(repo, 'tests/current.test.mjs')), 'baseline-test-removed');
  await check('deleted test plus deleted record cannot pass', async ({ repo }) => { await fs.unlink(path.join(repo, 'tests/current.test.mjs')); await evidence(repo, []); }, 'baseline-test-removed');
  await check('record deletion cannot turn a qualified test into legacy debt', async ({ repo }) => evidence(repo, []), 'baseline-test-evidence-weakened');
  await check('whole manifest deletion remains visible', async ({ repo }) => fs.unlink(path.join(repo, manifestPath)), 'baseline-test-manifest-removed');
  for (const field of ['claim', 'targetFailure', 'oracle', 'observationBoundary', 'challenge']) {
    await check(`removing ${field} is detected on an untouched test`, async ({ repo }) => { const r = record('tests/current.test.mjs'); delete r[field]; await evidence(repo, [r]); }, 'baseline-test-evidence-weakened');
  }
  await check('risk downgrade is not a waiver', async ({ repo }) => { const r = record('tests/current.test.mjs'); r.risk = 'low'; await evidence(repo, [r]); }, 'baseline-test-evidence-weakened');
  await check('oracle independence cannot disappear', async ({ repo }) => { const r = record('tests/current.test.mjs'); r.oracle = { source: r.oracle.source }; await evidence(repo, [r]); }, 'baseline-test-evidence-weakened');
  for (const mode of ['unstaged', 'staged', 'committed']) {
    await check(`byte-identical ${mode} test move retains coverage`, async ({ repo }) => {
      await fs.rename(path.join(repo, 'tests/current.test.mjs'), path.join(repo, 'tests/renamed.test.mjs'));
      await evidence(repo, [record('tests/renamed.test.mjs')]);
      if (mode === 'staged') git(repo, 'add', '-A');
      if (mode === 'committed') await commit(repo);
    }, null, (r, f) => {
      assert.equal(r.audit.continuity.byteIdenticalMoves.length, 1);
      // A real native runner proves this positive fixture is still executable.
      execFileSync(process.execPath, [path.join(f.repo, 'tests/renamed.test.mjs')]);
    });
  }
  await check('staged CRLF checkout move keeps Git-canonical identity', async ({ repo }) => {
    git(repo, 'config', 'core.autocrlf', 'true');
    await fs.unlink(path.join(repo, 'tests/current.test.mjs'));
    await write(repo, 'tests/crlf.test.mjs', source.replaceAll('\n', '\r\n'));
    await evidence(repo, [record('tests/crlf.test.mjs')]); git(repo, 'add', '-A');
  }, null, (r, f) => {
    assert.equal(r.audit.continuity.gitBlobIdenticalMoves.length, 1);
    execFileSync(process.execPath, [path.join(f.repo, 'tests/crlf.test.mjs')]);
  });
  await check('staged identity cannot hide later changed working bytes', async ({ repo }) => {
    git(repo, 'config', 'core.autocrlf', 'true');
    await fs.unlink(path.join(repo, 'tests/current.test.mjs'));
    await write(repo, 'tests/crlf.test.mjs', source.replaceAll('\n', '\r\n'));
    await evidence(repo, [record('tests/crlf.test.mjs')]); git(repo, 'add', '-A');
    await write(repo, 'tests/crlf.test.mjs', source.replace('4);', '5);'));
  }, 'baseline-test-removed');
  await check('modified move is not declared semantically equivalent', async ({ repo }) => { await fs.unlink(path.join(repo, 'tests/current.test.mjs')); await write(repo, 'tests/new.test.mjs', `${source}// changed\n`); await evidence(repo, [record('tests/new.test.mjs')]); }, 'baseline-test-removed');
  await check('ambiguous duplicate destinations do not cover a deletion', async ({ repo }) => { await fs.unlink(path.join(repo, 'tests/current.test.mjs')); for (const name of ['one', 'two']) await write(repo, `tests/${name}.test.mjs`, source); await evidence(repo, [record('tests/*.test.mjs')]); }, 'baseline-test-removed');
  await check('existing duplicate is not mistaken for relocation', async (f) => { await write(f.repo, 'tests/duplicate.test.mjs', source); await evidence(f.repo, [record('tests/*.test.mjs')]); f.base = await commit(f.repo); await fs.unlink(path.join(f.repo, 'tests/current.test.mjs')); }, 'baseline-test-removed');
  await check('two identical removals cannot share one destination', async (f) => { await write(f.repo, 'tests/second.test.mjs', source); await evidence(f.repo, [record('tests/*.test.mjs')]); f.base = await commit(f.repo); for (const name of ['current', 'second']) await fs.unlink(path.join(f.repo, `tests/${name}.test.mjs`)); await write(f.repo, 'tests/one.test.mjs', source); }, 'baseline-test-removed');
  await check('new template marker cannot appropriate existing project tests', async (f) => { await write(f.repo, 'devrules/tests/owned.test.mjs', source); await evidence(f.repo, [record('tests/current.test.mjs'), record('devrules/tests/owned.test.mjs')]); f.base = await commit(f.repo); await write(f.repo, 'devrules/template.json', '{}\n'); }, 'baseline-test-removed');
  await check('already managed template tests stay excluded', async (f) => { await write(f.repo, 'devrules/template.json', '{}\n'); await write(f.repo, 'devrules/tests/shared.test.mjs', source); f.base = await commit(f.repo); await fs.unlink(path.join(f.repo, 'devrules/tests/shared.test.mjs')); }, null);
  const sourceIdentity = JSON.stringify({templateId:'jojonax/devrules',sourceRepository:'https://github.com/biggameking/devrules'});
  await check('source archives follow baseline ownership', async (f) => {
    await write(f.repo, 'template.json', sourceIdentity);
    await write(f.repo, 'releases/v1/tests/archive.test.mjs', source);
    await write(f.repo, '.devrules-source-journal/device/tests/saved.test.mjs', source);
    f.base = await commit(f.repo);
    await fs.unlink(path.join(f.repo, 'releases/v1/tests/archive.test.mjs'));
    await fs.unlink(path.join(f.repo, '.devrules-source-journal/device/tests/saved.test.mjs'));
  }, null);
  await check('new source identity cannot hide prior project release tests', async (f) => {
    await write(f.repo, 'releases/v1/tests/project.test.mjs', source);
    f.base = await commit(f.repo);
    await write(f.repo, 'template.json', sourceIdentity);
  }, 'baseline-test-removed');
  await check('Unicode spaces and supported newlines preserve exact Git path identity', async (f) => { const name = process.platform === 'win32' ? 'tests/行为 空格 case.test.mjs' : 'tests/行为 空格\ncase.test.mjs'; await write(f.repo, name, source); await evidence(f.repo, [record('tests/current.test.mjs'), record(name)]); f.base = await commit(f.repo); await fs.unlink(path.join(f.repo, name)); }, 'baseline-test-removed', (r) => assert.ok(r.audit.continuity.removedTests.some((entry) => entry.path.includes(process.platform === 'win32' ? '行为 空格 ' : '\n'))));
  await check('removed runner configuration is visible even after content detection stops', async (f) => { await write(f.repo, 'package.json', '{"scripts":{"test":"node --test"}}\n'); f.base = await commit(f.repo); await write(f.repo, 'package.json', '{}\n'); }, null, (r) => { assert.ok(r.codes.includes('test-verification-surface-changed')); assert.equal(r.audit.continuity.verificationChanges.find((entry) => entry.path === 'package.json').category, 'config'); });
  await check('manifest selection follows the explicit accepted custom path', async (f) => { const custom = '.devrules/custom-evidence.json'; await fs.rename(path.join(f.repo, manifestPath), path.join(f.repo, custom)); f.base = await commit(f.repo); await evidence(f.repo, [], custom); f.extra = ['--manifest', custom]; }, 'baseline-test-evidence-weakened');
  await check('unreadable explicit base is not an empty success', async (f) => { f.base = 'absent-reference'; }, 'test-continuity-unavailable');
  await check('future baseline evidence cannot silently downgrade', async (f) => { await write(f.repo, manifestPath, '{"schemaVersion":99,"tests":[]}\n'); f.base = await commit(f.repo); await evidence(f.repo); }, 'future-test-evidence-schema');
  await check('malformed baseline evidence cannot be replaced with a success claim', async (f) => { await write(f.repo, manifestPath, '{ invalid\n'); f.base = await commit(f.repo); await evidence(f.repo); }, 'test-continuity-unavailable');
  await check('invalid baseline records are not silently discarded', async (f) => {
    const r = record('tests/current.test.mjs'); r.risk = 'unknown-risk';
    await evidence(f.repo, [r]); f.base = await commit(f.repo); await evidence(f.repo);
  }, 'test-continuity-unavailable');
  await check('an unresolved Git index is not a stable candidate', async (f) => {
    git(f.repo, 'checkout', '-qb', 'other'); await write(f.repo, 'tests/current.test.mjs', `${source}// other\n`); await commit(f.repo);
    git(f.repo, 'checkout', '-q', 'main'); await write(f.repo, 'tests/current.test.mjs', `${source}// main\n`); await commit(f.repo);
    assert.throws(() => git(f.repo, '-c', 'core.hooksPath=.git/no-fixture-hooks', 'merge', '--no-edit', 'other'));
  }, 'test-continuity-unavailable');
  await check('committed deletion is included from the comparison base', async ({ repo }) => { await fs.unlink(path.join(repo, 'tests/current.test.mjs')); await commit(repo); }, 'baseline-test-removed');
  await check('newly added qualified test passes', async ({ repo }) => { await write(repo, 'tests/new.test.mjs', `${source}// new\n`); await evidence(repo, [record('tests/*.test.mjs')]); }, null);
  await check('without a base no baseline-preservation claim is emitted', async (f) => { await fs.unlink(path.join(f.repo, 'tests/current.test.mjs')); f.base = null; }, null, (r) => assert.equal(r.audit.continuity, undefined));
  if (process.platform !== 'win32') {
    await check('regular test replaced by a symlink fails', async ({ repo }) => { await fs.unlink(path.join(repo, 'tests/current.test.mjs')); await fs.symlink('legacy.test.mjs', path.join(repo, 'tests/current.test.mjs')); }, 'baseline-test-type-changed');
  }
  for (const kind of ['head', 'base', 'asset', 'manifest', 'index']) {
    const f = await fixture(); git(f.repo, 'branch', 'accepted');
    const identity = readTestContinuityIdentity(f.repo, 'accepted');
    const audit = await auditProjectTestEvidence(f.repo);
    if (kind === 'head') { await write(f.repo, 'unrelated.txt', 'new revision\n'); await commit(f.repo); }
    if (kind === 'base') { await write(f.repo, 'unrelated.txt', 'advanced base\n'); const next = await commit(f.repo); git(f.repo, 'update-ref', 'refs/heads/accepted', next); }
    if (kind === 'index') git(f.repo, 'update-index', '--chmod=+x', 'tests/current.test.mjs');
    if (kind === 'asset') await write(f.repo, 'tests/current.test.mjs', `${source}// drift\n`);
    if (kind === 'manifest') await evidence(f.repo, []);
    await assert.rejects(() => applyTestEvidenceContinuity(audit, { base: 'accepted', identity }), (error) => error.code === 'test-continuity-unavailable');
    results.push({ name: `${kind} drift invalidates earlier audit`, result: 'pass' }); console.log(`ok ${results.length} - ${kind} drift invalidates earlier audit`);
  }
  assert.throws(() => parseTestingArgs(['--base']), /requires a Git revision/u);
  results.push({ name: 'missing base argument is rejected', result: 'pass' }); console.log(`ok ${results.length} - missing base argument is rejected`);
  console.log(`1..${results.length}`);
  console.log(`# Native Git/CLI fixture checks: ${results.length}; live Agent and device acceptance not observed.`);
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
