#!/usr/bin/env node
// Every Safeguard adapter must decide secret-bearing paths from one shared
// module. The probe matrix below must be denied by each adapter, and the
// ordinary controls must stay readable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeHostAction } from '../hooks/action-envelope.mjs';
import { evaluateClaudePreToolUse } from '../hooks/claude-code-safeguard-adapter.mjs';
import { evaluateCursorBeforeRead } from '../hooks/cursor-safeguard-adapter.mjs';
import { runCursorSafeguardHook } from '../hooks/cursor-safeguard-hook.mjs';
import { evaluateSafeguardAction } from '../hooks/safeguard-core.mjs';
import { sensitiveRelativePath } from '../hooks/safeguard-safe-io.mjs';
import { isSensitivePath, mentionsSensitivePath } from '../hooks/safeguard-sensitive-paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const deriveStage = () => ({ stage: 'implementation', surfaceClasses: [] });

// Probe paths only; no file content is created or read.
const SENSITIVE = [
  'memory/credential-inventory.local.md',
  '.envrc',
  'deploy/production.env',
  '.dev.vars',
  '.dev.vars.staging',
  '.config/gh/hosts.yml',
  '/Users/example/.docker/config.json',
  '/Users/example/.kube/config',
  'ops/kubeconfig',
  '.claude/settings.local.json',
  '.env',
  '.env.local',
  'C:\\Users\\example\\.env.production',
  '.git-credentials',
  '.npmrc',
  'secrets/app.txt',
  'certs/server.key',
  'keys/AuthKey_EXAMPLE.p8',
  '/Users/example/.ssh/id_ed25519',
  '/Users/example/.ssh/config',
  '/Users/example/.ssh/.env.pub',
  '/Users/example/.ssh/private/id_ed25519.pub',
  '/Users/example/.aws/.ssh/id_ed25519.pub',
  'secrets/secrets.ts',
  'secrets.ts/value.json',
  'src/secrets.json',
  'src/auth.json',
  '/Users/example/.aws/credentials',
  '/Users/example/.config/gcloud/application_default_credentials.json',
];

const ORDINARY = [
  '.env.example',
  '.dev.vars.example',
  'deploy/production.env.sample',
  'docs/README.md',
  'hooks/safeguard-sensitive-paths.mjs',
  'scripts/safeguard-sensitive-paths-selftest.mjs',
  'src/process.env',
  'src/settings.json',
  '.claude/settings.json',
  '.config/gh/config.yml',
  '/Users/example/.ssh/id_ed25519.pub',
  'C:\\Users\\example\\.ssh\\id_rsa.pub',
  'src/secrets.ts',
  'src/secret.py',
  'src/secrets.mjs',
];

function claudePre(toolName, toolInput) {
  return evaluateClaudePreToolUse({
    hook_event_name: 'PreToolUse',
    tool_name: toolName,
    tool_input: toolInput,
    cwd: '/repo',
  }, { repoRoot: '/repo', deriveStage });
}

function coreReadReasons(filePath) {
  const action = normalizeHostAction('read', { file_path: filePath }, { cwd: '/repo', repoRoot: '/repo' });
  return evaluateSafeguardAction(action, { host: 'claude-code', stage: 'implementation' }).reasons;
}

function cursorHookFallback(filePath) {
  return runCursorSafeguardHook('before-read', { file_path: filePath }, {
    beforeRead: () => { throw new Error('simulated evaluator failure'); },
  }).permission;
}

for (const probe of SENSITIVE) {
  assert.equal(isSensitivePath(probe), true, `shared module: ${probe}`);
  assert.equal(claudePre('Read', { file_path: probe })?.hookSpecificOutput?.permissionDecision, 'deny', `Claude Read: ${probe}`);
  assert.equal(evaluateCursorBeforeRead({ file_path: probe }, { deriveStage })?.permission, 'deny', `Cursor read: ${probe}`);
  assert.equal(cursorHookFallback(probe), 'deny', `Cursor hook fallback: ${probe}`);
  assert.equal(sensitiveRelativePath(probe), true, `safe I/O: ${probe}`);
  assert.ok(coreReadReasons(probe).includes('secret-bearing-file-read'), `kernel read: ${probe}`);
  assert.equal(normalizeHostAction('read', { file_path: probe }, {}).credentialUse, true, `action envelope: ${probe}`);
}

