import { standaloneWorkspace } from './standalone.mjs';

const HELP = 'Usage: devrules workrules status|adopt|update --root <explicit-absolute-directory> [--apply] [--json]';

export async function runWorkRulesCli(argv, io = {}) {
  const out = io.stdout || ((value) => process.stdout.write(value));
  const [action, ...tokens] = argv;
  if (!action || action === 'help' || action === '--help') {
    out(`${HELP}\n`);
    return { exitCode: 0 };
  }
  try {
    const options = { root: '', apply: false };
    while (tokens.length) {
      const token = tokens.shift();
      if (token === '--root') options.root = tokens.shift() || '';
      else if (token === '--apply') options.apply = true;
      else if (token === '--dry-run') options.apply = false;
      else if (token !== '--json') throw new Error(`unknown option: ${token}`);
    }
    const result = await standaloneWorkspace(action, options);
    out(`${JSON.stringify(result, null, 2)}\n`);
    return { exitCode: 0 };
  } catch (error) {
    out(`${JSON.stringify({ schemaVersion: 1, action, status: 'blocked', error: error.message }, null, 2)}\n`);
    return { exitCode: 1 };
  }
}
