#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONTENT_INSPECTION_BLOCK_TYPES,
  contentIrTextCharacters,
  validateContentIr,
} from './devrules-lib/content-inspection-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function validIr() {
  return {
    schemaVersion: 1,
    kind: 'devrules-content-ir',
    source: {
      path: '/tmp/example.docx',
      name: 'example.docx',
      extension: '.docx',
      mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: 42,
      sha256: 'a'.repeat(64),
    },
    document: { title: 'Example', unitType: 'section', unitCount: 1 },
    units: [{
      id: 'section-1',
      ordinal: 1,
      locator: { type: 'section', value: 'section:1', label: 'Section 1' },
      blocks: [
        { type: 'heading', level: 1, text: 'Example', sourceLocator: { type: 'paragraph', value: 'p:1' } },
        { type: 'paragraph', text: 'Alpha βeta', sourceLocator: { type: 'paragraph', value: 'p:2' } },
        { type: 'table', sourceLocator: { type: 'table', value: 'table:1' }, rows: [[
          { text: 'A', rowSpan: 2, columnSpan: 1 }, { text: 'B' },
        ]] },
      ],
    }],
    assets: [],
    warnings: [],
    quality: { status: 'complete', confidence: 1, textCharacters: 19, requiresVisual: false, reasons: [] },
    parser: { id: 'fixture', version: '1', mode: 'semantic', localOnly: true },
  };
}

async function main() {
  const accepted = validIr();
  assert.deepEqual(validateContentIr(accepted), { valid: true, issues: [] });
  assert.equal(contentIrTextCharacters(accepted), 19);

  const invalid = structuredClone(accepted);
  invalid.units[0].id = '';
  invalid.units[0].blocks[2].rows[0][0].rowSpan = 0;
  invalid.quality.confidence = 2;
  invalid.parser.localOnly = false;
  const rejected = validateContentIr(invalid);
  assert.equal(rejected.valid, false);
  assert.deepEqual(rejected.issues.map((entry) => entry.path), [
    'units[0].id',
    'units[0].blocks[2].rows[0][0].rowSpan',
    'quality.confidence',
    'parser.localOnly',
  ]);

  assert.equal(CONTENT_INSPECTION_BLOCK_TYPES.includes('table'), true);
  assert.equal(CONTENT_INSPECTION_BLOCK_TYPES.includes('paragraph'), true);

  const corpus = JSON.parse(await fs.readFile(
    path.join(ROOT, 'scripts', 'fixtures', 'content-inspection-corpus.json'),
    'utf8',
  ));
  assert.equal(corpus.kind, 'devrules-content-inspection-corpus');
  assert.equal(corpus.acceptance.semanticReadMedianRenderedUnits, 0);
  assert.equal(corpus.acceptance.silentOmissionCount, 0);
  assert.equal(corpus.acceptance.remoteRequestCount, 0);
  assert.equal(corpus.scenarios.length >= 12, true);
  assert.equal(new Set(corpus.scenarios.map((entry) => entry.id)).size, corpus.scenarios.length);

  const workflow = await fs.readFile(path.join(ROOT, 'workflows', 'file-content-inspection.md'), 'utf8');
  assert.match(workflow, /Semantic reading must not render/);
  assert.match(workflow, /Artifact creation and editing retain/);
  console.log('content inspection contract selftest: pass');
}

await main();
