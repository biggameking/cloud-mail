#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { planSafeguardAdapters, safeguardAdapterCoverage } from '../hooks/safeguard-adapters.mjs';
import { safeguardHostCoverage, safeguardHostMatrix } from '../hooks/safeguard-host-capabilities.mjs';
import { safeguardPathStatus, safeguardSafeSearch } from '../hooks/safeguard-safe-io.mjs';
import { classifySafeguardSurfaces, deriveSafeguardStage } from '../hooks/safeguard-stage.mjs';

async function main() {
  assert.equal(deriveSafeguardStage({ paths: ['package-lock.json'] }).stage, 'dependency');
  assert.equal(deriveSafeguardStage({ event: 'before-deploy', paths: ['src/app.ts'] }).stage, 'deployment');
  assert.equal(deriveSafeguardStage({ explicitStage: 'release', paths: ['src/app.ts'] }).stage, 'release');
  assert.deepEqual(classifySafeguardSurfaces({ paths: ['infra/main.tf', 'src/agent.ts'] }), ['agent', 'iac', 'source']);

  const dependencyPlan = planSafeguardAdapters({
    stage: 'dependency', surfaces: ['dependency'], domains: ['supply-chain'],
  });
  assert.equal(dependencyPlan.status, 'ready');
  assert.equal(dependencyPlan.evidenceStatus, 'optional-evidence-deferred');
  assert(dependencyPlan.selected.some(({ id }) => id === 'dependency-vulnerability'));
  assert.equal(dependencyPlan.automaticInstall, false);
  assert.equal(dependencyPlan.automaticExecution, false);

  const releasePlan = planSafeguardAdapters({
    stage: 'release',
    surfaces: ['source', 'dependency', 'package', 'release'],
    domains: ['secret-output', 'supply-chain', 'release-integrity'],
    materialArtifact: true,
    signedRelease: true,
    availableAdapters: ['secret-scanning', 'dependency-vulnerability', 'sbom', 'provenance-and-attestation'],
  });
  assert.equal(releasePlan.status, 'ready');
  assert.deepEqual(releasePlan.missingRequiredAdapterIds, []);
  assert(releasePlan.requiredAdapterIds.includes('sbom'));
  assert(releasePlan.requiredAdapterIds.includes('provenance-and-attestation'));

  const adapterCoverage = safeguardAdapterCoverage();
  assert.equal(adapterCoverage.unknownDomains.length, 0);
  assert(adapterCoverage.adapterCount >= 10);

  const claude = safeguardHostCoverage('claude-code');
  assert.equal(claude.status, 'partial');
  assert.equal(claude.capability.preTool.status, 'integrated');
  assert.equal(claude.capability.modelContextOutput.status, 'partial');
  assert.equal(claude.compiledGates, 'integrated');
  assert.equal(claude.capability.telemetryOutput.status, 'residual-risk');
  const cursor = safeguardHostCoverage('cursor');
  assert.equal(cursor.completeOutputBoundary, false);
  assert.equal(cursor.compiledGates, 'partial');
  assert.equal(safeguardHostCoverage('codex').compiledGates, 'integrated');
  assert.equal(safeguardHostCoverage('pi').compiledGates, 'integrated');
  assert.equal(safeguardHostCoverage('generic').compiledGates, 'unavailable');
  assert.equal(safeguardHostMatrix().length, 5);

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'safeguard-p1-selftest-'));
  try {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.mkdir(path.join(root, 'node_modules', 'fixture'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'app.js'), 'alpha\nneedle\nomega\n', 'utf8');
    await fs.writeFile(path.join(root, '.env.local'), 'EXAMPLE_TOKEN=needle\n', 'utf8');
    await fs.writeFile(path.join(root, 'node_modules', 'fixture', 'index.js'), 'needle\n', 'utf8');

    const status = await safeguardPathStatus('.env.local', { repo: root });
    assert.equal(status.exists, true);
    assert.equal(status.sensitive, true);
    assert.equal(status.nonEmpty, true);
    const statusText = JSON.stringify(status);
    assert.equal(statusText.includes('.env.local'), false);
    assert.equal(statusText.includes('EXAMPLE_TOKEN'), false);

    const search = await safeguardSafeSearch('needle', { repo: root });
    assert.equal(search.filesWithMatches, 1);
    assert.deepEqual(search.matches, [{ path: 'src/app.js', lineNumbers: [2] }]);
    const searchText = JSON.stringify(search);
    assert.equal(searchText.includes('EXAMPLE_TOKEN'), false);
    assert.equal(searchText.includes('.env.local'), false);
    assert.equal(searchText.includes('alpha'), false);
    assert.equal(searchText.includes('omega'), false);
    assert.equal(search.queryReturned, false);
    assert.equal(search.contentReturned, false);

    const outside = path.join(os.tmpdir(), 'safeguard-p1-outside.txt');
    await fs.writeFile(outside, 'needle\n', 'utf8');
    try {
      await fs.symlink(outside, path.join(root, 'src', 'outside-link'));
      const symlinkSearch = await safeguardSafeSearch('needle', { repo: root });
      assert.equal(symlinkSearch.counters.skippedSymlink >= 1, true);
      await assert.rejects(safeguardPathStatus('src/outside-link', { repo: root }), /symbolic link/);
    } catch (error) {
      if (error?.code !== 'EPERM') throw error;
    } finally {
      await fs.rm(outside, { force: true });
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }

  console.log('Safeguard P1 selftest passed');
}

main();
