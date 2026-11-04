#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { auditGovernanceMetadata } from './devrules-lib/governance-metadata.mjs';

function document({
  enforcement,
  maturity = '',
  evidenceBasis = '',
  reviewAfter = '',
  escapeCondition = '',
  escapeScope = '',
}) {
  return `---
description: maturity fixture
ownership: shared
governs: agent
activation: conditional
enforcement: ${enforcement}
decision_owner: devrules
side_effects: none
${maturity ? `maturity: ${maturity}\n` : ''}${evidenceBasis ? `evidence_basis: ${evidenceBasis}\n` : ''}${reviewAfter ? `review_after: ${reviewAfter}\n` : ''}${escapeCondition ? `escape_condition: ${escapeCondition}\n` : ''}${escapeScope ? `escape_scope: ${escapeScope}\n` : ''}---

# Fixture
`;
}

async function writeRule(root, name, content) {
  const target = path.join(root, 'rules', `${name}.md`);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'rule-maturity-selftest-'));
  try {
    await writeRule(root, 'legacy-gate', document({ enforcement: 'gate' }));
    await writeRule(root, 'experiment', document({
      enforcement: 'advisory',
      maturity: 'experimental',
    }));
    let audit = await auditGovernanceMetadata(root, {
      templateMode: true,
      now: new Date('2026-07-31T00:00:00.000Z'),
    });
    assert.deepEqual(audit.issues, []);
    assert.equal(audit.maturityAdvisories[0].code, 'maturity-legacy-unclassified');
    assert.equal(audit.recommendations.length, 1);

    await writeRule(root, 'invalid-experiment', document({
      enforcement: 'hard',
      maturity: 'experimental',
    }));
    audit = await auditGovernanceMetadata(root, { templateMode: true });
    assert.match(
      audit.issues.map((issue) => issue.message).join('\n'),
      /cannot enforce experimental guidance as hard/,
    );

    await writeRule(root, 'validated-gate', document({
      enforcement: 'gate',
      maturity: 'validated',
      evidenceBasis: 'retrospective:candidate-fixture',
      reviewAfter: '2026-10-31',
      escapeCondition: 'task does not mutate external provider state',
      escapeScope: 'rule-applicability',
    }));
    await fs.rm(path.join(root, 'rules', 'invalid-experiment.md'));
    audit = await auditGovernanceMetadata(root, {
      templateMode: true,
      now: new Date('2026-07-31T00:00:00.000Z'),
    });
    assert.deepEqual(audit.issues, []);

    await writeRule(root, 'incomplete-gate', document({
      enforcement: 'gate',
      maturity: 'validated',
    }));
    audit = await auditGovernanceMetadata(root, { templateMode: true });
    assert.match(
      audit.issues.map((issue) => issue.message).join('\n'),
      /requires evidence_basis/,
    );
    await fs.rm(path.join(root, 'rules', 'incomplete-gate.md'));

    await writeRule(root, 'expired-gate', document({
      enforcement: 'gate',
      maturity: 'proven',
      evidenceBasis: 'receipt:expired-fixture',
      reviewAfter: '2026-07-30',
      escapeCondition: 'the provider mutation is outside the selected task',
      escapeScope: 'rule-applicability',
    }));
    audit = await auditGovernanceMetadata(root, {
      templateMode: true,
      now: new Date('2026-07-31T00:00:00.000Z'),
    });
    assert.deepEqual(audit.issues, []);
    assert.ok(audit.maturityAdvisories.some(
      (advisory) => advisory.code === 'maturity-review-expired',
    ));
    await fs.rm(path.join(root, 'rules', 'expired-gate.md'));

    await writeRule(root, 'unsafe-escape', document({
      enforcement: 'gate',
      maturity: 'proven',
      evidenceBasis: 'receipt:fixture',
      reviewAfter: '2026-07-30',
      escapeCondition: 'user requests an exception',
      escapeScope: 'all-boundaries',
    }));
    audit = await auditGovernanceMetadata(root, {
      templateMode: true,
      now: new Date('2026-07-31T00:00:00.000Z'),
    });
    assert.match(
      audit.issues.map((issue) => issue.message).join('\n'),
      /escape_scope must be rule-applicability/,
    );
    process.stdout.write('rule maturity selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`rule maturity selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
