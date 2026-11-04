import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { verifyCandidateEvidenceArtifacts } from './devrules-lib/design-hub/review-evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (relative) => JSON.parse(
  await fs.readFile(path.join(root, ...relative.split('/')), 'utf8'),
);
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
function byteDigest(payload) {
  return `sha256:${crypto.createHash('sha256').update(payload).digest('hex')}`;
}

export async function reviewFixture() {
  const candidateSet = await readJson('templates/design-hub/direction-candidate-set.template.json');
  const criticRegistry = await readJson('design-hub/critic-registry.json');
  const privateRoot = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'design-hub-review-fixture-'));
  const evidenceRoot = path.join(privateRoot, 'design-hub', 'evidence');
  await fs.mkdir(evidenceRoot, { recursive: true, mode: 0o700 });
  const screenshotRecords = [];
  for (const candidate of candidateSet.candidates) {
    for (const [stateIndex,state] of candidateSet.contentLock.states.entries()) for (const [viewportIndex,viewport] of candidateSet.contentLock.viewports.entries()) {
    const suffix = stateIndex===0 && viewportIndex===0 ? 'default-390' : `${state}-${viewport}`;
    const relativePath = `captures/${candidate.id}/${suffix}.png`;
    const target = path.join(evidenceRoot, ...relativePath.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await fs.writeFile(target, PNG_1X1, { mode: 0o600 });
    screenshotRecords.push({
      id: `${candidate.id}-${suffix}`,
      candidateId: candidate.id,
      kind: 'screenshot',
      state,
      viewport,
      locale: candidateSet.contentLock.locale,
      appearance: candidateSet.contentLock.appearance,
      path: relativePath,
      digest: byteDigest(PNG_1X1),
      observedAt: '2026-08-28T12:00:00Z',
      freshness: 'current',
      limitations: [],
    });
  }
  }
  const evidenceBundle = {
    schemaVersion: 1,
    evidenceBundleId: 'phase-4-evidence-fixture',
    candidateSetId: candidateSet.candidateSetId,
    candidateSetDigest: designHubDigest(candidateSet),
    contextLock: {
      contentLockDigest: candidateSet.contentLockDigest,
      surfaceIds: [...candidateSet.contentLock.surfaceIds],
      fixtureIds: [...candidateSet.contentLock.fixtureIds],
      states: [...candidateSet.contentLock.states],
      viewports: [...candidateSet.contentLock.viewports],
      locale: candidateSet.contentLock.locale,
      appearance: candidateSet.contentLock.appearance,
    },
    capturedAt: '2026-08-28T12:00:00Z',
    asOf: '2026-08-28T12:00:00Z',
    maxAgeHours: 24,
    records: screenshotRecords,
    status: 'complete',
  };
  const verified = await verifyCandidateEvidenceArtifacts({
    evidenceRoot,
    evidenceBundle,
  });
  const evidenceVerification = verified.verification;
  const selectedCriticRoles = criticRegistry.roles
    .filter(({ requiredForRisks }) => requiredForRisks.includes('high'))
    .map(({ id }) => id);
  const request = {
    schemaVersion: 1,
    requestId: 'phase-4-critique-request',
    candidateSetDigest: designHubDigest(candidateSet),
    evidenceBundleDigest: designHubDigest(evidenceBundle),
    evidenceVerificationDigest: designHubDigest(evidenceVerification),
    criticRegistryDigest: designHubDigest(criticRegistry),
    risk: 'high',
    selectedCriticRoles,
    visualObservationMode: 'available',
    evaluatorSeparation: {
      generatorActorId: 'direction-generator',
      criticActorIds: ['independent-critic'],
      independentCriticRequired: true,
    },
    policies: {
      scalarScore: 'forbidden',
      criticalVeto: 'non-overridable',
      contradiction: 'preserve',
      userMayOverrideVeto: false,
    },
    repairContext: {
      status: 'none',
      previousEvidenceBundleDigest: '',
      repairPlanDigest: '',
    },
  };
  const observations = selectedCriticRoles.flatMap((roleId) => {
    const role = criticRegistry.roles.find(({ id }) => id === roleId);
    return candidateSet.candidates.map((candidate) => ({
      role: roleId,
      candidateId: candidate.id,
      evaluatorActorId: 'independent-critic',
      verdict: 'pass',
      findings: [{
        id: `${roleId}-${candidate.id}-support`.slice(0, 120),
        dimension: role.dimensions[0],
        region: 'locked primary surface',
        polarity: 'support',
        severity: 'info',
        status: 'observed',
        evidenceRefs: [`${candidate.id}-default-390`],
        finding: 'The candidate remains coherent with the locked task and current evidence.',
        repairHypothesis: '',
        vetoClass: '',
      }],
      largestResidualFamily: '',
      limitations: [],
    }));
  });
  const observationSet = {
    schemaVersion: 1,
    observationSetId: 'phase-4-observations',
    requestDigest: designHubDigest(request),
    candidateSetDigest: designHubDigest(candidateSet),
    evidenceBundleDigest: designHubDigest(evidenceBundle),
    observations,
    status: 'submitted',
  };
  return {
    root,
    privateRoot,
    evidenceRoot,
    candidateSet,
    criticRegistry,
    evidenceBundle,
    evidenceVerification,
    request,
    observationSet,
    async cleanup() {
      await fs.rm(privateRoot, { recursive: true, force: true });
    },
  };
}

export function pairwiseRequest(candidateSet, critiqueBundle, {
  reverse = false,
  requestId = 'phase-4-pairwise-request',
} = {}) {
  const ids = candidateSet.candidates.slice(0, 2).map(({ id }) => id);
  if (reverse) ids.reverse();
  return {
    schemaVersion: 1,
    requestId,
    candidateSetDigest: designHubDigest(candidateSet),
    critiqueBundleDigest: designHubDigest(critiqueBundle),
    leftCandidateId: ids[0],
    rightCandidateId: ids[1],
    contextDigest: candidateSet.contentLockDigest,
    selectionOwner: 'user',
    policies: {
      blind: true,
      randomized: true,
      allowTie: true,
      allowRejectBoth: true,
      criticalVeto: 'non-overridable',
      preferencePersistence: 'forbidden-phase-4',
    },
  };
}

export function decisionInput(board, choice = 'tie') {
  return {
    schemaVersion: 1,
    decisionId: `decision-${choice.toLowerCase()}`,
    boardDigest: designHubDigest(board),
    choice,
    reasons: ['The decision is based on the same locked context and evidence-bound comparison.'],
    rejectedTraits: [],
    selectionOwner: 'user',
    observedAt: '2026-08-28T12:30:00Z',
  };
}
