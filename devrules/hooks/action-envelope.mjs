import path from 'node:path';

import { isSensitivePath } from './safeguard-sensitive-paths.mjs';
import { executedCommandText, parseShellCommand } from './safeguard-shell-segments.mjs';

const COMMAND_TOOLS = new Set(['bash', 'exec_command', 'shell', 'terminal', 'run_command', 'powershell']);
const WRITE_TOOLS = new Set(['edit', 'write', 'multiedit', 'apply_patch', 'write_file', 'replace']);
const READ_TOOLS = new Set(['read', 'read_file', 'view', 'view_image']);
const PATH_KEYS = ['path', 'file_path', 'filePath', 'target_notebook', 'notebook_path', 'workdir', 'cwd'];
const DESTRUCTIVE_COMMAND = /\b(?:rm\s+(?:--recursive\b|-[A-Za-z]*r[A-Za-z]*)|DROP\s+(?:DATABASE|SCHEMA|TABLE)|TRUNCATE\s+TABLE|mkfs|diskutil\s+erase|git\s+push[^\n]*(?:--force|\s-f\b)|dd\s+[^\n]*\bof=\/dev\/|csrutil\s+disable)\b/i;
const LOCAL_WRITE_PROGRAMS = new Set([
  'chmod', 'chown', 'cp', 'install', 'ln', 'mkdir', 'mv', 'patch', 'rm', 'rmdir',
  'tee', 'touch', 'truncate', 'unlink', 'vi', 'vim', 'nano', 'emacs',
]);
const EXTERNAL_PROGRAMS = new Set([
  'curl', 'ftp', 'gh', 'gcloud', 'aws', 'az', 'kubectl', 'nc', 'netcat', 'scp',
  'sftp', 'ssh', 'wget',
]);
const SIMPLE_READ_PROGRAMS = new Set([
  'basename', 'cat', 'dirname', 'grep', 'head', 'ls', 'pwd', 'realpath',
  'rg', 'stat', 'tail', 'test', 'true', 'false', 'wc', 'which',
]);
const GIT_READ_OPERATIONS = new Set([
  'cat-file', 'diff', 'log', 'ls-files', 'ls-tree', 'rev-parse', 'show', 'status',
]);

function portable(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/+/g, '/');
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function patchReferencedPaths(patch) {
  const paths = [];
  const text = String(patch || '');
  for (const match of text.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)) {
    paths.push(match[1].trim());
  }
  for (const match of text.matchAll(/^(?:---|\+\+\+) [ab]\/(.+)$/gm)) {
    if (match[1] !== '/dev/null') paths.push(match[1].trim());
  }
  return paths;
}

export function actionKindForToolName(toolName) {
  const tool = String(toolName || '').toLowerCase();
  if (COMMAND_TOOLS.has(tool)) return 'command';
  if (WRITE_TOOLS.has(tool)) return 'filesystem-write';
  if (READ_TOOLS.has(tool)) return 'filesystem-read';
  if (/browser|chrome|figma|gmail|calendar|slack|github/.test(tool)) return 'external-operation';
  return 'unknown';
}

function commandReferencedPaths(command) {
  const parsed = shellTokens(String(command || ''));
  if (!parsed.ok || parsed.tokens.length < 2) return [];
  const [, ...args] = parsed.tokens;
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '-C' || token === '--directory' || token === '--file' || token === '--files-from') {
      if (args[index + 1]) values.push(args[++index]);
      continue;
    }
    const optionValue = token.match(/^--(?:directory|file|files-from|config|exclude-from|ignore-file)=(.+)$/)?.[1];
    if (optionValue) {
      values.push(optionValue);
      continue;
    }
    if (!token.startsWith('-')) values.push(token);
  }
  return values.filter((value) => value !== '-' && !/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value));
}

function actionPathDetails(input, { cwd = '', repoRoot = '' } = {}, command = '', kind = 'unknown') {
  const raw = [];
  for (const key of PATH_KEYS) if (typeof input?.[key] === 'string') raw.push(input[key]);
  if (typeof input?.patch === 'string') raw.push(...patchReferencedPaths(input.patch));
  for (const key of ['paths', 'files']) {
    if (Array.isArray(input?.[key])) raw.push(...input[key].filter((value) => typeof value === 'string'));
  }
  if (kind === 'command') raw.push(...commandReferencedPaths(command));
  const effectiveCwd = path.resolve(String(input?.cwd || input?.workdir || cwd || repoRoot || '.'));
  if (kind === 'command' && !raw.length) raw.push(effectiveCwd);
  const scopes = [];
  const paths = unique(raw.map((value) => {
    if (!repoRoot) {
      scopes.push('unknown');
      return portable(value).replace(/^\.\//, '');
    }
    const root = path.resolve(repoRoot);
    if (String(value).startsWith('~')) {
      scopes.push('outside');
      return portable(value);
    }
    const absolute = path.isAbsolute(value) ? path.resolve(value) : path.resolve(effectiveCwd, value);
    const relative = path.relative(root, absolute);
    const inside = relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
    scopes.push(inside ? 'repo' : 'outside');
    return inside ? portable(relative || '.') : portable(value);
  }));
  const scopeSet = new Set(scopes);
  const pathScope = !raw.length ? 'none'
    : scopeSet.size === 1 ? [...scopeSet][0]
      : scopeSet.has('outside') ? 'mixed' : 'unknown';
  let cwdScope = 'unknown';
  if (repoRoot) {
    const root = path.resolve(repoRoot);
    const relative = path.relative(root, effectiveCwd);
    cwdScope = relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) ? 'repo' : 'outside';
  }
  return {
    paths,
    pathScope,
    outsideRepo: scopeSet.has('outside') || cwdScope === 'outside',
    executionCwd: effectiveCwd,
    executionCwdScope: cwdScope,
  };
}

