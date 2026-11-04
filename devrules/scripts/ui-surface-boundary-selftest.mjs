import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadUiConfig } from './devrules-lib/ui/config.mjs';
import { buildProductSurfaceGraph } from './devrules-lib/ui/surface-graph.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ui-surface-boundary-'));
try {
  await fs.mkdir(path.join(root, 'devrules'));
  await fs.mkdir(path.join(root, 'src'));
  await fs.writeFile(path.join(root, 'src', 'App.tsx'), 'export const App = () => <main><button>Continue</button></main>;');
  const file = path.join(root, 'devrules', 'config.json');
  const invalid = [
    [{ id: 'product.root' }], [{ id: 17 }], [{ id: {} }], [{ id: ' ' }],
    [{ id: 'a' }, { id: 'a' }], [{ id: 'a', parentId: false }],
    [{ id: 'a', label: {} }], [{ id: 'a', kind: [] }],
    [{ id: 'a', route: 17 }], [{ id: 'a', primaryTask: true }],
    {}, 'invalid', false, [null], [[]],
  ];
  for (const field of ['sourcePaths', 'states', 'platforms', 'primaryActions', 'regions', 'componentIds']) {
    for (const value of ['error', { bad: true }, [17], [null], [[]]]) invalid.push([{ id: 'a', [field]: value }]);
  }
  for (const surfaceOverrides of invalid) {
    await fs.writeFile(file, JSON.stringify({ ui: { surfaceOverrides } }));
    const before = await fs.readFile(file);
    await assert.rejects(loadUiConfig(root), /surfaceOverrides|reserved|Duplicate/, JSON.stringify(surfaceOverrides));
    assert.deepEqual(await fs.readFile(file), before);
  }
  const surfaceOverrides = [{ id: 'logical.fixture', label: 'Fixture', primaryTask: 'Continue',
    states: ['error', 'error', 'loading'], parentId: 'product.root', sourcePaths: ['src/App.tsx'] }];
  await fs.writeFile(file, JSON.stringify({ ui: { surfaceOverrides } }));
  const config = await loadUiConfig(root);
  const { graph } = await buildProductSurfaceGraph(root, config);
  assert.equal(graph.nodes.filter(node => node.id === 'product.root').length, 1);
  assert.deepEqual(graph.nodes.find(node => node.id === 'logical.fixture').states, ['error', 'loading']);
  assert.equal(graph.summary.blockers, 0);
  for (const overrides of [[{ id: 'product.root' }], [{ id: 'a', states: 'error' }]]) {
    await assert.rejects(buildProductSurfaceGraph(root, { ...config, surfaceOverrides: overrides }), /surfaceOverrides|reserved/);
  }
  for (const surfaceOverrides of [undefined, null, []]) {
    await fs.writeFile(file, JSON.stringify({ ui: { surfaceOverrides } }));
    assert.deepEqual((await loadUiConfig(root)).surfaceOverrides, []);
  }
} finally { await fs.rm(root, { recursive: true, force: true }); }
console.log('ui surface boundary selftest: PASS');
