import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  loadDesignKnowledgeRegistry,
  retrieveDesignKnowledgeFromLoaded,
} from './devrules-lib/design-hub/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const loaded = await loadDesignKnowledgeRegistry(root);

assert.ok(loaded.catalogs.length >= 6);
assert.ok(loaded.catalogs.some(({ definition }) => definition.id === 'design-styles'));
assert.ok(loaded.catalogs.some(({ definition }) => definition.id === 'visual-taxonomy'));

function query(overrides = {}) {
  return {
    schemaVersion: 1,
    queryId: 'real-catalog-query',
    query: 'paper cut atlas tactile editorial collage with clear information hierarchy',
    locale: 'auto',
    target: 'ui',
    asOf: '2026-08-27',
    context: {
      projectRef: '',
      authorityDigest: '',
      intentDigest: '',
      surfaceFamily: 'consumer-product',
      platforms: ['web'],
    },
    desiredMechanisms: ['paper-cut-atlas', 'information-hierarchy'],
    excludedMechanisms: [],
    includeResearch: false,
    includeStale: false,
    maxResults: 20,
    ...overrides,
  };
}

const first = retrieveDesignKnowledgeFromLoaded(loaded, query());
const second = retrieveDesignKnowledgeFromLoaded(loaded, query());
assert.deepEqual(second, first);
assert.equal(first.ranking.deterministic, true);
assert.equal(first.ranking.projectAuthorityFirst, true);

const allIds = [
  ...first.results.map(({ id }) => id),
  ...first.excluded.map(({ id }) => id),
];
assert.ok(allIds.length > 0);
assert.ok(allIds.every((id) => /^[a-z0-9][a-z0-9._-]{0,159}$/.test(id)));
assert.equal(new Set(first.results.map(({ id }) => id)).size, first.results.length);
assert.equal(new Set(first.excluded.map(({ id }) => id)).size, first.excluded.length);

const paperCut = first.results.find(({ id }) => id === 'design-pack-paper-cut-atlas');
assert.ok(paperCut, JSON.stringify(first.results.map(({ id }) => id)));
assert.equal(paperCut.kind, 'design-pack');
assert.ok(paperCut.mechanisms.some((value) => value.startsWith('capability:')));

assert.ok(first.results.every(({ status, adapterRisk }) => (
  !['research-only', 'benchmark-only', 'blocked'].includes(status)
  && adapterRisk !== 'prohibited'
)));
assert.ok(first.results
  .filter(({ kind }) => kind === 'source-metadata')
  .every(({ mechanisms }) => mechanisms.length === 0));

const taxonomyIds = allIds.filter((id) => id.startsWith('taxonomy-'));
assert.ok(taxonomyIds.every((id) => id === id.toLowerCase()));

console.log('design-hub knowledge real catalog selftest: PASS');
