#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerReviewedRepositorySidecar, repositorySidecarExclusions } from './devrules-lib/external-capability-repository-sidecar.mjs';
import { discoverRepositoryIntakes } from './devrules-lib/external-capability-repository-intake.mjs';
import { persistRepositoryIntake, readRepositoryIntakes } from './devrules-lib/external-capability-repository-store.mjs';

export function parseRepositoryIntakeArgs(argv) {
  const [action = 'help', ...tokens] = argv;
  if (!['help', 'plan', 'record', 'discover'].includes(action)) throw new Error('unknown repository intake action');
  const options = { action, repo: process.cwd(), constraints: [], excludedSources: [] };
  const fields = { '--repo': 'repo', '--request': 'request', '--domain': 'domain', '--platform': 'platform',
    '--capability': 'capability', '--use-case': 'useCase', '--task': 'task', '--distribution': 'distribution',
    '--data-root': 'dataRoot', '--device-id': 'deviceId' };
  const allowed = action === 'discover'
    ? new Set(['--repo', '--domain', '--platform', '--capability', '--use-case', '--task', '--distribution', '--data-root', '--device-id', '--project-constraint', '--exclude-source'])
    : new Set(['--repo', '--request', '--distribution', '--data-root', '--device-id']);
  const seen = new Set();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--json') continue;
    if (!(token in fields) && !['--project-constraint', '--exclude-source'].includes(token)) throw new Error(`unknown option: ${token}`);
    if (!allowed.has(token)) throw new Error(`${token} is not supported for ${action}`);
    if (seen.has(token) && !['--project-constraint', '--exclude-source'].includes(token)) throw new Error(`duplicate option: ${token}`);
    seen.add(token);
    const value = tokens[++index];
    if (!value || value.startsWith('--')) throw new Error(`${token} requires a value`);
    if (token === '--project-constraint') options.constraints.push(value);
    else if (token === '--exclude-source') options.excludedSources.push(value);
    else { const key = fields[token]; if (key in options && !['repo', 'distribution'].includes(key)) throw new Error(`duplicate option: ${token}`); options[key] = value; }
  }
  return options;
}

export async function runRepositoryIntake(argv) {
  const options = parseRepositoryIntakeArgs(argv);
  if (options.action === 'help') return {
    usage: [
      'node scripts/external-capability-repository.mjs plan --repo <devrules> --request <receipt.json>',
      'node scripts/external-capability-repository.mjs record --repo <devrules> --request <receipt.json>',
      'node scripts/external-capability-repository.mjs discover --repo <devrules> --domain workrules --task <task> [--capability <id>] [--platform <id>]',
    ],
    boundary: 'Research metadata only. Never installs, executes, enables, adopts, publishes, reads credentials, or trades.',
  };
  if (['plan', 'record'].includes(options.action)) {
    if (!options.request) throw new Error('--request is required');
    const requestPath = path.resolve(options.request);
    const stat = await fs.lstat(requestPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024 || await fs.realpath(requestPath) !== requestPath) throw new Error('request must be a bounded canonical regular file');
    const request = JSON.parse(await fs.readFile(requestPath, 'utf8'));
    if (request.distribution && options.distribution && request.distribution !== options.distribution) throw new Error('request and CLI distribution differ');
    const apply = options.action === 'record';
    const intake = await persistRepositoryIntake({ ...request, ...(options.distribution && { distribution: options.distribution }) }, options, { apply });
    const receipt = await registerReviewedRepositorySidecar(intake, options, { apply });
    if (receipt.target) receipt.target = receipt.record.distribution === 'universal'
      ? path.relative(path.resolve(options.repo), receipt.target).split(path.sep).join('/') : 'device-local-private-state';
    return receipt;
  }
  const scopes = ['universal', 'device-local'];
  const all = (await Promise.all(scopes.map((distribution) => readRepositoryIntakes({ ...options, distribution })))).flat();
  const excludedSourceIds = [...new Set([...options.excludedSources, ...await repositorySidecarExclusions(options.repo, options)])];
  return discoverRepositoryIntakes(all, { domain: options.domain,
    ...(options.distribution && { distribution: options.distribution }),
    ...(options.platform && { platform: options.platform }), ...(options.capability && { capability: options.capability }),
    ...(options.useCase && { useCase: options.useCase }), ...(options.task && { task: options.task }), projectConstraints: options.constraints, excludedSourceIds });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const result = await runRepositoryIntake(process.argv.slice(2));
    console.log(JSON.stringify(result, null, 2));
    if (result.status === 'blocked') process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify({ status: 'blocked', error: error.message }));
    process.exitCode = 1;
  }
}
