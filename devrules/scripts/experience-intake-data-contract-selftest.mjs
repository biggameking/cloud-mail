#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

const [governance, workflow, report, aiIndex, contextTemplate, importExport, decisions] = await Promise.all([
  read('rules/external-evidence-governance.md'),
  read('workflows/devrules-experience-intake.md'),
  read('templates/devrules/experience-intake-report.md'),
  read('templates/ai/README.md'),
  read('templates/ai/accountable-context-graph.md'),
  read('templates/sync/import-export.md'),
  read('memory/decisions.md'),
]);

assert.match(governance, /CI or a test badge[\s\S]*actual trigger,[\s\S]*job,[\s\S]*package,[\s\S]*command,[\s\S]*exercised path/i);
assert.match(governance, /Checked-in tests[\s\S]*remain `inspected-existing-test` evidence/i);
assert.match(governance, /build,[\s\S]*packaging check,[\s\S]*security scan,[\s\S]*cannot silently[\s\S]*`freshly-verified`/i);
assert.match(governance, /stable canonical identity[\s\S]*referential integrity[\s\S]*persistence\/reload[\s\S]*reference reader or re-import/i);
assert.match(governance, /metadata,[\s\S]*provenance,[\s\S]*confidence,[\s\S]*valid\/recorded time,[\s\S]*invalidation/i);
assert.match(governance, /Random or synthetic fallback data[\s\S]*silent empty[\s\S]*success[\s\S]*silent field\/edge loss[\s\S]*wall-clock-derived identity/i);
assert.match(governance, /Mock or in-memory adapter tests do not[\s\S]*prove a real backend/i);

assert.match(workflow, /green badge or checked-in test inventory[\s\S]*actually executed workflow job and command/i);
assert.match(workflow, /Map each material claim[\s\S]*trigger,[\s\S]*job,[\s\S]*package,[\s\S]*command,[\s\S]*path/i);
assert.match(workflow, /data,[\s\S]*knowledge,[\s\S]*storage,[\s\S]*retrieval,[\s\S]*import\/export,[\s\S]*backend-adapter/i);
assert.match(workflow, /random\/synthetic[\s\S]*fallback data[\s\S]*typed[\s\S]*degraded state outside authoritative data/i);

assert.match(report, /CI\/test execution map[\s\S]*trigger,[\s\S]*job,[\s\S]*package,[\s\S]*command/i);
assert.match(report, /Canonical data identity and semantic roundtrip/i);
assert.match(report, /Backend\/adapter contract evidence and silent-degradation gaps/i);
assert.match(report, /checked-in tests not[\s\S]*invoked[\s\S]*inspected existing-test evidence/i);
assert.match(report, /stable[\s\S]*identity,[\s\S]*referential integrity,[\s\S]*semantic preservation,[\s\S]*deterministic/i);

assert.match(aiIndex, /accountable-context-graph\.md/i);
assert.match(contextTemplate, /^---\n/);
assert.match(contextTemplate, /decision_owner:\s*project/i);
assert.match(contextTemplate, /does not replace[\s\S]*project truth,[\s\S]*decisions,[\s\S]*receipts,[\s\S]*Goal state,[\s\S]*Agent memory/i);
assert.match(contextTemplate, /canonical records[\s\S]*relational\/graph projection[\s\S]*lexical\/vector projection[\s\S]*audit\/export projection/i);
assert.match(contextTemplate, /valid_from[\s\S]*recorded_at[\s\S]*Point-in-time queries/i);
assert.match(contextTemplate, /Retraction closes[\s\S]*Purge removes[\s\S]*content-free tombstone/i);
assert.match(contextTemplate, /Never substitute random vectors,[\s\S]*randomly assigned context,[\s\S]*fabricated records,[\s\S]*silent empty collections/i);
assert.match(contextTemplate, /c5d382ee81edc0727d07907c932970c762ec33bd/i);
assert.match(contextTemplate, /78fc9028a872072dcb2c65bf65ba1638a7a02341/i);
assert.match(contextTemplate, /main CI workflow[\s\S]*did not execute[\s\S]*Python `pytest` suite/i);
assert.match(contextTemplate, /issues\/1134[\s\S]*issues\/1136[\s\S]*issues\/1137/i);
assert.match(contextTemplate, /issues\/1139[\s\S]*issues\/1140/i);
assert.match(contextTemplate, /issues\/1144[\s\S]*issues\/1147[\s\S]*issues\/1154/i);

