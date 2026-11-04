import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveRepositoryChild } from './repository-path.mjs';
import { EVIDENCE_RESULTS } from './release-assurance-contract.mjs';

export async function validateAssuranceReceiptEvidence(repo, receipt, today = new Date().toISOString().slice(0, 10)) {
  const errors = [];
  validateAssuranceToday(today, errors);
  const receiptEvidence = Array.isArray(receipt?.evidence) ? receipt.evidence : [];
  if (!Array.isArray(receipt?.evidence)) errors.push('assurance receipt evidence must be an array');
  for (const evidence of receiptEvidence) {
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
      errors.push('assurance receipt evidence entry must be an object');
      continue;
    }
    if (evidence.status !== 'verified') errors.push(`evidence ${evidence.id} is not verified`);
    if (evidence.candidateId !== receipt.candidate?.candidateId) {
      errors.push(`evidence ${evidence.id} candidate binding is stale`);
    }
    if (evidence.sourceCommit !== receipt.candidate?.sourceCommit) {
      errors.push(`evidence ${evidence.id} source binding is stale`);
    }
    validateEvidenceDates(evidence, today, errors);
    if (!Array.isArray(evidence.claimIds) || !evidence.claimIds.length) {
      errors.push(`evidence ${evidence.id} has no claim bindings`);
    }
    if (!EVIDENCE_RESULTS.has(evidence.result)) errors.push(`evidence ${evidence.id} has invalid result`);
    if (!String(evidence.method || '').trim()) errors.push(`evidence ${evidence.id} has no method`);
    if (!String(evidence.scope || '').trim()) errors.push(`evidence ${evidence.id} has no scope`);
    if (!Array.isArray(evidence.contradictions) || evidence.contradictions.length) {
      errors.push(`evidence ${evidence.id} has unresolved or invalid contradictions`);
    }
    const reference = String(evidence.reference || '');
    if (!reference) {
      errors.push(`evidence ${evidence.id} has no reference`);
      continue;
    }
    if (/^https:\/\//.test(reference)) {
      errors.push(`evidence ${evidence.id} uses a mutable URL; retain a repository-local readback artifact instead`);
      continue;
    }
    try {
      const resolved = await resolveRepositoryChild(path.resolve(repo), reference, {
        label: `evidence ${evidence.id}`,
        mustExist: true,
        file: true,
      });
      const actual = createHash('sha256').update(await fs.readFile(resolved.target)).digest('hex');
      if (evidence.sha256 !== actual) errors.push(`evidence ${evidence.id} content hash is stale`);
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { ok: errors.length === 0, errors };
}

export async function inspectEvidenceReference(repo, evidence, errors) {
  const reference = String(evidence.reference || '');
  const inspected = {
    id: evidence.id,
    type: evidence.type,
    reference,
    status: 'invalid',
    result: evidence.result || '',
    method: evidence.method || '',
    claimIds: Array.isArray(evidence.claimIds) ? evidence.claimIds : [],
    scope: evidence.scope || '',
    limitations: Array.isArray(evidence.limitations) ? evidence.limitations : [],
    contradictions: Array.isArray(evidence.contradictions) ? evidence.contradictions : [],
    candidateId: evidence.candidateId,
    sourceCommit: evidence.sourceCommit,
    checkedAt: evidence.checkedAt || '',
    validUntil: evidence.validUntil || '',
    sha256: '',
  };
  if (!reference) {
    errors.push(`evidence ${evidence.id} has no reference`);
    return inspected;
  }
  if (/^https:\/\//.test(reference)) {
    errors.push(`evidence ${evidence.id} uses a mutable URL; retain a repository-local readback artifact instead`);
    return inspected;
  }
  try {
    const resolved = await resolveRepositoryChild(path.resolve(repo), reference, {
      label: `evidence ${evidence.id}`,
      mustExist: true,
      file: true,
    });
    inspected.reference = resolved.normalized;
    inspected.sha256 = createHash('sha256').update(await fs.readFile(resolved.target)).digest('hex');
    if (inspected.sha256 !== evidence.sha256) {
      errors.push(`evidence ${evidence.id} content hash is stale`);
    } else {
      inspected.status = 'verified';
    }
  } catch (error) {
    errors.push(error.message);
  }
  return inspected;
}

export function validateEvidenceDates(evidence, today, errors) {
  const checkedAt = parseEvidenceDate(evidence.checkedAt);
  const todayEnd = Date.parse(`${today}T23:59:59.999Z`);
  if (!Number.isFinite(checkedAt)) errors.push(`evidence ${evidence.id} needs a valid checkedAt`);
  else if (checkedAt > todayEnd) errors.push(`evidence ${evidence.id} checkedAt is in the future`);
  if (evidence.validUntil === '' || evidence.validUntil === undefined) return;
  // Expiry remains inclusive of the declared calendar day, after validating
  // the entire value instead of silently discarding a malformed suffix.
  const validUntil = Number.isFinite(parseEvidenceDate(evidence.validUntil))
    ? Date.parse(`${evidence.validUntil.slice(0, 10)}T23:59:59.999Z`)
    : NaN;
  if (!Number.isFinite(validUntil)) errors.push(`evidence ${evidence.id} has invalid validUntil`);
  else {
    if (validUntil < Date.parse(`${today}T00:00:00.000Z`)) {
      errors.push(`evidence ${evidence.id} expired on ${evidence.validUntil}`);
    }
    if (Number.isFinite(checkedAt) && validUntil < checkedAt) {
      errors.push(`evidence ${evidence.id} validUntil predates checkedAt`);
    }
  }
}

export function validateAssuranceToday(today, errors) {
  if (typeof today !== 'string' || today.length !== 10 || !Number.isFinite(parseEvidenceDate(today))) {
    errors.push('assurance today must be a valid YYYY-MM-DD calendar date');
  }
}

function parseEvidenceDate(value) {
  if (typeof value !== 'string'
    || !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(value)) return NaN;
  const day = value.slice(0, 10);
  const midnight = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return NaN;
  return Date.parse(value);
}
