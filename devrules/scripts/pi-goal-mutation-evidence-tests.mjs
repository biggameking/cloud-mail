import assert from 'node:assert/strict';
import { goalExtensionHarness as harness, lastGoalEvent } from './pi-goal-test-harness.mjs';

export async function testStructuredMutationEvidence(module) {
  // M3: a successful structured mutation invalidates acceptance evidence, so
  // completion must be re-backed by a receipt observed after the mutation.
  const mutating = harness();
  module.default(mutating.pi);
  await mutating.emit('session_start', { type: 'session_start', reason: 'new' });
  await mutating.tools.get('create_goal').execute('mut-create', {
    objective: 'Mutation invalidates evidence', acceptance_criteria: ['Criterion holds'],
  }, new AbortController().signal, () => {}, mutating.ctx);
  await mutating.emit('tool_result', {
    type: 'tool_result', toolCallId: 'mut-bash-1', toolName: 'bash', input: {}, isError: false,
    content: [{ type: 'text', text: 'verified' }], details: undefined,
  });
  const firstProof = lastGoalEvent(mutating.entries, 'proof_observed').receipt.id;
  const cp1 = await mutating.tools.get('record_goal_checkpoint').execute('mut-cp-1', {
    phase: 'P1', summary: 'verified',
    acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: firstProof, summary: 'ok', verifier: 'bash' }],
    attempt: { key: 'mut-v1', outcome: 'progress' },
  }, new AbortController().signal, () => {}, mutating.ctx);
  assert.equal(cp1.isError, undefined);
  assert.equal(cp1.details.completion.ok, true, 'fresh evidence would complete before any mutation');

  // a successful edit invalidates the evidence
  const editResult = (await mutating.emit('tool_result', {
    type: 'tool_result', toolCallId: 'mut-edit-1', toolName: 'edit', input: {}, isError: false,
    content: [{ type: 'text', text: 'edited src.ts' }], details: undefined,
  })).at(-1);
  assert.ok(editResult.content.at(-1).text.includes('proof receipt'), 'a successful edit still surfaces its receipt id');
  assert.ok(lastGoalEvent(mutating.entries, 'evidence_stale'), 'a structured mutation records an evidence_stale event');
  await mutating.commands.get('goal').handler('', mutating.ctx);
  assert.match(mutating.notifications.at(-1).message, /Evidence 0\/1/, 'stale evidence is not counted as current in the user summary');
  const staleSystem = (await mutating.emit('before_agent_start', {
    type: 'before_agent_start', prompt: 'inspect stale goal', systemPrompt: 'base', systemPromptOptions: {},
  })).at(-1).systemPrompt;
  assert.match(staleSystem, /criterion-1: Criterion holds \[stale; re-verification required\]/, 'system context labels stale evidence honestly');
  assert.ok(!staleSystem.includes(`verified by ${firstProof}`), 'system context does not present a stale receipt as verified');
  await mutating.emit('agent_settled', { type: 'agent_settled' });
  const staleContinuationPrompt = mutating.messages.at(-1).message.content;
  assert.match(staleContinuationPrompt, /STALE — re-verification required/, 'continuation prompt labels stale evidence honestly');
  assert.ok(!staleContinuationPrompt.includes(firstProof), 'continuation prompt omits receipts that predate invalidation');
  let mutDone = await mutating.tools.get('update_goal').execute('mut-done-1', { status: 'complete' }, new AbortController().signal, () => {}, mutating.ctx);
  assert.equal(mutDone.isError, true, 'completion is rejected after a mutation invalidates evidence');

  // a failed mutation neither invalidates evidence nor surfaces a receipt footer
  const failedWrite = (await mutating.emit('tool_result', {
    type: 'tool_result', toolCallId: 'mut-write-fail', toolName: 'write', input: {}, isError: true,
    content: [{ type: 'text', text: 'disk full' }], details: undefined,
  })).at(-1);
  assert.equal(failedWrite, undefined, 'a failed tool result surfaces no receipt footer');
  assert.equal(lastGoalEvent(mutating.entries, 'evidence_stale').reason, `evidence invalidated by edit mutation`, 'a failed write does not advance evidence invalidation');

  // re-verifying with a fresh post-mutation receipt restores completion
  await mutating.emit('tool_result', {
    type: 'tool_result', toolCallId: 'mut-bash-2', toolName: 'bash', input: {}, isError: false,
    content: [{ type: 'text', text: 're-verified' }], details: undefined,
  });
  const freshProof = lastGoalEvent(mutating.entries, 'proof_observed').receipt.id;
  assert.notEqual(freshProof, firstProof, 'the fresh verification must be a distinct receipt');
  await mutating.tools.get('record_goal_checkpoint').execute('mut-cp-2', {
    phase: 'P2', summary: 're-verified after edit',
    acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: freshProof, summary: 'ok', verifier: 'bash' }],
    attempt: { key: 'mut-v2', outcome: 'progress' },
  }, new AbortController().signal, () => {}, mutating.ctx);
  mutDone = await mutating.tools.get('update_goal').execute('mut-done-3', { status: 'complete' }, new AbortController().signal, () => {}, mutating.ctx);
  assert.equal(mutDone.isError, undefined, 'a fresh post-mutation receipt restores completion');

}

