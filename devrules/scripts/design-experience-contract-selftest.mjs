#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { experienceContract, validateExperience } from './design-lib/experience-library.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-experience-contract-'));
try {
  const pack = path.join(root, 'contract-fixture');
  writeFixture(pack);
  const valid = validateExperience(pack, { sourceOnly: true });
  assert(valid.valid, valid.errors.join('\n'));
  assert(valid.scenarios.length === experienceContract.requiredScenarioKinds.length, 'all required scenario kinds must be parsed');

  const metadataPath = path.join(pack, 'experience.json');
  const metadata = readJson(metadataPath);
  delete metadata.stateModel.coverage.reconnecting;
  writeJson(metadataPath, metadata);
  const missingCoverage = validateExperience(pack, { sourceOnly: true });
  assert(!missingCoverage.valid && missingCoverage.errors.some((error) => error.includes('coverage.reconnecting')), 'missing critical state coverage must fail');

  metadata.stateModel.coverage.reconnecting = { status: 'not-applicable', reason: 'The fixture has no network transport.' };
  writeJson(metadataPath, metadata);
  assert(validateExperience(pack, { sourceOnly: true }).valid, 'explicit not-applicable reason should restore validity');

  const catalogPath = path.join(pack, 'catalog.json');
  const catalog = readJson(catalogPath);
  catalog.actions.find((action) => action.id === 'approve').confirmation = 'never';
  writeJson(catalogPath, catalog);
  const unsafeAction = validateExperience(pack, { sourceOnly: true });
  assert(!unsafeAction.valid && unsafeAction.errors.some((error) => error.includes('high-risk action approve')), 'high-risk actions must require confirmation');

  process.stdout.write('[design-experience-contract-selftest] OK — identity, surfaces, state coverage, resolution, scenario references, and action safety gates passed\n');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

function writeFixture(pack) {
  writeJson(path.join(pack, 'experience.json'), {
    schemaVersion: 1,
    format: 'devrules-experience-pack',
    id: 'contract-fixture',
    name: 'Contract Fixture',
    version: '1.0.0',
    status: 'draft',
    description: 'Synthetic Experience Pack contract fixture.',
    layout: 'operator',
    tags: ['fixture'],
    suitableFor: ['selftests'],
    notFor: ['production'],
    platforms: ['web'],
    rights: { mode: 'original', assetPolicy: 'no-external-assets' },
    sources: [{ name: 'devrules selftest', revision: 'fixture-v1' }],
    files: {
      catalog: 'catalog.json', evidence: 'evidence.json', application: 'application.md', scenarios: 'scenarios',
      manifest: 'dist/manifest.json', blueprint: 'dist/blueprint.json', css: 'dist/experience.css', variables: 'dist/variables.css', previews: 'dist/scenarios',
    },
    surfaceContract: {
      entrySurface: 'workspace',
      surfaces: [{ id: 'workspace', role: 'operator workspace', regions: ['navigation', 'work', 'context'], primaryActions: ['run', 'approve'] }],
    },
    stateModel: {
      states: states(),
      transitions: transitions(),
      coverage: Object.fromEntries(experienceContract.requiredCoverage.map((id) => [id, id])),
    },
  });
  writeJson(path.join(pack, 'catalog.json'), {
    schemaVersion: 1,
    format: 'devrules-component-catalog',
    components: [{ id: 'timeline', role: 'execution timeline' }, { id: 'approval-card', role: 'human decision surface' }],
    actions: [
      { id: 'run', risk: 'low', confirmation: 'never' },
      { id: 'approve', risk: 'high', confirmation: 'required' },
      { id: 'deny', risk: 'high', confirmation: 'required' },
      { id: 'retry', risk: 'medium', confirmation: 'conditional' },
    ],
    renderers: [{ id: 'artifact-card', accepts: ['document', 'link'] }],
  });
  writeJson(path.join(pack, 'evidence.json'), {
    schemaVersion: 1,
    sources: [{ name: 'devrules selftest', revision: 'fixture-v1', rights: 'original' }],
    decisions: [{ id: 'original-contract', disposition: 'retain', reason: 'Tests the original devrules contract.' }],
  });
  fs.mkdirSync(pack, { recursive: true });
  fs.writeFileSync(path.join(pack, 'application.md'), '# Application\n\n## Fit\nSelftests.\n\n## Composition\nCompose with a Design Pack.\n\n## States\nCover every state.\n\n## Accessibility\nKeyboard and reduced motion.\n\n## QA\nRun contract checks.\n');
  const paths = {
    'happy-path': ['idle', 'queued', 'streaming', 'executing', 'succeeded'],
    streaming: ['connecting', 'streaming'],
    'awaiting-approval': ['executing', 'awaiting-user', 'approved'],
    denied: ['awaiting-user', 'denied'],
    'retryable-error': ['executing', 'failed', 'queued'],
    'restored-session': ['reconnecting', 'restored'],
  };
  for (const [kind, pathStates] of Object.entries(paths)) {
    writeJson(path.join(pack, 'scenarios', `${kind}.json`), {
      schemaVersion: 1, id: kind, kind, title: title(kind), surface: 'workspace', synthetic: true,
      viewport: { width: 1440, height: 960 }, reducedMotion: kind === 'restored-session',
      steps: pathStates.map((state, index) => ({
        state, actor: index % 2 ? 'agent' : 'system', statusText: `${title(state)} state`,
        component: state === 'awaiting-user' ? 'approval-card' : 'timeline',
        ...(state === 'approved' ? { action: 'approve' } : {}),
        ...(state === 'denied' ? { action: 'deny' } : {}),
        ...(state === 'failed' ? { action: 'retry' } : {}),
        ...(state === 'succeeded' ? { renderer: 'artifact-card' } : {}),
      })),
    });
  }
}

function states() {
  return experienceContract.requiredCoverage.map((id) => ({
    id,
    phase: ({ idle: 'idle', queued: 'queued', connecting: 'connecting', streaming: 'streaming', executing: 'executing', 'awaiting-user': 'awaiting-user', approved: 'recovery', denied: 'terminal', succeeded: 'terminal', failed: 'terminal', canceled: 'terminal', restored: 'recovery', reconnecting: 'connecting' })[id],
    terminal: ['denied', 'succeeded', 'failed', 'canceled'].includes(id),
    requiresResolution: id === 'awaiting-user',
  }));
}

function transitions() {
  return [
    ['idle', 'start', 'queued'], ['queued', 'connect', 'connecting'], ['connecting', 'receive', 'streaming'],
    ['streaming', 'arguments-complete', 'executing'], ['executing', 'request-approval', 'awaiting-user'],
    ['awaiting-user', 'approve', 'approved'], ['awaiting-user', 'deny', 'denied'], ['approved', 'continue', 'executing'],
    ['executing', 'complete', 'succeeded'], ['executing', 'error', 'failed'], ['executing', 'cancel', 'canceled'],
    ['failed', 'retry', 'queued'], ['connecting', 'disconnect', 'reconnecting'], ['reconnecting', 'restore', 'restored'],
    ['restored', 'continue', 'executing'],
  ].map(([from, event, to]) => ({ from, event, to }));
}

function title(value) {
  return value.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
