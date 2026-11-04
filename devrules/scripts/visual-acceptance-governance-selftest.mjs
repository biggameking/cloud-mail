#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = await fs.readFile(path.join(root, 'workflows', 'reference-ui-reproduction.md'), 'utf8');

assert.match(workflow, /## Baseline Authority And Calibration/);
assert.match(workflow, /candidate render must never silently replace its own\s+baseline/i);
assert.match(workflow, /provisional regression anchor[\s\S]*cannot by itself prove/i);
assert.match(workflow, /Product invariants[\s\S]*Region-specific comparison[\s\S]*Perceptual diagnostics[\s\S]*Change review/);
assert.match(workflow, /known-good captures[\s\S]*seeded known defects/);
assert.match(workflow, /false positives,[\s\S]*missed defects/);
assert.match(workflow, /misses a declared critical seeded defect is not acceptable/i);
assert.match(workflow, /recalibrate when the renderer, OS\/browser, fonts, device\s+scale/i);
assert.match(workflow, /Storybook visual testing/);
assert.match(workflow, /Playwright visual comparisons/);
assert.match(workflow, /Applitools match levels/);
assert.match(workflow, /Percy baseline management/);
assert.match(workflow, /WCAG 2\.2/);
assert.match(workflow, /LPIPS paper/);
assert.match(workflow, /Numeric similarity scores are diagnostic aids, not universal acceptance gates/);

process.stdout.write('visual acceptance governance selftest: PASS\n');
