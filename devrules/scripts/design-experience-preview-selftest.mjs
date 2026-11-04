#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { experienceContract, validateExperience } from './design-lib/experience-library.mjs';
import { buildExperiencePack } from './design-lib/experience-preview.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const devrulesRoot = path.resolve(here, '..');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-experience-preview-'));
const pack = path.join(tempRoot, 'preview-fixture');

try {
  writePack(pack);
  const styles = ['quiet-productivity', 'playful-learning', 'industrial-signal'];
  const plans = styles.map((id) => buildExperiencePack({
    experienceRoot: pack,
    styleRoot: path.join(devrulesRoot, 'design-hub/styles', id),
    outputRoot: path.join(pack, 'variants', id),
    apply: false,
  }));
  assert(plans.every((plan) => plan.status === 'planned'), 'three Design Pack compositions must plan');
  assert(new Set(plans.map((plan) => plan.behaviorDigest)).size === 1, 'behavior digest must remain invariant across visual styles');
  assert(new Set(plans.map((plan) => plan.manifest.designStyle.digest)).size === 3, 'visual style bindings must remain distinct');
  assert(!fs.existsSync(path.join(pack, 'dist')), 'preview dry-run wrote output');

  const buildOptions = { experienceRoot: pack, styleRoot: path.join(devrulesRoot, 'design-hub/styles', styles[0]), apply: true };
  const first = buildExperiencePack(buildOptions);
  assert(first.status === 'built', first.errors?.join('\n') ?? 'build failed');
  const firstSnapshot = snapshot(path.join(pack, 'dist'));
  buildExperiencePack(buildOptions);
  assert(snapshot(path.join(pack, 'dist')) === firstSnapshot, 'preview build is not byte deterministic');
  const validation = validateExperience(pack);
  assert(validation.valid, validation.errors.join('\n'));
  const html = fs.readFileSync(path.join(pack, 'dist', 'scenarios', 'happy-path.html'), 'utf8');
  assert(!/<script\b|<style\b/i.test(html), 'preview contains executable or inline style content');
  assert(html.includes('data-experience="preview-fixture"') && html.includes('data-state="succeeded"'), 'preview omitted semantic state hooks');
  assert(html.includes('Skip to scenario') && html.includes('aria-live="polite"'), 'preview omitted accessibility semantics');
  const css = fs.readFileSync(path.join(pack, 'dist', 'experience.css'), 'utf8');
  assert(css.includes('@media (max-width: 48rem)') && css.includes('prefers-reduced-motion'), 'preview CSS omitted narrow or reduced-motion support');

  fs.appendFileSync(path.join(pack, 'scenarios', 'happy-path.json'), '\n');
  const stale = validateExperience(pack);
  assert(!stale.valid && stale.errors.some((error) => error.includes('hash is stale')), 'source mutation did not stale the generated evidence');
  buildExperiencePack(buildOptions);
  assert(validateExperience(pack).valid, 'rebuild did not restore generated evidence');
  assertThrows(() => buildExperiencePack({ ...buildOptions, outputRoot: path.join(tempRoot, 'escaped') }), 'builder accepted output outside the pack');

  process.stdout.write('[design-experience-preview-selftest] OK — three-style composition, behavior invariance, deterministic offline previews, accessibility, responsive/reduced-motion, stale evidence, and containment passed\n');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

function writePack(root) {
  writeJson(path.join(root, 'experience.json'), {
    schemaVersion: 1, format: 'devrules-experience-pack', id: 'preview-fixture', name: 'Preview Fixture', version: '1.0.0', status: 'published',
    description: 'Synthetic preview fixture.', layout: 'operator', tags: ['fixture'], suitableFor: ['selftests'], notFor: ['production'], platforms: ['web'],
    rights: { mode: 'original', assetPolicy: 'no-external-assets' }, sources: [{ name: 'selftest', revision: 'preview-v1' }],
    files: { catalog: 'catalog.json', evidence: 'evidence.json', application: 'application.md', scenarios: 'scenarios', manifest: 'dist/manifest.json', blueprint: 'dist/blueprint.json', css: 'dist/experience.css', variables: 'dist/variables.css', previews: 'dist/scenarios' },
    surfaceContract: { entrySurface: 'workspace', surfaces: [{ id: 'workspace', role: 'operator workspace', regions: ['navigation', 'work', 'context'], primaryActions: ['run', 'approve'] }] },
    stateModel: { states: states(), transitions: transitions(), coverage: Object.fromEntries(experienceContract.requiredCoverage.map((id) => [id, id])) },
  });
  writeJson(path.join(root, 'catalog.json'), {
    schemaVersion: 1, format: 'devrules-component-catalog',
    components: [{ id: 'timeline', role: 'execution timeline' }, { id: 'approval-card', role: 'human decision' }],
    actions: [{ id: 'run', risk: 'low', confirmation: 'never' }, { id: 'approve', risk: 'high', confirmation: 'required' }, { id: 'deny', risk: 'high', confirmation: 'required' }, { id: 'retry', risk: 'medium', confirmation: 'conditional' }],
    renderers: [{ id: 'artifact-card', accepts: ['document', 'link'] }],
  });
  writeJson(path.join(root, 'evidence.json'), { schemaVersion: 1, sources: [{ name: 'selftest', revision: 'preview-v1', rights: 'original' }], decisions: [{ id: 'preview-contract', disposition: 'retain', reason: 'Original deterministic fixture.' }] });
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'application.md'), '# Application\n\n## Fit\nSelftests.\n\n## Composition\nUse any Design Pack v2.\n\n## States\nCover the lifecycle.\n\n## Accessibility\nKeyboard, narrow viewport, reduced motion.\n\n## QA\nBuild and validate.\n');
  const scenarios = {
    'happy-path': ['idle', 'queued', 'connecting', 'streaming', 'executing', 'succeeded'],
    streaming: ['connecting', 'streaming'],
    'awaiting-approval': ['executing', 'awaiting-user', 'approved'],
    denied: ['awaiting-user', 'denied'],
    'retryable-error': ['executing', 'failed', 'queued'],
    'restored-session': ['reconnecting', 'restored'],
  };
  for (const [kind, statePath] of Object.entries(scenarios)) writeJson(path.join(root, 'scenarios', `${kind}.json`), scenario(kind, statePath));
}

