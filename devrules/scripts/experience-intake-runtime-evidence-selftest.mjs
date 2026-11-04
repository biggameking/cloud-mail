#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

const [governance, workflow, report, aiIndex, runtimeTemplate] = await Promise.all([
  read('rules/external-evidence-governance.md'),
  read('workflows/devrules-experience-intake.md'),
  read('templates/devrules/experience-intake-report.md'),
  read('templates/ai/README.md'),
  read('templates/ai/long-running-agent-runtime.md'),
]);

assert.match(governance, /stateful,[\s\S]*long-running,[\s\S]*concurrent,[\s\S]*multi-runtime/i);
assert.match(governance, /admission-versus-completion[\s\S]*uncertain side effects[\s\S]*journal\/snapshot\/compaction/i);
assert.match(governance, /one source of truth[\s\S]*sever it[\s\S]*duplicated defaults/i);
assert.match(governance, /durability claims need[\s\S]*real[\s\S]*process evidence/i);
assert.match(workflow, /stateful,[\s\S]*long-running,[\s\S]*concurrent,[\s\S]*multi-runtime capability/i);
assert.match(workflow, /authoritative process\/state ownership[\s\S]*uncertain side effects[\s\S]*replay versus snapshot/i);
assert.match(workflow, /one source of truth[\s\S]*transport-severance evidence[\s\S]*fail closed/i);
assert.match(workflow, /unit or mocked recovery test is not process-level[\s\S]*evidence/i);
assert.match(report, /Stateful\/concurrent lifecycle proof/i);
assert.match(report, /Cross-runtime configuration,[\s\S]*one[\s\S]*source of truth[\s\S]*transport-severance evidence/i);
assert.match(report, /Process\/fault\/concurrency evidence and remaining gaps/i);
assert.match(aiIndex, /long-running-agent-runtime\.md/i);

assert.match(runtimeTemplate, /^---\n/);
assert.match(runtimeTemplate, /decision_owner:\s*project/i);
assert.match(runtimeTemplate, /reference-candidate[\s\S]*not a default devrules or project dependency/i);
assert.match(runtimeTemplate, /client\/UI[\s\S]*supervisor\/router[\s\S]*one worker per root session tree/i);
assert.match(runtimeTemplate, /accepted,[\s\S]*running,[\s\S]*completed,[\s\S]*uncertain outcomes/i);
assert.match(runtimeTemplate, /Decision, validation, settlement, and projection/i);
assert.match(runtimeTemplate, /decision\/admission -> host effect -> typed result -> independent postcondition[\s\S]*durable writeback -> accounting\/settlement[\s\S]*scheduler\/projection readback/i);
assert.match(runtimeTemplate, /ordered journal prefix[\s\S]*does not create[\s\S]*exactly-once semantics/i);
assert.match(runtimeTemplate, /durable snapshot as the recovery baseline/i);
assert.match(runtimeTemplate, /base system policy[\s\S]*immutable/i);
assert.match(runtimeTemplate, /one canonical bound[\s\S]*creation,[\s\S]*rendering,[\s\S]*retention/i);
assert.match(runtimeTemplate, /test that severs the transport[\s\S]*fail closed/i);
assert.match(runtimeTemplate, /55277ff38677480b3303694dce0e17bcd2020296/i);
assert.match(runtimeTemplate, /af0b8e00b9f704e834787fd321065ca78281f2aa/i);
assert.match(runtimeTemplate, /issues\/1380[\s\S]*issues\/1381[\s\S]*issues\/1382[\s\S]*issues\/1384[\s\S]*issues\/1386/i);
assert.match(runtimeTemplate, /loopx-control-plane-reference/i);
assert.match(runtimeTemplate, /3b21af3d0997993f7a292bc962fda649e7523fd0/i);
assert.match(runtimeTemplate, /db5d9e9f7afec3914c75c2d1d0207df42a8d4095/i);
assert.match(runtimeTemplate, /releases through `v0\.4\.7` remain MIT[\s\S]*`v0\.5\.0`[\s\S]*Apache-2\.0/i);
assert.match(runtimeTemplate, /actions\/runs\/32394772552[\s\S]*actions\/runs\/32394772517/i);
assert.match(runtimeTemplate, /coverage floor is 19\.6%/i);

const validation = {
  source: {
    url: 'https://github.com/PrimeIntellect-ai/prime-agent',
    inspectedRevision: '55277ff38677480b3303694dce0e17bcd2020296',
    stableRelease: {
      version: 'v0.7.4',
      revision: 'af0b8e00b9f704e834787fd321065ca78281f2aa',
    },
    license: 'MIT',
    externalCiReadback: 'success',
    localRuntimeStatus: 'not-run',
  },
  claims: [
    {
      id: 'typed-host-authority-and-rlm-admission',
      evidence: ['advertised-claim', 'inspected-code', 'inspected-existing-test'],
      status: 'test-backed',
      mechanismDisposition: 'domain-template',
    },
    {
      id: 'daemon-durability-and-recovery',
      evidence: ['inspected-code', 'inspected-existing-test', 'direct-counterevidence'],
      counterevidenceRefs: [
        'https://github.com/PrimeIntellect-ai/prime-agent/issues/1380',
        'https://github.com/PrimeIntellect-ai/prime-agent/issues/1381',
        'https://github.com/PrimeIntellect-ai/prime-agent/issues/1382',
        'https://github.com/PrimeIntellect-ai/prime-agent/issues/1384',
      ],
      status: 'contested',
      mechanismDisposition: 'strengthen-intake-evidence-model',
    },
    {
      id: 'continual-harness-refinement',
      evidence: ['inspected-code', 'inspected-existing-test', 'direct-counterevidence'],
      counterevidenceRefs: ['https://github.com/PrimeIntellect-ai/prime-agent/issues/1386'],
      status: 'contested',
      mechanismDisposition: 'domain-template-with-boundedness-correction',
    },
  ],
  dependencyDisposition: 'defer',
  placement: 'domain-template',
  existingCoreOwnersChanged: false,
  adoptionRecordCreated: false,
  portableMechanisms: [
    'typed-model-runtime-to-authoritative-host-bridge',
    'admission-is-not-completion',
    'generation-cursor-plus-snapshot-baseline',
    'uncertain-mutation-result-is-not-replayed',
    'scoped-conflict-checked-reversible-refinement',
    'cross-runtime-single-source-bound-with-transport-severance-test',
  ],
};

