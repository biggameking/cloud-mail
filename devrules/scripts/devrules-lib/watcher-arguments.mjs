export const WATCHER_ACTIONS = Object.freeze(['init', 'list', 'start', 'status', 'tick', 'claim', 'pause', 'resume', 'stop', 'doctor',
  'enqueue', 'accept', 'fail', 'requeue', 'observe', 'wait', 'wake', 'complete', 'renew', 'recover', 'reconcile', 'configure', 'bind', 'migrate', 'run', 'adopt-goal', 'backup', 'backups', 'compact', 'restore', 'recovery-inspect', 'recovery-reconcile']);
const SCALARS = new Set(['backup', 'expected-current', 'mission', 'objective', 'name', 'goal-ref', 'item', 'title', 'priority', 'max-attempts', 'owner', 'lease-seconds',
  'lease', 'evidence', 'reason', 'until', 'not-before', 'summary', 'state', 'input', 'adapter', 'max-ticks', 'poll-ms', 'heartbeat-ms', 'timeout-ms', 'callback-timeout-ms', 'max-run-ms']);
const ARRAYS = new Map([['criterion', 'criteria'], ['criterion-id', 'criterionIds'], ['depends-on', 'dependsOn'], ['allowed-path', 'allowedPaths']]);
export const WATCHER_INPUT_FIELDS = new Set(['mission', 'objective', 'name', 'goalRef', 'item', 'title', 'priority', 'maxAttempts', 'dependsOn',
  'criterionIds', 'criteria', 'lease', 'evidence', 'reason', 'until', 'notBefore', 'summary']);
export function watcherUsage(prefix = 'devrules watcher') {
  return `${prefix} init --mission <id> --objective <text> --criterion <text>...
${prefix} configure --mission <id> --criterion <text>...
${prefix} enqueue --mission <id> --item <id> --title <text> --criterion-id <c1>...
${prefix} bind --mission <id> --item <id> --criterion-id <c1>...
${prefix} start|pause|resume|stop --mission <id>
${prefix} status|list|doctor
${prefix} tick|claim|recover --mission <id>
${prefix} renew --mission <id> --item <id> --lease <token>
${prefix} accept|fail|wait --mission <id> --item <id> --lease <token>
${prefix} reconcile|wake|requeue --mission <id> --item <id>
${prefix} complete --mission <id> --evidence <candidate-ref>
${prefix} migrate [--state <private-file>]
${prefix} backup|backups|compact [--state <private-file>]
${prefix} restore --backup <sha256-id> [--state <private-file>]
${prefix} restore --backup <sha256-id> --expected-current <sha256:digest|missing> --apply
Restore requires explicit --apply even as a slash command; restored data is quarantined, not resumed.
${prefix} recovery-inspect [--state <private-file>]
${prefix} recovery-reconcile --expected-current <sha256:digest> --apply
Recovery reconciliation requires a registered native verifier; success leaves missions paused.
${prefix} adopt-goal --mission <id>
${prefix} run --mission <id> --adapter <registered-host-id> --allowed-path <relative-path>... [--max-ticks <n>] [--max-run-ms <ms>] [--callback-timeout-ms <ms>]

CLI mutations are dry-run without --apply. Slash commands are explicit user actions;
--dry-run keeps them inert. accept/complete/reconcile require a host-owned verifier,
not a user-supplied proof JSON. run requires a registered host adapter; this module
does not install a daemon or dynamically import adapters from arbitrary paths.
Metadata waits do not consume max-ticks. max-run-ms bounds this invocation;
callback-timeout-ms bounds host resolution, planning and read-only proof calls.`;
}

