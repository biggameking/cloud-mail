#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  analyzeRetrospectiveSessions,
  buildRetrospectiveFamilies,
} from './devrules-lib/retrospective-analysis.mjs';
import { buildExperienceEpisodes } from './devrules-lib/retrospective-experience.mjs';
import { stableRef } from './devrules-lib/retrospective-privacy.mjs';

const runtime1 = { templateId: 'example/devrules', version: '1.0.0', revision: 1 };
const runtime2 = { templateId: 'example/devrules', version: '1.1.0', revision: 2 };

function signal(id, category, timestamp, text, options = {}) {
  return {
    signalRef: `signal-${id}`,
    evidenceRef: `evidence-${id}`,
    category,
    owner: category === 'failure' ? 'root-cause-workflow-or-script' : 'verification',
    strength: options.strength || 'moderate',
    theme: 'git-release',
    signature: options.signature || (category === 'failure' ? 'network-remote' : 'completion-evidence'),
    role: options.role || 'tool-output',
    timestamp,
    text,
    devrulesRuntime: options.runtime || runtime1,
    ...(options.candidate === false ? { candidate: false } : {}),
  };
}

function session(id, projectRef, signals, runtime = runtime1) {
  return {
    sourceId: 'codex',
    sessionId: id,
    parentSessionId: '',
    projectRef,
    projectLabel: id,
    projectIdentityKind: 'git-root',
    firstAt: signals[0].timestamp,
    lastAt: signals.at(-1).timestamp,
    userEventCount: 1,
    assistantEventCount: 1,
    toolEventCount: 1,
    signals,
    devrulesRuntime: runtime,
  };
}

const vpnSession = session('vpn', 'project-vpn', [
  signal('vpn-failure', 'failure', '2026-07-30T01:00:00.000Z', 'Network error while the VPN route is active.'),
  signal('vpn-cause', 'causal-constraint', '2026-07-30T01:01:00.000Z', 'The reason was the VPN; disabled the VPN and repeated the same command.', {
    role: 'user',
    strength: 'direct',
    candidate: false,
  }),
  signal('vpn-pass', 'verification-evidence', '2026-07-30T01:02:00.000Z', 'The same command passed after disabling the VPN.'),
]);
const dnsSession = session('dns', 'project-dns', [
  signal('dns-failure', 'failure', '2026-07-30T02:00:00.000Z', 'Fetch failed because DNS resolution failed.'),
]);
const unresolvedSession = session('unknown', 'project-unknown', [
  signal('unknown-failure', 'failure', '2026-07-30T03:00:00.000Z', 'Remote connection failed.'),
]);

const episodes = buildExperienceEpisodes(buildRetrospectiveFamilies([
  vpnSession,
  dnsSession,
  unresolvedSession,
]));
const vpn = episodes.find((episode) => episode.signature === 'network-vpn');
const dns = episodes.find((episode) => episode.signature === 'network-dns');
const unresolved = episodes.find((episode) => episode.signature === 'network-remote');
assert(vpn);
assert(dns);
assert(unresolved);
assert.equal(vpn.causalStatus, 'confirmed');
assert.equal(vpn.rootCause, 'vpn');
assert.match(vpn.recovery, /VPN/i);
assert.match(vpn.betterFirstCheck, /VPN/i);
assert.match(vpn.counterexamples.join('\n'), /DNS/i);
assert.equal(dns.causalStatus, 'unresolved');
assert.equal(dns.rootCause, '');
assert.notEqual(vpn.problemFingerprint, dns.problemFingerprint);
assert.equal(unresolved.causalStatus, 'unresolved');
assert.equal(unresolved.rootCause, '');

const previousId = stableRef('candidate', 'failure:git-release:network-vpn');
const previousCandidate = {
  candidateId: previousId,
  problemFingerprint: stableRef('problem', 'failure:git-release:network-vpn'),
  category: 'failure',
  theme: 'git-release',
  signature: 'network-vpn',
  lifecycle: 'promoted',
  decisionAt: '2026-07-30T00:00:00.000Z',
  promotedAt: '2026-07-30T00:00:00.000Z',
  effectivenessRuntime: runtime1,
  baselineCount: 1,
  observationCount: 1,
  evidence: [],
  signals: [],
};
const oldRuntimeAnalysis = analyzeRetrospectiveSessions([
  session('old-runtime', 'project-vpn', [
    signal('old-runtime-failure', 'failure', '2026-07-30T04:00:00.000Z', 'Network error while VPN is active.', {
      runtime: runtime1,
    }),
  ], runtime1),
], {
  periodStart: '2026-07-30T00:00:00.000Z',
  observedAt: '2026-08-06T05:00:00.000Z',
  observedRuntime: runtime2,
  previousCandidates: [previousCandidate],
});
const oldRuntimeCandidate = oldRuntimeAnalysis.candidates.find((candidate) => candidate.candidateId === previousId);
assert(oldRuntimeCandidate);
assert.equal(oldRuntimeCandidate.effectiveness.postDecisionCount, 0);
assert.equal(oldRuntimeCandidate.effectiveness.preEffectiveRuntimeCount, 1);
assert.equal(oldRuntimeCandidate.effectiveness.assessment, 'no-recurrence-observed');

const immatureObservation = analyzeRetrospectiveSessions([], {
  periodStart: '2026-07-30T00:00:00.000Z',
  observedAt: '2026-08-01T05:00:00.000Z',
  observedRuntime: runtime2,
  previousCandidates: [previousCandidate],
}).candidates.find((candidate) => candidate.candidateId === previousId);
assert(immatureObservation);
assert.equal(immatureObservation.effectiveness.assessment, 'awaiting-observation-window');

const newRuntimeAnalysis = analyzeRetrospectiveSessions([
  session('new-runtime', 'project-vpn', [
    signal('new-runtime-failure', 'failure', '2026-07-30T06:00:00.000Z', 'Network error while VPN is active.', {
      runtime: runtime2,
    }),
  ], runtime2),
], {
  periodStart: '2026-07-30T00:00:00.000Z',
  observedAt: '2026-07-30T07:00:00.000Z',
  observedRuntime: runtime2,
  previousCandidates: [previousCandidate],
});
const newRuntimeCandidate = newRuntimeAnalysis.candidates.find((candidate) => candidate.candidateId === previousId);
assert(newRuntimeCandidate);
assert.equal(newRuntimeCandidate.effectiveness.postDecisionCount, 1);
assert.equal(newRuntimeCandidate.effectiveness.assessment, 'recurrence-observed');

const legacyId = stableRef('candidate', 'failure:git-release:network-remote');
const migrated = analyzeRetrospectiveSessions([vpnSession], {
  periodStart: '2026-07-30T00:00:00.000Z',
  observedRuntime: runtime2,
  previousCandidates: [{
    ...previousCandidate,
    candidateId: legacyId,
    signature: 'network-remote',
  }],
});
const migratedCandidate = migrated.candidates.find((candidate) => candidate.signature === 'network-vpn');
assert(migratedCandidate);
assert.equal(migratedCandidate.migratedFromCandidateId, legacyId);
assert.equal(migratedCandidate.migrationReviewRequired, true);
assert.notEqual(migratedCandidate.lifecycle, 'promoted');
assert(migrated.candidates.some((candidate) => (
  candidate.candidateId === legacyId
  && candidate.lifecycle === 'reviewed'
)), 'reviewed legacy candidate must remain available without auto-promoting the refined candidate');

console.log('retrospective experience selftest: PASS');
