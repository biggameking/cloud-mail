#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runAutomationAudit } from './devrules-lib/automation-audit.mjs';
import { initialProjectTruthContent } from './devrules-lib/project-truth.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-automation-audit-'));
const adopted = path.join(tempRoot, 'adopted');
const unadopted = path.join(tempRoot, 'unadopted');

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

const completeProfile = `# Project Profile

<!-- DEVRULES:PROJECT-PROFILE-START -->
## Project Commands

| Task | Command |
| --- | --- |
| Install | npm install |
| Dev | npm run dev |
| Test | npm test |
| Build | npm run build |
| Lint | npm run lint |

## Anchor Maintenance
<!-- DEVRULES:PROJECT-PROFILE-END -->
`;
const scriptOnlyProfile = `# Project Profile

<!-- DEVRULES:PROJECT-PROFILE-START -->
## Project Commands

| Task | Command |
| --- | --- |
| Install | make install |
| Dev | make dev |

## Anchor Maintenance
<!-- DEVRULES:PROJECT-PROFILE-END -->
`;

try {
  await fs.mkdir(path.join(adopted, '.git'), { recursive: true });
  await fs.mkdir(path.join(unadopted, '.git'), { recursive: true });
  await write(path.join(adopted, 'devrules', 'always-readme.md'), '# devrules\n');
  await write(path.join(adopted, 'devrules', 'manifest.json'), `${JSON.stringify({ schemaVersion: 1 })}\n`);
  await write(path.join(adopted, 'devrules', 'memory', 'project-profile.md'), completeProfile);
  await write(
    path.join(adopted, 'devrules', 'memory', 'project-truth.md'),
    initialProjectTruthContent({ date: '2026-07-30' }),
  );
  await write(path.join(adopted, 'package.json'), `${JSON.stringify({
    scripts: {
      dev: 'node server.mjs',
      test: 'node test.mjs',
      'test:01': 'node test-01.mjs',
      'test:02': 'node test-02.mjs',
      'test:03': 'node test-03.mjs',
      'test:04': 'node test-04.mjs',
      'test:05': 'node test-05.mjs',
      'test:06': 'node test-06.mjs',
      'test:07': 'node test-07.mjs',
      'test:08': 'node test-08.mjs',
      build: 'node build.mjs',
      lint: 'node lint.mjs',
      typecheck: 'node typecheck.mjs',
    },
  }, null, 2)}\n`);

  const noEvidenceProvider = async () => ({
    status: 'pass',
    lastCompletedRunAt: '2026-07-30T00:00:00.000Z',
    summary: { matchedSessionCount: 1, totalEvidenceCount: 0 },
    evidence: [],
  });
  const noReceiptProvider = async () => ({ status: 'pass', count: 0 });
  const clean = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(clean.schemaVersion, 2);
  assert.equal(clean.status, 'pass');
  assert.equal(clean.summary.repositoryCount, 1);
  assert.equal(clean.summary.projectTruthReadyCount, 1);
  assert.deepEqual(clean.repositories[0].automation.verificationCapabilities, ['build', 'lint', 'test', 'typecheck']);
  assert.equal(clean.repositories[0].findings.length, 0);
  assert.equal(clean.writeAttempted, false);
  assert.deepEqual(clean.acceptance, {
    readOnly: true,
    allRepositoriesAccounted: true,
    projectTruthReady: true,
    sixLayerCoverage: true,
    privacyGate: 'pass',
  });
  assert.deepEqual(
    Object.keys(clean.repositories[0].layers),
    ['discovery', 'standardization', 'execution', 'verification', 'recovery', 'observability'],
  );
  assert.equal(clean.repositories[0].layers.recovery.status, 'unknown');
  assert.equal(clean.repositories[0].layers.observability.status, 'unknown');
  assert.equal(clean.repositories[0].commandCatalog.candidates.test[0].command, 'npm test');
  assert.equal(clean.repositories[0].commandCatalog.candidates.test[0].confidence, 'declared');
  assert.equal(clean.repositories[0].commandCatalog.candidates.test.length, 8);
  assert.equal(clean.repositories[0].commandCatalog.candidateCounts.test, 10);
  assert.equal(clean.repositories[0].commandCatalog.candidatesTruncated, true);
  assert.deepEqual(clean.remediationPlan.counts, {
    safeCommands: 0,
    reviewRequired: 0,
    candidates: 0,
  });

  await write(
    path.join(adopted, 'scripts', 'check-release.mjs'),
    "console.log('https://example.com production provider release');\n",
  );
  const textOnlyScript = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(textOnlyScript.status, 'pass');
  assert.equal(textOnlyScript.repositories[0].findings.length, 0);
  await fs.rm(path.join(adopted, 'scripts', 'check-release.mjs'), { force: true });

  await write(
    path.join(adopted, 'scripts', 'release-local-evidence.ts'),
    "import { writeFile } from 'node:fs/promises';\nexport async function writeEvidence(path, value) { await writeFile(path, value); }\nexport function resolveArgs(argv = process.argv) { return argv.slice(2); }\n",
  );
  const libraryModule = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(libraryModule.repositories[0].automation.operationalScriptCount, 0);
  assert.equal(
    libraryModule.repositories[0].findings.some((item) => item.id === 'automation-recovery-unproven'),
    false,
  );
  await fs.rm(path.join(adopted, 'scripts', 'release-local-evidence.ts'), { force: true });

  await write(
    path.join(adopted, 'scripts', 'verify-install-smoke.mjs'),
    "import { mkdtempSync, rmSync } from 'node:fs';\nconst root = mkdtempSync('/tmp/smoke-');\ntry { console.log(root); } finally { rmSync(root, { recursive: true, force: true }); }\n",
  );
  const containedVerification = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(containedVerification.repositories[0].automation.operationalScriptCount, 1);
  assert.equal(
    containedVerification.repositories[0].findings.some((item) => item.id === 'automation-recovery-unproven'),
    false,
  );
  await fs.rm(path.join(adopted, 'scripts', 'verify-install-smoke.mjs'), { force: true });

  await write(
    path.join(adopted, 'scripts', 'release-preflight-evidence.sh'),
    "#!/usr/bin/env bash\nREPORT_DIR=reports\nmkdir -p \\\"$REPORT_DIR\\\"\nprintf '{\\\"status\\\":\\\"pass\\\"}\\n' > \\\"$REPORT_DIR/result.json\\\"\n",
  );
  const evidenceReport = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  const evidenceScript = evidenceReport.repositories[0].automation.scripts
    .find((script) => script.name === 'release-preflight-evidence.sh');
  assert.equal(evidenceScript.signals.evidenceReport, true);
  assert.equal(evidenceScript.recoveryObserved, true);
  assert.equal(
    evidenceReport.repositories[0].findings.some((item) => item.id === 'automation-recovery-unproven'),
    false,
  );
  await fs.rm(path.join(adopted, 'scripts', 'release-preflight-evidence.sh'), { force: true });

  await write(
    path.join(adopted, 'scripts', 'release-verify-json-report.sh'),
    "#!/usr/bin/env bash\noutput_path=reports/result.json\nmkdir -p reports\nswift run report --output \\\"$output_path\\\"\n",
  );
  const jsonReportWrapper = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  const jsonReportScript = jsonReportWrapper.repositories[0].automation.scripts
    .find((script) => script.name === 'release-verify-json-report.sh');
  assert.equal(jsonReportScript.signals.machineReadable, true);
  assert.equal(jsonReportScript.signals.evidenceReport, true);
  assert.equal(jsonReportScript.recoveryObserved, true);
  assert.equal(jsonReportScript.observabilityObserved, true);
  assert.equal(jsonReportWrapper.repositories[0].findings.length, 0);
  await fs.rm(path.join(adopted, 'scripts', 'release-verify-json-report.sh'), { force: true });

  await write(
    path.join(adopted, 'scripts', 'release-wrapped-contract.sh'),
    "#!/usr/bin/env bash\nset -euo pipefail\nsource scripts/release_automation_contract.sh\nautomation_json_reexec \"$0\" \"$@\"\nprintf 'result\\n' > output.txt\n",
  );
  const wrappedContract = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  const wrappedContractScript = wrappedContract.repositories[0].automation.scripts
    .find((script) => script.name === 'release-wrapped-contract.sh');
  assert.equal(wrappedContractScript.signals.machineReadable, true);
  assert.equal(wrappedContractScript.observabilityObserved, true);
  assert.equal(wrappedContractScript.recoveryObserved, false);
  assert.equal(
    wrappedContract.repositories[0].findings.some((item) => item.id === 'automation-recovery-unproven'),
    true,
  );
  await fs.rm(path.join(adopted, 'scripts', 'release-wrapped-contract.sh'), { force: true });

  await write(
    path.join(adopted, 'scripts', 'deploy-contained-smoke.mjs'),
    "import { execFileSync } from 'node:child_process';\nimport { mkdtempSync, rmSync } from 'node:fs';\nconst root = mkdtempSync('/tmp/deploy-');\ntry { execFileSync('wrangler', ['deploy'], { cwd: root }); } finally { rmSync(root, { recursive: true, force: true }); }\n",
  );
  const containedExternal = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(
    containedExternal.repositories[0].findings.some((item) => item.id === 'automation-recovery-unproven'),
    true,
  );
  await fs.rm(path.join(adopted, 'scripts', 'deploy-contained-smoke.mjs'), { force: true });

  await write(
    path.join(adopted, 'scripts', 'release-output.sh'),
    "#!/usr/bin/env bash\ncat > output.txt <<'EOF'\nresult\nEOF\n",
  );
  const shellWriter = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(shellWriter.status, 'needs-attention');
  assert.equal(
    shellWriter.repositories[0].findings.some((item) => item.id === 'automation-recovery-unproven'),
    true,
  );
  assert.equal(
    shellWriter.repositories[0].findings.some((item) => item.id === 'automation-observability-unproven'),
    true,
  );
  await fs.rm(path.join(adopted, 'scripts', 'release-output.sh'), { force: true });

  const scriptOnly = path.join(tempRoot, 'script-only');
  await fs.mkdir(path.join(scriptOnly, '.git'), { recursive: true });
  await write(path.join(scriptOnly, 'devrules', 'always-readme.md'), '# devrules\n');
  await write(path.join(scriptOnly, 'devrules', 'manifest.json'), `${JSON.stringify({ schemaVersion: 1 })}\n`);
  await write(path.join(scriptOnly, 'devrules', 'memory', 'project-profile.md'), scriptOnlyProfile);
  await write(
    path.join(scriptOnly, 'devrules', 'memory', 'project-truth.md'),
    initialProjectTruthContent({ date: '2026-07-30' }),
  );
  await write(path.join(scriptOnly, 'scripts', 'release-verifier-selftest.mjs'), 'process.exitCode = 0;\n');
  const detectedScriptVerification = await runAutomationAudit(
    { repo: scriptOnly },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.deepEqual(detectedScriptVerification.repositories[0].automation.verificationCapabilities, ['test']);
  assert.equal(
    detectedScriptVerification.repositories[0].findings.some((item) => item.id === 'verification-entrypoint-missing'),
    false,
  );
  await fs.rm(scriptOnly, { recursive: true, force: true });

  const singularScriptOnly = path.join(tempRoot, 'singular-script-only');
  await fs.mkdir(path.join(singularScriptOnly, '.git'), { recursive: true });
  await write(path.join(singularScriptOnly, 'devrules', 'always-readme.md'), '# devrules\n');
  await write(path.join(singularScriptOnly, 'devrules', 'manifest.json'), `${JSON.stringify({ schemaVersion: 1 })}\n`);
  await write(path.join(singularScriptOnly, 'devrules', 'memory', 'project-profile.md'), scriptOnlyProfile);
  await write(
    path.join(singularScriptOnly, 'devrules', 'memory', 'project-truth.md'),
    initialProjectTruthContent({ date: '2026-07-30' }),
  );
  await write(path.join(singularScriptOnly, 'script', 'release-verifier-selftest.mjs'), 'process.exitCode = 0;\n');
  const detectedSingularScriptVerification = await runAutomationAudit(
    { repo: singularScriptOnly },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.deepEqual(
    detectedSingularScriptVerification.repositories[0].automation.verificationCapabilities,
    ['test'],
  );
  assert.equal(
    detectedSingularScriptVerification.repositories[0].findings.some((item) => item.id === 'automation-entrypoint-missing'),
    false,
  );
  assert.equal(
    detectedSingularScriptVerification.repositories[0].commandCatalog.candidates.test[0].command,
    'node script/release-verifier-selftest.mjs',
  );
  await fs.rm(singularScriptOnly, { recursive: true, force: true });

  const unsafeScript = path.join(tempRoot, 'unsafe-script');
  await fs.mkdir(path.join(unsafeScript, '.git'), { recursive: true });
  await write(path.join(unsafeScript, 'devrules', 'always-readme.md'), '# devrules\n');
  await write(path.join(unsafeScript, 'devrules', 'manifest.json'), `${JSON.stringify({ schemaVersion: 1 })}\n`);
  await write(path.join(unsafeScript, 'devrules', 'memory', 'project-profile.md'), completeProfile);
  await write(
    path.join(unsafeScript, 'devrules', 'memory', 'project-truth.md'),
    initialProjectTruthContent({ date: '2026-07-30' }),
  );
  await write(
    path.join(unsafeScript, 'scripts', 'publish.mjs'),
    "import fs from 'node:fs/promises';\nawait fs.writeFile('release.txt', 'published');\n",
  );
  const unsafe = await runAutomationAudit(
    { repo: unsafeScript },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(unsafe.status, 'needs-attention');
  assert.equal(unsafe.repositories[0].layers.recovery.status, 'needs-attention');
  assert.equal(unsafe.repositories[0].layers.observability.status, 'needs-attention');
  assert.equal(
    unsafe.repositories[0].findings.some((item) => item.id === 'automation-recovery-unproven'),
    true,
  );
  assert.equal(
    unsafe.repositories[0].findings.some((item) => item.id === 'automation-observability-unproven'),
    true,
  );
  assert.equal(unsafe.remediationPlan.counts.reviewRequired, 2);
  await fs.rm(unsafeScript, { recursive: true, force: true });

  const repeatedProvider = async () => ({
    status: 'pass',
    lastCompletedRunAt: '2026-07-30T00:00:00.000Z',
    summary: { matchedSessionCount: 1, totalEvidenceCount: 2 },
    evidence: [{
      evidenceRef: 'evidence-repeat-001',
      category: 'repeated-manual-work',
      timestamp: '2026-07-30T01:00:00.000Z',
      text: '每次都要手工整理相同的发布清单，应该自动化。',
    }, {
      evidenceRef: 'evidence-secret-002',
      category: 'repeated-manual-work',
      timestamp: '2026-07-30T01:01:00.000Z',
      text: 'token sk-abcdefghijklmnopqrstuvwxyz123456',
    }],
    automationCandidates: [{
      candidateId: 'candidate-repeat-001',
      category: 'repeated-manual-work',
      lifecycle: 'corroborated',
      observationCount: 2,
      currentPeriodCount: 2,
      familyCount: 2,
      evidenceRefs: ['evidence-repeat-001', 'evidence-secret-002'],
    }],
  });
  const repeated = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: repeatedProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(repeated.status, 'needs-attention');
  assert.equal(repeated.summary.repeatedManualWorkCount, 2);
  assert.equal(repeated.repositories[0].historicalSignals.privacyFilteredCount, 0);
  assert.deepEqual(repeated.privacy, {
    analysisMode: 'local',
    modelEgressAuthorized: false,
    evidenceDisclosure: 'references-only',
    maxEvidenceChars: 0,
  });
  const repeatedFinding = repeated.repositories[0].findings
    .find((item) => item.id === 'repeated-manual-work-observed');
  assert.equal(repeatedFinding.evidence.length, 2);
  assert(
    repeatedFinding.evidence.every((item) => !Object.hasOwn(item, 'text')),
    'default automation audit output must expose evidence references, never retrospective text',
  );
  assert.equal(
    repeatedFinding.remediation.workflow,
    'devrules/workflows/repeatable-task-automation.md',
  );
  assert.equal(repeated.remediationPlan.counts.candidates, 1);
  assert.doesNotMatch(JSON.stringify(repeated), /sk-abcdefghijklmnopqrstuvwxyz123456/);
  await assert.rejects(
    () => runAutomationAudit(
      { repo: adopted, 'analysis-mode': 'model' },
      {
        projectContextProvider: repeatedProvider,
        receiptProvider: noReceiptProvider,
      },
    ),
    /--analysis-mode model requires explicit --user-opt-in/,
  );
  const modelAnalysis = await runAutomationAudit(
    {
      repo: adopted,
      'analysis-mode': 'model',
      'user-opt-in': true,
    },
    {
      projectContextProvider: repeatedProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.deepEqual(modelAnalysis.privacy, {
    analysisMode: 'model',
    modelEgressAuthorized: true,
    evidenceDisclosure: 'redacted-bounded',
    maxEvidenceChars: 240,
  });
  const modelEvidence = modelAnalysis.repositories[0].findings
    .find((item) => item.id === 'repeated-manual-work-observed')
    .evidence;
  assert.equal(modelEvidence.length, 2);
  assert(modelEvidence.every((item) => typeof item.text === 'string'));
  assert.match(modelEvidence[1].text, /<REDACTED:TOKEN>/);
  assert.doesNotMatch(JSON.stringify(modelAnalysis), /sk-abcdefghijklmnopqrstuvwxyz123456/);

  const rawOneOffProvider = async () => ({
    status: 'pass',
    lastCompletedRunAt: '2026-07-30T00:00:00.000Z',
    summary: { matchedSessionCount: 1, totalEvidenceCount: 1 },
    evidence: [{
      evidenceRef: 'evidence-one-off-001',
      category: 'repeated-manual-work',
      timestamp: '2026-07-30T02:00:00.000Z',
      text: '一次性的产品调整请求。',
    }],
    automationCandidates: [],
  });
  const rawOneOff = await runAutomationAudit(
    { repo: adopted },
    {
      projectContextProvider: rawOneOffProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(rawOneOff.status, 'pass');
  assert.equal(rawOneOff.summary.repeatedManualWorkCount, 0);

  const workspace = await runAutomationAudit(
    { root: tempRoot },
    {
      projectContextProvider: noEvidenceProvider,
      receiptProvider: noReceiptProvider,
    },
  );
  assert.equal(workspace.status, 'blocked');
  assert.equal(workspace.summary.repositoryCount, 2);
  assert.equal(workspace.summary.adoptedCount, 1);
  const missing = workspace.repositories.find((item) => item.repo === unadopted);
  assert.equal(missing.status, 'blocked');
  assert.equal(missing.findings[0].id, 'devrules-not-adopted');
  assert.deepEqual(missing.findings[0].remediation.args.slice(0, 2), ['init', '--repo']);
  assert.equal(workspace.remediationPlan.counts.safeCommands, 1);
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

console.log('automation audit selftest: PASS');