assert.match(validation.source.inspectedRevision, /^[a-f0-9]{40}$/);
assert.match(validation.source.stableRelease.revision, /^[a-f0-9]{40}$/);
assert.equal(validation.source.externalCiReadback, 'success');
assert.equal(validation.source.localRuntimeStatus, 'not-run');
assert.equal(validation.dependencyDisposition, 'defer');
assert.equal(validation.placement, 'domain-template');
assert.equal(validation.existingCoreOwnersChanged, false);
assert.equal(validation.adoptionRecordCreated, false);
assert(validation.claims.some(({ status }) => status === 'test-backed'));
assert(validation.claims.filter(({ status }) => status === 'contested').length >= 2);
assert(validation.portableMechanisms.includes('admission-is-not-completion'));
assert(validation.portableMechanisms.includes('uncertain-mutation-result-is-not-replayed'));
assert(validation.portableMechanisms.includes('cross-runtime-single-source-bound-with-transport-severance-test'));

const loopxValidation = {
  source: {
    url: 'https://github.com/huangruiteng/loopx',
    inspectedRevision: '3b21af3d0997993f7a292bc962fda649e7523fd0',
    stableRelease: {
      version: 'v0.5.0',
      revision: 'db5d9e9f7afec3914c75c2d1d0207df42a8d4095',
      verification: 'passed',
      license: 'Apache-2.0',
    },
    historicalLicenseBoundary: {
      through: 'v0.4.7',
      license: 'MIT',
    },
    commitsAheadOfStable: 42,
    mainPythonCi: 'passed',
    mainFullPublicCi: 'failed',
    requiredStatusChecks: [],
    localRuntimeStatus: 'not-run',
  },
  claims: [
    {
      id: 'typed-turn-settlement',
      evidence: ['inspected-code', 'inspected-existing-test'],
      strongestTestModality: 'in-process-fault-callback',
      oracle: 'journal-and-callback-readback',
      status: 'test-backed',
      remainingGap: 'effect-to-receipt-process-crash-window',
    },
    {
      id: 'local-state-write-correctness',
      evidence: ['inspected-code', 'direct-counterevidence'],
      status: 'contested',
      remainingGap: 'preview-only-revision-and-lease-checks',
    },
    {
      id: 'distributed-shared-authority',
      evidence: ['advertised-claim', 'inspected-code', 'direct-counterevidence'],
      status: 'declared-only',
      remainingGap: 'staged-rfc-not-production-qualified',
    },
  ],
  placement: 'domain-template',
  dependencyDisposition: 'defer',
  existingCoreOwnersChanged: false,
  adoptionRecordCreated: false,
  portableMechanisms: [
    'pre-effect-route-versus-post-effect-outcome',
    'independent-postcondition-before-writeback-and-accounting',
    'projection-is-not-authority',
    'task-scoped-peer-coordinator',
    'test-modality-and-oracle-map',
    'versioned-license-transition-map',
  ],
};

assert.match(loopxValidation.source.inspectedRevision, /^[a-f0-9]{40}$/);
assert.match(loopxValidation.source.stableRelease.revision, /^[a-f0-9]{40}$/);
assert.equal(loopxValidation.source.commitsAheadOfStable, 42);
assert.equal(loopxValidation.source.mainPythonCi, 'passed');
assert.equal(loopxValidation.source.mainFullPublicCi, 'failed');
assert.deepEqual(loopxValidation.source.requiredStatusChecks, []);
assert.equal(loopxValidation.source.localRuntimeStatus, 'not-run');
assert.equal(loopxValidation.source.historicalLicenseBoundary.license, 'MIT');
assert.equal(loopxValidation.source.stableRelease.license, 'Apache-2.0');
assert.equal(loopxValidation.placement, 'domain-template');
assert.equal(loopxValidation.dependencyDisposition, 'defer');
assert.equal(loopxValidation.existingCoreOwnersChanged, false);
assert.equal(loopxValidation.adoptionRecordCreated, false);
assert(loopxValidation.claims.some(({ status }) => status === 'test-backed'));
assert(loopxValidation.claims.some(({ status }) => status === 'contested'));
assert(loopxValidation.claims.some(({ remainingGap }) => remainingGap === 'effect-to-receipt-process-crash-window'));
assert(loopxValidation.portableMechanisms.includes('test-modality-and-oracle-map'));
assert(loopxValidation.portableMechanisms.includes('versioned-license-transition-map'));

console.log('experience intake runtime evidence selftest: PASS');
