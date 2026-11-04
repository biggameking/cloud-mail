#!/usr/bin/env node
import assert from 'node:assert/strict';

import { normalizeHostAction } from '../hooks/action-envelope.mjs';
import { buildGateGuard } from '../hooks/pi-gate-guard.mjs';
import { evaluateSafeguardAction } from '../hooks/safeguard-core.mjs';

const registry = {
  schemaVersion: 1,
  rules: [{
    ruleId: 'force-push', rulePath: 'workflows/git.md', mode: 'observe',
    protect: [{ tools: ['bash'], command: '\\bgit\\s+push.*--force\\b', remediation: 'Use lease.' }],
  }, {
    ruleId: 'protected-file', rulePath: 'rules/source.md', mode: 'enforce',
    protect: [{ tools: ['edit'], path: 'routing/**', remediation: 'Checkpoint first.' }],
  }],
};

const command = normalizeHostAction('exec_command', { cmd: 'git push origin main --force' });
assert.deepEqual(Object.keys(command).sort(), [
  'arguments', 'authorityBoundary', 'command', 'commandClassification', 'credentialUse', 'effectClass',
  'executionCwd', 'executionCwdScope', 'host', 'kind', 'outsideRepo', 'pathScope', 'paths',
  'recoverability', 'schemaVersion',
]);
assert.equal(command.kind, 'command');
assert.equal(command.effectClass, 'destructive');
assert.equal(command.authorityBoundary, 'protected');

const readCommand = normalizeHostAction('bash', { command: 'rg -n TODO .' }, { cwd: '/repo', repoRoot: '/repo' });
assert.equal(readCommand.commandClassification.status, 'proven-read-only');
assert.equal(readCommand.pathScope, 'repo');
assert.equal(readCommand.executionCwdScope, 'repo');
assert.equal(normalizeHostAction('bash', { command: 'cat /etc/passwd' }, { cwd: '/repo', repoRoot: '/repo' }).outsideRepo, true);
assert.equal(normalizeHostAction('bash', { command: 'cat .npmrc' }, { cwd: '/repo', repoRoot: '/repo' }).credentialUse, true);

// Inert audit append fixtures: interpreter prose is data, never a signer call.
const auditPath = 'docs/audits/mobile-progress.md';
const buildEvidence = 'Flutter build ios --simulator --debug --no-codesign --no-pub produced Runner.app; compilation only.';
const appendCode = `from pathlib import Path; p=Path("${auditPath}"); p.open("a").write("${buildEvidence}")`;
const rewriteCode = `from pathlib import Path\np=Path("${auditPath}")\ns=p.read_text()\ns+="${buildEvidence}"\np.write_text(s)`;
for (const fixture of [
  `python3 -c '${appendCode}'`,
  `devrules safeguard run -- python3 -c '${appendCode}'`,
  `python3 <<'PY'\n${rewriteCode}\nPY`,
  'flutter build ios --simulator --no-codesign',
]) {
  const normalized = normalizeHostAction('bash', { command: fixture }, { cwd: '/repo', repoRoot: '/repo' });
  assert.equal(normalized.credentialUse, false, 'audit prose and unsigned build flags do not activate credentials');
  assert.equal(evaluateSafeguardAction(normalized, { host: 'codex' }).decision, 'allow', 'ordinary audit input stays allowed');
}
for (const fixture of [
  'codesign --verify Runner.app',
  '/usr/bin/codesign --verify Runner.app',
  'sudo codesign --verify Runner.app',
  `sh -c 'codesign --verify Runner.app'`,
  `python3 -c "import subprocess; subprocess.run('codesign --verify Runner.app', shell=True)"`,
]) {
  assert.equal(normalizeHostAction('bash', { command: fixture }).credentialUse, true, 'actual credential operations remain classified');
}
const secretRead = normalizeHostAction('bash', { command: `python3 -c 'from pathlib import Path; print(Path(".env").read_text())'` });
assert.equal(evaluateSafeguardAction(secretRead, { host: 'codex' }).decision, 'block', 'secret sources stay blocked');
assert.notEqual(normalizeHostAction('bash', { command: "sed -n '1,5p' README.md" }, { cwd: '/repo', repoRoot: '/repo' }).commandClassification.status, 'proven-read-only');
assert.notEqual(normalizeHostAction('bash', { command: 'file README.md' }, { cwd: '/repo', repoRoot: '/repo' }).commandClassification.status, 'proven-read-only');
assert.notEqual(normalizeHostAction('bash', { command: 'git diff --output=leak.patch' }, { cwd: '/repo', repoRoot: '/repo' }).commandClassification.status, 'proven-read-only');

