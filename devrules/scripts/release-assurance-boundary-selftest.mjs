#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  ASSURANCE_TRACKS,
  assuranceFingerprint,
  auditAssurancePlan,
  createAssurancePlan,
  validateAssuranceReceipt,
  validateAssuranceReceiptEvidence,
} from './devrules-lib/release-assurance.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-assurance-boundary-'));

function sha256(content) {
  return createHash('sha256').update(content).digest('hex');
}

function refingerprint(receipt) {
  const { fingerprint, generatedAt, ...core } = receipt;
  receipt.fingerprint = assuranceFingerprint(core);
  return receipt;
}

async function writeEvidence(relative, content) {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
  return sha256(content);
}

async function validPlan(track, sourceCommit, suffix) {
  const plan = createAssurancePlan({
    track,
    candidateId: 'ios-1.0-42',
    sourceCommit,
    displayName: 'Fixture',
  });
  plan.candidate.marketingVersion = '1.0';
  plan.candidate.buildNumber = '42';
  const specs = new Map(ASSURANCE_TRACKS[track].requiredItems.map((entry) => [entry[0], entry]));
  for (const item of plan.items) {
    const [, , methods] = specs.get(item.id);
    const reference = `docs/evidence/${suffix}-${item.id.toLowerCase()}.txt`;
    const payload = `claim=${item.id}\ncandidate=ios-1.0-42\nsource=${sourceCommit}\noutcome=observed\n`;
    const digest = await writeEvidence(reference, payload);
    const evidenceId = `E-${item.id}`;
    plan.evidence.push({
      id: evidenceId,
      type: 'raw-output',
      reference,
      sha256: digest,
      status: 'candidate',
      result: 'passed',
      method: methods[0],
      claimIds: [item.id],
      scope: `exact candidate and declared ${item.id} boundary`,
      candidateId: 'ios-1.0-42',
      sourceCommit,
      checkedAt: '2026-07-30',
      validUntil: '',
      limitations: [],
      contradictions: [],
    });
    item.status = 'passed';
    item.acceptanceCriterion = `${item.id} has a falsifiable candidate-bound result`;
    item.observedOutcome = `${item.id} was observed through ${methods[0]}`;
    item.evidenceRefs = [evidenceId];
  }
  return plan;
}

try {
  execFileSync('git', ['init'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'selftest@example.invalid'], { cwd: root });
  execFileSync('git', ['config', 'user.name', 'Self Test'], { cwd: root });
  await fs.writeFile(path.join(root, 'README.md'), '# fixture\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-m', 'fixture'], { cwd: root, stdio: 'ignore' });
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

  const good=await validPlan('product-acceptance',sourceCommit,'boundary');
  const options={repo:root,today:'2026-07-30'};
  const goodAudit=await auditAssurancePlan(good,options);
  assert.equal(goodAudit.ok,true);
  for(const value of [{},true,42,'PRD_SCOPE',null,[]]) {
    const plan=structuredClone(good);plan.evidence[0].claimIds=value;
    const result=await auditAssurancePlan(plan,options);
    assert.equal(result.ok,false);
    assert.match(result.errors.join('\n'),/claimIds/);
    const receipt=structuredClone(goodAudit.receipt);receipt.evidence[0].claimIds=value;
    const validation=validateAssuranceReceipt(refingerprint(receipt));
    assert.equal(validation.ok,false);
    assert.match(validation.errors.join('\n'),/claim bindings/);
  }
  for(const track of ['constructor','toString','__proto__','hasOwnProperty',null,[],{}]) {
    assert.throws(()=>createAssurancePlan({track,candidateId:'fixture'}),/unknown assurance track/);
    const result=await auditAssurancePlan({...good,track},options);
    assert.equal(result.ok,false);assert.match(result.errors.join('\n'),/unknown assurance track/);
    const receipt=refingerprint({...goodAudit.receipt,track});
    const validation=validateAssuranceReceipt(receipt);
    assert.equal(validation.ok,false);assert.match(validation.errors.join('\n'),/unknown assurance track/);
  }
  for(const value of [null,true,42,'record',[]]) {
    const validation=await validateAssuranceReceiptEvidence(root,{...goodAudit.receipt,evidence:[value]},options.today);
    assert.equal(validation.ok,false);assert.match(validation.errors.join('\n'),/evidence.*object/);
  }
  for(const [field,value] of [
    ['checkedAt','2026-02-30'],['checkedAt','2025-02-29T10:00:00Z'],
    ['checkedAt',true],['checkedAt','2026-07-30T24:01:00Z'],
    ['validUntil','2026-08-30junk'],['validUntil','2026-02-30'],['validUntil',{}],['validUntil',false]
  ]) {
    const plan=structuredClone(good);plan.evidence[0][field]=value;
    const result=await auditAssurancePlan(plan,options);
    assert.equal(result.ok,false,`${field}=${JSON.stringify(value)}`);
    assert.match(result.errors.join('\n'),new RegExp(field));
    const receipt=structuredClone(goodAudit.receipt);receipt.evidence[0][field]=value;
    assert.equal((await validateAssuranceReceiptEvidence(root,receipt,options.today)).ok,false);
  }
  for(const today of ['bad-today','2026-02-30',true,'2026-07-30junk']) {
    const plan=structuredClone(good);plan.evidence[0].checkedAt='2028-01-01';
    const result=await auditAssurancePlan(plan,{repo:root,today});
    assert.equal(result.ok,false);assert.match(result.errors.join('\n'),/today/);
    const validation=await validateAssuranceReceiptEvidence(root,goodAudit.receipt,today);
    assert.equal(validation.ok,false);assert.match(validation.errors.join('\n'),/today/);
  }
  for(const checkedAt of ['2024-02-29','2026-07-30T23:59:59.999Z','2026-07-31T01:00:00+02:00']) {
    const plan=structuredClone(good);plan.evidence[0].checkedAt=checkedAt;plan.evidence[0].validUntil='2026-07-31T12:00:00Z';
    const result=await auditAssurancePlan(plan,options);
    assert.equal(result.ok,true,result.errors.join('; '));
    assert.equal(validateAssuranceReceipt(result.receipt).ok,true);
    assert.equal((await validateAssuranceReceiptEvidence(root,result.receipt,options.today)).ok,true);
  }
  const expired=structuredClone(goodAudit.receipt);expired.evidence[0].validUntil='2026-07-29';
  assert.match((await validateAssuranceReceiptEvidence(root,expired,options.today)).errors.join('\n'),/expired/);
  console.log('release assurance boundary selftest: ok');
} finally { await fs.rm(root,{recursive:true,force:true}); }
