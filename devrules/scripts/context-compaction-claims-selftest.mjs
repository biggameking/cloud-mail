#!/usr/bin/env node
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildContextContinuityCapsule,
  failOpenContextProjection,
  verifyContextCompactionTransaction,
} from './devrules-lib/context-management/continuity.mjs';

const identity = { sessionId: 'claim-language', leafId: 'leaf-1', sourceDigest: `sha256:${'a'.repeat(64)}` };
const inputFor = (summary, extra = {}) => ({ sourceIdentity: identity, currentIdentity: { ...identity }, summary, ...extra });
const statements = [
  'Tests passed.', 'Build all passed.', 'Typecheck passed.', 'Lint passed.',
  'Release succeeded.', 'Deployment complete.', 'Published done.',
  'Issue is resolved.', 'Bug fixed.', 'Written the file.', 'Deleted files.', 'Goal is complete.',
  '测试通过。', '测试已全部通过。', '构建已经通过。', '类型检查全部通过。', '静态检查通过。',
  '发布成功。', '部署已完成。', '问题已修复。', '错误已经解决。',
  '文件已写入。', '文件已经删除。', '已删除文件。', '已经写入文件。', '目标已完成。',
];

for (const statement of statements) {
  test(`unverified outcome reopens: ${statement}`, () => {
    const input = inputFor(statement);
    const before = structuredClone(input);
    const result = verifyContextCompactionTransaction(input);
    assert.equal(result.reopenedClaimRefs.length, 1);
    assert.match(result.reopenedClaimRefs[0], /^claim:[a-f0-9]{24}$/);
    assert.match(result.summary, /^\[Re-verification required: claim:[a-f0-9]{24}\]$/);
    assert.deepEqual(result.verifiedClaimRefs, []);
    assert.deepEqual(input, before, 'the retained source/input must not be rewritten');
  });
}

for (const summary of ['测试未通过。', '构建失败。', '问题尚未解决。', '文件未删除。', '目标尚未完成。',
  'Tests failed.', 'Build pending.', 'The issue remains open.', 'Keep the original scope and next action.']) {
  test(`non-success remains verbatim: ${summary}`, () => {
    const result = verifyContextCompactionTransaction(inputFor(summary));
    assert.equal(result.summary, summary);
    assert.deepEqual(result.reopenedClaimRefs, []);
  });
}

for (const statement of ['  - 测试已全部通过。', '**问题已修复。**', '“发布成功”是未经核实的旧声明。',
  '如果测试通过，则继续；当前没有运行。', 'The old claim "tests passed" is not verified.']) {
  test(`decorated or quoted outcome cannot silently pass the conservative trigger: ${statement}`, () => {
    const input = inputFor(statement);
    const result = verifyContextCompactionTransaction(input);
    assert.equal(result.reopenedClaimRefs.length, 1);
    assert.equal(input.summary, statement, 'original qualification/quotation is retained for native fallback');
  });
}

for (const field of ['sessionId', 'leafId', 'sourceDigest']) {
  test(`stale ${field} prevents compaction`, () => {
    const currentIdentity = { ...identity, [field]: field === 'sourceDigest' ? `sha256:${'b'.repeat(64)}` : 'different' };
    assert.deepEqual(verifyContextCompactionTransaction(inputFor('测试通过。', { currentIdentity })),
      { status: 'rejected', commitEligible: false, reason: 'stale-source-identity' });
  });
}

for (const statement of ['Tests passed.', '测试通过。']) {
  test(`existing exact caller-verified receipt contract stays compatible: ${statement}`, () => {
    const verification = { status: 'verified', receiptId: 'proof:original-owner', sourceDigest: identity.sourceDigest };
    const result = verifyContextCompactionTransaction(inputFor(statement, { highRiskClaims: [{ statement, verification }] }));
    assert.equal(result.summary, statement);
    assert.deepEqual(result.reopenedClaimRefs, []);
    assert.deepEqual(result.verifiedClaimRefs, ['proof:original-owner']);
  });
}

for (const verification of [
  { status: 'pending', receiptId: 'proof:pending', sourceDigest: identity.sourceDigest },
  { status: 'verified', receiptId: '', sourceDigest: identity.sourceDigest },
  { status: 'verified', receiptId: 'proof:stale', sourceDigest: `sha256:${'b'.repeat(64)}` },
]) {
  test(`ineligible caller receipt does not close a Chinese claim: ${JSON.stringify(verification)}`, () => {
    const result = verifyContextCompactionTransaction(inputFor('测试通过。', { highRiskClaims: [{ statement: '测试通过。', verification }] }));
    assert.equal(result.reopenedClaimRefs.length, 1);
    assert.deepEqual(result.verifiedClaimRefs, []);
  });
}

test('a receipt for another statement cannot close this one', () => {
  const highRiskClaims = [{ statement: 'Tests passed.', verification: { status: 'verified', receiptId: 'proof:other', sourceDigest: identity.sourceDigest } }];
  assert.equal(verifyContextCompactionTransaction(inputFor('测试通过。', { highRiskClaims })).reopenedClaimRefs.length, 1);
});

test('mixed lines preserve unresolved work and deduplicate identical reopened claims', () => {
  const result = verifyContextCompactionTransaction(inputFor('保留范围：只修改结尾。\r\n测试通过。\r\n测试通过。\r\n尚需设备验证。'));
  assert.equal(result.reopenedClaimRefs.length, 1);
  assert.match(result.summary, /^保留范围：只修改结尾。\n/);
  assert.match(result.summary, /\n尚需设备验证。$/);
});

test('continuity capsule remains reference-only and does not fabricate a Goal', () => {
  const capsule = buildContextContinuityCapsule({ sourceDigest: identity.sourceDigest, contextRefs: ['source:1'], openLoopRefs: ['claim:pending'] });
  assert.equal(capsule.complete, false);
  assert.deepEqual(capsule.missingCanonicalRefs, ['goalRef']);
  assert.deepEqual(capsule.openLoopRefs, ['claim:pending']);
  assert.throws(() => buildContextContinuityCapsule({ sourceDigest: identity.sourceDigest, summary: '测试通过。' }), /cannot contain summary/);
});

test('failed projection returns the exact original messages', () => {
  const messages = [{ role: 'user', content: '尚未验证，保持原文。' }];
  const result = failOpenContextProjection(messages, new Error('fixture failure'));
  assert.equal(result.messages, messages);
  assert.equal(result.committed, false);
});
