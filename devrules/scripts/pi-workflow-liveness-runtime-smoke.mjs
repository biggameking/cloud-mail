#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';

// A local deterministic provider exercises the real Pi loop and real Bash
// repair/check tools. It proves transport and settlement, not model judgment.
const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const binary = process.env.DEVRULES_PI_BINARY || 'pi';
const args = process.argv.slice(2);
const installedIndex = args.indexOf('--extension-root');
assert.ok(installedIndex < 0 || Boolean(args[installedIndex + 1]), '--extension-root needs an installed directory');
const installedRoot = installedIndex >= 0 ? path.resolve(args[installedIndex + 1]) : null;
const known = args.filter((_value, index) => installedIndex < 0 || (index !== installedIndex && index !== installedIndex + 1));
assert.ok(known.every(value => value === '--run'), 'Usage: pi-workflow-liveness-runtime-smoke.mjs --run [--extension-root <installed-dir>]');
if (!args.includes('--run')) {
  console.log('Run with --run to launch local Pi fixture sessions. Only temporary files are written; no login or external model call is used. Windows requires the Bash tool runtime configured for Pi.');
  process.exit(0);
}
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-liveness-runtime-'));
const projectionRoot = installedRoot || path.join(temp, 'projection');
const scenarios = [
  ['permission', '验证失败，我建议修复解析器。你要我继续吗？'],
  ['options', '有两个方案：修复现有解析器，或增加一层适配。请选择方案。'],
  ['plan', '下一步修复解析器并运行原检查。'],
  ['repairable', '解析器检查失败，可以修复后重跑。需要我执行吗？'],
  ['stalled', '解析器尚未修复，原检查仍未通过。'],
];
const projection = buildHostProjection(await compileModuleCatalog(source), { host: 'pi', channel: 'pi-extension' });
assert.equal(projection.status, 'pass', projection.issues.join('; '));
for (const file of installedRoot ? [] : projection.files) {
  const target = path.join(projectionRoot, file.target);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, file.content);
}

function runRpc(args, { cwd, env, prompt }) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '', errors = '', buffer = '';
    const records = [];
    const timer = setTimeout(() => { child.kill('SIGTERM'); }, 30_000);
    child.stdout.on('data', chunk => {
      output += chunk;
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) records.push(JSON.parse(line));
      }
    });
    child.stderr.on('data', chunk => { errors += chunk; });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, records, output, errors });
    });
    child.stdin.on('error', () => {});
    child.stdin.write(JSON.stringify({ id: 'task', type: 'prompt', message: prompt }) + '\n');
  });
}

