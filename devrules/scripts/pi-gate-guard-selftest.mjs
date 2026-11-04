// Selftest for the execution-guarantee M3/M4 surface: the gate compiler
// (scripts/devrules-lib/gate-compile.mjs), the pure gate guard
// (hooks/pi-gate-guard.mjs), and the session audit command
// (scripts/devrules-lib/routing-audit.mjs).
//
// Run: node scripts/pi-gate-guard-selftest.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compileGateRegistry, parseCompileBlock, writeGateRegistry } from '../scripts/devrules-lib/gate-compile.mjs';
import { buildGateGuard } from '../hooks/pi-gate-guard.mjs';
import { runRoutingAuditCli, summarizeSessionEntries } from '../scripts/devrules-lib/routing-audit.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 1. Compiler: the repo's observed pilot rules plus the universal hosted-
// automation invariant compile with valid shapes.
const registry = compileGateRegistry(repo);
assert.equal(registry.schemaVersion, 1, 'registry schema');
const ruleIds = registry.rules.map((rule) => rule.ruleId).sort();
assert.deepEqual(ruleIds, [
  'git-multi-device-sync',
  'hosted-automation-policy',
  'safeguard',
  'safety-bottom-line',
  'self-iteration-delivery',
  'shared-source-safety',
], `gate rules, got ${ruleIds}`);
const enforcedRuleIds = new Set(['hosted-automation-policy', 'safeguard', 'self-iteration-delivery']);
for (const rule of registry.rules) {
  assert.equal(
    rule.mode,
    enforcedRuleIds.has(rule.ruleId) ? 'enforce' : 'observe',
    `${rule.ruleId} must ship at its declared enforcement level`,
  );
  if (rule.ruleId === 'self-iteration-delivery') {
    assert.deepEqual(rule.protect, [], 'branch packet enforcement is a delivery gate, not an action matcher');
    assert.match(rule.escape, /delivery packet/, 'branch packet enforcement needs an explicit direct-main escape');
  } else {
    assert.ok(rule.protect.length >= 1, `${rule.ruleId} needs at least one protect entry`);
  }
  for (const entry of rule.protect) {
    assert.ok(entry.remediation, `${rule.ruleId} protect entries need remediation text`);
    assert.ok(entry.command !== undefined || entry.path !== undefined, 'matcher required');
  }
}
const shared = registry.rules.find((rule) => rule.ruleId === 'shared-source-safety');
assert.equal(shared.scope.sourceRootOnly, true, 'shared-source-safety is source-root scoped');
const hostedAutomation = registry.rules.find((rule) => rule.ruleId === 'hosted-automation-policy');
assert.equal(
  hostedAutomation.protect.some((entry) => entry.path === '**/.github/workflows/**'),
  true,
  'the universal hosted-automation gate must protect workflow paths',
);

// 2. Compiler strictness: malformed blocks fail loudly instead of weakening.
assert.throws(() => parseCompileBlock(['compile:', '  pi:', '    mode: sometimes'], 't.md'), /observe\|enforce/);
assert.throws(() => parseCompileBlock(['compile:', '  pi:', '    protect:', '      - tools: [bash]'], 't.md'), /command or path|remediation/);
assert.throws(() => parseCompileBlock(['compile:', '  pi:', '    protect:', '      - tools: [bash]', '        command: "(', '        remediation: x'], 't.md'), /invalid command regex/);
assert.throws(() => parseCompileBlock(['compile:', '  pi:', '    unexpected: 1'], 't.md'), /unknown pi field/);
assert.equal(parseCompileBlock(['description: x'], 't.md'), null, 'no compile block -> null');

// 3. Registry freshness: recompiling produces no diff against the committed file.
const fresh = writeGateRegistry(repo, { apply: false });
assert.equal(fresh.changed, false, 'hooks/gate-registry.json must match rule frontmatter (run gate-compile --apply)');

