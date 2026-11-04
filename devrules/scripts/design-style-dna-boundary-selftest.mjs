#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { validateStyleDna } from './design-lib/style-dna.mjs';

const original = JSON.parse(await fs.readFile(new URL('../design-hub/styles/paper-cut-atlas/style-dna.json', import.meta.url)));
assert.equal(validateStyleDna(original), original);
for (const [label, mutate] of [
  ['string confidence', (entry) => { entry.confidence.mean = String(entry.confidence.mean); }],
  ['null confidence', (entry) => { entry.confidence.minimum = null; }],
  ['missing confidence', (entry) => { delete entry.confidence.minimum; }],
  ['nonfinite confidence', (entry) => { entry.confidence.mean = NaN; }],
  ['reversed confidence bounds', (entry) => { entry.confidence.minimum = 1; entry.confidence.mean = 0.8; }],
  ['unsupported evidence count', (entry) => { entry.evidenceRefs = [entry.evidenceRefs[0]]; }],
  ['repeated evidence is not independent', (entry) => { entry.evidenceRefs = Array.from({ length: entry.support.count }, () => ({ ...entry.evidenceRefs[0] })); }],
  ['wrong evidence family', (entry) => { entry.evidenceRefs[0].evidenceFamily = 'unrelated-family'; }],
]) {
  const value = structuredClone(original);
  const entry = Object.values(value.axes).flat()[0];
  mutate(entry);
  const before = structuredClone(value);
  assert.throws(() => validateStyleDna(value), undefined, label);
  assert.deepEqual(value, before, `${label}: validation must not mutate input`);
}
// Older v1 records derive one evidence family per image when the family fields
// are absent. Multiple regions from one image still count as one family.
const legacy = structuredClone(original);
delete legacy.source.evidenceFamilies;
delete legacy.source.evidenceFamilyCount;
for (const entry of [...Object.values(legacy.axes).flat(), ...Object.values(legacy.conditionalAxes).flat()]) {
  for (const ref of entry.evidenceRefs) delete ref.evidenceFamily;
  entry.evidenceRefs.push({ ...entry.evidenceRefs[0], evidenceIndex: 2 });
}
assert.equal(validateStyleDna(legacy), legacy);
console.log('Style DNA boundary selftest: PASS');