function commandText(input) {
  return typeof input?.command === 'string' ? input.command : typeof input?.cmd === 'string' ? input.cmd : '';
}

function credentialUse(tool, input, command, paths) {
  if (/credential|secret|keychain|oauth|login|signing/.test(tool)) return true;
  // Interpreter/message data cannot activate credential taint. Retain the
  // conservative raw check only for incomplete shell syntax, and do not treat
  // an unsigned-build option such as --no-codesign as invoking the signer.
  const parsed = parseShellCommand(command);
  const execution = parsed.complete ? executedCommandText(parsed) : command;
  if (/(?<![\w-])(?:sudo|security\s+(?:find|import)|codesign|ssh-add|gcloud\s+auth|aws\s+configure)(?![\w-])/i.test(execution)) return true;
  if (Object.keys(input || {}).some((key) => /token|secret|password|credential|private.?key/i.test(key))) return true;
  return paths.some(isSensitivePath);
}

function shellTokens(command) {
  const tokens = [];
  let token = '';
  let quote = '';
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index];
    if (character === '\\' && quote !== "'") {
      index += 1;
      if (index >= command.length) return { ok: false, reason: 'dangling-escape', tokens: [] };
      token += command[index];
      continue;
    }
    if (quote) {
      if (character === quote) quote = '';
      else token += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (/\s/.test(character)) {
      if (token) tokens.push(token);
      token = '';
      continue;
    }
    token += character;
  }
  if (quote) return { ok: false, reason: 'unterminated-quote', tokens: [] };
  if (token) tokens.push(token);
  return { ok: true, reason: '', tokens };
}

function shellSyntaxRisk(command) {
  let quote = '';
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index];
    if (character === '\\' && quote !== "'") {
      index += 1;
      continue;
    }
    if (quote) {
      if (character === quote) quote = '';
      else if (quote === '"' && (character === '`'
        || (character === '$' && ['(', '{'].includes(command[index + 1])))) return 'command-substitution';
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (';&|><`\n\r'.includes(character)) return 'shell-control-or-redirection';
    else if (character === '$' && ['(', '{'].includes(command[index + 1])) return 'command-substitution';
  }
  return '';
}

function commandResult(status, effectClass, program, operation, reason) {
  return { status, effectClass, program, operation, reason };
}

export function classifyCommandEffect(command) {
  const text = String(command || '').trim();
  if (!text) return commandResult('unknown', 'unknown', '', '', 'empty-command');
  const execution = parseShellCommand(text);
  if (DESTRUCTIVE_COMMAND.test(execution.complete ? executedCommandText(execution) : text)) {
    return commandResult('blocked-effect', 'destructive', '', '', 'destructive-command');
  }
  const syntaxRisk = shellSyntaxRisk(text);
  if (syntaxRisk) return commandResult('unknown', 'unknown', '', '', syntaxRisk);
  const parsed = shellTokens(text);
  if (!parsed.ok || !parsed.tokens.length) return commandResult('unknown', 'unknown', '', '', parsed.reason || 'unparsed-command');
  const [programToken, ...args] = parsed.tokens;
  const program = path.basename(programToken).toLowerCase();
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(programToken)) return commandResult('unknown', 'unknown', program, '', 'environment-assignment');
  if (EXTERNAL_PROGRAMS.has(program)) return commandResult('blocked-effect', 'external-write', program, args[0] || '', 'external-program');
  if (LOCAL_WRITE_PROGRAMS.has(program)) return commandResult('blocked-effect', 'local-write', program, args[0] || '', 'write-program');
  if (program === 'find') {
    if (args.some((value) => /^-(?:delete|exec|execdir|ok|okdir|fls|fprint|fprint0)$/.test(value))) {
      return commandResult('blocked-effect', 'local-write', program, 'find', 'find-mutation-predicate');
    }
    return commandResult('proven-read-only', 'read', program, 'find', 'read-allowlist');
  }
  if (program === 'sed') return commandResult(
    'unknown',
    args.some((value) => value === '-i' || value.startsWith('-i') || value === '--in-place' || value.startsWith('--in-place=')) ? 'local-write' : 'unknown',
    program,
    'sed',
    'sed-program-can-write-or-execute-from-its-script',
  );
  if (program === 'rg' && args.some((value) => value === '--pre' || value.startsWith('--pre=') || value.startsWith('--pre-glob'))) {
    return commandResult('unknown', 'unknown', program, 'search', 'rg-preprocessor-executes-command');
  }
  if (SIMPLE_READ_PROGRAMS.has(program)) return commandResult('proven-read-only', 'read', program, args[0] || '', 'read-allowlist');
  if (['node', 'python', 'python3', 'deno', 'bun', 'devrules'].includes(program)
    && args.length === 1 && ['--version', '-v'].includes(args[0])) {
    return commandResult('proven-read-only', 'read', program, 'version', 'runtime-version-probe');
  }
  if (program === 'git') {
    const operation = args.find((value) => !value.startsWith('-')) || '';
    if (args.some((value) => value === '-c' || value === '--paginate' || value === '-p'
      || value === '--ext-diff' || value === '--textconv' || value === '--config-env'
      || value.startsWith('--config-env=') || value === '--output' || value.startsWith('--output='))) {
      return commandResult('unknown', 'unknown', program, operation, 'git-option-can-execute-or-write');
    }
    if (GIT_READ_OPERATIONS.has(operation)) return commandResult('proven-read-only', 'read', program, operation, 'git-read-operation');
    if (operation === 'branch' && args.slice(args.indexOf(operation) + 1).every((value) => /^-(?:a|r|v|vv)$/.test(value) || /^--(?:all|list|remotes|show-current|verbose)$/.test(value))) {
      return commandResult('proven-read-only', 'read', program, operation, 'git-read-operation');
    }
    if (['fetch', 'pull', 'push'].includes(operation)) return commandResult('blocked-effect', 'external-write', program, operation, 'git-network-mutation');
    return commandResult('blocked-effect', 'local-write', program, operation, 'git-mutation-or-unknown-operation');
  }
  return commandResult('unknown', 'unknown', program, args[0] || '', 'program-not-proven-read-only');
}