for (const control of ORDINARY) {
  assert.equal(isSensitivePath(control), false, `shared module control: ${control}`);
  assert.equal(claudePre('Read', { file_path: control }), null, `Claude Read control: ${control}`);
  assert.equal(evaluateCursorBeforeRead({ file_path: control }, { deriveStage })?.permission, 'allow', `Cursor read control: ${control}`);
  assert.equal(cursorHookFallback(control), 'allow', `Cursor hook fallback control: ${control}`);
  assert.equal(sensitiveRelativePath(control), false, `safe I/O control: ${control}`);
  assert.deepEqual(coreReadReasons(control), [], `kernel read control: ${control}`);
}

// Discovery and search scopes name paths inside globs.
assert.equal(claudePre('Glob', { pattern: '**/.envrc' })?.hookSpecificOutput?.permissionDecision, 'deny');
assert.equal(claudePre('Glob', { pattern: '**/*.md', path: '.kube/config' })?.hookSpecificOutput?.permissionDecision, 'deny');
assert.equal(claudePre('Grep', { pattern: 'x', glob: '{.dev.vars,src/**}' })?.hookSpecificOutput?.permissionDecision, 'deny');
assert.equal(claudePre('Glob', { pattern: 'hooks/**/*.mjs' }), null);
assert.equal(mentionsSensitivePath('cat ./.claude/settings.local.json'), true);
assert.equal(mentionsSensitivePath('node scripts/run-selftests.mjs --match safeguard'), false);

// A JavaScript spread (`...env`, `...process.env`) in command text is not a
// `*.env` file name; real `.env` files named in a command still are.
const SPREAD_COMMANDS = [
  'node -e "const a = { ...env, X: 1 }"',
  "python3 - <<'PY'\nsource = 'spawn(cmd, { env: { ...process.env, A: 1 } })'\nPY",
];
for (const command of SPREAD_COMMANDS) {
  assert.equal(mentionsSensitivePath(command), false, `spread is not a path: ${command}`);
  assert.equal(claudePre('Bash', { command })?.hookSpecificOutput?.permissionDecision ?? null, null, `Claude Bash spread: ${command}`);
}
assert.equal(isSensitivePath('..env'), false);
for (const command of ['cat .env', 'cat config/prod.env', 'cat ../.env']) {
  assert.equal(claudePre('Bash', { command })?.hookSpecificOutput?.permissionDecision, 'deny', `Claude Bash secret read: ${command}`);
}

// One owner: no adapter keeps a private copy of the path list.
const OWNER = 'hooks/safeguard-sensitive-paths.mjs';
const CONSUMERS = [
  'hooks/safeguard-core.mjs',
  'hooks/claude-code-safeguard-adapter.mjs',
  'hooks/cursor-safeguard-adapter.mjs',
  'hooks/cursor-safeguard-hook.mjs',
  'hooks/safeguard-safe-io.mjs',
  'hooks/action-envelope.mjs',
];
const PRIVATE_COPY = /git-credentials|\\\.pypirc|id_\(\?:rsa/;
for (const consumer of CONSUMERS) {
  const source = fs.readFileSync(path.join(root, consumer), 'utf8');
  assert.match(source, /from '\.\/safeguard-sensitive-paths\.mjs'/, `${consumer} must import the shared module`);
  assert.equal(PRIVATE_COPY.test(source), false, `${consumer} must not keep a private sensitive-path list`);
}

// Every install surface that ships the adapters ships the shared module.
const moduleManifest = JSON.parse(fs.readFileSync(path.join(root, 'modules/safeguard/module.json'), 'utf8'));
const runtimeFiles = moduleManifest.resources.find((resource) => resource.id === 'runtime').files;
assert.ok(runtimeFiles.includes(path.basename(OWNER)), 'safeguard module runtime must ship the shared module');
const adoptionAssets = fs.readFileSync(path.join(root, 'scripts/devrules-lib/repo-init-assets.mjs'), 'utf8');
assert.ok(adoptionAssets.includes(`'${path.basename(OWNER)}'`), 'project adoption must copy the shared module');

console.log('safeguard-sensitive-paths-selftest: ok');
