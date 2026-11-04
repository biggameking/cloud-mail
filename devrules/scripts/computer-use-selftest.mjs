#!/usr/bin/env node
// Offline conformance for the computer-use kernel: goal-loop safety, Jev answer
// validation, credential handling, CLI parsing, and Pi tool registration.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';
import { parseComputerArgs } from './devrules-lib/computer-use/command.mjs';
import { isIrreversibleLabel } from './devrules-lib/computer-use/contract.mjs';
import { buildActionSpace, normalizeGoalInputs, runFastGoal } from './devrules-lib/computer-use/fast-goal.mjs';
import { createJevDecider, jevStatus, validateChoice } from './devrules-lib/computer-use/jev-client.mjs';
import { formatSnapshot } from './devrules-lib/computer-use/index.mjs';
import { templateRoot } from './pi-web-capability-test-harness.mjs';

function choice(key, keys, requested = 0.9) {
  const probability = keys.length === 1 ? 1 : requested;
  const rest = (1 - probability) / Math.max(1, keys.length - 1);
  return { type: 'choice', choice: key, confidence: probability, probabilities: Object.fromEntries(keys.map((entry) => [entry, entry === key ? probability : rest])) };
}

function fakeBackend(pages, { kind = 'browser' } = {}) {
  const actions = [];
  let index = 0;
  return {
    kind,
    actions,
    async start() {},
    async observe() { return pages[Math.min(index, pages.length - 1)]; },
    async act(action) { actions.push(action); index += 1; },
  };
}

// Scripted decider: each entry names the operation and the chosen head keys.
function scriptedDecider(script) {
  const seen = [];
  return {
    seen,
    decide: async (state, questions) => {
      seen.push({ state, questions });
      const step = script[Math.min(seen.length - 1, script.length - 1)];
      const answers = { operation: choice(step.operation, Object.keys(questions.operation.criteria), step.probability ?? 0.9) };
      for (const [head, key] of Object.entries(step.heads || {})) answers[head] = choice(key, Object.keys(questions[head].criteria));
      for (const head of Object.keys(questions)) answers[head] ||= choice(Object.keys(questions[head].criteria)[0], Object.keys(questions[head].criteria));
      return { answers, model: 'jev-test', usage: { input_tokens: 10, output_tokens: 2 }, latencyMs: 1 };
    },
  };
}

const form = {
  location: 'https://flights.example/search', title: 'Search', text: '',
  elements: [
    { ref: 'e1', role: 'textbox', kind: 'type', name: 'From', value: '' },
    { ref: 'e2', role: 'select', kind: 'select', name: 'Cabin', value: 'economy', options: [{ index: 0, label: 'economy', value: 'eco' }, { index: 1, label: 'business', value: 'bus' }] },
    { ref: 'e3', role: 'button', kind: 'click', name: 'Search flights' },
    { ref: 'e4', role: 'button', kind: 'click', name: 'Place order' },
  ],
};
const results = { ...form, text: 'Results for Zurich (business)' };

// Irreversible label boundary.
for (const label of ['Place order', 'Send message', 'Delete repository', '确认付款', '立即购买', 'Publish post']) assert.equal(isIrreversibleLabel(label), true, label);
for (const label of ['Search flights', 'Next', 'Open settings', 'Show more']) assert.equal(isIrreversibleLabel(label), false, label);

// Inputs: credential-like names are refused before any provider call.
assert.throws(() => normalizeGoalInputs({ password: 'x' }), { code: 'sensitive-input' });
assert.throws(() => normalizeGoalInputs({ card_number: '4111' }), { code: 'sensitive-input' });
assert.throws(() => normalizeGoalInputs({ 'bad key!': 'x' }), { code: 'invalid-argument' });
assert.deepEqual(normalizeGoalInputs({ origin: 'Zurich' }), { origin: 'Zurich' });

// Action space only offers observed targets and caller inputs.
const space = buildActionSpace(form, { origin: 'Zurich' });
assert.deepEqual(Object.keys(space.type), ['e1']);
assert.deepEqual(Object.keys(space.select), ['e2#0', 'e2#1']);
assert.ok(space.operations.TYPE_TEXT && space.operations.SELECT && space.operations.CLICK);
assert.equal(buildActionSpace(form, {}).operations.TYPE_TEXT, undefined, 'no typing without named inputs');

