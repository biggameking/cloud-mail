import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildConversationAbsorptionPlan, bindConversationAbsorptionReview } from './retrospective-absorption.mjs';
import { buildConversationReviewRecord } from './retrospective-conversation-review-contract.mjs';
import { observeRetrospectiveConversation } from './retrospective-ledger.mjs';
import { emptyRetrospectiveState, retrospectivePaths, writePrivateJson } from './retrospective-storage.mjs';

const NOW = '2026-09-06T00:00:00.000Z';
const UNIT = 'unit-fixture';
const FP = `sha256:${'a'.repeat(64)}`;
const clone = (value) => structuredClone(value);

function stateFixture(completion = 'terminal') {
  const state = emptyRetrospectiveState();
  state.lastCompletedRunAt = NOW;
  const session = {
    sourceId: 'codex', sessionId: 'fixture-private-session', projectRef: 'project-fixture',
    recordCount: 6, completion: {
      state: completion,
      reason: completion === 'terminal' ? 'archived-store' : 'recent-source-activity',
      finality: completion === 'terminal' ? 'archive-confirmed' : 'observing',
      observedAt: NOW,
    },
  };
  state.sessions[UNIT] = session;
  state.units[UNIT] = { sourceId: 'codex', adapter: 'codex-jsonl', status: 'analyzed', fingerprint: FP, pipelineSchemaVersion: 14 };
  state.conversationLedger[UNIT] = observeRetrospectiveConversation(null, {
    unitRef: UNIT, session, contentFingerprint: FP, pipelineSchemaVersion: 14, observedAt: NOW,
  });
  return state;
}

function reviewFixture(state = stateFixture(), { partial = false, linked = true } = {}) {
  const owner = 'rules/prompt-middle-layer.md';
  const review = {
    schemaVersion: 1, recordType: 'devrules-conversation-review', generatedAt: NOW,
    analysisMode: 'host-assisted-redacted-structured-review',
    source: { adapter: 'codex-jsonl', conversationRef: state.conversationLedger[UNIT].conversationRef, title: 'Synthetic intent review', projectRef: 'project-fixture', projectLabel: 'fixture' },
    coverage: {
      status: partial ? 'partial' : 'complete', scope: partial ? 'bounded-selection' : 'full-conversation',
      paginationComplete: !partial, chronological: true, exactEventOrderPreserved: true,
      totalTurns: partial ? 3 : 2, reviewedTurns: 2, userInterventionCount: 2, mappedUserInterventionCount: 2,
      limitations: partial ? ['One turn remains unread.'] : [],
    },
    metrics: { countsAreDiagnosticOnly: true, taskTurns: partial ? 3 : 2, userInterventions: 2 },
    steeringTimeline: [
      { sequence: 1, eventRef: 'event-request', kind: 'user-direction', summary: 'Research and implement the scoped change.', effect: 'Execution is requested.', mappedFindingIds: ['finding-intent'] },
      { sequence: 2, eventRef: 'event-advice', kind: 'assistant-direction', summary: 'Only a plan was delivered.', effect: 'Implementation was omitted.', mappedFindingIds: ['finding-intent'] },
      { sequence: 3, eventRef: 'event-correction', kind: 'user-correction', summary: 'The user asks to execute rather than stop at advice.', effect: 'Restores the original outcome.', mappedFindingIds: ['finding-intent'] },
    ],
    goalRevisions: [{ revisionId: 'goal-one', sequence: 1, status: 'active', summary: 'Research and implement.', reason: 'Direct user request.', evidenceRefs: ['event-request'] }],
    findings: [{
      findingId: 'finding-intent', classification: 'problem', category: 'direction-drift',
      summary: 'The requested execution was reduced to planning.', impact: 'The user had to repeat the request.',
      evidenceRefs: ['event-request', 'event-advice', 'event-correction'], causalStatus: 'probable', confidence: 'medium',
      existingOwnerAudit: { inspectedOwners: [owner], coverage: 'partial', disposition: 'strengthen', canonicalOwner: owner, rationale: 'Reuse the existing outcome interpretation owner.' },
      recommendation: { summary: 'Preserve the requested outcome.', acceptanceChecks: ['A scoped execute request does not stop at advice.'] },
    }],
    improvements: [{ improvementId: 'improvement-one', action: 'strengthen', summary: 'Use the existing intent contract.', findingIds: ['finding-intent'], canonicalOwners: [owner], displacedGuidance: [], acceptanceChecks: ['Verify execute and read-only counterexamples.'] }],
    privacy: { redacted: true, rawTranscriptStored: false, secretsPresent: false, privatePathsPresent: false, evidenceRefsContainRawText: false },
    limitations: [],
  };
  if (linked) {
    const planned = buildConversationAbsorptionPlan(state).work[0];
    review.absorption = {
      sourceSnapshot: planned.sourceSnapshot, previousReviewId: planned.previousReviewId,
      throughEventRef: 'event-correction', rereviewReason: '',
      intentAssessments: [{ goalRevisionId: 'goal-one', expectedMode: 'research-and-implementation', observedMode: 'planning', alignment: 'mismatched', impact: 'The result did not reach implementation.', evidenceRefs: ['event-request', 'event-advice'] }],
    };
  }
  return review;
}

function bind(raw, state) {
  return bindConversationAbsorptionReview(buildConversationReviewRecord(raw), raw.absorption, state);
}

async function withFixture(fn, { state = stateFixture() } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-absorption-test-'));
  const paths = retrospectivePaths({ homeDir: root, dataRoot: path.join(root, 'private-data'), configRoot: path.join(root, 'config') });
  const input = path.join(root, 'input.json');
  try {
    if (state) await writePrivateJson(paths.statePath, state);
    const writeInput = (raw) => fs.writeFile(input, `${JSON.stringify(raw)}\n`);
    await fn({ root, paths, input, writeInput });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

export { NOW, UNIT, FP, clone, stateFixture, reviewFixture, bind, withFixture };
