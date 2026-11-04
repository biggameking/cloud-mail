import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInstall, parseArgs, runHermesCli } from '../install.mjs';
import { executeBridge } from '../bridge.mjs';
import { checkedPath, readBounded } from '../paths.mjs';

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hermes-continuation-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'), home = path.join(root, 'profile'), repo = path.join(root, 'project');
  await fs.cp(PACKAGE, path.join(source, 'integrations/hermes-host'), { recursive: true,
    filter: (f) => !f.includes('__pycache__') && !f.endsWith('/tests') });
  await fs.mkdir(path.join(source, 'routing'), { recursive: true });
  await fs.writeFile(path.join(source, 'always-readme.md'), '# Shared contract');
  await fs.writeFile(path.join(source, 'routing/root.json'), '{}');
  await fs.mkdir(repo);
  const target = path.join(home, 'plugins/devrules');
  const data = path.join(home, 'plugin-data/devrules/installations');
  const options = { templateRoot: source, packageRoot: PACKAGE };
  const args = (command, apply = false) => ({ command, home, apply, json: true });
  return { root, source, home, repo, target, data, options, args };
}
async function adopt(repo, partial = false) {
  await fs.mkdir(path.join(repo, 'devrules/routing'), { recursive: true });
  await fs.writeFile(path.join(repo, 'devrules/always-readme.md'), '# Local contract');
  if (!partial) await fs.writeFile(path.join(repo, 'devrules/routing/root.json'), '{}');
}
function owners(queryRoot, actualRoot = queryRoot) {
  return {
    parseRoutingArgs: () => ({}),
    executeRoutingQuery(args) {
      assert.equal(args.repo, queryRoot);
      return { root: actualRoot, exitCode: 0, result: { routes: [] } };
    },
    compactRoutingResult: () => ({ status: 'matched', routes: [], requiredReads: [], receiptId: 'fixture' }),
    workflowHostProfile: (id) => ({ id }),
    buildWorkflowActivationPlan: () => ({ status: 'active' }),
  };
}
const request = (repo, operation = 'status') => ({ schemaVersion: 1, repo, operation, prompt: operation === 'route' ? 'review code' : '' });

test('nested cwd inherits nearest project authority and keeps observed cwd identity', async (t) => {
  const f = await fixture(t); await adopt(f.repo);
  const cwd = path.join(f.repo, 'src/feature'); await fs.mkdir(cwd, { recursive: true });
  const response = await executeBridge(request(cwd, 'route'), { templateRoot: f.source,
    owners: owners(f.repo, path.join(f.repo, 'devrules')) });
  assert.equal(response.repo, cwd);
  assert.equal(response.projectRoot, f.repo);
  assert.equal(response.authority.root, path.join(f.repo, 'devrules'));
});

test('nearest Git boundary prevents borrowing an outer repository authority', async (t) => {
  const f = await fixture(t); await adopt(f.repo);
  const nested = path.join(f.repo, 'nested'); await fs.mkdir(path.join(nested, '.git'), { recursive: true });
  const cwd = path.join(nested, 'src'); await fs.mkdir(cwd);
  const result = await executeBridge(request(cwd), { templateRoot: f.source });
  assert.equal(result.projectRoot, nested);
  assert.equal(result.authority.root, f.source);
});

test('linked-worktree Git marker is a boundary without reading or executing its target', async (t) => {
  const f = await fixture(t); await adopt(f.repo);
  const nested = path.join(f.repo, 'worktree'); await fs.mkdir(path.join(nested, 'src'), { recursive: true });
  await fs.writeFile(path.join(nested, '.git'), 'gitdir: /unavailable/never-follow');
  const result = await executeBridge(request(path.join(nested, 'src')), { templateRoot: f.source });
  assert.equal(result.projectRoot, nested);
  assert.equal(result.authority.root, f.source);
});

test('partial ancestor authority fails instead of quietly selecting shared source', async (t) => {
  const f = await fixture(t); await adopt(f.repo, true);
  const cwd = path.join(f.repo, 'src'); await fs.mkdir(cwd);
  await assert.rejects(executeBridge(request(cwd), { templateRoot: f.source }), /partial-project-authority/);
});

test('unadopted non-Git office directory remains the selected scope', async (t) => {
  const f = await fixture(t);
  const result = await executeBridge(request(f.repo), { templateRoot: f.source });
  assert.equal(result.repo, f.repo);
  assert.equal(result.projectRoot, f.repo);
  assert.equal(result.authority.root, f.source);
  assert.deepEqual(await fs.readdir(f.repo), []);
});

