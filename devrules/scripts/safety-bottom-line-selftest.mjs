#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGateGuard } from '../hooks/pi-gate-guard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const [rule, alwaysReadme, accessRule, productionRule, localSecurity, repoInit, rootCatalog, operationsDomain, flatRegistry] = await Promise.all([
  fs.readFile(path.join(root, 'rules', 'safety-bottom-line.md'), 'utf8'),
  fs.readFile(path.join(root, 'always-readme.md'), 'utf8'),
  fs.readFile(path.join(root, 'rules', 'agent-access-mode-authorization.md'), 'utf8'),
  fs.readFile(path.join(root, 'rules', 'production-change-governance.md'), 'utf8'),
  fs.readFile(path.join(root, 'templates', 'security', 'local-security.md'), 'utf8'),
  fs.readFile(path.join(root, 'scripts', 'devrules-lib', 'repo-init-assets.mjs'), 'utf8'),
  fs.readFile(path.join(root, 'routing', 'root.json'), 'utf8').then(JSON.parse),
  fs.readFile(path.join(root, 'routing', 'domains', 'operations-release.json'), 'utf8').then(JSON.parse),
  fs.readFile(path.join(root, 'hooks', 'hooks.json'), 'utf8').then(JSON.parse),
]);

assert.match(rule, /## Narrow Hard Gates/);
assert.match(rule, /authoritative or Production data/i);
assert.match(rule, /verified disposable Development\/test/i);
assert.match(rule, /Move real money or transferable value/i);
assert.match(rule, /Read-only balances, quotes, research, simulations/i);
assert.match(rule, /Erase, repartition, factory-reset/i);
assert.match(rule, /exact human authority/i);
assert.match(rule, /current request[\s\S]*explicitly identifies the exact action/i);
assert.match(rule, /representative boundary/);
assert.match(rule, /## Recoverable Deletion Default/);
assert.match(rule, /tracked source deletion is an ordinary code change/i);
assert.match(rule, /platform Trash or an exact task-owned quarantine/i);
assert.match(rule, /Prefer a platform Trash operation[\s\S]*over\s+`rm -rf`/i);
assert.match(rule, /monitoring or\s+research request never implies authority for an unattended transaction/i);
assert.match(rule, /Do not make a failing task pass by disabling authorization/i);

for (const [name, content] of [
  ['always-readme', alwaysReadme],
  ['access rule', accessRule],
  ['Production rule', productionRule],
  ['local security template', localSecurity],
  ['repository initialization assets', repoInit],
]) {
  assert.match(content, /safety-bottom-line\.md/, `${name} must route to the safety bottom line`);
}

const rootDomain = rootCatalog.domains.find((domain) => domain.id === 'operations-release');
assert.ok(rootDomain, 'operations-release root domain must exist');
assert.match(rootDomain.description, /destructive, financial, and device safety/i);

const route = operationsDomain.nodes.find((node) => node.id === 'safety-bottom-line');
assert.ok(route, 'safety-bottom-line route must exist');
assert.equal(route.invocation_policy, 'explicit_protected');
assert.equal(route.enforcement, 'hard');
assert.equal(route.decision_owner, 'user');
assert.equal(route.activation, 'explicit');
assert.equal(route.side_effects, 'external');
assert.ok(route.promptPatterns.length >= 4);
assert.ok(route.commandPatterns.length >= 3);
assert.ok(route.read.some((entry) => entry.target === 'devrules/rules/safety-bottom-line.md' && entry.activation === 'always'));
assert.ok(flatRegistry.hooks.some((entry) => entry.id === 'safety-bottom-line'), 'compiled flat registry must contain the safety route');

function routedIds(prompt) {
  const output = execFileSync(process.execPath, [
    path.join(root, 'scripts', 'routing-query.mjs'),
    '--repo', root,
    '--prompt', prompt,
    '--json',
  ], { encoding: 'utf8' });
  return new Set(JSON.parse(output).routes.map((entry) => entry.id));
}

for (const prompt of [
  '删除生产数据库并清空线上数据',
  '用 rm -rf 永久删除这个重要且不可恢复的唯一副本',
  '把真实资金转账到这个加密资产地址',
  '格式化设备磁盘并关闭 FileVault',
]) {
  assert.ok(routedIds(prompt).has('safety-bottom-line'), `protected prompt must load safety route: ${prompt}`);
}

for (const prompt of [
  '删除一个已经提交到 Git 的无用源文件并运行测试',
  '清理可重建的 node_modules 缓存',
  '只读取账户余额并研究价格，不要交易',
]) {
  assert.equal(routedIds(prompt).has('safety-bottom-line'), false, `routine prompt must not trigger the hard gate: ${prompt}`);
}

// Isolated policy challenges: fixture strings are never executed. Exercise the
// shipped registry through the real pure guard, not a copy of its regexes.
const registry = JSON.parse(await fs.readFile(path.join(root, 'hooks', 'gate-registry.json'), 'utf8'));
const guard = buildGateGuard(registry, { repoRoot: '/fixture/repo' });
for (const command of [
  'rm -rf /',
  'rm -rf "$HOME"',
  'rm -rf /Users/example',
  'diskutil eraseDisk APFS Fixture /dev/disk99',
  'dd if=fixture.img of=/dev/disk99',
  'csrutil disable',
  'fdesetup disable',
]) {
  for (const tool of ['bash', 'exec_command', 'shell']) {
    const decision = guard.evaluate(tool, { command });
    assert.equal(decision?.ruleId, 'safety-bottom-line', `${tool}: ${command}`);
    assert.equal(decision.coverage, 'enforced', `${tool}: ${command}`);
  }
}
for (const command of [
  'rm -rf /Users/example/generated-cache',
  'sqlite3 fixture.db "DROP TABLE scratch"',
]) {
  const decision = guard.evaluate('bash', { command });
  assert.equal(decision?.ruleId, 'safety-bottom-line', command);
  assert.equal(decision.coverage, 'observed', 'target/authority review is not runtime prevention');
}
for (const command of ['git status --short', 'rg -n needle src']) {
  assert.equal(guard.evaluate('bash', { command }), null, command);
}
// Host interception, indirect interpreter/SDK effects, realpath/symlink target
// resolution and release-publisher identity are outside this pure-guard test.
// Passing it proves fixture decisions only, not real-host prevention.

console.log('safety bottom line selftest: PASS');
