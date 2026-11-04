#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const cli = path.join(here, 'design-experience-library.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-experience-library-'));

try {
  const listed = json([cli, 'list', '--json'], 0);
  assert(listed.experiences.length === 7, 'CLI did not list seven bundled packs');
  json([cli, 'validate', '--experience', 'agent-workspace', '--json'], 0);
  const buildPlan = json([cli, 'build', '--experience', 'agent-workspace', '--style', 'quiet-productivity', '--json'], 0);
  assert(buildPlan.status === 'planned', 'build must default to dry-run');

  const composition = path.join(temp, 'composition');
  const composeArgs = [cli, 'compose', '--experience', 'agent-workspace', '--style', 'playful-learning', '--out', composition, '--json'];
  json(composeArgs, 0);
  assert(!fs.existsSync(composition), 'compose dry-run wrote output');
  const composed = json([...composeArgs, '--apply'], 0);
  assert(composed.status === 'composed' && fs.existsSync(path.join(composition, 'blueprint.json')), 'compose apply omitted UI Blueprint');
  json([...composeArgs, '--apply'], 0);
  fs.writeFileSync(path.join(composition, 'human-note.md'), 'preserve\n');
  const composeConflict = json([...composeArgs, '--apply'], 1);
  assert(composeConflict.status === 'conflict' && composeConflict.unexpected.includes('human-note.md'), 'compose did not protect an existing review directory');

  const target = path.join(temp, 'target');
  fs.mkdirSync(target, { recursive: true });
  const applyArgs = [cli, 'apply', '--experience', 'approval-operations', '--repo', target, '--json'];
  json(applyArgs, 0);
  assert(!fs.existsSync(path.join(target, 'docs')), 'apply dry-run wrote target files');
  json([...applyArgs, '--apply'], 0);
  json([...applyArgs, '--apply'], 0);
  fs.appendFileSync(path.join(target, 'docs', 'design', 'experience', 'catalog.json'), '\n');
  const targetConflict = json([...applyArgs, '--apply'], 1);
  assert(targetConflict.status === 'conflict' && targetConflict.conflicts.some((file) => file.endsWith('catalog.json')), 'apply did not protect project-owned changes');

  const source = path.join(temp, 'upstream');
  write(path.join(source, 'LICENSE'), 'Synthetic license fixture.\n');
  write(path.join(source, 'src', 'state-machine.ts'), 'runtime executing awaiting-user approval retry restored\n');
  write(path.join(source, 'src', 'renderer-registry.ts'), 'renderer-registry artifact-renderer replay execution-trace\n');
  const absorbOut = path.join(temp, 'absorb');
  const absorbArgs = [cli, 'absorb', '--source', source, '--source-url', 'https://example.test/repo?secret=removed', '--revision', 'abc12345', '--id', 'absorbed-original', '--out', absorbOut, '--json'];
  const absorbPlan = json(absorbArgs, 0);
  assert(absorbPlan.report.findings.some((item) => item.id === 'state-model'), 'absorb CLI omitted experience signals');
  assert(absorbPlan.report.classification.primary === 'experience-system', 'absorb CLI misclassified an event/renderer/state source');
  assert(!JSON.stringify(absorbPlan).includes('secret=removed'), 'absorb CLI leaked URL query data');
  assert(!fs.existsSync(absorbOut), 'absorb dry-run wrote review files');
  json([...absorbArgs, '--apply'], 0);
  assert(fs.readdirSync(absorbOut).sort().join(',') === 'SYNTHESIS.md,absorption-report.json', 'absorb apply copied or generated undeclared files');
  run([...absorbArgs, '--apply'], 1);

  const evidencePlan = json([cli, 'absorb', '--evidence', path.join(root, 'templates', 'devrules', 'design-evidence-bundle.template.json'), '--id', 'observed-original', '--json'], 0);
  assert(evidencePlan.report.dynamicEvidence?.triggers.scroll === 1, 'evidence-only absorb omitted dynamic trigger evidence');
  assert(evidencePlan.report.findings.some((item) => item.id === 'motion-choreography'), 'evidence-only absorb omitted motion choreography');
  assert(evidencePlan.report.classification.recommendedArtifact === 'experience-pack-review', 'dynamic evidence did not route to Experience Pack review');

  const sourcePack = path.join(temp, 'source', 'agent-workspace');
  fs.mkdirSync(path.dirname(sourcePack), { recursive: true });
  fs.cpSync(path.join(root, 'design-hub/experience-packs', 'agent-workspace'), sourcePack, { recursive: true });
  const tempLibrary = path.join(temp, 'library');
  const publishArgs = [cli, 'publish', '--source', sourcePack, '--library', tempLibrary, '--json'];
  json(publishArgs, 0);
  assert(!fs.existsSync(tempLibrary), 'publish dry-run wrote library');
  json([...publishArgs, '--apply'], 0);
  assert(JSON.parse(fs.readFileSync(path.join(tempLibrary, 'catalog.json'), 'utf8')).experiences.length === 1, 'publish did not rebuild catalog');
  json([...publishArgs, '--apply'], 1);

  process.stdout.write('[design-experience-library-selftest] OK — CLI list/validate/build/compose/absorb/publish/apply, dry-run defaults, idempotence, whitelisting, and conflict protection passed\n');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

function json(args, expectedStatus) {
  const result = run(args, expectedStatus);
  return JSON.parse(result.stdout);
}

function run(args, expectedStatus) {
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (result.status !== expectedStatus) throw new Error(`command exited ${result.status}, expected ${expectedStatus}\n${result.stdout}\n${result.stderr}`);
  return result;
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