test('both parser and public installer reject unknown mutation modes', async (t) => {
  const f = await fixture(t);
  await assert.rejects(runInstall({ ...f.args('unknown', true) }, f.options), /unsupported-installer-command/);
  await assert.rejects(fs.lstat(f.home), { code: 'ENOENT' });
  await assert.rejects(runInstall({ ...f.args('install'), apply: 'false' }, f.options), /invalid-apply/);
  assert.throws(() => parseArgs(['install', '--surface', 'hermes', '--surface', 'hermes']), /duplicate/);
});

test('lexical parent traversal cannot normalize away a symlink or ambiguous project', async (t) => {
  const f = await fixture(t);
  await assert.rejects(checkedPath(`${f.repo}/../project`), /parent-traversal/);
  assert.throws(() => parseArgs(['install', '--hermes-home', `${f.home}/../profile`]), /parent-traversal/);
});

test('unknown empty directories are preserved and block update/remove', async (t) => {
  const f = await fixture(t); await runInstall(f.args('install', true), f.options);
  await fs.mkdir(path.join(f.target, 'user-notes'));
  await assert.rejects(runInstall(f.args('remove', true), f.options), /unowned-installation-content/);
  assert.equal((await fs.stat(path.join(f.target, 'user-notes'))).isDirectory(), true);
});

test('staging-time user edits prevent the old generation from being moved', async (t) => {
  const f = await fixture(t); await runInstall(f.args('install', true), f.options);
  await fs.appendFile(path.join(f.source, 'integrations/hermes-host/bridge.mjs'), '\n// update fixture\n');
  const original = fs.writeFile;
  let injected = false;
  fs.writeFile = async (file, bytes, ...rest) => {
    const value = await original(file, bytes, ...rest);
    if (!injected && String(file).includes('stage-') && String(file).endsWith('installation.json')) {
      injected = true;
      await original(path.join(f.target, 'runtime.py'), '# unique later user edit');
    }
    return value;
  };
  try {
    await assert.rejects(runInstall(f.args('install', true), f.options), /owned-file-drift|installation-changed/);
  } finally { fs.writeFile = original; }
  assert.equal(injected, true);
  assert.equal(await fs.readFile(path.join(f.target, 'runtime.py'), 'utf8'), '# unique later user edit');
});

test('a replaced installer lock is never unlinked by the old owner', async (t) => {
  const f = await fixture(t);
  const lockPath = path.join(f.data, 'install.lock');
  const options = { ...f.options, publish: async (stage, target) => {
    await fs.rename(lockPath, path.join(f.data, 'retained-original-lock'));
    await fs.writeFile(lockPath, 'replacement-owner', { flag: 'wx' });
    await fs.rename(stage, target);
  } };
  try { await runInstall(f.args('install', true), options); } catch { /* lost ownership is allowed to fail */ }
  assert.equal(await fs.readFile(lockPath, 'utf8'), 'replacement-owner');
});

test('failed initial publication retains an actionable recovery record', async (t) => {
  const f = await fixture(t);
  await assert.rejects(runInstall(f.args('install', true), { ...f.options,
    publish: async (stage, target) => {
      await fs.rename(stage, target);
      await fs.appendFile(path.join(target, 'runtime.py'), '\n# concurrent unique content');
    },
  }), /owned-file-drift/);
  assert.match(await fs.readFile(path.join(f.target, 'runtime.py'), 'utf8'), /unique content/);
  assert.equal(JSON.parse(await fs.readFile(path.join(f.data, 'install.lock'), 'utf8')).target, f.target);
});

test('read-only missing audit and repeated remove stay non-mutating', async (t) => {
  const f = await fixture(t);
  assert.equal((await runInstall(f.args('audit'), f.options)).status, 'fail');
  assert.equal((await runInstall(f.args('remove', true), f.options)).changed, false);
  await assert.rejects(fs.lstat(f.home), { code: 'ENOENT' });
});

test('bounded reader rejects unsafe limits and preserves content at exact cap', async (t) => {
  const f = await fixture(t), file = path.join(f.repo, 'data'); await fs.writeFile(file, '12345');
  assert.equal((await readBounded(file, 5)).toString(), '12345');
  await assert.rejects(readBounded(file, 4), /file-over-budget/);
  await assert.rejects(readBounded(file, -1), /invalid-read-limit/);
});

test('CLI errors carry a stable code but do not leak raw input', async (t) => {
  const f = await fixture(t); let stdout = '', stderr = '';
  const result = await runHermesCli(['execute-private-task-SECRET', '--json'], {
    stdout: (s) => { stdout += s; }, stderr: (s) => { stderr += s; },
  }, f.options);
  assert.equal(result.exitCode, 1);
  assert.equal(JSON.parse(stdout).reason, 'unsupported-installer-command');
  assert.doesNotMatch(stdout + stderr, /SECRET/);
});
