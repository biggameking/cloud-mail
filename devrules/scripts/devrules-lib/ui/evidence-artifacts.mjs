import crypto from 'node:crypto';
import fs from 'node:fs/promises';

import { resolveSafeRepoPath, stableJson } from './support.mjs';

const VISUAL_REVIEW_ROWS = [
  'composition', 'typography', 'identity_assets', 'material', 'system_boundary',
];

export async function validateUiEvidenceArtifacts(repoPath, evidence) {
  const errors = [];
  const observations = Array.isArray(evidence?.observations) ? evidence.observations : [];
  for (const [index, observation] of observations.entries()) {
    const bindings = {};
    for (const [id, pathField, digestField] of [
      ['evidence', 'evidence', 'evidenceSha256'],
      ['reference', 'referenceEvidence', 'referenceSha256'],
      ['current', 'currentEvidence', 'currentSha256'],
      ['comparison', 'diffEvidence', 'diffSha256'],
      ['verdict', 'verdictEvidence', 'verdictSha256'],
    ]) {
      if (!observation[pathField]) continue;
      let target;
      try {
        target = await resolveSafeRepoPath(repoPath, observation[pathField], `UI ${id} evidence`);
      } catch (error) {
        errors.push(blocker(
          'unsafe_evidence_artifact',
          `Observation ${index}: ${error.message}`,
          { artifact: id },
        ));
        continue;
      }
      try {
        const payload = await fs.readFile(target);
        const actual = `sha256:${crypto.createHash('sha256').update(payload).digest('hex')}`;
        bindings[id] = { payload, sha256: actual };
        if (actual !== observation[digestField]) {
          errors.push(blocker(
            'evidence_artifact_hash_mismatch',
            `Observation ${index} ${id} evidence no longer matches its recorded hash.`,
            { artifact: id, recorded: observation[digestField], actual },
          ));
        }
      } catch (error) {
        errors.push(blocker(
          'evidence_artifact_missing',
          `Observation ${index} ${id} evidence cannot be read: ${observation[pathField]}.`,
          { artifact: id, reason: error.code || error.message },
        ));
      }
    }

    if (observation.dimension !== 'visual' || observation.method !== 'visual_comparison') continue;
    const verdictBinding = bindings.verdict;
    if (!verdictBinding) continue;
    let verdict;
    try {
      verdict = JSON.parse(verdictBinding.payload.toString('utf8'));
    } catch {
      errors.push(blocker(
        'invalid_visual_verdict',
        `Observation ${index} structured visual verdict is not valid JSON.`,
      ));
      continue;
    }
    if (verdict?.schemaVersion !== 1 || verdict?.status !== 'pass') {
      errors.push(blocker(
        'visual_verdict_not_passed',
        `Observation ${index} verdict must use schemaVersion 1 and status pass.`,
      ));
    }
    const expectedBindings = {
      reference: observation.referenceSha256,
      current: observation.currentSha256,
      comparison: observation.diffSha256,
    };
    for (const [id, expected] of Object.entries(expectedBindings)) {
      if (verdict?.bindings?.[id] !== expected) {
        errors.push(blocker(
          'visual_verdict_binding_mismatch',
          `Observation ${index} verdict is not bound to the current ${id} evidence.`,
          { artifact: id },
        ));
      }
    }
    const scope = verdict?.scope || {};
    for (const [field, current] of [
      ['surfaceIds', observation.surfaceIds],
      ['state', observation.state],
      ['viewportOrDevice', observation.viewportOrDevice],
      ['appearance', observation.appearance],
      ['locale', observation.locale],
    ]) {
      if (stableJson(scope[field]) !== stableJson(current)) {
        errors.push(blocker(
          'visual_verdict_scope_mismatch',
          `Observation ${index} verdict ${field} does not match the claimed UI scope.`,
          { field },
        ));
      }
    }
    if (!Array.isArray(verdict?.contradictions) || verdict.contradictions.length > 0) {
      errors.push(blocker(
        'visual_evidence_contradiction',
        `Observation ${index} verdict must explicitly contain an empty contradictions array.`,
      ));
    }
    for (const row of VISUAL_REVIEW_ROWS) {
      const result = verdict?.checks?.[row];
      if (!['pass', 'not_applicable'].includes(result)) {
        errors.push(blocker(
          'visual_review_row_not_passed',
          `Observation ${index} visual review row ${row} is ${typeof result === 'string' ? result || 'missing' : 'invalid or missing'}.`,
          { row },
        ));
      }
    }
    for (const field of ['largestResidual', 'nextRepairHypothesis']) {
      if (typeof verdict?.[field] !== 'string' || !verdict[field].trim()) {
        errors.push(blocker(
          'visual_verdict_reasoning_missing',
          `Observation ${index} verdict requires ${field}.`,
          { field },
        ));
      }
    }
  }
  return dedupeErrors(errors);
}

function blocker(code, message, extra = {}) {
  return {
    code,
    level: 'blocker',
    protectedClaim: 'current UI runtime approval',
    message,
    ...extra,
  };
}

function dedupeErrors(errors) {
  return [...new Map(errors.map((item) => [
    [
      item.code,
      stableJson(item.artifact || ''),
      stableJson(item.field || ''),
      stableJson(item.row || ''),
    ].join('\0'),
    item,
  ])).values()].sort((left, right) => left.code.localeCompare(right.code));
}
