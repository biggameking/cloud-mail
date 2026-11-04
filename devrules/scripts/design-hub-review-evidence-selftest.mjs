import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { verifyCandidateEvidenceArtifacts } from './devrules-lib/design-hub/review-evidence.mjs';
import { reviewFixture } from './design-hub-review-fixtures.mjs';

function byteDigest(payload) {
  return `sha256:${crypto.createHash('sha256').update(payload).digest('hex')}`;
}

const base = await reviewFixture();
try {
  const verified = await verifyCandidateEvidenceArtifacts({
    evidenceRoot: base.evidenceRoot,
    evidenceBundle: base.evidenceBundle,
  });
  assert.equal(verified.status, 'verified');
  assert.equal(verified.verification.records.length, base.evidenceBundle.records.length);
  assert(verified.verification.records.every(({ format }) => format === 'png-verified'));
  assert(!JSON.stringify(verified).includes(base.evidenceRoot));

  const record = base.evidenceBundle.records[0];
  const target = path.join(base.evidenceRoot, ...record.path.split('/'));
  const fakePng = Buffer.from('not a real png');
  await fs.writeFile(target, fakePng);
  await assert.rejects(
    verifyCandidateEvidenceArtifacts({
      evidenceRoot: base.evidenceRoot,
      evidenceBundle: base.evidenceBundle,
    }),
    /evidence-artifact-hash-mismatch/,
  );

  const forgedBundle = structuredClone(base.evidenceBundle);
  forgedBundle.records[0].digest = byteDigest(fakePng);
  await assert.rejects(
    verifyCandidateEvidenceArtifacts({
      evidenceRoot: base.evidenceRoot,
      evidenceBundle: forgedBundle,
    }),
    /screenshot-png-signature/,
  );

  console.log('design-hub review evidence selftest: PASS');
} finally {
  await base.cleanup();
}