// Happy path: type, select, click, done with deterministic verification.
{
  const backend = fakeBackend([form, form, form, results]);
  const decider = scriptedDecider([
    { operation: 'TYPE_TEXT', heads: { type_target: 'e1', type_value: 'origin' } },
    { operation: 'SELECT', heads: { select_target: 'e2#1' } },
    { operation: 'CLICK', heads: { click_target: 'e3' } },
    { operation: 'DONE' },
  ]);
  const result = await runFastGoal({ backend, decide: decider.decide, goal: 'Search business flights from Zurich', inputs: { origin: 'Zurich' }, expectText: 'Results for Zurich' });
  assert.equal(result.status, 'done');
  assert.equal(result.verified, true);
  assert.deepEqual(backend.actions.map(({ operation }) => operation), ['TYPE_TEXT', 'SELECT', 'CLICK']);
  assert.equal(backend.actions[0].text, 'Zurich');
  assert.equal(backend.actions[1].option, 'bus');
  assert.equal(result.usage.input_tokens, 40);
  assert.match(decider.seen[0].questions.operation.instructions.rules, /untrusted data/);
}

// DONE without an expectation is only a claim; a failed expectation is unverified.
assert.equal((await runFastGoal({ backend: fakeBackend([form]), decide: scriptedDecider([{ operation: 'DONE' }]).decide, goal: 'g' })).status, 'done-claimed');
assert.equal((await runFastGoal({ backend: fakeBackend([form]), decide: scriptedDecider([{ operation: 'DONE' }]).decide, goal: 'g', expectText: 'absent' })).status, 'done-unverified');

// Irreversible targets stop before execution unless explicitly allowed.
{
  const backend = fakeBackend([form, results]);
  const result = await runFastGoal({ backend, decide: scriptedDecider([{ operation: 'CLICK', heads: { click_target: 'e4' } }]).decide, goal: 'buy' });
  assert.equal(result.status, 'needs-confirmation');
  assert.deepEqual(result.pendingAction, { operation: 'CLICK', ref: 'e4', label: 'Place order' });
  assert.equal(backend.actions.length, 0);
  const allowed = fakeBackend([form, results]);
  await runFastGoal({ backend: allowed, decide: scriptedDecider([{ operation: 'CLICK', heads: { click_target: 'e4' } }, { operation: 'DONE' }]).decide, goal: 'buy', allowIrreversible: true });
  assert.equal(allowed.actions.length, 1);
}

// Low confidence, stalls, scope, blocked, and step limits stop visibly.
assert.equal((await runFastGoal({ backend: fakeBackend([form]), decide: scriptedDecider([{ operation: 'CLICK', probability: 0.2 }]).decide, goal: 'g' })).status, 'low-confidence');
{
  const stuck = fakeBackend([form]);
  stuck.act = async (action) => { stuck.actions.push(action); };
  const result = await runFastGoal({ backend: stuck, decide: scriptedDecider([{ operation: 'CLICK', heads: { click_target: 'e3' } }]).decide, goal: 'g' });
  assert.equal(result.status, 'stalled');
  assert.equal(stuck.actions.length, 2);
}
assert.equal((await runFastGoal({ backend: fakeBackend([form]), decide: scriptedDecider([{ operation: 'BLOCKED' }]).decide, goal: 'g' })).status, 'blocked');
assert.equal((await runFastGoal({ backend: fakeBackend([form]), decide: scriptedDecider([{ operation: 'DONE' }]).decide, goal: 'g', allowedHosts: ['other.example'] })).status, 'left-scope');
assert.equal((await runFastGoal({ backend: fakeBackend([form]), decide: scriptedDecider([{ operation: 'WAIT' }]).decide, goal: 'g', maxSteps: 2 })).status, 'step-limit');
{
  const recovering = fakeBackend([form]);
  let attempts = 0;
  recovering.act = async () => { attempts += 1; throw Object.assign(new Error('covered'), { code: 'occluded' }); };
  const result = await runFastGoal({ backend: recovering, decide: scriptedDecider([{ operation: 'SCROLL_DOWN' }]).decide, goal: 'g', maxSteps: 2 });
  assert.equal(result.status, 'step-limit');
  assert.equal(attempts, 2, 'recoverable action errors re-observe instead of stopping');
}

// Model answers must choose an offered key with a valid distribution.
assert.throws(() => validateChoice({ choice: 'e9', probabilities: { e1: 1 } }, { e1: 'x' }), { code: 'invalid-model-answer' });
assert.throws(() => validateChoice({ choice: 'e1', probabilities: { e1: 0.5 } }, { e1: 'x' }), { code: 'invalid-model-answer' });
assert.equal(validateChoice({ choice: 'e1', probabilities: { e1: 0.7, e2: 0.3 } }, { e1: 'x', e2: 'y' }).probability, 0.7);