function scenario(kind, statePath) {
  return {
    schemaVersion: 1, id: kind, kind, title: title(kind), surface: 'workspace', synthetic: true,
    viewport: { width: kind === 'streaming' ? 390 : 1440, height: 960 }, reducedMotion: kind === 'restored-session',
    steps: statePath.map((state, index) => ({ state, actor: index % 2 ? 'agent' : 'system', statusText: `${title(state)} state`, component: state === 'awaiting-user' ? 'approval-card' : 'timeline', ...(state === 'approved' ? { action: 'approve' } : {}), ...(state === 'denied' ? { action: 'deny' } : {}), ...(state === 'failed' ? { action: 'retry' } : {}), ...(state === 'succeeded' ? { renderer: 'artifact-card' } : {}) })),
  };
}

function states() {
  return experienceContract.requiredCoverage.map((id) => ({ id, phase: ({ idle: 'idle', queued: 'queued', connecting: 'connecting', streaming: 'streaming', executing: 'executing', 'awaiting-user': 'awaiting-user', approved: 'recovery', denied: 'terminal', succeeded: 'terminal', failed: 'terminal', canceled: 'terminal', restored: 'recovery', reconnecting: 'connecting' })[id], terminal: ['denied', 'succeeded', 'failed', 'canceled'].includes(id), requiresResolution: id === 'awaiting-user' }));
}

function transitions() {
  return [['idle', 'start', 'queued'], ['queued', 'connect', 'connecting'], ['connecting', 'receive', 'streaming'], ['streaming', 'complete-arguments', 'executing'], ['executing', 'request-approval', 'awaiting-user'], ['awaiting-user', 'approve', 'approved'], ['awaiting-user', 'deny', 'denied'], ['approved', 'continue', 'executing'], ['executing', 'complete', 'succeeded'], ['executing', 'error', 'failed'], ['executing', 'cancel', 'canceled'], ['failed', 'retry', 'queued'], ['connecting', 'disconnect', 'reconnecting'], ['reconnecting', 'restore', 'restored'], ['restored', 'continue', 'executing']].map(([from, event, to]) => ({ from, event, to }));
}

function title(value) { return value.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join(' '); }
function writeJson(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); }
function snapshot(directory) { const rows = []; const visit = (current) => { for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const full = path.join(current, entry.name); if (entry.isDirectory()) visit(full); else rows.push(`${path.relative(directory, full)}:${fs.readFileSync(full).toString('base64')}`); } }; visit(directory); return rows.join('\n'); }
function assertThrows(operation, message) { try { operation(); } catch { return; } throw new Error(message); }
function assert(condition, message) { if (!condition) throw new Error(message); }
