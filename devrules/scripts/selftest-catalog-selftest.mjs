#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  auditSelftestCatalog,
  selectAffectedSelftests,
  selectProjectSelftests,
  selftestProfile,
} from './devrules-lib/selftest-catalog.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-selftest-catalog-'));
try {
  await fs.mkdir(path.join(root, 'scripts', 'lib'), { recursive: true });
  await fs.writeFile(path.join(root, 'scripts', 'lib', 'shared.mjs'), 'export const value = 1;\n');
  await fs.writeFile(path.join(root, 'scripts', 'a-selftest.mjs'), "import { value } from './lib/shared.mjs'; console.log(value);\n");
  await fs.writeFile(path.join(root, 'scripts', 'b-selftest.mjs'), 'console.log(2);\n');
  const files = ['scripts/a-selftest.mjs', 'scripts/b-selftest.mjs'];
  const catalog = auditSelftestCatalog(files);
  assert.equal(catalog.status, 'pass');
  assert(catalog.profiles.every((profile) => (
    profile.resourceClass && profile.isolation && profile.timeoutMs && Array.isArray(profile.exclusiveKeys)
  )));
  assert.equal(selftestProfile('scripts/routing-surface-parity-selftest.mjs').projectScope, 'source-only');
  const projectSelection = await selectProjectSelftests(root, [
    'scripts/a-selftest.mjs',
    'scripts/routing-surface-parity-selftest.mjs',
  ]);
  assert.deepEqual(projectSelection.selected, ['scripts/a-selftest.mjs']);
  assert.equal(projectSelection.skipped.length, 1);
  assert.equal(projectSelection.skipped[0].skipReason, 'source-only-selftest');

  const affected = await selectAffectedSelftests(root, files, ['scripts/lib/shared.mjs']);
  assert.deepEqual(affected.files, ['scripts/a-selftest.mjs']);
  const fallback = await selectAffectedSelftests(root, files, ['scripts/lib/unknown.mjs']);
  assert.equal(fallback.reason, 'safe-full-fallback');
  assert.deepEqual(fallback.files, files);
  const mixedFallback = await selectAffectedSelftests(root, files, ['scripts/lib/shared.mjs', 'scripts/lib/unknown.mjs']);
  assert.equal(mixedFallback.reason, 'safe-full-fallback');
  assert.deepEqual(mixedFallback.files, files);

  for (const file of ['scripts/worker.py', 'hooks/adapter.ts', 'hooks/view.tsx', 'scripts/tool.cjs', 'scripts/setup.sh', 'config/runtime.yaml', 'scripts/deleted.py']) {
    const executable = await selectAffectedSelftests(root, files, [file]);
    assert.equal(executable.reason, 'safe-full-fallback', `${file} must not yield an empty pass`);
    assert.deepEqual(executable.files, files);
    assert.equal(executable.requiresExecution, true);
    assert.deepEqual(executable.uncoveredExecutableChanges, [file]);
  }
  // A data file named by a test (or its imported helper) selects that test
  // instead of the full suite; an unreferenced data file still falls back.
  await fs.writeFile(path.join(root, 'scripts', 'lib', 'corpus-reader.mjs'), "export const corpus = 'demo-corpus.json';\n");
  await fs.writeFile(path.join(root, 'scripts', 'c-selftest.mjs'), "import { corpus } from './lib/corpus-reader.mjs'; console.log(corpus);\n");
  const withReader = [...files, 'scripts/c-selftest.mjs'];
  const dataEdge = await selectAffectedSelftests(root, withReader, ['scripts/demo-corpus.json']);
  assert.equal(dataEdge.reason, 'dependency-closure');
  assert.deepEqual(dataEdge.files, ['scripts/c-selftest.mjs']);
  assert.deepEqual(dataEdge.uncoveredExecutableChanges, []);
  // A fixture's generic README is not a dependency on an unrelated workflow
  // README. Real repository paths and explicit governance owners remain edges.
  await fs.writeFile(path.join(root, 'scripts', 'fixture-readme-selftest.mjs'), "console.log('README.md');\n");
  await fs.writeFile(path.join(root, 'scripts', 'workflow-readme-selftest.mjs'), "console.log('workflows/README.md');\n");
  const readmeReaders = ['scripts/fixture-readme-selftest.mjs', 'scripts/workflow-readme-selftest.mjs'];
  assert.deepEqual((await selectAffectedSelftests(root, readmeReaders, ['workflows/README.md'])).files,
    ['scripts/workflow-readme-selftest.mjs']);
  // Imported route/asset names and fixture writes do not consume an existing
  // document's body. Real helper reads (including an aliased API) still do.
  await fs.mkdir(path.join(root, 'workflows'), { recursive: true });
  await fs.writeFile(path.join(root, 'workflows', 'contract.md'), '# Current contract\n');
  await fs.writeFile(path.join(root, 'scripts/lib/doc-target.mjs'), "export const target = 'workflows/contract.md';\n");
  await fs.writeFile(path.join(root, 'scripts/lib/doc-fixture.mjs'), "import fs from 'node:fs/promises'; export const fixture = root => fs.writeFile(root + '/workflows/contract.md', '# Fixture');\n");
  await fs.writeFile(path.join(root, 'scripts/lib/doc-reader.mjs'), "import { readFile as load } from 'node:fs/promises'; export const read = root => load(root + '/workflows/contract.md', 'utf8');\n");
  const documentTests = ['scripts/doc-target-selftest.mjs', 'scripts/doc-fixture-selftest.mjs', 'scripts/doc-reader-selftest.mjs'];
  for (const [index, helper] of ['doc-target', 'doc-fixture', 'doc-reader'].entries()) {
    await fs.writeFile(path.join(root, documentTests[index]), `import './lib/${helper}.mjs';\n`);
  }
  assert.deepEqual((await selectAffectedSelftests(root, documentTests, ['workflows/contract.md'])).files,
    ['scripts/doc-reader-selftest.mjs'], 'transitive path constants and fixture writers are not document-body dependencies');
  assert.deepEqual((await selectAffectedSelftests(root, documentTests, ['scripts/lib/doc-target.mjs'])).files,
    ['scripts/doc-target-selftest.mjs'], 'the helper code itself remains an import dependency');
  await fs.rm(path.join(root, 'workflows', 'contract.md'));
  assert.deepEqual((await selectAffectedSelftests(root, documentTests, ['workflows/contract.md'])).files,
    documentTests.slice().sort(), 'missing/deleted documents retain conservative path edges');
  const docOwners = ['scripts/design-selftest.mjs', 'scripts/devrules-sync-selftest.mjs',
    'scripts/governance-truth-selftest.mjs', 'scripts/activation-health-selftest.mjs'];
  const workflowDoc = await selectAffectedSelftests(root, docOwners, ['workflows/ui-execution-contract/interaction-prototype.md']);
  assert.deepEqual(workflowDoc.files, ['scripts/activation-health-selftest.mjs', 'scripts/governance-truth-selftest.mjs']);
  assert((await selectAffectedSelftests(root, docOwners, ['rules/update-convention.md'])).files.includes('scripts/devrules-sync-selftest.mjs'));
  assert((await selectAffectedSelftests(root, docOwners, ['rules/design-agent-rules.md'])).files.includes('scripts/design-selftest.mjs'));
  const unreferencedData = await selectAffectedSelftests(root, withReader, ['scripts/other-corpus.json']);
  assert.equal(unreferencedData.reason, 'safe-full-fallback');
  assert.deepEqual(unreferencedData.files, withReader);
  const scriptNameOnly = await selectAffectedSelftests(root, withReader, ['scripts/lib/corpus-reader-twin.mjs']);
  assert.equal(scriptNameOnly.reason, 'safe-full-fallback', 'scripts use import edges, never name matching');
  const renamed = await selectAffectedSelftests(root, files, ['scripts/old.py', 'scripts/new.py']);
  assert.deepEqual(renamed.files, files, 'unresolved deleted and renamed sources take the full fallback');
  const noChanges = await selectAffectedSelftests(root, files, []);
  assert.equal(noChanges.reason, 'no-changes');
  assert.equal(noChanges.requiresExecution, false);
  const docsOnly = await selectAffectedSelftests(root, files, ['docs/guide.md']);
  assert.deepEqual(docsOnly.files, []);
  assert.equal(docsOnly.requiresExecution, false, 'unrelated documentation does not force the full suite');
  await fs.writeFile(path.join(root, 'scripts/lib/adapter.ts'), "import { value } from './shared.mjs'; export { value };\n");
  await fs.writeFile(path.join(root, 'scripts/a-selftest.mjs'), "import './lib/adapter.ts';\n");
  assert.deepEqual((await selectAffectedSelftests(root, files, ['scripts/lib/adapter.ts'])).files, [files[0]]);
  assert.deepEqual((await selectAffectedSelftests(root, files, ['scripts/lib/shared.mjs'])).files, [files[0]], 'follow imported TypeScript dependencies');
  const hermes = selftestProfile('scripts/host-capability-contract-selftest.mjs');
  assert(hermes.dependencies.includes('integrations/hermes-host/'), 'the aggregate owns the Hermes subtree');
  const memoryPath = 'scripts/devrules-lib/project-memory/storage.mjs';
  await fs.mkdir(path.dirname(path.join(root, memoryPath)), { recursive: true });
  await fs.writeFile(path.join(root, memoryPath), 'export const value = 1;\n');
  await fs.writeFile(path.join(root, 'scripts/memory-selftest.mjs'), "import './devrules-lib/project-memory/storage.mjs';\n");
  await fs.writeFile(path.join(root, 'scripts/capability-module-pi-parity-selftest.mjs'), '// Reads declared module resources dynamically.\n');
  const memorySelection = await selectAffectedSelftests(root, [
    'scripts/memory-selftest.mjs', 'scripts/capability-module-pi-parity-selftest.mjs', 'scripts/b-selftest.mjs',
  ], [memoryPath]);
  assert.deepEqual([...memorySelection.files].sort(), [
    'scripts/capability-module-pi-parity-selftest.mjs', 'scripts/memory-selftest.mjs',
  ], 'memory tree additions must exercise the actual projected Pi resource inventory');

  const goalPath = 'scripts/devrules-lib/goal/state-machine.mjs';
  await fs.mkdir(path.dirname(path.join(root, goalPath)), { recursive: true });
  await fs.writeFile(path.join(root, goalPath), 'export const value = 1;\n');
  await fs.writeFile(path.join(root, 'scripts/goal-selftest.mjs'), "import './devrules-lib/goal/state-machine.mjs';\n");
  const goalSelection = await selectAffectedSelftests(root, [
    'scripts/goal-selftest.mjs', 'scripts/capability-module-pi-parity-selftest.mjs', 'scripts/b-selftest.mjs',
  ], [goalPath]);
  assert.deepEqual([...goalSelection.files].sort(), [
    'scripts/capability-module-pi-parity-selftest.mjs', 'scripts/goal-selftest.mjs',
  ], 'Goal tree changes must exercise the projected Pi resource inventory');

  const sync = selftestProfile('scripts/devrules-sync-selftest.mjs');
  assert.equal(sync.resourceClass, 'heavy');
  assert(sync.exclusiveKeys.includes('git-fixture-farm'));
  assert.equal(sync.suite, 'full');
  const appleLaunch = selftestProfile('scripts/apple-app-store-launch-selftest.mjs');
  assert.equal(appleLaunch.resourceClass, 'heavy');
  assert.equal(appleLaunch.weight, 2);
  assert.equal(appleLaunch.suite, 'full');
  const dshIntegration = selftestProfile('scripts/dsh-integration-selftest.mjs');
  assert.equal(dshIntegration.resourceClass, 'heavy');
  assert.equal(dshIntegration.weight, 4);
  assert.equal(dshIntegration.suite, 'full');
  const performance = selftestProfile('scripts/session-snapshot-performance-selftest.mjs');
  assert.equal(performance.resourceClass, 'benchmark');
  assert.equal(performance.weight, 4);
  assert.equal(performance.suite, 'full', 'load-sensitive benchmarks run explicitly outside the randomized fast suite');
  const routing = selftestProfile('scripts/routing-architecture-selftest.mjs');
  assert.equal(routing.resourceClass, 'benchmark');
  assert.equal(routing.weight, 4);
  assert.equal(routing.suite, 'full');
  assert.equal(routing.timeoutMs, 300_000, 'admission repair must not weaken the deadline');
  assert(routing.exclusiveKeys.includes('performance-benchmark'));
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('selftest catalog selftest: PASS');
