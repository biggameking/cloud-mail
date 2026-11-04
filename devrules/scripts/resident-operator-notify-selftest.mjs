#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

import { residentPaths } from './devrules-lib/resident/contract.mjs';
import {
  agentArgv,
  defaultAgents,
  invokeAgent,
  listAgentTargets,
  loadAgents,
  normalizeAgents,
  notifyViaAgent,
  saveAgents,
} from './devrules-lib/resident/agents.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-notify-selftest-')));
const paths = residentPaths({ homeDir: path.join(root, 'home'), dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
await fs.mkdir(paths.configRoot, { recursive: true });

// -- argv construction --------------------------------------------------------
const hermes = defaultAgents().agents.hermes;
const [command, args] = agentArgv({ ...hermes, target: 'telegram' }, { subject: '[t]' });
assert.equal(command, hermes.kubectl);
assert.deepEqual(args.slice(0, 8), ['exec', '-i', '-n', hermes.namespace, hermes.workload, '-c', hermes.container, '--']);
assert.ok(args.includes('send'));
assert.deepEqual(args.slice(args.indexOf('--to')), ['--to', 'telegram', '--subject', '[t]', '--file', '-']);
const [, listArgs] = agentArgv(hermes, { list: true });
assert.equal(listArgs.at(-1), '--list');

// -- config normalization ------------------------------------------------------
assert.throws(() => normalizeAgents({ agents: { bad: { kind: 'unknown' } } }), /unsupported kind/);
assert.throws(() => normalizeAgents({ agents: { ok: { kind: 'command' } } }), /requires a command/);
const custom = normalizeAgents({ agents: { 'my-agent': { kind: 'command', command: '/bin/echo', args: ['hello'] } } });
assert.equal(custom.agents['my-agent'].command, '/bin/echo');
assert.ok(custom.agents.hermes, 'the default Hermes adapter stays available');

// -- a fake kubectl captures argv and stdin ------------------------------------
async function fakeKubectl(name) {
  const record = path.join(root, `${name}.json`);
  const script = path.join(root, `${name}.mjs`);
  await fs.writeFile(script, `#!/usr/bin/env node
import fs from 'node:fs';
let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({ argv: process.argv.slice(2), input }));
  process.exit(process.env.FAKE_EXIT ? Number(process.env.FAKE_EXIT) : 0);
});
`);
  await fs.chmod(script, 0o755);
  return { record, script };
}

const fake = await fakeKubectl('kubectl-ok');
let agents = defaultAgents();
agents.agents.hermes.kubectl = fake.script;
agents.agents.hermes.target = 'telegram';
await saveAgents(paths, agents);
let result = await notifyViaAgent({ paths, subject: '[brief]', body: '日报正文' });
assert.equal(result.status, 'ok', JSON.stringify(result));
const captured = JSON.parse(await fs.readFile(fake.record, 'utf8'));
assert.deepEqual(captured.argv.slice(0, 8), ['exec', '-i', '-n', agents.agents.hermes.namespace, agents.agents.hermes.workload, '-c', agents.agents.hermes.container, '--']);
assert.ok(captured.argv.includes('telegram'));
assert.equal(captured.input, '日报正文', 'the notification body travels on stdin');

// -- listing targets goes through the same adapter -----------------------------
result = await listAgentTargets({ paths });
assert.equal(result.status, 'ok');
assert.ok(JSON.parse(await fs.readFile(fake.record, 'utf8')).argv.includes('--list'));

// -- an empty target keeps notifications idle without spawning ------------------
agents.agents.hermes.target = '';
await saveAgents(paths, agents);
const missingTarget = await notifyViaAgent({ paths, body: 'x' });
assert.equal(missingTarget.status, 'skipped');
assert.equal(missingTarget.reason, 'no-target');

// -- notify can be disabled entirely -------------------------------------------
agents = defaultAgents();
agents.agents.hermes.kubectl = fake.script;
agents.agents.hermes.target = 'telegram';
agents.notify.enabled = false;
await saveAgents(paths, agents);
assert.equal((await notifyViaAgent({ paths, body: 'x' })).reason, 'notify-disabled');

// -- a failing external agent is reported, never thrown ------------------------
agents.notify.enabled = true;
await saveAgents(paths, agents);
process.env.FAKE_EXIT = '2';
const failed = await notifyViaAgent({ paths, body: 'x' });
assert.equal(failed.status, 'failed');
assert.match(failed.reason, /exit-2/);
delete process.env.FAKE_EXIT;

// -- invalid stored config degrades to a clear skip -----------------------------
await fs.writeFile(paths.agentsPath, '{not-json\n');
const invalid = await notifyViaAgent({ paths, body: 'x' });
assert.equal(invalid.status, 'skipped');
assert.match(invalid.reason, /agents-invalid/);
const loadInvalid = await loadAgents(paths);
assert.equal(loadInvalid.valid, false);

// -- the generic command kind supports any external agent without credentials ---
const echo = await fakeKubectl('command-agent');
let invocations = 0;
const fakeSpawn = (command, args) => {
  invocations += 1;
  assert.equal(command, '/bin/fake-agent');
  assert.deepEqual(args, ['notify', '--stdin']);
  const child = new EventEmitter();
  child.stdin = { end: (input) => { child.emitted = input; queueMicrotask(() => child.emit('close', 0)); }, on: () => {} };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  return child;
};
const genericResult = await invokeAgent({ kind: 'command', command: '/bin/fake-agent', args: ['notify', '--stdin'] }, { body: 'hello', spawnImpl: fakeSpawn });
assert.equal(genericResult.status, 'ok');
assert.equal(invocations, 1);

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-notify-selftest: pass');