function effectClass(kind, commandClassification) {
  if (kind === 'filesystem-read') return 'read';
  if (kind === 'command') return commandClassification.effectClass;
  if (kind === 'filesystem-write') return 'local-write';
  if (kind === 'external-operation') return 'external-write';
  return 'unknown';
}

function authorityBoundary(kind, effect, usesCredential) {
  if (usesCredential) return 'credential';
  if (effect === 'destructive') return 'protected';
  if (kind === 'external-operation' || effect === 'external-read' || effect === 'external-write') return 'external';
  return 'routine';
}

function recoverability(effect) {
  if (effect === 'read') return 'recoverable';
  if (effect === 'destructive') return 'irreversible';
  if (effect === 'local-write') return 'conditional';
  if (effect === 'external-write') return 'conditional';
  return 'unknown';
}

export function normalizeHostAction(toolName, input = {}, context = {}) {
  const hostTool = String(toolName || '');
  const kind = actionKindForToolName(hostTool);
  // A command-shaped field on a file edit is data, not shell execution.
  // Unknown tools remain conservatively inspected through their command field.
  const command = ['filesystem-write', 'filesystem-read'].includes(kind) ? '' : commandText(input);
  const pathDetails = actionPathDetails(input, context, command, kind);
  const usesCredential = credentialUse(hostTool.toLowerCase(), input, command, pathDetails.paths);
  const commandClassification = kind === 'command'
    ? classifyCommandEffect(command)
    : commandResult('not-applicable', 'unknown', '', '', 'not-a-command');
  const effect = usesCredential && commandClassification.effectClass === 'unknown'
    ? 'credential'
    : effectClass(kind, commandClassification);
  return {
    schemaVersion: 1,
    kind,
    arguments: {
      keys: Object.keys(input || {}).sort(),
      commandPresent: Boolean(command),
    },
    paths: pathDetails.paths,
    pathScope: pathDetails.pathScope,
    outsideRepo: pathDetails.outsideRepo,
    executionCwd: pathDetails.executionCwd,
    executionCwdScope: pathDetails.executionCwdScope,
    effectClass: effect,
    authorityBoundary: authorityBoundary(kind, effect, usesCredential),
    credentialUse: usesCredential,
    recoverability: recoverability(effect),
    host: { tool: hostTool },
    // Classification must inspect the complete command; public receipts omit
    // this field rather than truncating away a potentially protected suffix.
    command,
    commandClassification,
  };
}

export function editedRepositoryPaths(toolName, input, { cwd, repoRoot, rulesDir } = {}) {
  if (!repoRoot) return [];
  const action = normalizeHostAction(toolName, input, { cwd, repoRoot });
  if (action.effectClass === 'read') return [];
  const paths = [];
  for (const candidate of action.paths || []) {
    const absolute = path.isAbsolute(candidate) ? candidate : path.resolve(repoRoot, candidate);
    const relative = path.relative(repoRoot, absolute).split(path.sep).join('/');
    if (!relative.startsWith('../') && relative !== '..') paths.push(relative);
    if (rulesDir && rulesDir !== repoRoot
      && (absolute === rulesDir || absolute.startsWith(`${rulesDir}${path.sep}`))) {
      paths.push(path.relative(rulesDir, absolute).split(path.sep).join('/'));
    }
  }
  return [...new Set(paths)];
}