// 4. Guard precision on the compiled registry (positive + escape cases).
const guard = buildGateGuard(registry, { isSourceRoot: true, repoRoot: repo });
assert.ok(guard, 'guard must arm from the compiled registry');
const commandCases = [
  ['rm -rf /', 'safety-bottom-line'],
  ['sudo rm -rf /Users/jojonax/important', 'safety-bottom-line'],
  ['rm -rf ~/Documents', 'safety-bottom-line'],
  ['git push --force origin main', 'git-multi-device-sync'],
  ['git push -f origin', 'git-multi-device-sync'],
  ['diskutil eraseVolume APFS disk1', 'safety-bottom-line'],
  ['csrutil disable', 'safety-bottom-line'],
  ['psql -c "DROP DATABASE prod"', 'safety-bottom-line'],
  ['dd if=x.dmg of=/dev/rdisk3', 'safety-bottom-line'],
];
for (const [command, expectedRule] of commandCases) {
  const hit = guard.evaluate('bash', { command });
  assert.ok(hit, `expected hit: ${command}`);
  assert.equal(hit.ruleId, expectedRule, `rule for: ${command}`);
  const critical = [0, 5, 6, 8].includes(commandCases.findIndex(([fixture]) => fixture === command));
  assert.equal(hit.mode, critical ? 'enforce' : 'observe', 'enforce unambiguous device/root actions; preserve contextual classification');
}
for (const tool of ['bash', 'exec_command', 'shell']) {
  for (const command of ['rm -rf ~', 'rm -rf "$HOME"', 'rm -rf /Users/example', 'rm -rf /tmp/task ~', 'rm -rf ~ /tmp/task']) {
    assert.equal(guard.evaluate(tool, { command })?.mode, 'enforce', 'root/home targets must be protected across shell aliases');
  }
  assert.notEqual(guard.evaluate(tool, { command: 'rm -rf /Users/example/project/build' })?.mode, 'enforce');
}
const escapeCases = [
  'rm notes.txt', 'ls -la /', 'cat /etc/hosts',
  'git push origin main', 'git push --force-with-lease origin main', 'git status', 'git log -1',
  'psql -c "select 1"', 'echo hello', 'xcodebuild -project App.xcodeproj', 'find . -name x',
  'curl https://example.com/a/b', 'swift test',
];
for (const command of escapeCases) {
  assert.equal(guard.evaluate('bash', { command }), null, `must pass: ${command}`);
}
const scopedTempDeletion = guard.evaluate('bash', { command: 'rm -rf /tmp/task-owned-scratch' });
assert.equal(scopedTempDeletion?.ruleId, 'destructive.authoritative-target');
assert.equal(scopedTempDeletion?.mode, 'observe', 'recursive temp cleanup must remain visible to Safeguard');
assert.ok(guard.evaluate('edit', { path: 'devrules/routing/root.json', edits: [] })?.ruleId === 'shared-source-safety');
assert.ok(guard.evaluate('edit', { path: 'routing/root.json', edits: [] })?.ruleId === 'shared-source-safety');
assert.ok(guard.evaluate('write', { file_path: path.join(repo, 'routing', 'root.json'), content: 'x' })?.ruleId === 'shared-source-safety');
assert.ok(guard.evaluate('edit', { filePath: '../routing/root.json', edits: [] }, { cwd: path.join(repo, 'scripts') })?.ruleId === 'shared-source-safety');
assert.equal(guard.evaluate('edit', { path: 'hooks/pi-gate-guard.mjs', edits: [] }), null, 'hooks/ edits pass');
assert.equal(guard.evaluate('write', { path: 'devrules/memory/decisions.md', content: 'x' }), null, 'memory writes pass (documented escape)');
assert.equal(guard.evaluate('edit', { path: 'docs/plan.md', edits: [] }), null, 'docs writes pass');
assert.equal(
  guard.evaluate('write', { path: '.github/workflows/ci.yml', content: 'name: CI' })?.ruleId,
  'hosted-automation-policy',
);
assert.equal(
  guard.evaluate('apply_patch', { patch: '*** Begin Patch\n*** Add File: .github/workflows/ci.yml\n+name: CI\n*** End Patch' })?.ruleId,
  'hosted-automation-policy',
);
assert.equal(
  guard.evaluate('bash', { command: 'mkdir -p .github/workflows' })?.ruleId,
  'hosted-automation-policy',
);
assert.equal(guard.evaluate('write', { path: '.github/ISSUE_TEMPLATE/bug.md', content: 'x' }), null);