export function tokenizeWatcher(value) {
  const values = []; let token = ''; let quote = ''; let active = false;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '\\' && quote !== "'" && ['\\', '"', "'", ' '].includes(value[i + 1])) { token += value[++i]; active = true; }
    else if (quote) { if (c === quote) quote = ''; else token += c; active = true; }
    else if (c === '"' || c === "'") { quote = c; active = true; }
    else if (/\s/u.test(c)) { if (active) values.push(token); token = ''; active = false; }
    else { token += c; active = true; }
  }
  if (quote) throw new Error('unterminated watcher argument quote');
  if (active) values.push(token);
  return values;
}
export function parseWatcherArgs(argv, { slash = false } = {}) {
  const values = [...argv]; const action = values.shift() || 'list';
  if (['help', '--help', '-h'].includes(action)) return { action: 'help', options: { help: true, apply: false } };
  if (!WATCHER_ACTIONS.includes(action)) throw new Error(`unknown watcher command: ${action}`);
  const options = {}; const positional = []; let applyFlag; const seen = new Set();
  while (values.length) {
    const token = values.shift();
    if (token === '--apply' || token === '--dry-run') {
      const flag = token === '--apply';
      if (applyFlag !== undefined && applyFlag !== flag) throw new Error('conflicting apply and dry-run flags');
      applyFlag = flag;
    } else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else if (token.startsWith('--')) {
      const name = token.slice(2);
      if (!SCALARS.has(name) && !ARRAYS.has(name)) throw new Error(`unsupported watcher option: ${token}`);
      const value = values.shift();
      if (!value || value.startsWith('--')) throw new Error(`${token} requires a value`);
      if (ARRAYS.has(name)) { const key = ARRAYS.get(name); (options[key] ||= []).push(value); }
      else {
        if (seen.has(name)) throw new Error(`duplicate watcher option: ${token}`);
        seen.add(name); options[name.replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase())] = value;
      }
    } else positional.push(token);
  }
  // Preserve existing Pi positional syntax while allowing the same explicit
  // flags as the CLI. Mixed duplicate identities fail instead of being guessed.
  if (positional.length) {
    if (options.mission) throw new Error('do not mix positional and flagged mission identities');
    if (['list', 'doctor', 'migrate', 'backup', 'backups', 'compact', 'restore', 'recovery-inspect', 'recovery-reconcile'].includes(action)) throw new Error(`${action} takes named flags only`);
    const assign = (field) => {
      if (options[field] !== undefined) throw new Error(`duplicate ${field}`);
      options[field] = positional.shift();
    };
    assign('mission');
    if (['enqueue', 'bind', 'wake', 'requeue', 'reconcile', 'accept', 'fail', 'wait', 'renew'].includes(action)) assign('item');
    if (['accept', 'fail', 'wait', 'renew'].includes(action)) assign('lease');
    if (action === 'wait') assign('until');
    const field = { init: 'objective', enqueue: 'title', accept: 'evidence', complete: 'evidence', fail: 'reason', wait: 'reason', stop: 'reason', observe: 'summary' }[action];
    if (field && positional.length) {
      if (options[field] !== undefined) throw new Error(`duplicate ${field}`);
      options[field] = positional.splice(0).join(' ');
    }
    if (positional.length) throw new Error('unexpected watcher positional arguments');
  }
  if (action !== 'run' && (options.callbackTimeoutMs !== undefined || options.maxRunMs !== undefined)) throw new Error('run deadline options apply to run only');
  if (options.allowedPaths && action !== 'run') throw new Error('--allowed-path applies to this run only; it is not persisted by other commands');
  if (options.backup !== undefined && action !== 'restore') throw new Error('backup selection is restore-only');
  if (options.expectedCurrent !== undefined && !['restore', 'recovery-reconcile'].includes(action)) throw new Error('expected-current requires restore or recovery-reconcile');
  if (['backup', 'backups', 'compact', 'restore', 'recovery-inspect', 'recovery-reconcile'].includes(action) && (options.mission || options.input)) throw new Error('storage operations target the whole private registry; use --state, not a mission or input file');
  options.apply = applyFlag ?? (slash && !['list', 'status', 'doctor', 'backups', 'restore', 'recovery-inspect', 'recovery-reconcile'].includes(action));
  return { action, options };
}
