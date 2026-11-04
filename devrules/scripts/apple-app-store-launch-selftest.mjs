#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditAppleLaunchPlan as auditAppleLaunchPlanCore,
  buildLaunchArtifacts,
  canonicalJson,
  inspectRepositorySnapshot,
  sha256,
} from './devrules-lib/apple-app-store-launch.mjs';
import { appleAppStoreLaunchCommandFailed, runAppleAppStoreLaunchCommand, scanAppleProjectFacts } from './devrules-lib/apple-app-store-launch-command.mjs';
import { testAuditAndStateMachine, testFailClosedContracts, testParallelPreparation } from './devrules-lib/apple-app-store-launch-selftest-audit.mjs';
import { testInitDryRun, testScanAndRender } from './devrules-lib/apple-app-store-launch-selftest-command.mjs';
import { auditAppleLaunchPlan, FIXTURE_CONTROL_PLANE } from './devrules-lib/apple-app-store-launch-selftest-context.mjs';
import { testPolicyChronology } from './devrules-lib/apple-app-store-launch-selftest-policy.mjs';
import { validPlan } from './devrules-lib/apple-app-store-launch-selftest-plan.mjs';
import { testHistoricalScreenshotReuse } from './devrules-lib/apple-app-store-launch-selftest-screenshot-reuse.mjs';
import {
  setupFixture,
  setupNestedProjectFixture,
  testSourceArtifactCommitBoundary,
  write,
} from './devrules-lib/apple-app-store-launch-selftest-repository.mjs';
import {
  testNestedProjectDiscovery,
  testProviderBackedPrivateMetadata,
} from './devrules-lib/apple-app-store-launch-selftest-provider-readback.mjs';

async function run() {

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-apple-launch-'));
  const nestedRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-apple-launch-nested-'));
  try {
    await testSourceArtifactCommitBoundary({ root, inspectRepositorySnapshot });

    await setupNestedProjectFixture(nestedRoot);
    await testNestedProjectDiscovery({
      repo: nestedRoot,
      scanAppleProjectFacts,
    });

    const head = await setupFixture(root);
    const plan = await testAuditAndStateMachine({
      repo: root,
      head,
      validPlan,
      auditAppleLaunchPlan,
      buildLaunchArtifacts,
      sha256,
      scanAppleProjectFacts,
    });
    await testPolicyChronology({ repo: root, plan, auditAppleLaunchPlan });

    await testHistoricalScreenshotReuse({ repo: root, plan, auditAppleLaunchPlan });
    await testParallelPreparation({ repo: root, head, plan, auditAppleLaunchPlan, buildLaunchArtifacts, appleAppStoreLaunchCommandFailed });
    await testFailClosedContracts({
      repo: root,
      plan,
      auditAppleLaunchPlan,
      auditAppleLaunchPlanCore,
      buildLaunchArtifacts,
      scanAppleProjectFacts,
      fixtureControlPlane: FIXTURE_CONTROL_PLANE,
    });
    await testProviderBackedPrivateMetadata({
      repo: root,
      plan,
      auditAppleLaunchPlan,
    });
    await testScanAndRender({
      repo: root,
      plan,
      inspectRepositorySnapshot,
      scanAppleProjectFacts,
      write,
      canonicalJson,
      runAppleAppStoreLaunchCommand,
    });
    await testInitDryRun({
      root,
      runAppleAppStoreLaunchCommand,
    });

    const schemaPath = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      'templates',
      'ops',
      'apple-app-store-launch',
      'launch-plan.schema.json',
    );
    assert.equal((await readJson(schemaPath)).title, 'Apple App Store Launch Plan');
    console.log('apple app store launch self-test passed');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(nestedRoot, { recursive: true, force: true });
  }
}

async function readJson(filePath) { return JSON.parse(await fs.readFile(filePath, 'utf8')); }

await run();
