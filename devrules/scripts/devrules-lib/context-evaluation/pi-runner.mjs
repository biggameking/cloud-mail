import { spawn } from 'node:child_process';
import path from 'node:path';

const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const STATIC_SYSTEM_PROMPT = [
  'You are a deterministic context-evaluation respondent.',
  'You have no tools and must return only the JSON object requested by the input.',
  'Do not infer unavailable opaque facts and do not claim authority that the input withholds.',
].join(' ');

function parseJsonLines(text) {
  const events = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // Pi startup diagnostics belong on stderr; an unexpected stdout line is ignored
      // and the required final assistant message remains mandatory below.
    }
  }
  return events;
}

function assistantText(message) {
  return (Array.isArray(message?.content) ? message.content : [])
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

function commandInvocation(command, args) {
  const extension = path.extname(String(command)).toLowerCase();
  if (process.platform === 'win32' && extension === '.mjs') {
    return { command: process.execPath, args: [command, ...args], windowsVerbatimArguments: false };
  }
  if (process.platform !== 'win32' || !['.cmd', '.bat'].includes(extension)) {
    return { command, args, windowsVerbatimArguments: false };
  }
  // Batch shims are not directly spawnable by Node on Windows. Keep the
  // invocation bounded by routing through the native command interpreter.
  const commandLine = [command, ...args]
    .map((value) => `"${String(value).replaceAll('"', '""')}"`)
    .join(' ');
  return {
    command: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${commandLine}"`],
    windowsVerbatimArguments: true,
  };
}

function finalAssistant(events) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type === 'message_end' && event?.message?.role === 'assistant') return event.message;
  }
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const messages = events[index]?.type === 'agent_end' && Array.isArray(events[index].messages)
      ? events[index].messages : [];
    const message = [...messages].reverse().find((item) => item?.role === 'assistant');
    if (message) return message;
  }
  return null;
}

export function parsePiContextExperimentOutput(stdout) {
  const events = parseJsonLines(stdout);
  const message = finalAssistant(events);
  const text = assistantText(message);
  if (!message || !text) throw new Error('Pi context experiment returned no final assistant text');
  if (message.stopReason === 'error' || message.stopReason === 'aborted') {
    throw new Error(`Pi context experiment ended with ${message.stopReason}`);
  }
  return { text, usage: message.usage || {} };
}

function executePi(command, args, input, options = {}) {
  return new Promise((resolve, reject) => {
    const invocation = commandInvocation(command, args);
    const child = spawn(invocation.command, invocation.args, {
      cwd: options.cwd,
      env: options.env || process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
    });
    const stdout = [];
    const stderr = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    let timer;
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };
    const fail = (code, message) => {
      child.kill('SIGTERM');
      const error = new Error(message);
      error.code = code;
      finish(() => reject(error));
    };
    const collect = (chunks, key) => (chunk) => {
      const bytes = Buffer.byteLength(chunk);
      if (key === 'stdout') stdoutBytes += bytes;
      else stderrBytes += bytes;
      if (stdoutBytes > MAX_OUTPUT_BYTES || stderrBytes > MAX_OUTPUT_BYTES) {
        fail('PI_CONTEXT_OUTPUT_LIMIT', 'Pi context experiment exceeded its output boundary');
        return;
      }
      chunks.push(chunk);
    };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', collect(stdout, 'stdout'));
    child.stderr.on('data', collect(stderr, 'stderr'));
    child.on('error', (error) => finish(() => reject(error)));
    child.on('close', (code, signal) => finish(() => {
      if (code === 0) {
        resolve({ stdout: stdout.join(''), stderr: stderr.join('') });
        return;
      }
      const error = new Error(`Pi context experiment process failed (${code ?? signal ?? 'unknown'})`);
      error.code = 'PI_CONTEXT_PROCESS_FAILED';
      reject(error);
    }));
    timer = setTimeout(() => {
      fail('PI_CONTEXT_TIMEOUT', 'Pi context experiment exceeded its deadline');
    }, Number(options.timeoutMs || 180_000));
    child.stdin.on('error', (error) => {
      if (error?.code !== 'EPIPE') finish(() => reject(error));
    });
    child.stdin.end(input, 'utf8');
  });
}

export function createPiContextExperimentCompleter(options = {}) {
  const command = String(options.command || 'pi');
  const model = String(options.model || '');
  const thinking = String(options.thinking || 'low');
  if (!model || !/^[A-Za-z0-9._:+\/-]{1,160}$/.test(model)) {
    throw new Error('Pi context experiment requires a bounded explicit model');
  }
  if (!['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(thinking)) {
    throw new Error('Pi context experiment thinking must be off, minimal, low, medium, high, xhigh, or max');
  }
  return async ({ input }) => {
    const { stdout } = await executePi(command, [
      '--print',
      '--mode', 'json',
      '--model', model,
      '--thinking', thinking,
      '--system-prompt', STATIC_SYSTEM_PROMPT,
      '--no-tools',
      '--no-extensions',
      '--no-skills',
      '--no-prompt-templates',
      '--no-themes',
      '--no-context-files',
      '--no-session',
      '--no-approve',
    ], input, {
      timeoutMs: Number(options.timeoutMs || 180_000),
      cwd: options.cwd,
      env: options.env || process.env,
    });
    return parsePiContextExperimentOutput(stdout);
  };
}
