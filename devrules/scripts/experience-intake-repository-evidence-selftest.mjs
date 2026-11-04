#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => fs.readFile(path.join(root, relativePath), 'utf8');
const onDeviceInference = await read('templates/ai/on-device-inference.md');
const governedAgentMemory = await read('templates/ai/governed-agent-memory.md');

assert.match(onDeviceInference, /^---\n/);
assert.match(onDeviceInference, /decision_owner:\s*project/i);
assert.match(onDeviceInference, /experimental-candidate[\s\S]*not a default dependency/i);
assert.match(onDeviceInference, /model proposal[\s\S]*semantic validation[\s\S]*policy and authorization[\s\S]*app executor/i);
assert.match(onDeviceInference, /Grammar-constrained decoding[\s\S]*cannot guarantee/i);
assert.match(onDeviceInference, /Confidence is a routing signal,[\s\S]*not permission/i);
assert.match(onDeviceInference, /first install\/download\/update traffic[\s\S]*steady-state inference/i);
assert.match(onDeviceInference, /physical devices/i);
assert.match(onDeviceInference, /Do not load an untrusted `pickle`\/`.pkl`/i);
assert.match(onDeviceInference, /21e4b01587d52f9bd1e1580a861142f8d4d3c62e/i);
assert.match(onDeviceInference, /98fbd955b0347e78059be0c253cc1ffa09b87bc7/i);
assert.match(onDeviceInference, /71ddfc71b4691163340cc013c8092931d37715ff/i);

assert.match(governedAgentMemory, /^---\n/);
assert.match(governedAgentMemory, /decision_owner:\s*project/i);
assert.match(governedAgentMemory, /does not replace[\s\S]*devrules project truth/i);
assert.match(governedAgentMemory, /content\/data plane[\s\S]*asset\/control\s+plane/i);
assert.match(governedAgentMemory, /durable receipt or outbox[\s\S]*canonical raw events/i);
assert.match(governedAgentMemory, /binding is not permission by itself/i);
assert.match(governedAgentMemory, /write path must never convert failure into successful `\{\}`/i);
assert.match(governedAgentMemory, /timestamp comparison alone is not a reliable cursor/i);
assert.match(governedAgentMemory, /resolve a consumer-specific loadout before searching/i);
assert.match(governedAgentMemory, /Inject only compact[\s\S]*on-demand knowledge tool/i);
assert.match(governedAgentMemory, /Default gateways and admin endpoints to loopback or authenticated deny/i);
assert.match(governedAgentMemory, /97f94654280b2932c35ba4806a491999ed244cc9/i);
assert.match(governedAgentMemory, /architecture-reference[\s\S]*not a default devrules or project dependency/i);
assert.match(governedAgentMemory, /no common ancestor[\s\S]*only CI workflow[\s\S]*zero tracked files/i);
assert.match(governedAgentMemory, /issues\/903[\s\S]*issues\/1089[\s\S]*issues\/672[\s\S]*issues\/1073/i);

// Public identities only: mechanism absorption and dependency fitness are
// independent decisions, and inspected repositories never become dependencies.
const layeredRepositoryValidation = {
  source: {
    url: 'https://github.com/every-app/open-seo',
    revision: 'cd6a782092556d6f7a0e3ab1cdb66a4dada30e28',
    runtimeStatus: 'not-run',
  },
  claims: [
    { status: 'test-backed', mechanismDisposition: 'strengthen', dependencyDisposition: 'defer' },
    { status: 'contested', mechanismDisposition: 'reject-risk', dependencyDisposition: 'reject-risk' },
  ],
  adoptionRecordCreated: false,
};
assert.match(layeredRepositoryValidation.source.revision, /^[a-f0-9]{40}$/);
assert.equal(layeredRepositoryValidation.source.runtimeStatus, 'not-run');
assert.equal(layeredRepositoryValidation.adoptionRecordCreated, false);
assert(layeredRepositoryValidation.claims.some(({ status }) => status === 'test-backed'));
assert(layeredRepositoryValidation.claims.some(({ status }) => status === 'contested'));
assert(layeredRepositoryValidation.claims.some(({ mechanismDisposition, dependencyDisposition }) => (
  mechanismDisposition === 'strengthen' && dependencyDisposition === 'defer'
)));

const repositoryTopologyValidation = {
  source: {
    observedDefaultBranch: 'feat/server_team',
    inspectedRevision: '97f94654280b2932c35ba4806a491999ed244cc9',
    comparedBranch: 'main',
    mergeBase: null,
  },
  verification: {
    workflowTriggerBranches: ['main'],
    reachesObservedDefault: false,
    trackedMatchingTests: 0,
    functionalTestJobSelected: false,
  },
  publication: { sourceToImageProvenance: 'not-established' },
  dependencyDisposition: 'defer',
  runtimeStatus: 'not-run',
  adoptionRecordCreated: false,
};
assert.match(repositoryTopologyValidation.source.inspectedRevision, /^[a-f0-9]{40}$/);
assert.equal(repositoryTopologyValidation.source.mergeBase, null);
assert.equal(repositoryTopologyValidation.verification.reachesObservedDefault, false);
assert.equal(repositoryTopologyValidation.verification.trackedMatchingTests, 0);
assert.equal(repositoryTopologyValidation.verification.functionalTestJobSelected, false);
assert.equal(repositoryTopologyValidation.publication.sourceToImageProvenance, 'not-established');
assert.equal(repositoryTopologyValidation.dependencyDisposition, 'defer');
assert.equal(repositoryTopologyValidation.runtimeStatus, 'not-run');
assert.equal(repositoryTopologyValidation.adoptionRecordCreated, false);

const compositeOnDeviceCandidateValidation = {
  source: {
    repositoryRevision: '21e4b01587d52f9bd1e1580a861142f8d4d3c62e',
    modelSnapshot: '98fbd955b0347e78059be0c253cc1ffa09b87bc7',
    runtimeStatus: 'not-run',
  },
  artifacts: {
    model: 'b43aabfcaf1a6db6acf488076eab71d823c08697c7af4521fc1d174b60ede5ba',
    iosArm64: 'a61d38c05e5c3997ff10ab9c72f8bfa5800cbff95bfcf10f7a0f2ae2f35efcfe',
    androidArm64: 'a1333d28c57a35d33b4a0fb688706573dac56d851dea467771480f745f59f9f6',
  },
  status: 'experimental-candidate',
  placement: 'domain-template',
  adoptionRecordCreated: false,
  portableMechanisms: ['model-proposes-app-authorizes-and-executes'],
};
assert.match(compositeOnDeviceCandidateValidation.source.repositoryRevision, /^[a-f0-9]{40}$/);
assert.match(compositeOnDeviceCandidateValidation.source.modelSnapshot, /^[a-f0-9]{40}$/);
for (const digest of Object.values(compositeOnDeviceCandidateValidation.artifacts)) {
  assert.match(digest, /^[a-f0-9]{64}$/);
}
assert.equal(compositeOnDeviceCandidateValidation.status, 'experimental-candidate');
assert.equal(compositeOnDeviceCandidateValidation.placement, 'domain-template');
assert.equal(compositeOnDeviceCandidateValidation.adoptionRecordCreated, false);
assert(compositeOnDeviceCandidateValidation.portableMechanisms.includes('model-proposes-app-authorizes-and-executes'));

console.log('experience intake repository evidence selftest: PASS');
