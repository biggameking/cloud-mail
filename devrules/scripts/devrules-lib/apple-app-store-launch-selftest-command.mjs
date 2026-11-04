import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { runGit } from './git-repository.mjs';

function compactControlPlane(controlPlane, otherControlPlane, canonicalJson) {
  const copy = structuredClone(controlPlane);
  const pendingActions = copy.pendingActions || [];
  const otherPendingActions = otherControlPlane?.pendingActions || [];
  copy.pendingActions = {
    count: pendingActions.length,
    changed: pendingActions.flatMap((action, index) => (
      canonicalJson(action) === canonicalJson(otherPendingActions[index])
        ? []
        : [{
          index,
          first: action,
          second: otherPendingActions[index] || null,
        }]
    )).slice(0, 10),
  };
  return copy;
}

export async function testScanAndRender({
  repo,
  plan,
  inspectRepositorySnapshot,
  scanAppleProjectFacts,
  write,
  canonicalJson,
  runAppleAppStoreLaunchCommand,
}) {
  const failedStatusProbe = await inspectRepositorySnapshot(repo, {
    gitRunner: (_fixtureRepo, args) => {
      if (args[0] === 'rev-parse') return { ok: true, stdout: 'fixture-head', stderr: '' };
      if (args[0] === 'status') {
        return { ok: false, stdout: '', stderr: 'forced status failure' };
      }
      return { ok: true, stdout: '', stderr: '' };
    },
  });
  assert.equal(failedStatusProbe.available, false);
  assert.match(failedStatusProbe.reason, /forced status failure/);

  await write(path.join(repo, 'docs/app-store/._opaque.png'), 'metadata debris');
  await write(path.join(repo, 'docs/app-store/.DS_Store'), 'metadata debris');
  await write(path.join(repo, 'docs/app-store/Thumbs.db'), 'metadata debris');
  await write(
    path.join(repo, 'docs/app-store/ignored.xcresult/Data/hidden.png'),
    'generated test bundle',
  );
  await write(
    path.join(repo, 'PixelFixture.xcodeproj/xcshareddata/xcschemes/._PixelFixture.xcscheme'),
    'metadata debris',
  );
  await write(
    path.join(repo, 'devrules/memory/._developer-services-inventory.md'),
    'metadata debris',
  );

  const facts = await scanAppleProjectFacts(repo, {
    target: 'PixelFixture',
    configuration: 'Release',
  });
  assert.equal(facts.buildSettings.bundleId, 'com.example.pixel-fixture');
  assert.equal(facts.buildSettings.teamId, 'TEAMFIXTURE');
  assert.equal(facts.buildSettings.revenueCatEnabled, 'NO');
  assert.equal(facts.privacyManifests.includes('PixelFixture/PrivacyInfo.xcprivacy'), true);
  assert.deepEqual(facts.localizations, ['en', 'en-US', 'zh-Hans']);
  assert.deepEqual(facts.schemes, ['PixelFixture']);
  assert.equal(facts.appStoreAssets.screenshotCount, 2);
  assert.equal(
    facts.developerServicesInventories.some((file) => path.basename(file).startsWith('._')),
    false,
  );
  const debugFacts = await scanAppleProjectFacts(repo, {
    target: 'PixelFixture',
    configuration: 'Debug',
  });
  assert.equal(debugFacts.buildSettings.bundleId, 'com.example.pixel-fixture.debug');
  assert.equal(debugFacts.buildSettings.teamId, 'DEBUGTEAM');
  const identityLessFacts = await scanAppleProjectFacts(repo, {
    target: 'IdentityLess',
    configuration: 'Release',
  });
  assert.equal(identityLessFacts.buildSettings.bundleId, null);
  assert.equal(identityLessFacts.buildSettings.teamId, null);
  assert.equal(identityLessFacts.discovery.confidence, 'unconfirmed');
  const inheritedFamilyFacts = await scanAppleProjectFacts(repo, {
    target: 'InheritedFamily',
    configuration: 'Release',
  });
  assert.equal(inheritedFamilyFacts.discovery.confidence, 'unconfirmed');
  assert.equal(
    inheritedFamilyFacts.discovery.unresolvedSettings.includes('TARGETED_DEVICE_FAMILY'),
    true,
  );

  const planPath = `docs/app-store/releases/${plan.release.candidateId}/launch-plan.json`;
  await write(path.join(repo, planPath), canonicalJson(plan));
  await runAppleAppStoreLaunchCommand('scan', { repo, plan: planPath, apply: true });
  const scanOnlyAudit = await runAppleAppStoreLaunchCommand('audit', {
    repo,
    plan: planPath,
    stage: 'materials',
  });
  assert.equal(scanOnlyAudit.generatedPackage.status, 'invalid');
  const dryRun = await runAppleAppStoreLaunchCommand('render', {
    repo,
    plan: planPath,
    stage: 'materials',
    apply: false,
  });
  assert.equal(dryRun.write.status, 'dry-run');
  assert.equal(dryRun.execution.recordType, 'devrules-agent-execution-result');
  assert.equal(dryRun.execution.writeAttempted, false);
  assert.equal(dryRun.execution.externalWriteAttempted, false);
  assert.equal(dryRun.execution.scope.candidateId, plan.release.candidateId);
  const readinessReport = path.join(
    repo,
    `docs/app-store/releases/${plan.release.candidateId}/generated/readiness-report.md`,
  );
  assert.equal(await exists(readinessReport), false);

  const applied = await runAppleAppStoreLaunchCommand('render', {
    repo,
    plan: planPath,
    stage: 'materials',
    apply: true,
  });
  assert.equal(applied.write.status, 'applied');
  assert.equal(applied.execution.writeAttempted, true);
  assert.equal(applied.execution.authority.maximumEffect, 'local-write');
  assert.equal(applied.execution.authority.externalWritesAllowed, false);
  const parallelPreparation = path.join(
    repo,
    `docs/app-store/releases/${plan.release.candidateId}/generated/parallel-preparation.md`,
  );
  assert.equal(await exists(parallelPreparation), true);
  const positioningAndAsoPath = path.join(
    repo,
    `docs/app-store/releases/${plan.release.candidateId}/generated/positioning-and-aso.md`,
  );
  const positioningAndAso = await fs.readFile(positioningAndAsoPath, 'utf8');
  assert.match(positioningAndAso, /## Authority and field roles/);
  assert.match(positioningAndAso, /Primary category: Graphics & Design/);
  assert.match(positioningAndAso, /Pixel Fixture \(13\/30 characters\)/);
  assert.match(positioningAndAso, /Exact Release Evidence \(22\/30 characters\)/);
  assert.match(positioningAndAso, /pixel,evidence,fixture \(22\/100 utf8-bytes\)/);
  assert.match(positioningAndAso, /Description is conversion copy and external web-result context/);
  assert.match(positioningAndAso, /Promotional text is conversion copy and is not an App Store search-ranking input/);
  const second = await runAppleAppStoreLaunchCommand('render', {
    repo,
    plan: planPath,
    stage: 'materials',
    apply: true,
  });
  assert.deepEqual(second.controlPlane, applied.controlPlane);
  const changedAuditKeys = Object.keys(applied.audit).filter(
    (key) => canonicalJson(applied.audit[key]) !== canonicalJson(second.audit[key]),
  );
  assert.equal(
    second.write.actions.every((action) => action.action === 'skip'),
    true,
    JSON.stringify({
      actions: second.write.actions,
      changedAuditKeys,
      controlPlane: {
        first: compactControlPlane(applied.controlPlane, second.controlPlane, canonicalJson),
        second: compactControlPlane(second.controlPlane, applied.controlPlane, canonicalJson),
      },
    }, null, 2),
  );
  assert.equal(second.execution.writeAttempted, false);
  const renderedAudit = await runAppleAppStoreLaunchCommand('audit', {
    repo,
    plan: planPath,
    stage: 'materials',
  });
  assert.equal(renderedAudit.generatedPackage.status, 'fresh');
  assert.equal(renderedAudit.execution.writeAttempted, false);
  assert.equal(renderedAudit.execution.freshness.status, 'fresh');
  assert.equal(
    renderedAudit.execution.capabilities.some(
      (capability) => capability.id === 'apple-launch.local-workflow',
    ),
    true,
  );
  assert.match(renderedAudit.audit.asOfDate, /^\d{4}-\d{2}-\d{2}$/);
  const generatedStatePath = path.join(
    repo,
    `docs/app-store/releases/${plan.release.candidateId}/generated/.devrules-generated.json`,
  );
  const generatedState = JSON.parse(await fs.readFile(generatedStatePath, 'utf8'));
  assert.equal(generatedState.asOfDate, renderedAudit.audit.asOfDate);
  generatedState.asOfDate = '2000-01-01';
  await write(generatedStatePath, canonicalJson(generatedState));
  const rolledBackState = await runAppleAppStoreLaunchCommand('audit', {
    repo,
    plan: planPath,
    stage: 'materials',
  });
  assert.equal(rolledBackState.generatedPackage.status, 'invalid');
  await render(repo, planPath, runAppleAppStoreLaunchCommand);

  const expanded = structuredClone(plan);
  expanded.release.locales.push('fr');
  expanded.listing.localizations.push({
    ...structuredClone(expanded.listing.localizations[0]),
    locale: 'fr',
    name: 'Pixel Fixture FR',
    supportUrl: 'https://example.invalid/fr/support',
    privacyPolicyUrl: 'https://example.invalid/fr/privacy',
  });
  await write(path.join(repo, planPath), canonicalJson(expanded));
  await render(repo, planPath, runAppleAppStoreLaunchCommand);
  const obsoleteMetadata = path.join(
    repo,
    `docs/app-store/releases/${plan.release.candidateId}/generated/metadata/fr.json`,
  );
  assert.equal(await exists(obsoleteMetadata), true);

  await write(path.join(repo, planPath), canonicalJson(plan));
  const pruned = await runAppleAppStoreLaunchCommand('render', {
    repo,
    plan: planPath,
    stage: 'materials',
    apply: true,
  });
  assert.equal(
    pruned.write.actions.some(
      (action) => action.action === 'delete' && action.path.endsWith('/metadata/fr.json'),
    ),
    true,
  );
  assert.equal(await exists(obsoleteMetadata), false);

  await runAppleAppStoreLaunchCommand('scan', { repo, plan: planPath, apply: true });
  const factMap = path.join(
    repo,
    `docs/app-store/releases/${plan.release.candidateId}/generated/fact-map.md`,
  );
  assert.equal(await exists(factMap), true);
  const afterSameInputScan = await runAppleAppStoreLaunchCommand('audit', {
    repo,
    plan: planPath,
    stage: 'materials',
  });
  assert.equal(afterSameInputScan.generatedPackage.status, 'fresh');
  assert.equal((await runGit(repo, ['add', planPath])).ok, true);
  assert.equal((await runGit(repo, ['commit', '-m', 'docs: track rendered launch plan'])).ok, true);
  const afterTrackedPlanCommit = await runAppleAppStoreLaunchCommand('audit', {
    repo,
    plan: planPath,
    stage: 'materials',
  });
  assert.equal(afterTrackedPlanCommit.generatedPackage.status, 'fresh');
  assert.equal(
    afterTrackedPlanCommit.audit.issues.some((issue) => issue.code === 'SOURCE_COMMIT_MISMATCH'),
    false,
  );
  await render(repo, planPath, runAppleAppStoreLaunchCommand);
  const releaseCandidate = await fs.readFile(
    path.join(
      repo,
      `docs/app-store/releases/${plan.release.candidateId}/generated/release-candidate.md`,
    ),
    'utf8',
  );
  assert.match(
    releaseCandidate,
    /- Source boundary accepted: yes/,
    'candidate-only commits must render the authoritative accepted source boundary',
  );

  const sourceChange = path.join(repo, 'docs/source-change.md');
  await write(sourceChange, '# source changed\n');
  await runAppleAppStoreLaunchCommand('scan', { repo, plan: planPath, apply: true });
  assert.equal(await exists(factMap), false);
  const afterChangedInputScan = await runAppleAppStoreLaunchCommand('audit', {
    repo,
    plan: planPath,
    stage: 'materials',
  });
  assert.equal(afterChangedInputScan.generatedPackage.status, 'invalid');
  await fs.unlink(sourceChange);
  await render(repo, planPath, runAppleAppStoreLaunchCommand);
  await write(sourceChange, '# stable untracked path, first contents\n');
  await render(repo, planPath, runAppleAppStoreLaunchCommand);
  await write(sourceChange, '# stable untracked path, changed contents\n');
  const afterUntrackedChange = await runAppleAppStoreLaunchCommand('audit', {
    repo,
    plan: planPath,
    stage: 'materials',
  });
  assert.equal(afterUntrackedChange.generatedPackage.status, 'stale');
  await fs.unlink(sourceChange);
  await render(repo, planPath, runAppleAppStoreLaunchCommand);

  if (process.platform !== 'win32') {
    const backslashSource = path.join(repo, 'docs', 'source\\variant.md');
    await write(backslashSource, '# literal backslash filename, first contents\n');
    await render(repo, planPath, runAppleAppStoreLaunchCommand);
    await write(backslashSource, '# literal backslash filename, changed contents\n');
    const afterBackslashChange = await runAppleAppStoreLaunchCommand('audit', {
      repo,
      plan: planPath,
      stage: 'materials',
    });
    assert.equal(afterBackslashChange.generatedPackage.status, 'stale');
    await fs.unlink(backslashSource);
    await render(repo, planPath, runAppleAppStoreLaunchCommand);
  }

  const largePreview = path.join(repo, 'docs', 'large-preview.mov');
  const largePreviewHandle = await fs.open(largePreview, 'w');
  await largePreviewHandle.truncate(32 * 1024 * 1024);
  await largePreviewHandle.close();
  await render(repo, planPath, runAppleAppStoreLaunchCommand);
  const changedLargePreviewHandle = await fs.open(largePreview, 'r+');
  await changedLargePreviewHandle.write(Buffer.from([1]), 0, 1, 0);
  await changedLargePreviewHandle.close();
  const afterLargePreviewChange = await runAppleAppStoreLaunchCommand('audit', {
    repo,
    plan: planPath,
    stage: 'materials',
  });
  assert.equal(afterLargePreviewChange.generatedPackage.status, 'stale');
  await fs.unlink(largePreview);
  await render(repo, planPath, runAppleAppStoreLaunchCommand);

  const invalidSchema = structuredClone(plan);
  invalidSchema.unexpected = true;
  await write(path.join(repo, planPath), canonicalJson(invalidSchema));
  await assert.rejects(
    runAppleAppStoreLaunchCommand('audit', {
      repo,
      plan: planPath,
      stage: 'materials',
    }),
    /unexpected property/,
  );
  await write(path.join(repo, planPath), canonicalJson(plan));

  await fs.appendFile(factMap, '\nmanual edit\n');
  await write(sourceChange, '# another source change\n');
  const conflicted = await runAppleAppStoreLaunchCommand('scan', {
    repo,
    plan: planPath,
    apply: true,
  });
  assert.equal(conflicted.write.status, 'conflict');
  assert.equal(
    conflicted.write.conflicts.some((item) => item.path.endsWith('/fact-map.md')),
    true,
  );
  assert.deepEqual(conflicted.write.actions, []);
  await fs.unlink(sourceChange);

  const generated = path.join(
    repo,
    `docs/app-store/releases/${plan.release.candidateId}/generated`,
  );
  const symlinkTarget = path.join(repo, 'generated-symlink-target');
  await fs.rm(generated, { recursive: true, force: true });
  await fs.mkdir(symlinkTarget, { recursive: true });
  try {
    await fs.symlink(symlinkTarget, generated, 'dir');
    await assert.rejects(
      runAppleAppStoreLaunchCommand('render', {
        repo,
        plan: planPath,
        stage: 'materials',
        apply: true,
      }),
      /must not traverse a symlink/,
    );
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error?.code)) throw error;
  }
}

