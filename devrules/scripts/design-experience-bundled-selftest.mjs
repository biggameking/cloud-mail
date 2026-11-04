#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { listExperiences, validateExperience } from './design-lib/experience-library.mjs';
import { buildExperiencePack } from './design-lib/experience-preview.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const library = path.join(root, 'design-hub/experience-packs');
const expected = ['agent-workspace', 'approval-operations', 'artifact-studio', 'copilot-canvas', 'generative-dashboard', 'narrative-scroll', 'research-trace'];
const styles = ['quiet-productivity', 'playful-learning', 'industrial-signal'];
const checkedInStyles = {
  'agent-workspace': 'quiet-productivity',
  'approval-operations': 'industrial-signal',
  'artifact-studio': 'quiet-productivity',
  'copilot-canvas': 'playful-learning',
  'generative-dashboard': 'signal-newsroom',
  'narrative-scroll': 'kinetic-editorial',
  'research-trace': 'industrial-signal',
};

const catalog = listExperiences(library);
assert(JSON.stringify(catalog.map((item) => item.id)) === JSON.stringify(expected), 'bundled Experience Pack catalog is incomplete or unsorted');
assert(new Set(catalog.map((item) => item.layout)).size === 7, 'the bundled catalog must cover seven distinct experience layouts');
assert(catalog.every((item) => item.rightsMode === 'original' && item.scenarioCount === 6), 'bundled packs must be original and contain six scenarios');

for (const id of expected) {
  const pack = path.join(library, id);
  const validation = validateExperience(pack);
  assert(validation.valid, `${id}: ${validation.errors.join('\n')}`);
  const before = snapshot(path.join(pack, 'dist'));
  const built = buildExperiencePack({ experienceRoot: pack, styleRoot: path.join(root, 'design-hub/styles', checkedInStyles[id]), apply: true });
  assert(built.status === 'built', `${id} deterministic rebuild failed`);
  assert(snapshot(path.join(pack, 'dist')) === before, `${id} checked-in preview is stale or non-deterministic`);
  const variants = styles.map((style) => buildExperiencePack({ experienceRoot: pack, styleRoot: path.join(root, 'design-hub/styles', style), outputRoot: path.join(pack, 'dist-variants', style), apply: false }));
  assert(new Set(variants.map((item) => item.behaviorDigest)).size === 1, `${id} changes behavior when visual style changes`);
  assert(new Set(variants.map((item) => item.manifest.designStyle.digest)).size === styles.length, `${id} did not retain distinct visual bindings`);
  for (const scenario of validation.scenarios) {
    const html = fs.readFileSync(path.join(pack, 'dist', 'scenarios', `${scenario.id}.html`), 'utf8');
    assert(html.includes('Synthetic acceptance fixture'), `${id}/${scenario.id} does not label synthetic content`);
    assert(!/<script\b|\b(?:src|href)=["']https?:/i.test(html), `${id}/${scenario.id} is not offline and inert`);
  }
}

process.stdout.write('[design-experience-bundled-selftest] OK — seven original layouts, complete scenarios, deterministic checked-in previews, synthetic labels, offline safety, and three-style orthogonality passed\n');

function snapshot(directory) {
  const rows = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else rows.push(`${path.relative(directory, full)}:${fs.readFileSync(full).toString('base64')}`);
    }
  };
  visit(directory);
  return rows.join('\n');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