export async function testWorkspaceMutationEvidence(module) {
  // A workspace content mutation invalidates acceptance evidence lazily at
  // the next checkpoint/complete gate rather than on every bash result.
  const bashMut = harness();
  // Fingerprints are consumed at prime, cp1, done1 (mutation), cp2, done2.
  bashMut.git.snapshots = [
    '', '', '1 .M N... 100644 100644 100644 aaaaaaa aaaaaaa src/lib.ts\0',
    '1 .M N... 100644 100644 100644 aaaaaaa aaaaaaa src/lib.ts\0',
    '1 .M N... 100644 100644 100644 aaaaaaa aaaaaaa src/lib.ts\0',
  ];
  module.default(bashMut.pi);
  await bashMut.emit('session_start', { type: 'session_start', reason: 'new' });
  await bashMut.tools.get('create_goal').execute('bm-create', {
    objective: 'Bash mutation invalidates evidence', acceptance_criteria: ['It holds'],
  }, new AbortController().signal, () => {}, bashMut.ctx);
  await bashMut.emit('tool_result', {
    type: 'tool_result', toolCallId: 'bm-bash-verify', toolName: 'bash', input: {}, isError: false,
    content: [{ type: 'text', text: 'tests PASS' }], details: undefined,
  });
  const bmProof = lastGoalEvent(bashMut.entries, 'proof_observed').receipt.id;
  const bmCp1 = await bashMut.tools.get('record_goal_checkpoint').execute('bm-cp1', {
    phase: 'P1', summary: 'verified',
    acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: bmProof, summary: 'ok', verifier: 'bash' }],
    attempt: { key: 'bm-v1', outcome: 'progress' },
  }, new AbortController().signal, () => {}, bashMut.ctx);
  assert.equal(bmCp1.details.completion.ok, true, 'fresh evidence would complete before any bash mutation');

  // a bash command mutates the working tree; completion is then rejected
  await bashMut.emit('tool_result', {
    type: 'tool_result', toolCallId: 'bm-bash-sed', toolName: 'bash', input: {}, isError: false,
    content: [{ type: 'text', text: 'sed -i rewritten lib' }], details: undefined,
  });
  const bmDone1 = await bashMut.tools.get('update_goal').execute('bm-done1', { status: 'complete' }, new AbortController().signal, () => {}, bashMut.ctx);
  assert.equal(bmDone1.isError, true, 'completion is rejected after a bash file mutation');
  const bmStale = lastGoalEvent(bashMut.entries, 'evidence_stale');
  assert.ok(bmStale, 'the bash mutation produced an evidence_stale event');
  assert.match(bmStale.reason, /workspace content changed/);

  // re-verifying with a fresh post-mutation receipt restores completion
  await bashMut.emit('tool_result', {
    type: 'tool_result', toolCallId: 'bm-bash-reverify', toolName: 'bash', input: {}, isError: false,
    content: [{ type: 'text', text: 'tests PASS again' }], details: undefined,
  });
  const bmFresh = lastGoalEvent(bashMut.entries, 'proof_observed').receipt.id;
  assert.notEqual(bmFresh, bmProof, 'the fresh verification is a distinct receipt');
  await bashMut.tools.get('record_goal_checkpoint').execute('bm-cp2', {
    phase: 'P2', summary: 're-verified after bash mutation',
    acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: bmFresh, summary: 'ok', verifier: 'bash' }],
    attempt: { key: 'bm-v2', outcome: 'progress' },
  }, new AbortController().signal, () => {}, bashMut.ctx);
  const bmDone2 = await bashMut.tools.get('update_goal').execute('bm-done2', { status: 'complete' }, new AbortController().signal, () => {}, bashMut.ctx);
  assert.equal(bmDone2.isError, undefined, 'a fresh post-mutation receipt restores completion after a bash change');

  // Non-git repos disable detection after one probe; bash mutations do not invalidate.
  const nonGit = harness();
  nonGit.git.nonGit = true;
  module.default(nonGit.pi);
  await nonGit.emit('session_start', { type: 'session_start', reason: 'new' });
  await nonGit.tools.get('create_goal').execute('ng-create', {
    objective: 'Non-git disables bash detection', acceptance_criteria: ['It holds'],
  }, new AbortController().signal, () => {}, nonGit.ctx);
  await nonGit.emit('tool_result', {
    type: 'tool_result', toolCallId: 'ng-bash', toolName: 'bash', input: {}, isError: false,
    content: [{ type: 'text', text: 'ok' }], details: undefined,
  });
  const ngProof = lastGoalEvent(nonGit.entries, 'proof_observed').receipt.id;
  await nonGit.tools.get('record_goal_checkpoint').execute('ng-cp', {
    phase: 'P1', summary: 'verified',
    acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: ngProof, summary: 'ok', verifier: 'bash' }],
    attempt: { key: 'ng-v1', outcome: 'progress' },
  }, new AbortController().signal, () => {}, nonGit.ctx);
  await nonGit.emit('tool_result', {
    type: 'tool_result', toolCallId: 'ng-bash-mut', toolName: 'bash', input: {}, isError: false,
    content: [{ type: 'text', text: 'sed -i change' }], details: undefined,
  });
  const ngDone = await nonGit.tools.get('update_goal').execute('ng-done', { status: 'complete' }, new AbortController().signal, () => {}, nonGit.ctx);
  assert.equal(ngDone.isError, undefined, 'non-git repos do not invalidate evidence on bash mutations');
  assert.equal(lastGoalEvent(nonGit.entries, 'evidence_stale'), undefined);

  // A repository that was successfully identified as Git must fail closed if
  // its later workspace fingerprint cannot be read at an evidence gate.
  const gitFailure = harness();
  gitFailure.git.snapshots = ['', '', new Error('git probe timed out')];
  module.default(gitFailure.pi);
  await gitFailure.emit('session_start', { type: 'session_start', reason: 'new' });
  await gitFailure.tools.get('create_goal').execute('gf-create', {
    objective: 'Git probe failures reject completion', acceptance_criteria: ['It holds'],
  }, new AbortController().signal, () => {}, gitFailure.ctx);
  await gitFailure.emit('tool_result', {
    type: 'tool_result', toolCallId: 'gf-read-proof', toolName: 'read', input: {}, isError: false,
    content: [{ type: 'text', text: 'verification PASS' }], details: undefined,
  });
  const gfProof = lastGoalEvent(gitFailure.entries, 'proof_observed').receipt.id;
  await gitFailure.tools.get('record_goal_checkpoint').execute('gf-cp', {
    phase: 'P1', summary: 'verified before probe failure',
    acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: gfProof, summary: 'ok', verifier: 'read' }],
    attempt: { key: 'gf-v1', outcome: 'progress' },
  }, new AbortController().signal, () => {}, gitFailure.ctx);
  await gitFailure.emit('tool_result', {
    type: 'tool_result', toolCallId: 'gf-bash-mutation', toolName: 'bash', input: {}, isError: false,
    content: [{ type: 'text', text: 'workspace mutation' }], details: undefined,
  });
  const gfDone = await gitFailure.tools.get('update_goal').execute('gf-done', { status: 'complete' }, new AbortController().signal, () => {}, gitFailure.ctx);
  assert.equal(gfDone.isError, true, 'a Git fingerprint failure at completion must fail closed');
  assert.match(gfDone.content[0].text, /workspace evidence check unavailable/);

  // The canonical workspace-evidence escape hatch disables detection even in a Git repo.
  process.env.DEVRULES_GOAL_WORKSPACE_EVIDENCE = 'off';
  try {
    const off = harness();
    module.default(off.pi);
    await off.emit('session_start', { type: 'session_start', reason: 'new' });
    await off.tools.get('create_goal').execute('off-create', {
      objective: 'Escape hatch disables bash detection', acceptance_criteria: ['It holds'],
    }, new AbortController().signal, () => {}, off.ctx);
    await off.emit('tool_result', {
      type: 'tool_result', toolCallId: 'off-bash', toolName: 'bash', input: {}, isError: false,
      content: [{ type: 'text', text: 'ok' }], details: undefined,
    });
    const offProof = lastGoalEvent(off.entries, 'proof_observed').receipt.id;
    await off.tools.get('record_goal_checkpoint').execute('off-cp', {
      phase: 'P1', summary: 'verified',
      acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: offProof, summary: 'ok', verifier: 'bash' }],
      attempt: { key: 'off-v1', outcome: 'progress' },
    }, new AbortController().signal, () => {}, off.ctx);
    const offDone = await off.tools.get('update_goal').execute('off-done', { status: 'complete' }, new AbortController().signal, () => {}, off.ctx);
    assert.equal(offDone.isError, undefined, 'DEVRULES_GOAL_WORKSPACE_EVIDENCE=off disables workspace evidence invalidation');
  } finally {
    delete process.env.DEVRULES_GOAL_WORKSPACE_EVIDENCE;
  }

}

