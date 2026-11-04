// Validate consumed JSON types before normalization, artifact reads or semantic gates.
// Required proof, enums, hashes and coverage remain with the existing evidence owners.
export function validateUiEvidenceShape(evidence, { input = false } = {}) {
  const errors = [];
  const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const invalid = (field, code = 'ui_evidence_shape_invalid') => errors.push({ code, level: 'blocker',
    protectedClaim: 'current UI runtime approval', message: `UI evidence requires a valid ${field} shape.`, fields: [field] });
  if (!record(evidence)) { invalid('evidence'); return errors; }
  const text = (value, fields, prefix) => {
    if (!record(value)) return;
    for (const field of fields) if (value[field] !== undefined && typeof value[field] !== 'string') invalid(`${prefix}.${field}`);
  };
  const strings = (value, field, required = false) => {
    if (value === undefined && !required) return;
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) invalid(field);
  };
  const entries = (value, field, visit, required = false) => {
    if (value === undefined && !required) return;
    if (!Array.isArray(value)) { invalid(field); return; }
    for (const [index, item] of value.entries()) {
      const prefix = `${field}[${index}]`;
      if (!record(item)) { invalid(prefix, field === 'observations' ? 'ui_final_observation_shape_invalid' : undefined); continue; }
      visit(item, prefix);
    }
  };
  for (const group of ['scope', 'runtime', 'coverage', 'review', 'variantComparison']) {
    if (evidence[group] != null && !record(evidence[group])) invalid(group);
  }
  text(evidence, ['sourceDigest', 'authorityDigest', 'surfaceDigest', 'taskContractDigest', 'activationDigest',
    'evidenceDigest', 'classificationDigest', 'semanticDigest'], 'evidence');
  text(evidence.scope, ['coverageMode', 'basis', 'notes'], 'scope');
  strings(evidence.scope?.surfaceIds, 'scope.surfaceIds');
  text(evidence.runtime, ['target', 'sourceRevision', 'artifactIdentity', 'processIdentity', 'instanceIdentity',
    'launchState', 'captureSource', 'staleInstanceCheck', 'restartCheck'], 'runtime');
  text(evidence.coverage, ['notes'], 'coverage'); strings(evidence.coverage?.observedExtremes, 'coverage.observedExtremes');
  text(evidence.review, ['status', 'producerId', 'evaluatorId', 'gateId', 'independence', 'largestResidual', 'nextRepairHypothesis'], 'review');
  strings(evidence.review?.contradictions, 'review.contradictions');
  for (const [group, id] of [['constraintChecks', 'constraintId'], ['criterionChecks', 'criterionId']]) {
    entries(evidence[group], group, (item, prefix) => {
      text(item, [id, 'result', 'notes'], prefix);
      strings(item.evidenceRefs, `${prefix}.evidenceRefs`, !input || group === 'criterionChecks');
    });
  }
  text(evidence.variantComparison, ['result', 'notes'], 'variantComparison');
  if (record(evidence.variantComparison)) for (const field of ['variantIds', 'differentiationAxes', 'evidenceRefs']) {
    strings(evidence.variantComparison[field], `variantComparison.${field}`, !input);
  }
  entries(evidence.semanticChecks, 'semanticChecks', (item, prefix) => {
    text(item, ['surfaceId', 'result', 'technicalDetailPolicyObserved', 'dataModeObserved', 'developerSurfaceIsolation', 'notes'], prefix);
    for (const field of ['audiencesObserved', 'visibleTechnicalConcepts', 'unjustifiedTechnicalConcepts', 'renderedDevelopmentMarkers', 'evidenceRefs']) {
      strings(item[field], `${prefix}.${field}`, !input);
    }
  });
  entries(evidence.observations, 'observations', (item, prefix) => {
    text(item, ['dimension', 'platform', 'state', 'appearance', 'locale', 'command', 'method', 'basis', 'confidence',
      'evidence', 'evidenceSha256', 'referenceEvidence', 'referenceSha256', 'currentEvidence', 'currentSha256',
      'diffEvidence', 'diffSha256', 'verdictEvidence', 'verdictSha256', 'result', 'notes'], prefix);
    strings(item.surfaceIds, `${prefix}.surfaceIds`, !input);
    if (item.viewportOrDevice !== undefined && typeof item.viewportOrDevice !== 'string'
      && !(input && record(item.viewportOrDevice))) invalid(`${prefix}.viewportOrDevice`);
    if (!(input && typeof item.limitations === 'string')) strings(item.limitations, `${prefix}.limitations`);
    entries(item.anchorAssertions, `${prefix}.anchorAssertions`, (anchor, anchorPrefix) => {
      text(anchor, ['contractId', 'position', 'direction', 'coordinateSpace', 'attachmentMode', 'result', 'notes'], anchorPrefix);
      for (const field of ['triggerFrame', 'triggerFrameAfter', 'menuFrame']) {
        const rect = anchor[field];
        if (rect == null) continue;
        if (!record(rect)) { invalid(`${anchorPrefix}.${field}`); continue; }
        for (const key of ['x', 'y', 'width', 'height']) {
          const value = rect[key];
          if (value != null && !['number', ...(input ? ['string', 'boolean'] : [])].includes(typeof value)) invalid(`${anchorPrefix}.${field}.${key}`);
        }
      }
    });
  }, input);
  return errors;
}

export function blockedEvidenceResult(command, repo, options, reportPath, errors) {
  return { ok: false, command, mode: options.apply === true ? 'apply' : 'dry-run', repo, status: 'blocked',
    errors, actions: [{ action: 'blocked_by_evidence_validation', path: reportPath }], exitCode: 2 };
}