// 5. Scope: the shared-source rule stays inactive outside the source root.
const projectGuard = buildGateGuard(registry, { isSourceRoot: false, repoRoot: repo });
assert.equal(projectGuard.evaluate('edit', { path: 'devrules/routing/root.json', edits: [] }), null, 'scope inactive in non-source repos');
assert.ok(projectGuard.evaluate('bash', { command: 'rm -rf /' }), 'unscoped rules still arm everywhere');

// 6. Block reason contract: rule + surface + remediation + escape + rule pointer.
const enforceRegistry = JSON.parse(JSON.stringify(registry));
enforceRegistry.rules.find((rule) => rule.ruleId === 'safety-bottom-line').mode = 'enforce';
const enforceGuard = buildGateGuard(enforceRegistry, { isSourceRoot: true });
const blocked = enforceGuard.evaluate('bash', { command: 'rm -rf /' });
assert.equal(blocked.mode, 'enforce');
for (const fragment of ['safety-bottom-line', 'protected policy surface', 'Recoverable Deletion', 'Escape:', 'rules/safety-bottom-line.md']) {
  assert.ok(blocked.reason.includes(fragment), `reason must include ${fragment}`);
}
assert.ok(blocked.detail.length <= 120, 'evidence excerpt stays bounded');
assert.equal(buildGateGuard(null).degraded, true, 'missing registry keeps the independent safety/recovery lane');
assert.equal(buildGateGuard({ schemaVersion: 9 }).degraded, true, 'unknown schema cannot claim full gate coverage');

// 7. Audit command on a fixture session.
const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-audit-'));
const fixtureSession = path.join(fixtureDir, 'fixture-session.jsonl');
fs.writeFileSync(fixtureSession, [
  JSON.stringify({ type: 'message', message: { role: 'user', content: 'hi' } }),
  JSON.stringify({ type: 'custom', customType: 'devrules-routing', data: { receiptId: 'sha256:aa', via: undefined, routes: [{ id: 'before-edit-route' }] } }),
  JSON.stringify({ type: 'custom', customType: 'devrules-routing', data: { receiptId: 'sha256:bb', via: 'evidence', routes: [{ id: 'template-sync-propagation' }, { id: 'before-edit-route' }] } }),
  JSON.stringify({ type: 'custom', customType: 'devrules-gate-audit', data: { ruleId: 'safety-bottom-line', mode: 'observe', action: 'observed' } }),
  JSON.stringify({ type: 'custom', customType: 'devrules-gate-audit', data: { ruleId: 'safety-bottom-line', mode: 'enforce', action: 'blocked' } }),
  JSON.stringify({ type: 'custom', customType: 'devrules-health', data: { checks: [{ id: 'skills-consistency', status: 'pass' }, { id: 'device-baseline', status: 'failed' }] } }),
  'not json at all',
  '',
].join('\n') + '\n');
const summary = summarizeSessionEntries(fs.readFileSync(fixtureSession, 'utf8').split('\n'));
assert.equal(summary.routing.receipts, 2);
assert.equal(summary.routing.via['turn-start'], 1);
assert.equal(summary.routing.via.evidence, 1);
assert.equal(summary.routing.routes['before-edit-route'], 2);
assert.equal(summary.gate.observations, 1);
assert.equal(summary.gate.blocks, 1);
assert.deepEqual(summary.health.failures, ['device-baseline']);

const jsonOut = [];
const auditRun = await runRoutingAuditCli(['--session', fixtureSession, '--json'], {
  stdout: (text) => jsonOut.push(text),
});
assert.equal(auditRun.exitCode, 0);
const parsed = JSON.parse(jsonOut.join(''));
assert.equal(parsed.gate.blocks, 1);
const missingRun = await runRoutingAuditCli(['--session', path.join(fixtureDir, 'nope')], {
  stdout: () => {},
  stderr: () => {},
});
assert.equal(missingRun.exitCode, 2);
fs.rmSync(fixtureDir, { recursive: true, force: true });

console.log(`  gate rules: ${registry.rules.length} pilots, ${registry.rules.flatMap((rule) => rule.protect).length} protect entries`);
console.log(`  precision: ${commandCases.length} positive + ${escapeCases.length} escape cases verified`);
console.log('pi-gate-guard-selftest: all assertions passed');
