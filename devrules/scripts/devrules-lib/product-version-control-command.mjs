import fs from 'node:fs/promises';
import path from 'node:path';
import { guardInput, requireValue, fail } from './product-version-control-state.mjs';
import { readVersions, mutateVersions, versionContext, readVersionTrace, versionDiff, rebuildVersions } from './product-version-control-repository.mjs';

export async function runProductVersionCli(argv, io = {}) {
  const out = io.stdout || (s => process.stdout.write(s));
  try {
    const args = [...argv];
    requireValue(args.shift() === 'version', 'usage-product-version');
    let action = args.shift() || 'status';
    let type = action;
    if (action === 'train') type = `train.${args.shift()}`;
    else if (action === 'link') { type = 'link'; action = `link.${args.shift()}`; }
    else if (['plan', 'activate', 'accept', 'close'].includes(action)) type = `version.${action}`;
    const options = { repo: process.cwd(), apply: false };
    while (args.length) {
      const key = args.shift();
      if (key === '--json') continue;
      if (key === '--apply') { options.apply = true; continue; }
      if (key === '--dry-run') { options.apply = false; continue; }
      requireValue(['--repo', '--input', '--train', '--query', '--from', '--to'].includes(key), 'unknown-option');
      const value = args.shift(); requireValue(value && !value.startsWith('--'), 'option-value'); options[key.slice(2)] = value;
    }
    const repo = path.resolve(options.repo);
    let result;
    if (['status', 'context', 'validate'].includes(action)) {
      const { state } = await readVersions(repo);
      const context = await versionContext(repo, state, options.train);
      result = { status: !state.initiativeId ? 'not-initialized' : context.readiness === 'references-current' ? 'pass' : 'blocked', context };
    } else if (action === 'timeline') result = { status: 'pass', events: (await readVersions(repo)).state.events };
    else if (action === 'trace' || action === 'impact') result = await readVersionTrace(repo, (await readVersions(repo)).state, options.query);
    else if (action === 'diff') result = { status: 'pass', ...versionDiff((await readVersions(repo)).state, options.from, options.to) };
    else if (action === 'rebuild') result = await rebuildVersions(repo, options.apply);
    else {
      requireValue(options.input, 'input-required');
      const stat = await fs.lstat(options.input);
      requireValue(stat.isFile() && !stat.isSymbolicLink() && stat.size <= 512 * 1024, 'input-boundary');
      const input = JSON.parse(await fs.readFile(options.input, 'utf8')); guardInput(input);
      if (type === 'link') requireValue(input.data?.kind === action.slice(5), 'link-kind');
      result = await mutateVersions(repo, type, input, options);
    }
    out(`${JSON.stringify({ schemaVersion: 1, command: 'product version', action, ...result }, null, 2)}\n`);
    return { exitCode: ['blocked', 'not-initialized'].includes(result.status) ? 1 : 0 };
  } catch (error) {
    const code = /^product-version:[a-z-]+$/.test(error.message) ? error.message : 'product-version:invalid-input-or-unavailable-authority';
    out(`${JSON.stringify({ status: 'blocked', error: code })}\n`);
    return { exitCode: 1 };
  }
}
