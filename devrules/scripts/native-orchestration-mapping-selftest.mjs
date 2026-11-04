#!/usr/bin/env node
import assert from 'node:assert/strict';

import { hostCapabilityProfile, resolveHostCapabilities } from '../hooks/host-capability-registry.mjs';

const CAPABILITIES = [
  'orchestration.fanout',
  'orchestration.pipeline',
  'orchestration.structured-result',
  'orchestration.budget',
  'orchestration.journal',
  'orchestration.isolation',
  'orchestration.background',
];

const OFFICIAL_NATIVE_EVIDENCE = Object.freeze({
  codex: {
    verifiedAt: '2026-08-20',
    sources: [
      'https://learn.chatgpt.com/docs/agent-configuration/subagents',
      'https://learn.chatgpt.com/docs/environments/git-worktrees',
    ],
    supported: ['orchestration.fanout', 'orchestration.isolation', 'orchestration.background'],
  },
  'claude-code': {
    verifiedAt: '2026-08-20',
    sources: [
      'https://code.claude.com/docs/en/agents',
      'https://code.claude.com/docs/en/workflows',
      'https://code.claude.com/docs/en/worktrees',
    ],
    supported: [
      'orchestration.fanout', 'orchestration.structured-result',
      'orchestration.isolation', 'orchestration.background',
    ],
  },
});

for (const [host, evidence] of Object.entries(OFFICIAL_NATIVE_EVIDENCE)) {
  assert.match(evidence.verifiedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(evidence.sources.every((source) => source.startsWith('https://')));
  const profile = hostCapabilityProfile(host);
  for (const capabilityId of CAPABILITIES) {
    const support = profile.support[capabilityId];
    assert.ok(support, `${host}/${capabilityId}`);
    assert.notEqual(support.mode, 'devrules-adapter', `${host} must not receive a duplicate orchestration runtime`);
    if (evidence.supported.includes(capabilityId)) {
      assert.equal(support.mode, 'native', `${host}/${capabilityId}`);
      assert.equal(support.conformance.level, 'E2');
      assert.equal(support.conformance.status, 'pass');
      assert.equal(support.adapter.id, `host-native/${host}`);
    } else {
      assert.equal(support.mode, 'degraded', `${host}/${capabilityId} must remain truthful about the semantic gap`);
      assert.equal(support.conformance.status, 'pending');
    }
  }
}

const claude = resolveHostCapabilities('claude-code', CAPABILITIES);
assert.equal(claude.status, 'degraded');
assert.equal(claude.summary.native, 4);
assert.equal(claude.summary.degraded, 3);
assert.ok(claude.capabilities.find(({ capability }) => capability.id === 'orchestration.budget').limitations
  .includes('native-subset-does-not-meet-complete-capability-contract'));
const codex = resolveHostCapabilities('codex', CAPABILITIES);
assert.equal(codex.status, 'degraded');
assert.equal(codex.summary.native, 3);
assert.equal(codex.summary.degraded, 4);

console.log('Native orchestration capability mapping self-test: PASS');