assert.match(importExport, /## Authority And Projection Contract/i);
assert.match(importExport, /Stable identity derives from canonical content[\s\S]*not[\s\S]*export time[\s\S]*backend's internal row\/node/i);
assert.match(importExport, /## Semantic Roundtrip Check/i);
assert.match(importExport, /persist and reload[\s\S]*export twice[\s\S]*independent\/reference reader[\s\S]*alternate supported backend/i);
assert.match(importExport, /## Adapter And Degraded-State Verification/i);
assert.match(importExport, /Never replace[\s\S]*random\/synthetic data,[\s\S]*empty collection,[\s\S]*partial export marked as[\s\S]*success/i);
assert.match(decisions, /Data-system intake requires executed-path and semantic-roundtrip evidence/i);

function deriveClaimStatus({ implementationInspected, testsPresent, executedPaths, requiredPath, counterevidence }) {
  if (counterevidence.length) return 'contested';
  if (executedPaths.includes(requiredPath)) return 'freshly-verified';
  if (testsPresent) return 'test-backed';
  if (implementationInspected) return 'implemented';
  return 'declared-only';
}

const validation = {
  source: {
    url: 'https://github.com/semantica-agi/semantica',
    inspectedRevision: 'c5d382ee81edc0727d07907c932970c762ec33bd',
    stableRelease: {
      version: 'v0.6.6',
      revision: '78fc9028a872072dcb2c65bf65ba1638a7a02341',
    },
    license: 'MIT',
    localRuntimeStatus: 'not-run',
  },
  ci: {
    successfulJobs: ['explorer-tests', 'explorer-build', 'python-package-build', 'package-check', 'security-scan'],
    executedPaths: ['explorer-tests', 'python-package-build', 'package-check', 'security-scan'],
    unexecutedInventory: ['python-pytest'],
  },
  claims: [
    {
      id: 'decision-provenance-and-bitemporal-model',
      implementationInspected: true,
      testsPresent: true,
      requiredPath: 'python-pytest',
      counterevidence: [],
      mechanismDisposition: 'domain-template',
    },
    {
      id: 'semantic-persistence-and-backend-roundtrip',
      implementationInspected: true,
      testsPresent: true,
      requiredPath: 'python-pytest',
      counterevidence: [
        'https://github.com/semantica-agi/semantica/issues/1136',
        'https://github.com/semantica-agi/semantica/issues/1139',
        'https://github.com/semantica-agi/semantica/issues/1144',
        'https://github.com/semantica-agi/semantica/issues/1147',
        'https://github.com/semantica-agi/semantica/issues/1154',
      ],
      mechanismDisposition: 'strengthen-shared-roundtrip-contract',
    },
    {
      id: 'decision-vector-precedent-retrieval',
      implementationInspected: true,
      testsPresent: true,
      requiredPath: 'python-pytest',
      counterevidence: ['https://github.com/semantica-agi/semantica/issues/1140'],
      mechanismDisposition: 'retain-with-no-random-fallback-correction',
    },
  ],
  dependencyDisposition: 'defer',
  placement: 'domain-template-plus-existing-shared-owners',
  existingCoreOwnersChanged: false,
  adoptionRecordCreated: false,
};

for (const claim of validation.claims) {
  claim.status = deriveClaimStatus({ ...claim, executedPaths: validation.ci.executedPaths });
}

assert.match(validation.source.inspectedRevision, /^[a-f0-9]{40}$/);
assert.match(validation.source.stableRelease.revision, /^[a-f0-9]{40}$/);
assert.equal(validation.source.localRuntimeStatus, 'not-run');
assert(validation.ci.successfulJobs.includes('python-package-build'));
assert(validation.ci.unexecutedInventory.includes('python-pytest'));
assert(!validation.ci.executedPaths.includes('python-pytest'));
assert.equal(validation.claims[0].status, 'test-backed');
assert(validation.claims.slice(1).every(({ status }) => status === 'contested'));
assert.equal(validation.dependencyDisposition, 'defer');
assert.equal(validation.placement, 'domain-template-plus-existing-shared-owners');
assert.equal(validation.existingCoreOwnersChanged, false);
assert.equal(validation.adoptionRecordCreated, false);

console.log('experience intake data-contract selftest: PASS');