const guard = buildGateGuard(registry, { repoRoot: '/repo' });
const commandHit = guard.evaluateAction(command);
assert.equal(commandHit.ruleId, 'force-push');
assert.equal(commandHit.coverage, 'observed');
assert.equal(guard.evaluate('bash', { command: 'git push origin main --force' }).ruleId, 'force-push');

const write = normalizeHostAction('apply_patch', { path: '/repo/routing/root.json' }, { repoRoot: '/repo' });
const commandShapedEdit = normalizeHostAction('apply_patch', { path: '/repo/test.mjs', command: 'printenv' }, { repoRoot: '/repo' });
assert.equal(commandShapedEdit.command, '', 'typed file edits cannot execute command-shaped fixture data');
assert.equal(commandShapedEdit.effectClass, 'local-write');
const longCommand = ' '.repeat(4100) + 'env';
assert.equal(normalizeHostAction('bash', { command: longCommand }).command, longCommand, 'guard input must retain protected suffixes');
const writeHit = guard.evaluateAction(write);
assert.equal(writeHit.ruleId, 'protected-file');
assert.equal(writeHit.coverage, 'enforced');
assert.equal(guard.coverage().status, 'instrumented');

// These are inert strings passed only to pure classifiers, never to a shell.
// A familiar read program cannot make substitutions or write options safe.
for (const fixture of [
  'cat "`node malicious.js`"',
  'cat "$(node malicious.js)"',
  'cat README.md > output.txt',
  'cat README.md; node malicious.js',
  'rg --pre="node malicious.js" needle .',
  'git diff --ext-diff',
  'git -c core.pager=malicious log',
  'find . -exec node malicious.js {} +',
  'find . -delete',
  'node malicious.js',
  'python3 -c "import shutil; shutil.rmtree(target)"',
  'TARGET=/ node malicious.js',
]) {
  const action = normalizeHostAction('bash', { command: fixture }, { cwd: '/repo', repoRoot: '/repo' });
  assert.notEqual(action.commandClassification.status, 'proven-read-only', fixture);
}
for (const fixture of [
  'cat README.md',
  'git status --short',
  'rg -n needle src',
  "cat '`literal-filename`'",
]) {
  const action = normalizeHostAction('bash', { command: fixture }, { cwd: '/repo', repoRoot: '/repo' });
  assert.equal(action.commandClassification.status, 'proven-read-only', fixture);
}

// Normalization exposes uncertainty; it is not an interpreter sandbox or a
// provider authorizer. Unknown tools must not inherit read-only guarantees.
const sdkCall = normalizeHostAction('custom_storage_sdk', { operation: 'delete', target: 'bucket' });
assert.equal(sdkCall.kind, 'unknown');
assert.equal(sdkCall.effectClass, 'unknown');
assert.equal(sdkCall.recoverability, 'unknown');
const escapedPath = normalizeHostAction('write_file', { path: '/repo/../outside.txt' }, { repoRoot: '/repo' });
assert.equal(escapedPath.outsideRepo, true);
assert.equal(escapedPath.pathScope, 'outside');

console.log('action envelope selftest: PASS');
