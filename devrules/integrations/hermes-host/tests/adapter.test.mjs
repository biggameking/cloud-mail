import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInstall, parseArgs, runHermesCli } from '../install.mjs';
import { executeBridge, main as bridgeMain } from '../bridge.mjs';
import { checkedPath, sha256 } from '../paths.mjs';
import { Readable } from 'node:stream';

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-hermes-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source with spaces');
  const home = path.join(root, 'profile');
  const repo = path.join(root, '项目');
  await fs.mkdir(path.join(source, 'routing'), { recursive: true });
  await fs.mkdir(path.join(source, 'integrations'), { recursive: true });
  await fs.cp(PACKAGE, path.join(source, 'integrations/hermes-host'), { recursive: true,
    filter: (name) => !name.includes('__pycache__') && !name.includes(`${path.sep}tests`) });
  await fs.writeFile(path.join(source, 'always-readme.md'), '# Fixture operating contract\n');
  await fs.writeFile(path.join(source, 'routing/root.json'), '{}\n');
  await fs.mkdir(repo);
  const options = { templateRoot: source, packageRoot: PACKAGE };
  const args = (command, apply = false) => ({ command, home, apply, json: true });
  return { root, source, home, repo, options, args, target: path.join(home, 'plugins/devrules') };
}

function owners(expectedRepo, overrides = {}) {
  const calls = [];
  return {
    calls,
    parseRoutingArgs() { return { events: [], facts: {}, relPaths: [], prompt: '' }; },
    executeRoutingQuery(args) {
      calls.push(structuredClone(args));
      assert.equal(args.repo, expectedRepo);
      return { root: expectedRepo, exitCode: 0, result: { routes: [{ target: 'workflows/code-change.md' }] } };
    },
    compactRoutingResult() { return { status: 'matched', receiptId: 'fixture-receipt',
      routes: [{ target: 'workflows/code-change.md' }], requiredReads: ['rules/testing.md'], unresolved: [] }; },
    workflowHostProfile(host) { assert.equal(host, 'hermes'); return { id: host }; },
    buildWorkflowActivationPlan(_routes, options) {
      assert.equal(options.hostProfile.id, 'hermes'); return { status: 'active' };
    },
    ...overrides,
  };
}

const request = (repo, operation = 'route', prompt = 'fix the bug') => ({ schemaVersion: 1, operation, repo, prompt });

test('dry-run and absent audit never create the profile or config', async (t) => {
  const f = await fixture(t);
  const planned = await runInstall(f.args('install'), f.options);
  assert.equal(planned.status, 'dry-run');
  assert.equal(planned.applied, false);
  assert.equal((await runInstall(f.args('audit'), f.options)).status, 'fail');
  await assert.rejects(fs.lstat(f.home), { code: 'ENOENT' });
});

test('install is explicit, repeatable and preserves native configuration and skills', async (t) => {
  const f = await fixture(t);
  await fs.mkdir(path.join(f.home, 'skills'), { recursive: true });
  await fs.writeFile(path.join(f.home, 'config.yaml'), 'model: existing\n');
  await fs.writeFile(path.join(f.home, 'skills/keep.md'), 'user-owned');
  const result = await runInstall(f.args('install', true), f.options);
  assert.equal(result.installed, true);
  assert.equal(result.enabled, 'not-observed');
  assert.equal(result.runtimeVerified, false);
  assert.deepEqual(result.enable.argv, ['hermes', 'plugins', 'enable', 'devrules', '--no-allow-tool-override']);
  assert.equal((await runInstall(f.args('install', true), f.options)).changed, false);
  assert.equal((await runInstall(f.args('audit'), f.options)).status, 'pass');
  assert.equal(await fs.readFile(path.join(f.home, 'config.yaml'), 'utf8'), 'model: existing\n');
  assert.equal(await fs.readFile(path.join(f.home, 'skills/keep.md'), 'utf8'), 'user-owned');
});

test('an unowned directory or locally edited file is never overwritten or removed', async (t) => {
  const f = await fixture(t);
  await fs.mkdir(f.target, { recursive: true });
  await fs.writeFile(path.join(f.target, 'important.txt'), 'unique');
  await assert.rejects(runInstall(f.args('install', true), f.options));
  assert.equal(await fs.readFile(path.join(f.target, 'important.txt'), 'utf8'), 'unique');
  await fs.rm(f.target, { recursive: true }); // fixture setup only
  await runInstall(f.args('install', true), f.options);
  await fs.appendFile(path.join(f.target, 'runtime.py'), '\n# local user edit\n');
  for (const command of ['install', 'remove', 'audit']) {
    await assert.rejects(runInstall(f.args(command, command !== 'audit'), f.options), /owned-file-drift/);
  }
  assert.match(await fs.readFile(path.join(f.target, 'runtime.py'), 'utf8'), /local user edit/);
});

