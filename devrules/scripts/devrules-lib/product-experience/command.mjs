import { readJson, resolveRepositoryPath } from '../project-lifecycle-control/safe-files.mjs';
import { runExperienceAction } from './store.mjs';

export async function runExperienceCli(argv, io = {}) {
  const args = [...argv];
  const action = args.shift();
  if (!action || ['--help', '-h', 'help'].includes(action) || args.includes('--help')) {
    io.stdout?.('devrules experience init|prepare|observe|review|revise|status --repo <dir> [--input <repository-relative.json>] [--apply] [--json]\nIndependent first-use observation, criterion challenge and phase correction. Mutations are dry-run unless --apply. A host must verify actor provenance and actual operations; hashes alone never prove user experience.\n');
    return { exitCode: 0 };
  }
  const options = { apply: false, json: false };
  while (args.length) {
    const key = args.shift();
    if (key === '--apply' || key === '--json') options[key.slice(2)] = true;
    else if (key === '--repo' || key === '--input') {
      const value = args.shift();
      if (!value || value.startsWith('--')) throw new Error(`${key} requires a value`);
      options[key.slice(2)] = value;
    } else throw new Error(`unknown experience option: ${key}`);
  }
  if (!options.repo) throw new Error('experience requires --repo');
  let input = null;
  if (action !== 'status') {
    const resolved = await resolveRepositoryPath(options.repo, options.input, { file: true, mustExist: true });
    input = await readJson(resolved.target);
  }
  const result = await runExperienceAction(options.repo, action, input, options);
  io.stdout?.(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${result.command}: ${result.decision.status}\nNext: ${result.decision.action}\n${options.apply ? '' : 'Read-only / dry-run.\n'}`);
  return { result, exitCode: 0 };
}