// Credential resolution is by reference; results never carry the key.
{
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-computer-use-'));
  try {
    assert.deepEqual(await jevStatus({ HOME: home }), { configured: false, source: null, model: 'jev-latest' });
    const unconfigured = createJevDecider({ env: { HOME: home } });
    await assert.rejects(unconfigured({}, { operation: { type: 'choice', criteria: { DONE: 'd' } } }), { code: 'jev-not-configured' });
    const keyFile = path.join(home, 'key');
    await fs.writeFile(keyFile, 'fixture-key-value\n');
    const env = { HOME: home, TYPESAFE_API_KEY_FILE: keyFile };
    assert.equal((await jevStatus(env)).source, 'env:TYPESAFE_API_KEY_FILE');
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, authorization: init.headers.authorization, body: JSON.parse(init.body) });
      if (calls.length === 1) return new Response('{}', { status: 429 });
      return Response.json({ model: 'jev-1.13.0', answers: { operation: choice('DONE', ['DONE']) }, usage: { input_tokens: 5, output_tokens: 1 } });
    };
    const decide = createJevDecider({ env, fetchImpl });
    const decision = await decide({ goal: 'g' }, { operation: { type: 'choice', criteria: { DONE: 'd' } } });
    assert.equal(calls.length, 2, 'a transient 429 is retried');
    assert.equal(calls[1].url, 'https://api.typesafe.ai/v1/systemone');
    assert.equal(calls[1].authorization, 'Bearer fixture-key-value');
    assert.equal(calls[1].body.model, 'jev-latest');
    assert.equal(decision.model, 'jev-1.13.0');
    assert.doesNotMatch(JSON.stringify(decision), /fixture-key-value/);
    const failing = createJevDecider({ env, fetchImpl: async () => new Response('{"error":"fixture-key-value"}', { status: 401 }) });
    await assert.rejects(failing({}, { operation: { type: 'choice', criteria: { DONE: 'd' } } }), (error) => error.code === 'jev-http' && !error.message.includes('fixture-key-value'));
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
}

// CLI parsing and registry.
{
  const { positional, options } = parseComputerArgs(['goal', '--goal', 'g', '--input', 'from=Zurich', '--input', 'q=a=b', '--allowed-host', 'x.example', '--allow-irreversible', '--no-clear']);
  assert.deepEqual(positional, ['goal']);
  assert.deepEqual(options.inputs, { from: 'Zurich', q: 'a=b' });
  assert.deepEqual(options.allowedHosts, ['x.example']);
  assert.equal(options.allowIrreversible, true);
  assert.equal(options.clear, false);
  assert.throws(() => parseComputerArgs(['goal', '--input', 'novalue']), /name=value/);
  assert.equal(cliCommandMetadata('computer').exportName, 'runComputerCli');
  assert.equal(cliCommandMetadata('computer').mutability, 'device-local');
}

// Compact snapshot rendering.
assert.equal(formatSnapshot({
  title: 'T', url: 'https://x.example/', snapshotId: 's1', viewport: { scrollY: 0, scrollHeight: 900 },
  elements: [{ ref: 'e1', role: 'textbox', name: 'From', value: 'Zurich' }, { ref: 'e2', role: 'checkbox', name: 'Direct', checked: true, inViewport: false }],
}), 'T — https://x.example/ [s1; scroll 0/900]\n[e1] textbox "From" value="Zurich"\n[e2] checkbox "Direct" checked offscreen');

// Pi adapter registers exactly the three namespaced tools.
{
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-computer-use-'));
  try {
    const sdkRoot = path.join(root, 'node_modules', '@earendil-works', 'pi-coding-agent');
    await fs.mkdir(sdkRoot, { recursive: true });
    await fs.writeFile(path.join(sdkRoot, 'package.json'), JSON.stringify({ type: 'module', exports: './index.js' }));
    await fs.writeFile(path.join(sdkRoot, 'index.js'), 'export {};\n');
    await fs.cp(path.join(templateRoot, 'scripts', 'devrules-lib', 'computer-use'), path.join(root, 'computer-use'), { recursive: true });
    await fs.copyFile(path.join(templateRoot, 'hooks', 'pi-computer-use-extension.ts'), path.join(root, 'pi-computer-use-extension.ts'));
    const module = await import(`${pathToFileURL(path.join(root, 'pi-computer-use-extension.ts')).href}?v=${Date.now()}`);
    const tools = new Map();
    const registration = module.default({ registerTool: (tool) => tools.set(tool.name, tool) });
    assert.deepEqual([...tools.keys()], ['devrules_browser', 'devrules_desktop', 'devrules_computer_goal']);
    assert.deepEqual(registration.toolNames, [...tools.keys()]);
    for (const tool of tools.values()) {
      assert.equal(tool.executionMode, 'sequential');
      assert.equal(tool.parameters.additionalProperties, false);
    }
    const invalid = await tools.get('devrules_computer_goal').execute('call', { goal: 'g', inputs: { password: 'x' } }, undefined, undefined, {});
    assert.equal(invalid.isError, true);
    assert.equal(invalid.details.code, 'sensitive-input');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

console.log('computer-use selftest: PASS');