test('symlinked homes, ancestors and managed files fail closed', async (t) => {
  if (process.platform === 'win32') return t.skip('junction fixture requires Windows acceptance');
  const f = await fixture(t);
  await fs.mkdir(f.home);
  const alias = path.join(f.root, 'alias');
  await fs.symlink(f.home, alias, 'dir');
  await assert.rejects(runInstall({ ...f.args('install', true), home: alias }, f.options), /symlink/);
  await runInstall(f.args('install', true), f.options);
  const file = path.join(f.target, 'plugin.yaml');
  await fs.rename(file, path.join(f.root, 'retained.yaml'));
  await fs.symlink(path.join(f.root, 'retained.yaml'), file);
  await assert.rejects(runInstall(f.args('remove', true), f.options), /symlink/);
});

test('remove preserves the entire previous generation, including Python cache', async (t) => {
  const f = await fixture(t);
  await runInstall(f.args('install', true), f.options);
  await fs.mkdir(path.join(f.target, '__pycache__'));
  await fs.writeFile(path.join(f.target, '__pycache__/runtime.cpython-313.pyc'), 'cache');
  assert.equal((await runInstall(f.args('remove'), f.options)).applied, false);
  const removed = await runInstall(f.args('remove', true), f.options);
  assert.equal(removed.installed, false);
  await assert.rejects(fs.lstat(f.target), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(removed.preservedInstallation, '__pycache__/runtime.cpython-313.pyc'), 'utf8'), 'cache');
  assert.equal((await runInstall(f.args('remove', true), f.options)).changed, false);
});

test('update failures restore only the absent owned slot and retain staging', async (t) => {
  const f = await fixture(t);
  await runInstall(f.args('install', true), f.options);
  const before = await fs.readFile(path.join(f.target, 'installation.json'));
  await fs.appendFile(path.join(f.source, 'integrations/hermes-host/bridge.mjs'), '\n// revised\n');
  await assert.rejects(runInstall(f.args('install', true), {
    ...f.options, publish: async () => { throw new Error('injected-publish-failure'); },
  }), /injected-publish-failure/);
  assert.deepEqual(await fs.readFile(path.join(f.target, 'installation.json')), before);
  const result = await runInstall(f.args('install', true), f.options);
  assert.equal(result.changed, true);
  assert.deepEqual(await fs.readFile(path.join(result.preservedInstallation, 'installation.json')), before);
});

test('an existing installer lock prevents concurrent publication without age-based takeover', async (t) => {
  const f = await fixture(t);
  const data = path.join(f.home, 'plugin-data/devrules/installations');
  await fs.mkdir(data, { recursive: true });
  await fs.writeFile(path.join(data, 'install.lock'), 'another owner');
  await assert.rejects(runInstall(f.args('install', true), f.options), { code: 'EEXIST' });
  assert.equal(await fs.readFile(path.join(data, 'install.lock'), 'utf8'), 'another owner');
  await assert.rejects(fs.lstat(f.target), { code: 'ENOENT' });
});

test('strict installer parser preserves explicit opt-in and rejects accidental writes', () => {
  assert.equal(parseArgs(['install', '--surface', 'hermes', '--hermes-home', '/example']).apply, false);
  for (const argv of [['audit', '--apply'], ['install', '--surface', 'all'], ['install', '--hermes-home'], ['install', '--force']]) {
    assert.throws(() => parseArgs(argv));
  }
});

test('bridge uses the existing routing and activation owners without echoing the task', async (t) => {
  const f = await fixture(t);
  const impl = owners(f.source);
  const result = await executeBridge(request(f.repo, 'route', 'private sentence'), { templateRoot: f.source, owners: impl });
  assert.equal(result.status, 'ready');
  assert.equal(impl.calls[0].prompt, 'private sentence');
  assert.equal(result.authority.root, f.source);
  assert.match(result.context, /workflows[/\\]code-change.md/);
  assert.doesNotMatch(JSON.stringify(result), /private sentence/);
  assert.equal(result.runtimeVerified, false);
});

test('project authority wins; partial installations cannot silently fall back', async (t) => {
  const f = await fixture(t);
  const local = path.join(f.repo, 'devrules');
  await fs.mkdir(path.join(local, 'routing'), { recursive: true });
  await fs.writeFile(path.join(local, 'always-readme.md'), 'project-owned');
  await assert.rejects(executeBridge(request(f.repo), { templateRoot: f.source, owners: owners(f.source) }), /partial-project-authority/);
  await fs.writeFile(path.join(local, 'routing/root.json'), '{}');
  const impl = owners(f.repo, {
    executeRoutingQuery(args) { assert.equal(args.repo, f.repo); return { root: local, exitCode: 0, result: { routes: [] } }; },
    compactRoutingResult() { return { status: 'matched', receiptId: 'r', routes: [{ target: 'devrules/workflows/test.md' }], requiredReads: [] }; },
  });
  const result = await executeBridge(request(f.repo), { templateRoot: f.source, owners: impl });
  assert.equal(result.authority.root, local);
  assert.equal(result.authority.entryDigest, sha256('project-owned'));
  assert.match(result.context, /devrules[/\\]workflows[/\\]test.md/);
});

