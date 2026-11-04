#!/usr/bin/env node
import path from 'node:path';

import { canonicalProjectId } from './devrules-lib/project-build-cache.mjs';

const DEFAULT_REQUIRED_BYTES = 5 * 1024 ** 3;
const DEFAULT_RESERVE_BYTES = 3 * 1024 ** 3;

function quote(value) {
  const text = String(value);
  return /^[A-Za-z0-9_./:=-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}

function command(items) { return items.map(quote).join(' '); }

function parse(argv) {
  const options = { filters: [], json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--project-root') options.projectRoot = argv[++index];
    else if (token === '--project-id') options.projectId = argv[++index];
    else if (token === '--task-id') options.taskId = argv[++index];
    else if (token === '--filter') options.filters.push(argv[++index]);
    else if (token === '--required-bytes') options.requiredBytes = Number(argv[++index]);
    else if (token === '--reserve-bytes') options.reserveBytes = Number(argv[++index]);
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function plan(options) {
  if (!options.projectRoot || !options.taskId) throw new Error('--project-root and --task-id are required');
  const projectRoot = path.resolve(options.projectRoot);
  const projectId = canonicalProjectId(options.projectId || path.basename(projectRoot));
  const cachePath = path.join(projectRoot, '.build');
  const requiredBytes = options.requiredBytes ?? DEFAULT_REQUIRED_BYTES;
  const reserveBytes = options.reserveBytes ?? DEFAULT_RESERVE_BYTES;
  for (const [name, value] of Object.entries({ requiredBytes, reserveBytes })) {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`--${name === 'requiredBytes' ? 'required-bytes' : 'reserve-bytes'} must be positive`);
  }
  const identity = ['--project-id', projectId, '--task-id', options.taskId, '--artifact-id', 'swiftpm'];
  const lifecycle = {
    prepare: command(['mkdir', '-p', cachePath]),
    claim: command(['devrules', 'idle', 'artifact-claim', ...identity,
      '--project-root', projectRoot, '--artifact-root', projectRoot, '--artifact-path', cachePath,
      '--artifact-kind', 'swiftpm-build-cache', '--artifact-lifecycle', 'reusable-cache',
      '--required-bytes', String(requiredBytes), '--reserve-bytes', String(reserveBytes), '--apply']),
    heartbeat: command(['devrules', 'idle', 'artifact-heartbeat', ...identity, '--apply']),
    release: command(['devrules', 'idle', 'artifact-release', ...identity, '--apply']),
  };
  return {
    projectId,
    projectRoot,
    cachePath,
    artifactLifecycle: lifecycle,
    buildOnce: command(['swift', 'build', '--build-tests', '--scratch-path', cachePath]),
    testsWithoutBuilding: options.filters.length
      ? options.filters.map((filter) => command(['swift', 'test', '--skip-build', '--scratch-path', cachePath, '--filter', filter]))
      : [command(['swift', 'test', '--skip-build', '--scratch-path', cachePath])],
    notes: [
      'Hold one writer lease across buildOnce and every testsWithoutBuilding command, then release it from one finalizer.',
      'Additional test filters reuse the same compiled test bundle; do not create a task-, UUID-, timestamp-, or /tmp-specific scratch path.',
    ],
  };
}

const options = parse(process.argv.slice(2));
if (options.help) {
  console.log('Usage: node swiftpm-verification-plan.mjs --project-root <repo> --task-id <id> [--project-id <id>] [--filter <regex> ...] [--required-bytes <n> --reserve-bytes <n>] [--json]');
} else {
  const result = plan(options);
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Artifact prepare: ${result.artifactLifecycle.prepare}`);
    console.log(`Artifact claim: ${result.artifactLifecycle.claim}`);
    console.log(`Build once: ${result.buildOnce}`);
    for (const item of result.testsWithoutBuilding) console.log(`Test without building: ${item}`);
    console.log(`Artifact release (finally): ${result.artifactLifecycle.release}`);
  }
}
