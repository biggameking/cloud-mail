#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadDesignEvidenceBundle, summarizeDesignEvidenceBundle, validateDesignEvidenceBundle } from './design-lib/design-evidence.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const template = path.resolve(here, '..', 'templates', 'devrules', 'design-evidence-bundle.template.json');
const bundle = loadDesignEvidenceBundle(template);
const summary = summarizeDesignEvidenceBundle(bundle);
assert(summary.observationCount === 1 && summary.sequenceStepCount === 2, 'summary counts are wrong');
assert(summary.triggers.scroll === 1 && summary.fallbacks.reducedMotion === 1, 'dynamic evidence summary is incomplete');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-design-evidence-'));
try {
  const invalid = structuredClone(bundle);
  invalid.source.canonicalUrl = 'https://example.com/demo?token=secret';
  assertThrows(() => validateDesignEvidenceBundle(invalid), 'URL query was accepted');
  invalid.source.canonicalUrl = bundle.source.canonicalUrl;
  invalid.privacy.containsSecrets = true;
  assertThrows(() => validateDesignEvidenceBundle(invalid), 'secret-bearing evidence was accepted');
  invalid.privacy.containsSecrets = false;
  invalid.observations[0].unexpected = true;
  assertThrows(() => validateDesignEvidenceBundle(invalid), 'unknown field was accepted');
  fs.writeFileSync(path.join(temp, 'broken.json'), '{', 'utf8');
  assertThrows(() => loadDesignEvidenceBundle(path.join(temp, 'broken.json')), 'invalid JSON was accepted');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

process.stdout.write('[design-evidence-selftest] OK - strict fields, canonical URL privacy, dynamic sequence summary, and invalid input rejection passed\n');

function assertThrows(operation, message) {
  try { operation(); } catch { return; }
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