test('unsupported capability evidence, oversized closures and unsafe references remain explicit', async (t) => {
  const f = await fixture(t);
  let result = await executeBridge(request(f.repo), { templateRoot: f.source,
    owners: owners(f.source, { buildWorkflowActivationPlan() { return { status: 'blocked' }; } }) });
  assert.equal(result.status, 'degraded');
  result = await executeBridge(request(f.repo), { templateRoot: f.source, owners: owners(f.source, {
    compactRoutingResult() { return { status: 'matched', routes: Array.from({ length: 150 }, (_, i) => ({ target: `rules/${i}-large-rule.md` })) }; },
  }) });
  assert.equal(result.routing.reason, 'context-over-budget');
  assert.doesNotMatch(result.context, /Read owner:/);
  await assert.rejects(executeBridge(request(f.repo), { templateRoot: f.source, owners: owners(f.source, {
    compactRoutingResult() { return { routes: [{ target: '../secret' }] }; },
  }) }), /unsafe-owner-reference/);
});

test('status is read-only and source digests change when canonical instructions change', async (t) => {
  const f = await fixture(t);
  const a = await executeBridge(request(f.repo, 'status', ''), { templateRoot: f.source });
  await fs.writeFile(path.join(f.source, 'always-readme.md'), 'new canonical body');
  const b = await executeBridge(request(f.repo, 'status', ''), { templateRoot: f.source });
  assert.notEqual(a.authority.entryDigest, b.authority.entryDigest);
  assert.deepEqual(await fs.readdir(f.repo), []);
  await assert.rejects(fs.lstat(f.home), { code: 'ENOENT' });
});

test('invalid requests and over-budget stdin are rejected without task/error leakage', async () => {
  for (const raw of ['not json SECRET', JSON.stringify({ operation: 'exec', prompt: 'SECRET' }), 'x'.repeat(70 * 1024)]) {
    let output = '';
    const code = await bridgeMain(Readable.from([raw]), { write(value) { output += value; } });
    assert.equal(code, 1);
    assert.equal(JSON.parse(output).status, 'unavailable');
    assert.doesNotMatch(output, /SECRET|SyntaxError|stack/);
  }
});

test('runtime paths must be absolute, regular and non-symlinked', async (t) => {
  const f = await fixture(t);
  await assert.rejects(checkedPath('relative'));
  await assert.rejects(executeBridge({ ...request(f.repo), command: 'unexpected' }, { templateRoot: f.source }));
  await assert.rejects(executeBridge({ ...request(f.repo), schemaVersion: true }, { templateRoot: f.source }));
  await assert.rejects(executeBridge(request(f.repo, 'status', 'unexpected task'), { templateRoot: f.source }));
});

test('required Skills/actions/evidence survive the host projection with exact identity', async (t) => {
  const f = await fixture(t);
  const obligations = [
    { kind: 'skill', id: 'required-skill', skillId: 'ui-fidelity-engineering', requirement: 'required' },
    { kind: 'action', id: 'required-action', command: 'run exact focused proof', requirement: 'required' },
    { kind: 'evidence', id: 'required-proof', requirement: 'required' },
  ];
  const result = await executeBridge(request(f.repo), { templateRoot: f.source, owners: owners(f.source, {
    buildWorkflowActivationPlan() { return { status: 'degraded', planId: 'bound-plan', obligations,
      host: { missingCapabilities: ['skill-dispatch'] } }; },
  }) });
  for (const value of ['ui-fidelity-engineering', 'required-action', 'required-proof', 'skill-dispatch']) {
    assert.ok(result.context.includes(value));
  }
  assert.match(result.context, /skills dispatch resolve/);
  assert.equal(result.routing.planId, 'bound-plan');
  assert.equal(result.status, 'degraded');
});


test('standard CLI returns structured status and never delegates unknown mutations', async (t) => {
  const f = await fixture(t);
  let output = '', errors = '';
  const io = { stdout: (s) => { output += s; }, stderr: (s) => { errors += s; } };
  const result = await runHermesCli(['install', '--hermes-home', f.home, '--json'], io, f.options);
  assert.equal(result.exitCode, 0);
  assert.equal(JSON.parse(output).status, 'dry-run');
  await assert.rejects(fs.lstat(f.home), { code: 'ENOENT' });
  assert.equal((await runHermesCli(['exec', 'SECRET'], io, f.options)).exitCode, 1);
  assert.doesNotMatch(errors, /SECRET/);
});

test('conditional read obligations cannot be dropped by compact route projection', async (t) => {
  const f = await fixture(t);
  const result = await executeBridge(request(f.repo), { templateRoot: f.source, owners: owners(f.source, {
    buildWorkflowActivationPlan() { return { status: 'active', obligations: [
      { kind: 'read', target: 'rules/conditional-owner.md', requirement: 'required' },
    ] }; },
  }) });
  assert.ok(result.context.includes(path.join(f.source, 'rules/conditional-owner.md')));
});
