// `devrules computer ...`: the Agent-neutral entry every host can call from a shell.

import {
  BROWSER_OPERATIONS, DESKTOP_OPERATIONS, computerUseStatus, errorResult, formatSnapshot,
  runBrowserOperation, runComputerGoal, runDesktopOperation,
} from './index.mjs';

const BOOLEAN_FLAGS = new Set([
  'headless', 'double', 'submit', 'no-clear', 'new-tab', 'snapshot', 'include-text', 'full', 'menus',
  'prompt', 'allow-irreversible', 'json', 'help',
]);
const REPEATED_FLAGS = new Set(['input', 'allowed-host']);

export function computerUsage() {
  return `Usage:
  devrules computer status [--json]
  devrules computer browser <operation> [options]
    operations: ${BROWSER_OPERATIONS.join(', ')}
    options: --url <url> --ref <eN> --text <text> --option <label|value> --key <Enter|Control+a>
             --direction up|down --amount <px> --x <n> --y <n> --double --button right --submit --no-clear
             --new-tab --snapshot --include-text --max-elements <n> --text-chars <n> --full --path <file>
             --expression <js> --ms <n> --timeout-ms <n> --id <tab> --profile <name> --headless --cdp-url <loopback-url>
             --format text|json
  devrules computer desktop <operation> [options]            (macOS)
    operations: ${DESKTOP_OPERATIONS.join(', ')}
    options: --app <name|bundle-id|pid> --ref <w0.1.2> --text <text> --key <cmd+shift+t> --x <n> --y <n>
             --direction up|down --amount <px> --include-text --menus --max-elements <n> --path <file> --prompt
             --format text|json
  devrules computer goal --goal <text> [--backend browser|desktop] [--url <url>|--app <name>]
             [--input <name=value>]... [--max-steps <n>] [--expect-text <text>] [--expect-location <text>]
             [--allowed-host <host>]... [--min-confidence <0-1>] [--allow-irreversible] [--profile <name>] [--headless]

Browser work runs in a dedicated DevRules Chrome profile (never the everyday
browser profile). Desktop work reads the macOS Accessibility tree and refuses
credential and security-settings apps. The goal loop asks Jev (TypeSafe) for
one structured decision per step, types only the named --input values, and
stops before irreversible targets (pay, send, delete, publish, submit ...)
unless --allow-irreversible is given. A DONE claim is verified with
--expect-text/--expect-location when provided; otherwise the caller verifies.
Output is JSON; snapshots accept --format text for compact Agent reading.`;
}

export function parseComputerArgs(argv) {
  const values = [...argv];
  const positional = [];
  const options = { input: [], allowedHost: [] };
  while (values.length) {
    const token = values.shift();
    if (token === '-h') { options.help = true; continue; }
    if (!token.startsWith('--')) { positional.push(token); continue; }
    const name = token.slice(2);
    const key = name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    if (BOOLEAN_FLAGS.has(name)) { options[key] = true; continue; }
    const value = values.shift();
    if (value === undefined) throw new Error(`${token} requires a value`);
    if (REPEATED_FLAGS.has(name)) options[key].push(value);
    else options[key] = value;
  }
  const inputs = {};
  for (const pair of options.input) {
    const separator = pair.indexOf('=');
    if (separator < 1) throw new Error('--input must be name=value');
    inputs[pair.slice(0, separator)] = pair.slice(separator + 1);
  }
  const normalized = { ...options, inputs, allowedHosts: options.allowedHost };
  delete normalized.input;
  delete normalized.allowedHost;
  if (normalized.noClear) normalized.clear = false;
  return { positional, options: normalized };
}

export async function runComputerCli(argv, io = {}) {
  const stdout = io.stdout || ((text) => process.stdout.write(text));
  let operation = 'computer';
  try {
    const { positional, options } = parseComputerArgs(argv);
    const [lane, action] = positional;
    if (options.help || !lane) {
      stdout(`${computerUsage()}\n`);
      return { exitCode: lane || options.help ? 0 : 1 };
    }
    operation = action ? `${lane} ${action}` : lane;
    let result;
    if (lane === 'status') result = await computerUseStatus();
    else if (lane === 'browser') result = await runBrowserOperation(action || 'status', options);
    else if (lane === 'desktop') result = await runDesktopOperation(action || 'status', options);
    else if (lane === 'goal') {
      result = await runComputerGoal(options, {
        onStep: (entry) => io.stderr?.(`step ${entry.step}: ${entry.operation}${entry.target ? ` ${entry.target}` : ''} -> ${entry.outcome}\n`),
      });
    } else throw new Error(`unknown computer lane: ${lane}`);
    if (options.format === 'text' && action === 'snapshot') stdout(`${formatSnapshot(result)}\n`);
    else stdout(`${JSON.stringify(result, null, 2)}\n`);
    return { exitCode: result.status === 'error' ? 1 : 0 };
  } catch (error) {
    stdout(`${JSON.stringify(errorResult(error, operation), null, 2)}\n`);
    return { exitCode: 1 };
  }
}
