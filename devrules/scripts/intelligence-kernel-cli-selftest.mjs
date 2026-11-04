#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  parseIntelligenceKernelArgs,
  runIntelligenceKernelCli,
} from './devrules-lib/intelligence-kernel-command.mjs';
import {
  intelligenceFixtureCommit,
  FIXED_TIME,
  createIntelligenceFixture,
  removeIntelligenceFixture,
  writeFixtureJson,
} from './intelligence-kernel-test-support.mjs';

const root = await createIntelligenceFixture({ git: true });
const commit = intelligenceFixtureCommit(root);
try {
  assert.throws(() => parseIntelligenceKernelArgs(['assess', '--unknown']), /Unknown argument/);
  assert.throws(() => parseIntelligenceKernelArgs(['assess', '--activation', 'L9']), /--activation/);
  assert.throws(() => parseIntelligenceKernelArgs(['assess', '--request', 'a', '--proposal', 'b.json']), /either --request or --proposal/);
  assert.throws(() => parseIntelligenceKernelArgs(['replay', '--packet', 'a.json', '--snapshot', 'b.json']), /Use --packet or/);

  let stdout = '';
  const unverified = await runIntelligenceKernelCli([
    'assess', '--repo', root,
    '--request', 'Reuse routing.context-injection@1 for bounded context.',
    '--commit', commit,
    '--activation', 'L2',
    '--at', FIXED_TIME,
    '--json',
  ], { stdout: (value) => { stdout += value; } });
  assert.equal(unverified.exitCode, 0);
  const unverifiedPayload = JSON.parse(stdout);
  assert.equal(unverifiedPayload.operation, 'assess');
  assert.equal(unverifiedPayload.decisionPacket.decision.type, 'DEFER_MISSING_EVIDENCE');
  assert.ok(unverifiedPayload.decisionPacket.hardGates.some((gate) => gate.id === 'problem-evidence' && gate.status === 'unknown'));

  const proposalPath = await writeFixtureJson(root, 'tmp/proposal.json', {
    request: 'Reuse routing.context-injection@1 for bounded context.',
    intent: 'Reuse the canonical routing context owner.',
    problem: 'A concrete integration needs bounded prompt context.',
    expectedOutcomes: ['The canonical routing owner provides bounded context without a duplicate owner.'],
    rollback: 'Revert the bounded integration and retain the current routing owner behavior.',
    evidence: [{
      id: 'ev-cli-reuse',
      kind: 'runtime-observation',
      ref: 'fixture:cli-reuse',
      claim: 'The integration requires the existing routing context capability.',
      freshness: 'fresh',
      observedAt: FIXED_TIME,
    }],
  });
  stdout = '';
  const assessed = await runIntelligenceKernelCli([
    'assess', '--repo', root,
    '--proposal', proposalPath,
    '--commit', commit,
    '--activation', 'L2',
    '--at', FIXED_TIME,
    '--json',
  ], { stdout: (value) => { stdout += value; } });
  assert.equal(assessed.exitCode, 0);
  const payload = JSON.parse(stdout);
  assert.equal(payload.operation, 'assess');
  assert.equal(payload.decisionPacket.decision.type, 'REUSE_EXISTING');

  const packetPath = await writeFixtureJson(root, 'tmp/packet.json', payload.decisionPacket);
  stdout = '';
  const replayed = await runIntelligenceKernelCli([
    'replay', '--packet', packetPath, '--json',
  ], { stdout: (value) => { stdout += value; } });
  assert.equal(replayed.exitCode, 0);
  const replayPayload = JSON.parse(stdout);
  assert.equal(replayPayload.operation, 'replay');
  assert.equal(replayPayload.identical, true);
  assert.equal(replayPayload.decisionPacket.packetDigest, payload.decisionPacket.packetDigest);

  stdout = '';
  await runIntelligenceKernelCli([
    'snapshot', '--repo', root,
    '--request', 'Inspect project memory ownership.',
    '--commit', commit,
    '--at', FIXED_TIME,
    '--json',
  ], { stdout: (value) => { stdout += value; } });
  assert.equal(JSON.parse(stdout).operation, 'snapshot');

  stdout = '';
  await runIntelligenceKernelCli(['--help'], { stdout: (value) => { stdout += value; } });
  assert.match(stdout, /Foundation operations are read-only/);
  assert.match(stdout, /growth-signal/);
  assert.match(stdout, /Writes are dry-run by default/);
  process.stdout.write('intelligence-kernel cli selftest: PASS\n');
} finally {
  await removeIntelligenceFixture(root);
}