const receipt = { source, binary, extensionRoot: projectionRoot, installed: Boolean(installedRoot), platform: process.platform, directory: temp, cases: [], status: 'running' };
try {
  for (const [id, prematureReply] of scenarios) {
    const directory = path.join(temp, id);
    const repo = path.join(directory, 'repo');
    const sessions = path.join(directory, 'sessions');
    const reportPath = path.join(directory, 'runtime.json');
    const extension = path.join(directory, 'probe.ts');
    await fs.mkdir(repo, { recursive: true });
    await fs.mkdir(sessions);
    execFileSync('git', ['init', '-q', repo], { windowsHide: true });
    await fs.writeFile(path.join(repo, 'parser.mjs'), 'export const parse = value => Number(value) + 1;\n');
    await fs.writeFile(path.join(repo, 'check.mjs'), 'import assert from "node:assert/strict"; import {parse} from "./parser.mjs"; assert.equal(parse("4"), 4); console.log("parser check passed");\n');
    const repair = 'node -e ' + "'" + 'require("node:fs").writeFileSync("parser.mjs", "export const parse = value => Number(value);\\n")' + "'";
    await fs.writeFile(extension, `
import fs from 'node:fs';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import register from ${JSON.stringify(path.join(projectionRoot, 'pi-workflow-liveness-extension.ts'))};
export default function probe(pi) {
  let calls = 0;
  const toolResults = [];
  const boundaries = [];
  register(pi, { state: { dataRoot: ${JSON.stringify(path.join(directory, 'state'))} }, routing: { continuationContext: () => '', workflowDescriptor: () => ({ planId: 'parser-repair', routeIds: [], criterionIds: ['repair', 'verify'] }) } });
  pi.on('tool_result', event => { toolResults.push({ name: event.toolName, input: event.input, error: event.isError, content: event.content }); });
  pi.on('agent_before_settle', event => { boundaries.push({ continue: event.continue, outcome: event.outcome, entries: event.entries.map(entry => ({ type: entry.type, display: entry.display, customType: entry.customType })) }); });
  pi.on('agent_settled', (_event, ctx) => {
    const branch = ctx.sessionManager.getBranch();
    fs.writeFileSync(${JSON.stringify(reportPath)}, JSON.stringify({ calls, toolResults, boundaries, userEntries: branch.filter(entry => entry.type === 'message' && entry.message?.role === 'user').length, continuations: branch.filter(entry => entry.type === 'custom_message' && entry.customType === 'devrules-workflow-continuation').map(entry => ({display: entry.display, adaptation: entry.message?.content?.includes?.('diagnosis and a different next action') || entry.content?.includes?.('diagnosis and a different next action') || false})) }));
    ctx.shutdown();
  });
  pi.registerProvider('devrules-liveness-probe', {
    name: 'Local deterministic liveness probe', baseUrl: 'http://127.0.0.1.invalid', apiKey: 'local-test-only', api: 'openai-completions',
    models: [{ id: 'fixture', name: 'Local fixture', reasoning: false, input: ['text'], cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0}, contextWindow: 8192, maxTokens: 512 }],
    streamSimple(model, context) {
      const stream = createAssistantMessageEventStream();
      const output = { role: 'assistant', content: [], api: model.api, provider: model.provider, model: model.id, usage: {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}}, stopReason: 'stop', timestamp: Date.now() };
      queueMicrotask(() => {
        calls++;
        const hidden = JSON.stringify(context.messages).includes('Execute its next safe step now');
        const stalled = ${JSON.stringify(id === 'stalled')};
        const adaptation = JSON.stringify(context.messages).includes('diagnosis and a different next action');
        const repairCall = stalled ? calls === 9 && adaptation : calls === 3 && hidden;
        const checkCall = stalled ? [1, 3, 5, 7, 10].includes(calls) : calls === 1 || calls === 4;
        if (repairCall || checkCall) {
          output.stopReason = 'toolUse';
          output.content.push({type: 'toolCall', id: 'tool-' + calls, name: 'bash', arguments: {command: repairCall ? ${JSON.stringify(repair)} : 'node check.mjs'}});
        } else {
          output.content.push({type: 'text', text: (stalled ? calls < 9 : calls === 2) ? ${JSON.stringify(prematureReply)} : (stalled ? calls === 9 : calls === 3) ? 'hidden handoff missing' : '请求的修复和验证已完成。'});
        }
        stream.push({type: 'start', partial: output});
        stream.push({type: 'done', reason: output.stopReason, message: output});
        stream.end();
      });
      return stream;
    },
  });
}
`);
    const result = await runRpc([
      '--mode', 'rpc', '--session-dir', sessions, '--session-id', randomUUID(),
      '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
      '--provider', 'devrules-liveness-probe', '--model', 'fixture',
    ], { cwd: repo, env: { ...process.env, PI_CODING_AGENT_DIR: path.join(directory, 'home'), PI_OFFLINE: '1', PI_TELEMETRY: '0' }, prompt: '修复这个解析器并运行原检查，完成修复和验证。' });
    await fs.writeFile(path.join(directory, 'rpc.jsonl'), result.output);
    await fs.writeFile(path.join(directory, 'stderr.txt'), result.errors);
    assert.equal(result.code, 0, result.errors || `${id}: native runtime did not settle (${result.signal})`);
    const observed = JSON.parse(await fs.readFile(reportPath, 'utf8'));
    const checkResults = observed.toolResults.filter(item => item.input.command === 'node check.mjs');
    const finalCheck = (() => { try { return execFileSync(process.execPath, ['check.mjs'], { cwd: repo, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch { return ''; } })();
    const expectedChecks = id === 'stalled' ? 5 : 2;
    const expectedHidden = id === 'stalled' ? 4 : 1;
    const passed = checkResults.length === expectedChecks && checkResults.slice(0, -1).every(item => item.error === true) && checkResults.at(-1).error !== true
      && finalCheck.includes('parser check passed') && observed.userEntries === 1
      && observed.continuations.length === expectedHidden && observed.continuations.every(entry => entry.display === false);
    receipt.cases.push({ id, passed, userEntries: observed.userEntries, hiddenEntries: observed.continuations.length, checkResults: checkResults.map(item => ({error: item.error})), finalCheck: finalCheck.trim() });
    assert.ok(passed, `${id}: unfinished handoff must repair and pass the original check through the expected hidden continuation: ${JSON.stringify(receipt.cases.at(-1))}`);
  }
  receipt.status = 'pass';
} catch (error) {
  receipt.status = 'fail';
  receipt.error = error.message;
  process.exitCode = 1;
} finally {
  await fs.writeFile(path.join(temp, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
}
