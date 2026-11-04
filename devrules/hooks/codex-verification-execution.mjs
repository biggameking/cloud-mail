import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const CHECK = /^(?:node\s+(?:(?:--[\w-]+|-[\w]+)\s+)*(?:--test\b|(?:\.\/)?scripts\/[^\s]+-selftest\.mjs\b)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|(?:python3?\s+-m\s+)?pytest\b|cargo\s+test\b|go\s+test\b|swift\s+test\b)/u;
const SHELL_CONTROL = /[\n\r;|&><`]|\$\(|\$\{|\b(?:sudo|eval)\b/u;
const SHELL_TOOLS = new Set(['Bash', 'Shell', 'exec_command']);
const REUSE_DECLARATION = 'devrules/config/verification-reuse.json';
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const shellQuote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;

function candidate(payload, repo) {
  const tool = String(payload?.tool_name ?? payload?.toolName ?? payload?.tool ?? '');
  if (!SHELL_TOOLS.has(tool)) return null;
  const input = payload?.tool_input ?? payload?.toolInput;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const commandField = typeof input.command === 'string' ? 'command' : 'cmd';
  const command = input[commandField];
  if (typeof command !== 'string' || !CHECK.test(command.trim()) || SHELL_CONTROL.test(command)) return null;
  const cwd = path.resolve(String(input.workdir || input.cwd || payload.cwd || repo));
  const relative = path.relative(repo, cwd);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const toolUseId = String(payload?.tool_use_id ?? payload?.toolUseId ?? '').trim();
  if (!payload?.session_id || !toolUseId) return null;
  const identity = JSON.stringify([relative, command.trim()]);
  return { command: command.trim(), cwd, repo, identity, toolUseId,
    key: `native-${hash(identity).slice(0, 32)}`, commandField, input };
}

async function runtime(options = {}) {
  const adjacent = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const localOwner = path.join(adjacent, 'scripts/devrules-lib/project-directory-runtime.mjs');
  let root = options.templateRoot || await fs.access(localOwner).then(() => adjacent).catch(() => '');
  if (!root) {
    const { activeTemplateRoot } = await import('./codex-global-code-health-context.mjs');
    root = activeTemplateRoot();
  }
  if (!root) throw new Error('active DevRules template unavailable');
  return import(pathToFileURL(path.join(root, 'scripts/devrules-lib/project-directory-runtime.mjs')).href);
}

const within = (parent, child) => child === parent || child.startsWith(`${parent}/`);
function scopedPath(value, name) {
  if (typeof value !== 'string' || !value || path.posix.isAbsolute(value) || /[\\:*?\[\]\0]/u.test(value)
    || value.split('/').some((part) => !part || part === '.' || part === '..')
    || value.split('/').includes('.git') || within('devrules/runtime', value)) {
    throw new Error(`invalid scoped ${name} path`);
  }
  return value;
}

function stagePolicy(stage, inputs, outputs) {
  if (stage === undefined) return undefined;
  if (!stage || stage.deferrable !== true) throw new Error('stage deferral must be explicitly project-owned');
  const source = scopedPath(stage.source, 'stage source');
  if (source === REUSE_DECLARATION || [...inputs, ...outputs].some((item) => within(item, source) || within(source, item))) {
    throw new Error('stage state must be separate from check inputs, outputs and its declaration');
  }
  const fields = (name) => {
    const parts = stage[name];
    if (!Array.isArray(parts) || parts.length === 0 || parts.length > 8
      || parts.some((part) => typeof part !== 'string' || !part || part.length > 200)) {
      throw new Error(`invalid stage ${name}`);
    }
    return [...parts];
  };
  if (!Array.isArray(stage.allowed) || stage.allowed.length === 0
    || stage.allowed.some((item) => typeof item !== 'string' || !item.trim() || item.length > 200)) {
    throw new Error('stage policy needs the existing owner\'s allowed stage values');
  }
  return { source, stageField: fields('stageField'), checkpointField: fields('checkpointField'),
    allowed: [...new Set(stage.allowed)].sort(), deferrable: true };
}

async function observeStage(subject, declaration, owner) {
  if (!declaration?.stage) return { status: 'eligible' };
  try {
    const state = await owner.readProjectExecutionJson(subject.repo, declaration.stage.source);
    const select = (fields) => {
      let selected = state;
      for (const field of fields) {
        if (!selected || typeof selected !== 'object' || !Object.hasOwn(selected, field)) throw new Error('missing stage field');
        selected = selected[field];
      }
      if (typeof selected !== 'string' || !selected.trim() || selected.length > 200) throw new Error('invalid stage identity');
      return selected;
    };
    const stage = select(declaration.stage.stageField);
    const checkpoint = select(declaration.stage.checkpointField);
    if (!declaration.stage.allowed.includes(stage)) {
      return { status: 'deferred', reason: 'This check belongs to a later declared stage. Continue independent work; do not retry until the owning stage changes. No test ran and no pass was recorded.' };
    }
    return { status: 'eligible', binding: hash(JSON.stringify([stage, checkpoint])) };
  } catch {
    return { status: 'deferred', reason: 'The existing project stage cannot be read reliably. Repair that record before this staged check; independent work can continue. No test ran and no pass was recorded.' };
  }
}

export async function checkGuardedVerificationStage(subject, options = {}) {
  const declaration = await declaredReusable(subject);
  return declaration?.stage ? observeStage(subject, declaration, await runtime(options)) : { status: 'eligible' };
}

export async function beginGuardedVerification(subject, options = {}) {
  const owner = await runtime(options);
  await owner.invalidateObservedProjectExecutionCache(subject.repo, subject.key, subject.identity, true);
}

async function declaredReusable(subject) {
  const file = path.join(subject.repo, REUSE_DECLARATION);
  let raw;
  try { raw = await fs.readFile(file, 'utf8'); }
  catch (error) { if (error?.code === 'ENOENT') return false; throw error; }
  const contract = JSON.parse(raw);
  if (contract?.assumeNoExternalInputs !== true || !Array.isArray(contract.commands)) return null;
  if (contract.schemaVersion === 1) {
    return contract.commands.includes(subject.command) ? { schemaVersion: 1, outputs: [] } : null;
  }
  if (contract.schemaVersion !== 2) return null;
  const cwd = path.relative(subject.repo, subject.cwd).split(path.sep).join('/') || '.';
  const matches = contract.commands.filter((entry) => entry?.command === subject.command && entry?.cwd === cwd);
  if (matches.length === 0) return null;
  if (matches.length !== 1) throw new Error('ambiguous reusable check declaration');
  const entry = matches[0];
  if (entry.inputsComplete !== true) throw new Error('scoped reuse requires a complete input declaration');
  const list = (name, pattern) => {
    const values = entry[name];
    if (!Array.isArray(values) || values.some((value) => typeof value !== 'string'
      || !value || (pattern && !pattern.test(value)))) throw new Error(`invalid scoped ${name}`);
    return [...new Set(values)].sort();
  };
  const paths = (name) => list(name).map((value) => scopedPath(value, name));
  const inputs = paths('inputs');
  const outputs = paths('outputs');
  if (!inputs.length || inputs.includes(REUSE_DECLARATION)) throw new Error('declare relevant inputs, not the reuse registry');
  if (inputs.some((input) => outputs.some((output) => within(input, output) || within(output, input)))) {
    throw new Error('reusable outputs must not invalidate their own inputs');
  }
  if (/[$~]/u.test(subject.command)) throw new Error('shell expansion is not a scoped input contract');
  const stage = stagePolicy(entry.stage, inputs, outputs);
  return { schemaVersion: 2, inputs, outputs, ...(stage ? { stage } : {}),
    tools: list('tools', /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u),
    environment: list('environment', /^[a-zA-Z_][a-zA-Z0-9_]*$/u) };
}

async function toolIdentity(name, cwd) {
  const suffixes = process.platform === 'win32' ? ['', ...(process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';')] : [''];
  const candidates = path.isAbsolute(name) ? [name] : (process.env.PATH || '').split(path.delimiter)
    .flatMap((directory) => suffixes.map((suffix) => path.resolve(cwd, directory, name + suffix)));
  for (const file of candidates) {
    try {
      await fs.access(file, process.platform === 'win32' ? 0 : 1);
      const real = await fs.realpath(file);
      const stat = await fs.stat(real);
      if (stat.isFile()) return [real, stat.size, stat.mode, stat.mtimeMs, stat.ctimeMs, stat.dev, stat.ino];
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
    }
  }
  throw new Error('cannot resolve a declared verification tool');
}

async function scopedFingerprint(repo, subject, owner, declaration) {
  // No raw environment values or executable paths enter persistent receipts.
  const names = [...new Set(['PATH', 'PATHEXT', 'NODE_OPTIONS', 'NODE_PATH', 'LANG', 'LC_ALL', 'TZ',
    ...declaration.environment])].sort();
  const environment = await Promise.all(names.map(async (name) => [name,
    name === 'PATH' ? await stableCodexAliasPath(process.env.PATH) : process.env[name] ?? null]));
  const tools = await Promise.all([...new Set([process.execPath, subject.command.split(/\s+/u)[0],
    ...declaration.tools])].sort().map((name) => toolIdentity(name, subject.cwd)));
  const value = await owner.computeProjectExecutionFingerprint(repo, {
    contract: { profile: 'declared-check-inputs', catalogVersion: 2, roots: {} },
    inputs: declaration.inputs, strictInputs: true, selection: subject.key, command: subject.identity,
    toolchain: `codex-scoped-check-v2:${hash(JSON.stringify([declaration, environment, tools,
      process.version, process.platform, process.arch]))}`,
  });
  if (value.inputScan !== 'complete-explicit') throw new Error('runtime lacks complete scoped input scanning');
  return value.fingerprint;
}

// Codex creates a different helper directory for every real CLI invocation.
// Bind its verified helper identities, retaining PATH order and all other entries.
async function stableCodexAliasPath(value) {
  if (value === undefined || process.platform === 'win32') return value ?? null;
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const parent = path.resolve(home, 'tmp/arg0');
  const helpers = new Set(['apply_patch', 'applypatch', 'codex-execve-wrapper', 'codex-linux-sandbox']);
  const entries = await Promise.all(value.split(path.delimiter).map(async (entry) => {
    if (path.dirname(entry) !== parent || !/^codex-arg0[\w-]+$/u.test(path.basename(entry))) return entry;
    try {
      const directory = await fs.lstat(entry);
      if (!directory.isDirectory() || directory.isSymbolicLink() || (directory.mode & 0o022)
        || directory.uid !== process.getuid()) return entry;
      const names = (await fs.readdir(entry)).sort();
      if (!names.includes('.lock') || !names.includes('apply_patch') || !names.includes('applypatch')
        || names.some((name) => name !== '.lock' && !helpers.has(name))) return entry;
      const identities = [];
      for (const name of names.filter((name) => name !== '.lock')) {
        const file = path.join(entry, name);
        if (!(await fs.lstat(file)).isSymbolicLink()) return entry;
        const real = await fs.realpath(file);
        const stat = await fs.stat(real);
        if (!stat.isFile() || path.basename(real) !== 'codex' || !(stat.mode & 0o111)) return entry;
        identities.push([name, real, stat.size, stat.mode, stat.mtimeMs, stat.ctimeMs, stat.dev, stat.ino]);
      }
      if (new Set(identities.map((identity) => identity[1])).size !== 1) return entry;
      return `codex-helper-identity:${hash(JSON.stringify(identities))}`;
    } catch { return entry; }
  }));
  return entries.join(path.delimiter);
}

export async function fingerprint(repo, subject, owner, declaration = null) {
  if (declaration?.schemaVersion === 2) return scopedFingerprint(repo, subject, owner, declaration);
  // Unknown or oversized repository inputs never suppress a check.
  if (await fs.access(path.join(repo, 'node_modules')).then(() => true).catch(() => false)) {
    throw new Error('installed dependencies are outside the verified input closure');
  }
  const inputs = (await fs.readdir(repo)).filter((name) => name !== '.git' && name !== 'node_modules');
  if (inputs.length === 0) throw new Error('no repository inputs');
  const gitState = hash(execFileSync('git', ['status', '--porcelain=v1', '--branch', '--untracked-files=no'],
    { cwd: repo, encoding: 'utf8', timeout: 5000, maxBuffer: 4 * 1024 * 1024 }));
  const value = await owner.computeProjectExecutionFingerprint(repo, {
    contract: { profile: 'whole-repository', catalogVersion: 1, roots: {} },
    inputs, selection: subject.key, command: subject.identity,
    toolchain: `codex-guarded-check:${process.version}:${gitState}`,
  });
  if (value.files.some((item) => item.state === 'symlink')) {
    throw new Error('linked inputs are outside the verified input closure');
  }
  return value.fingerprint;
}

export async function beforeCodexVerificationTool(payload, repo, options = {}) {
  const subject = candidate(payload, repo);
  if (!subject) return { status: 'uncovered' };
  try {
    if (!(await declaredReusable(subject))) return { status: 'uncovered' };
    // Native PostToolUse does not guarantee an exit status. The wrapper owns it.
    const owner = await runtime(options);
    if (typeof owner.checkObservedProjectExecutionCache !== 'function'
      || typeof owner.invalidateObservedProjectExecutionCache !== 'function') return { status: 'degraded' };
    const runner = fileURLToPath(new URL('./codex-verification-runner.mjs', import.meta.url));
    await fs.access(runner);
    const envelope = Buffer.from(JSON.stringify({ command: subject.command, cwd: subject.cwd,
      repo: subject.repo, identity: subject.identity, toolUseId: subject.toolUseId,
      key: subject.key, templateRoot: options.templateRoot || '' })).toString('base64url');
    const replacement = `${shellQuote(process.execPath)} ${shellQuote(runner)} ${shellQuote(envelope)}`;
    return { status: 'guarded', updatedInput: { ...subject.input, [subject.commandField]: replacement } };
  } catch {
    return { status: 'degraded' };
  }
}

export async function runGuardedVerification(subject, options = {}) {
  const declaration = await declaredReusable(subject);
  if (!declaration) throw new Error('project has not declared this check reusable');
  const owner = await runtime(options);
  const stage = await observeStage(subject, declaration, owner);
  if (stage.status === 'deferred') return stage;
  const bound = stage.binding ? { ...declaration, stageBinding: stage.binding } : declaration;
  const current = await fingerprint(subject.repo, subject, owner, bound);
  const cached = await owner.checkObservedProjectExecutionCache(subject.repo, subject.key, current, subject.identity, declaration.outputs);
  if (cached.hit) {
    const latest = await observeStage(subject, declaration, owner);
    if (latest.status === 'deferred') return latest;
    if (latest.binding !== stage.binding) return { status: 'deferred',
      reason: 'The owning checkpoint changed while selecting evidence. Re-evaluate that checkpoint before retrying; no test ran.' };
    return { status: 'reused', fingerprint: current };
  }
  return { status: 'run', fingerprint: current };
}

export async function recordGuardedVerification(subject, initialFingerprint, options = {}) {
  const declaration = await declaredReusable(subject);
  if (!declaration) throw new Error('project no longer declares this check reusable');
  const owner = await runtime(options);
  const stage = await observeStage(subject, declaration, owner);
  if (stage.status === 'deferred') return { status: 'inputs-changed-during-run' };
  const bound = stage.binding ? { ...declaration, stageBinding: stage.binding } : declaration;
  const current = await fingerprint(subject.repo, subject, owner, bound);
  if (current !== initialFingerprint) return { status: 'inputs-changed-during-run' };
  await owner.recordObservedProjectExecutionCache(subject.repo, subject.key, {
    settled: true, exitCode: 0, fingerprint: current,
    command: subject.identity, toolUseId: subject.toolUseId, outputs: declaration.outputs,
  }, true);
  return { status: 'recorded' };
}
