#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  beginWorkflowLivenessTurn, currentWorkflowLiveness, decideWorkflowLivenessStop,
  listWorkflowLivenessWaits, observeWorkflowLivenessProgress, workflowWaitReceiptFromText,
} from '../hooks/workflow-liveness-core.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-wait-admission-'));
let sequence = 0;
async function scenario() {
  const options = { repo: root, dataRoot: path.join(root, 'private'), host: 'cursor', sessionKey: `wait-${++sequence}` };
  const { state } = await beginWorkflowLivenessTurn({ prompt: 'Fix the application and verify it.', criterionIds: ['verified'], nextActionId: 'authenticate' }, options);
  const receipt = {
    kind: 'user', reasonId: 'login-required', criterionId: 'verified', actionId: 'authenticate',
    ownerId: 'account-holder', resumeId: 'authenticated-session', authorityClass: 'credential',
    sessionRef: state.sessionRef, requestDigest: state.requestDigest, generation: state.userGeneration, independentWork: 'exhausted',
    evidenceRefs: ['host:current-mfa-challenge'], alternativesEvidenceRefs: ['receipt:no-existing-session'],
    preparationEvidenceRefs: ['test:unaffected-work-complete'],
  };
  return { options, receipt };
}

try {
  for (const change of [
    { kind: 'user', reasonId: 'please-say-continue' },
    { kind: 'unexpected', reasonId: 'invalid-kind' },
  ]) {
    const { options } = await scenario();
    const result = await decideWorkflowLivenessStop({ waitReceipt: change }, options);
    assert.equal(result.allowStop, false);
    assert.match(result.followupMessage, /Keep the original protected operation paused/);
    assert.equal(result.session.status, 'active');
    await beginWorkflowLivenessTurn({ prompt: result.followupMessage }, options);
    const next = await decideWorkflowLivenessStop({}, options);
    assert.match(next.followupMessage, /Keep the original protected operation paused/,
      'omitting a rejected wait on the next stop cannot silently resume the protected action');
    assert.equal(next.session.nextActionId, 'authenticate', 'the protected action remains bound while diagnosis proceeds');
    assert.equal(next.session.pendingWaitReasonId, result.session.pendingWaitReasonId, 'the rejected wait reason survives the next stop');
    assert.doesNotMatch(next.followupMessage, /next-action-id=/, 'internal progress tags stay out of visible prose');
  }
  for (const change of [
    { authorityClass: 'internal-qa' }, { criterionId: 'not-current' },
    { requestDigest: `sha256:${'0'.repeat(64)}` }, { generation: 99 }, { sessionRef: 'other-task' },
    { evidenceRefs: [] }, { alternativesEvidenceRefs: [] }, { preparationEvidenceRefs: [] },
    { independentWork: 'available' }, { independentWork: undefined },
    { ownerId: '' }, { resumeId: '' }, { actionId: '' }, { actionId: 'unrelated-action' },
    { evidenceRefs: ['raw private text'] }, { extraRawTranscript: 'must-not-be-saved' },
  ]) {
    const { options, receipt } = await scenario();
    const result = await decideWorkflowLivenessStop({ waitReceipt: { ...receipt, ...change } }, options);
    assert.equal(result.allowStop, false, JSON.stringify(change));
    assert.equal(result.session.waitEvidence, undefined);
  }
  for (const authorityClass of ['credential', 'material-product', 'public-release', 'financial', 'destructive']) {
    const { options, receipt } = await scenario();
    const result = await decideWorkflowLivenessStop({ waitReceipt: { ...receipt, authorityClass } }, options);
    assert.equal(result.state, 'AWAITING_USER');
    assert.equal(result.ticket, undefined, 'real human boundaries must not schedule a retry');
    assert.equal((await decideWorkflowLivenessStop({}, options)).state, 'AWAITING_USER');
  }
  {
    const { options, receipt } = await scenario();
    const result = await decideWorkflowLivenessStop({ waitReceipt: { ...receipt, kind: 'external', authorityClass: 'external-state' } }, options);
    assert.equal(result.state, 'AWAITING_EXTERNAL');
  }
  {
    // Admitted waits are visible to later sessions as content-free identifiers.
    const { options, receipt } = await scenario();
    await decideWorkflowLivenessStop({ waitReceipt: { ...receipt, authorityClass: 'material-product' } }, options);
    const waits = await listWorkflowLivenessWaits({ repo: root, dataRoot: options.dataRoot });
    const { sessionRef } = (await currentWorkflowLiveness(options)).state;
    const recorded = waits.find((wait) => wait.sessionRef === sessionRef);
    assert.ok(recorded, 'the admitted wait is listed for the repository');
    assert.deepEqual(
      [recorded.status, recorded.reasonId, recorded.authorityClass, recorded.resumeId, recorded.ownerId],
      ['awaiting-user', 'login-required', 'material-product', 'authenticated-session', 'account-holder'],
    );
    assert.equal(JSON.stringify(waits).includes('Fix the application'), false, 'no prompt text is listed');
    assert.deepEqual(await listWorkflowLivenessWaits({ repo: path.join(root, 'other'), dataRoot: options.dataRoot }), []);
  }
  {
    const { options } = await scenario();
    const result = await decideWorkflowLivenessStop({ assistantText: '<devrules-workflow-wait kind="user" reason-id="continue" />' }, options);
    assert.equal(result.state, 'CONTINUE', 'legacy reason-only wait must be diagnosed, not accepted');
    const malformed = '<devrules-workflow-wait kind="user" kind="external" />';
    assert.equal(workflowWaitReceiptFromText(malformed), null);
    assert.equal(workflowWaitReceiptFromText('<devrules-workflow-wait unknown="field" />'), null);
  }
  {
    const { options } = await scenario();
    await observeWorkflowLivenessProgress({ phaseId: 'verification', nextActionId: 'complete',
      remainingCriterionIds: [], evidenceRefs: ['test:verified'] }, options);
    const result = await decideWorkflowLivenessStop({
      assistantText: '<devrules-workflow-wait kind="user" reason-id="unproven" /><devrules-workflow-complete evidence-refs="test:verified" />',
    }, options);
    assert.equal(result.state, 'CONTINUE', 'a contradictory wait and completion cannot pass');
  }
  {
    const { options, receipt } = await scenario();
    await beginWorkflowLivenessTurn({ prompt: 'Implement the revised application.', criterionIds: ['verified'] }, options);
    assert.equal((await decideWorkflowLivenessStop({ waitReceipt: receipt }, options)).allowStop, false,
      'a previous direct request cannot supply the current wait');
    await beginWorkflowLivenessTurn({ prompt: 'Review only; do not modify anything.' }, options);
    assert.equal((await currentWorkflowLiveness(options)).status, 'superseded-user-message');
  }
  {
    const { options } = await scenario();
    let result;
    // Changed plan labels and reordered evidence must not sustain a loop.
    for (let index = 0; index < 4; index += 1) {
      await observeWorkflowLivenessProgress({ phaseId: `phase-${index}`, nextActionId: `action-${index}`,
        remainingCriterionIds: ['verified'], evidenceRefs: index % 2 ? ['test:b', 'test:a'] : ['test:a', 'test:b'] }, options);
      result = await decideWorkflowLivenessStop({}, { ...options, noProgressLimit: 99 });
      if (result.state === 'CONTINUE') await beginWorkflowLivenessTurn({ prompt: result.followupMessage }, options);
    }
    assert.equal(result.state, 'CONTINUE');
    assert.match(result.followupMessage, /diagnosis and a different next action/);
    assert.equal(result.session.progress.noProgressTurns, 3);
  }
  console.log('workflow-wait-admission-selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