export async function testInitDryRun({ root, runAppleAppStoreLaunchCommand }) {
  const candidate = 'dry-run-1.0.0-1';
  const result = await runAppleAppStoreLaunchCommand('init', {
    repo: root,
    candidate,
    apply: false,
  });
  assert.equal(result.status, 'dry-run');
  const planPath = path.join(
    root,
    `docs/app-store/releases/${candidate}/launch-plan.json`,
  );
  assert.equal(await exists(planPath), false);
  const applied = await runAppleAppStoreLaunchCommand('init', {
    repo: root,
    candidate,
    apply: true,
  });
  assert.equal(applied.status, 'applied');
  await assert.rejects(
    runAppleAppStoreLaunchCommand('audit', {
      repo: root,
      candidate,
      stage: 'intake',
      today: '2000-01-01',
    }),
    /--today is not supported/,
  );
  const audit = await runAppleAppStoreLaunchCommand('audit', {
    repo: root,
    candidate,
    stage: 'intake',
  });
  assert.equal(audit.status, 'blocked');
  assert.equal(
    audit.audit.issues.some((issue) => issue.code === 'PRODUCT_CLAIMS_MISSING'),
    false,
  );
  await assert.rejects(
    runAppleAppStoreLaunchCommand('init', {
      repo: root,
      candidate: 'bad/id',
      apply: false,
    }),
    /path-safe id/,
  );
}

async function render(repo, planPath, runAppleAppStoreLaunchCommand) {
  return runAppleAppStoreLaunchCommand('render', {
    repo,
    plan: planPath,
    stage: 'materials',
    apply: true,
  });
}

async function exists(filePath) {
  return fs.access(filePath).then(() => true).catch(() => false);
}
