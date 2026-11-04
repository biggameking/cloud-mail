#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditReviewRiskPlan,
  buildReviewRiskArtifacts,
  createReviewRiskPlan,
  loadReviewRiskCatalog,
  publicReviewRiskReceipt,
  scanReviewRiskFacts,
  validateReviewRiskPlan,
} from './devrules-lib/apple-app-review-risk.mjs';
import { runAppleAppReviewRiskCommand } from './devrules-lib/apple-app-review-risk-command.mjs';
import { canonicalJson, sha256 } from './devrules-lib/apple-app-store-launch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function git(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

async function main() {
  const catalog = await loadReviewRiskCatalog();
  assert.equal(catalog.controls.length, 98);
  assert.equal(new Set(catalog.controls.map((item) => item.id)).size, 98);
  assert.equal(catalog.controls.find((item) => item.id === 'B09')?.guideline, '4.10 Hardware Compatibility');
  assert.equal(catalog.controls.find((item) => item.id === 'B10')?.guideline, '3.1.2(b)');
  assert.equal(catalog.controls.find((item) => item.id === 'B11')?.gate, 'G7');
  assert.equal(catalog.controls.find((item) => item.id === 'B12')?.assessment, 'binary');
  assert.equal(catalog.controls.find((item) => item.id === 'B13')?.gate, 'G6');
  assert.equal(catalog.controls.find((item) => item.id === 'C14')?.gate, 'G8');
  assert.equal(catalog.controls.find((item) => item.id === 'C15')?.guideline, '2.5.15 / 2.1');
  assert.equal(catalog.controls.find((item) => item.id === 'C16')?.assessment, 'provider');
  assert.equal(catalog.controls.find((item) => item.id === 'M11')?.gate, 'G4');
  assert.equal(catalog.controls.find((item) => item.id === 'M12')?.assessment, 'provider');
  assert.equal(catalog.controls.find((item) => item.id === 'M09')?.title, '年龄分级未按当前能力问题、OS 与地区结果完成');
  assert.equal(catalog.controls.find((item) => item.id === 'M09')?.assessment, 'provider');
  assert(catalog.policySources.some((item) => item.id === 'age-ratings'));
  assert.equal(catalog.controls.find((item) => item.id === 'P19')?.gate, 'G5');
  assert.deepEqual(
    Object.fromEntries(
      [...new Set(catalog.controls.map((item) => item.category))]
        .map((category) => [category, catalog.controls.filter((item) => item.category === category).length]),
    ),
    { C: 16, M: 12, P: 19, L: 10, B: 13, S: 7, U: 8, T: 7, R: 6 },
  );
  assert(catalog.controls.every((item) => /^G(?:[1-9]|10)$/.test(item.gate)));

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-review-risk-'));
  try {
    const repo = path.join(tempRoot, 'fixture');
    await fs.mkdir(repo);
    git(repo, ['init', '--quiet']);
    git(repo, ['config', 'user.email', 'fixture@example.invalid']);
    git(repo, ['config', 'user.name', 'fixture']);
    await write(path.join(repo, 'App/App.swift'), 'struct AppRoot {}\n');
    await write(
      path.join(repo, 'App/._Info.plist'),
      '<key>CFBundleDocumentTypes</key><key>NSUserTrackingUsageDescription</key>\n',
    );
    git(repo, ['add', '.']);
    git(repo, ['commit', '--quiet', '-m', 'fixture']);
    const sourceCommit = git(repo, ['rev-parse', 'HEAD']);
    const candidate = 'review-risk-fixture';
    const planRelative = `docs/app-store/releases/${candidate}/review-risk-plan.json`;
    const planAbsolute = path.join(repo, planRelative);
    const plan = await createReviewRiskPlan({
      projectId: 'fixture',
      displayName: 'Fixture',
      candidateId: candidate,
      sourceCommit,
    });
    await validateReviewRiskPlan(plan);
    const blankPolicyAudit = await auditReviewRiskPlan(plan, {
      repo,
      stage: 'baseline',
      scan: await scanReviewRiskFacts(repo),
      planPath: planRelative,
    });
    assert.equal(
      blankPolicyAudit.status,
      'blocked',
      'init must not fabricate a current official-policy review',
    );
    const checkedAt = new Date().toISOString().slice(0, 10);
    const policyValidUntil = new Date(`${checkedAt}T00:00:00.000Z`);
    policyValidUntil.setUTCDate(policyValidUntil.getUTCDate() + 30);
    plan.policySnapshot = {
      checkedAt,
      validUntil: policyValidUntil.toISOString().slice(0, 10),
      sources: catalog.policySources.map((source) => ({
        id: source.id,
        url: source.url,
        checkedAt,
      })),
    };
    await validateReviewRiskPlan(plan);
    await assert.rejects(
      validateReviewRiskPlan({
        ...structuredClone(plan),
        controlDecisions: [{
          controlId: 'C01',
          status: 'silently-approved',
          rationale: 'invalid fixture',
        }],
      }),
      /must be one of|invalid decision status/,
    );
    await assert.rejects(
      validateReviewRiskPlan({ ...structuredClone(plan), unexpected: true }),
      /unexpected property/,
    );
    await write(planAbsolute, canonicalJson(plan));
    git(repo, ['add', '.']);
    git(repo, ['commit', '--quiet', '-m', 'docs: add review risk plan']);

    await write(
      path.join(repo, 'App/Cache.swift'),
      '// Register completion here after the render finishes.\n',
    );
    await write(
      path.join(repo, 'docs/app-store/releases/fixture/app-preview/package-lock.json'),
      '{"packages":{"electron-to-chromium":{"os":["android"]},"Adjust":"copy"}}\n',
    );

    const emptyScan = await scanReviewRiskFacts(repo);
    assert.equal(emptyScan.complete, true);
    assert.equal(emptyScan.evaluations.P12.status, 'passed');
    assert.equal(emptyScan.evaluations.C12.status, 'passed');
    assert.equal(emptyScan.evaluations.C15.status, 'passed');
    assert.equal(emptyScan.evaluations.C16.status, 'passed');
    assert.equal(emptyScan.evaluations.M06.status, 'passed');
    assert.equal(emptyScan.evaluations.T01.status, 'passed');
    assert.equal(emptyScan.evaluations.R01.status, 'passed');
    assert.ok(!emptyScan.inventory.plistFiles.includes('App/._Info.plist'));
    const baseline = await auditReviewRiskPlan(plan, {
      repo,
      stage: 'baseline',
      scan: emptyScan,
      planPath: planRelative,
    });
    assert.equal(
      baseline.status,
      'awaiting_decision',
      'baseline must fail closed on heuristic controls that lack an explicit project decision',
    );
    assert.equal(baseline.summary.total, 98);
    assert.equal(publicReviewRiskReceipt(baseline).recordType, 'apple-app-review-risk-receipt');
    assert.equal(buildReviewRiskArtifacts(baseline).size, 8);

    await write(
      path.join(repo, 'App/Account.swift'),
      'func signUp() {}\nfunc loginWithGoogle() {}\n',
    );
    await write(path.join(repo, 'App/Browser.swift'), 'let embeddedTechnology = "Chromium"\n');
    await write(path.join(repo, 'App/Analytics.swift'), 'import Adjust\n');
    await write(
      path.join(repo, 'App/Info.plist'),
      '<key>CFBundleDocumentTypes</key><key>LSSupportsOpeningDocumentsInPlace</key>\n',
    );
    await write(path.join(repo, 'project.yml'), 'targets:\n  App:\n    platform: iOS\n');
    await write(
      path.join(repo, 'docs/app-store/metadata/listing.json'),
      '{"promotionalText":"Also available on Android"}\n',
    );
    const riskyScan = await scanReviewRiskFacts(repo);
    assert.equal(riskyScan.evaluations.P12.status, 'awaiting_decision');
    assert.equal(riskyScan.evaluations.P13.status, 'awaiting_decision');
    assert.equal(riskyScan.evaluations.C12.status, 'awaiting_decision');
    assert.equal(riskyScan.evaluations.C15.status, 'awaiting_decision');
    assert.equal(riskyScan.evaluations.C16.status, 'awaiting_decision');
    assert.equal(riskyScan.evaluations.M06.status, 'awaiting_decision');
    assert.equal(riskyScan.evaluations.T01.status, 'awaiting_decision');
    git(repo, ['add', '.']);
    git(repo, ['commit', '--quiet', '-m', 'feat: add account fixture']);
    plan.release.sourceCommit = git(repo, ['rev-parse', 'HEAD']);

    const evidenceRelative = 'docs/audit/review-risk-fixture/evidence.md';
    const evidenceContent = '# Review evidence\nAll required controls were reviewed.\n';
    await write(path.join(repo, evidenceRelative), evidenceContent);
    const evidence = {
      id: 'ev-review',
      kind: 'document',
      path: evidenceRelative,
      sha256: sha256(evidenceContent),
      capturedAt: new Date().toISOString(),
    };
    const invalidNotApplicable = structuredClone(plan);
    invalidNotApplicable.evidence = [evidence];
    invalidNotApplicable.applicability = [{
      controlId: 'C15',
      status: 'not_applicable',
      rationale: 'Fixture incorrectly claims no document feature.',
      evidenceRefs: [evidence.id],
    }];
    const invalidNotApplicableAudit = await auditReviewRiskPlan(invalidNotApplicable, {
      repo,
      stage: 'candidate',
      scan: riskyScan,
      planPath: planRelative,
    });
    assert.equal(
      invalidNotApplicableAudit.findings.find((item) => item.controlId === 'C15')?.status,
      'blocked',
      'a bounded feature trigger must invalidate a contradictory N/A decision',
    );
    plan.evidence = [evidence];
    plan.controlDecisions = catalog.controls
      .filter((control) => control.requiredStage !== 'submission')
      .map((control) => ({
        controlId: control.id,
        status: 'passed',
        rationale: 'Reviewed against the fixture evidence.',
        owner: 'fixture',
        reviewedAt: new Date().toISOString(),
        evidenceRefs: [evidence.id],
      }));
    await write(planAbsolute, canonicalJson(plan));
    git(repo, ['add', '.']);
    git(repo, ['commit', '--quiet', '-m', 'docs: resolve candidate review risks']);
    await write(
      path.join(repo, `docs/app-store/releases/${candidate}/regional-compliance.md`),
      '# Regional compliance\nCandidate-scoped release evidence.\n',
    );
    git(repo, ['add', '.']);
    git(repo, ['commit', '--quiet', '-m', 'docs: add candidate release evidence']);
    const candidateAudit = await auditReviewRiskPlan(plan, {
      repo,
      stage: 'candidate',
      scan: await scanReviewRiskFacts(repo),
      planPath: planRelative,
    });
    assert.equal(candidateAudit.status, 'passed');
    assert.equal(
      candidateAudit.sourceInspection.sourceCommitMatches,
      true,
      'candidate-scoped release evidence must not invalidate the product source binding',
    );
    assert(candidateAudit.controls.some((item) => item.status === 'draft' && item.requiredStage === 'submission'));
    const candidateArtifacts = buildReviewRiskArtifacts(candidateAudit);
    const futureControl = candidateAudit.controls.find((item) => item.status === 'draft' && item.requiredStage === 'submission');
    assert(!candidateArtifacts.get('remediation.md').includes(`| ${futureControl.controlId} |`),
      'a passing candidate must not queue future submission controls as active remediation');
    assert(candidateArtifacts.get('preparation.md')?.includes(`| ${futureControl.controlId} |`),
      'future controls must remain visible as optional preparation');
    assert(!candidateAudit.findings.some((item) => item.status === 'not_applicable'),
      'evidenced N/A controls are not active findings');
    const stageArtifacts = buildReviewRiskArtifacts({ ...candidateAudit, controls: [
      { ...futureControl, controlId: 'R03', requiredNow: true, status: 'blocked' },
      { ...futureControl, controlId: 'R04', requiredNow: false, status: 'draft' },
      { ...futureControl, controlId: 'L01', requiredNow: true, status: 'not_applicable' },
    ] });
    assert(stageArtifacts.get('remediation.md').includes('| R03 |'));
    assert(!stageArtifacts.get('remediation.md').includes('| L01 |'));
    assert(stageArtifacts.get('preparation.md').includes('| R04 |'));
    assert.equal(JSON.parse(stageArtifacts.get('findings.json')).findings.length, 2,
      'the full findings artifact retains future preparation for compatibility');

    const invalidNa = structuredClone(plan);
    invalidNa.controlDecisions = [{
      controlId: 'L10',
      status: 'not_applicable',
      rationale: 'No gambling.',
      evidenceRefs: [],
    }];
    const invalidAudit = await auditReviewRiskPlan(invalidNa, {
      repo,
      stage: 'candidate',
      scan: await scanReviewRiskFacts(repo),
      planPath: planRelative,
    });
    assert.equal(invalidAudit.controls.find((item) => item.controlId === 'L10').status, 'blocked');

    const cli = spawnSync(process.execPath, [
      path.join(root, 'scripts/devrules.mjs'),
      'apple', 'review-risk', 'audit',
      '--repo', repo,
      '--plan', planRelative,
      '--stage', 'candidate',
      '--json',
    ], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr || cli.stdout);
    const cliResult = JSON.parse(cli.stdout);
    assert.equal(cliResult.status, 'passed');
    assert.equal(cliResult.audit.summary.total, 98);

    const rendered = await runAppleAppReviewRiskCommand('render', {
      repo,
      plan: planRelative,
      stage: 'candidate',
      apply: true,
    });
    assert.equal(rendered.status, 'passed');
    const generatedRoot = path.join(
      repo,
      `docs/app-store/releases/${candidate}/review-risk/generated`,
    );
    const generatedState = JSON.parse(await fs.readFile(
      path.join(generatedRoot, '.devrules-review-risk-generated.json'),
      'utf8',
    ));
    const receiptBytes = await fs.readFile(path.join(generatedRoot, 'review-risk-receipt.json'));
    assert.equal(generatedState.artifactSet, 'render');
    assert.equal(
      generatedState.files['review-risk-receipt.json'],
      sha256(receiptBytes),
      'generated state must bind the exact receipt bytes consumed by Apple Launch',
    );
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
  console.log('apple app review risk self-test passed');
}

await main();
