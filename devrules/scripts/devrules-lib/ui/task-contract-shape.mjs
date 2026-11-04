// Raw JSON and saved contracts enter several consumers before semantic validation.
// Check only the types those consumers read; policy and required content stay with
// the existing classification, task, visual and refinement validators.
export function validateUiTaskContractShape(contract, { input = false, code = 'ui_contract_shape_invalid' } = {}) {
  const errors = [];
  const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const invalid = (field) => errors.push({ code, level: 'blocker', protectedClaim: 'current UI task completion',
    message: `UI task contract requires a valid ${field} shape.`, fields: [field] });
  if (!record(contract)) { invalid('task contract'); return errors; }
  const text = (value, fields, prefix) => {
    if (!record(value)) return;
    for (const field of fields) if (value[field] !== undefined && typeof value[field] !== 'string') invalid(`${prefix}.${field}`);
  };
  const strings = (value, field, required = false) => {
    if (value === undefined && !required) return;
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) invalid(field);
  };
  const entries = (value, field, visit, shorthand = false) => {
    if (value === undefined) return;
    if (!Array.isArray(value)) { invalid(field); return; }
    for (const [index, item] of value.entries()) {
      if (input && shorthand && typeof item === 'string') continue;
      if (!record(item)) { invalid(`${field}[${index}]`); continue; }
      visit(item, `${field}[${index}]`);
    }
  };
  text(contract, ['taskId', 'status', 'objective', 'userRole', 'primaryTask', 'visualDirection'], 'contract');
  for (const field of ['scope', 'constraints', 'informationArchitecture', 'motion', 'variants', 'review', 'uiRefinement']) {
    if (contract[field] !== undefined && !record(contract[field])) invalid(field);
  }
  for (const [group, fields] of [
    ['scope', ['surfaceIds', 'sourcePaths']],
    ['informationArchitecture', ['hierarchy', 'primaryActions', 'secondaryActions']],
    ['motion', ['requirements']], ['variants', ['requiredDifferentiationAxes']],
  ]) for (const field of fields) strings(contract[group]?.[field], `${group}.${field}`);
  text(contract.informationArchitecture, ['purpose'], 'informationArchitecture');
  text(contract.motion, ['reducedMotion'], 'motion');
  const numberInput = (value, field) => {
    if (value !== undefined && value !== null && !['number', 'string', 'boolean'].includes(typeof value)) invalid(field);
  };
  numberInput(contract.schemaVersion, 'schemaVersion');
  numberInput(contract.variants?.minimumCount, 'variants.minimumCount');
  entries(contract.targets, 'targets', (target, prefix) => {
    text(target, ['platform', 'viewportOrDevice'], prefix);
    strings(target.states, `${prefix}.states`, !input);
  });
  for (const group of ['acceptanceCriteria', 'regressionRisks']) entries(contract[group], group, (item, prefix) => {
    text(item, ['id', 'statement'], prefix);
    for (const field of ['evidenceDimensions', 'constraintRefs']) strings(item[field], `${prefix}.${field}`);
  }, true);
  entries(contract.feedbackLedger, 'feedbackLedger', (item, prefix) => {
    text(item, ['id', 'statement', 'disposition'], prefix);
    for (const field of ['constraintRefs', 'supersedes']) strings(item[field], `${prefix}.${field}`);
  });
  entries(contract.interactionContracts, 'interactionContracts', (item, prefix) => {
    text(item, ['id', 'kind', 'owner', 'anchorSource', 'coordinateSpace', 'coordinateConversion',
      'invalidAnchorBehavior', 'motionOrigin', 'placement', 'widthPolicy', 'attachmentPolicy',
      'motionModel', 'reducedMotionBehavior'], prefix);
    strings(item.surfaceIds, `${prefix}.surfaceIds`, !input);
    strings(item.requiredPositions, `${prefix}.requiredPositions`, !input && item.kind === 'anchored-overlay');
    for (const field of ['maxContentWidth', 'spatialTolerance', 'maxAttachmentGap', 'maxReflow']) numberInput(item[field], `${prefix}.${field}`);
  });
  if (record(contract.constraints)) for (const [group, value] of Object.entries(contract.constraints)) {
    entries(value, `constraints.${group}`, (item, prefix) => {
      text(item, ['id', 'status', 'statement', 'target', 'targetType', 'source'], prefix);
    }, true);
  }
  // Classification collection shape errors retain their existing public codes.
  text(contract.workProduct, ['kind', 'maturity', 'exposure', 'dataMode', 'classificationBasis', 'revisionReason'], 'workProduct');
  if (Array.isArray(contract.workProduct?.prototypeFocus)) strings(contract.workProduct.prototypeFocus, 'workProduct.prototypeFocus');
  text(contract.completionClaim, ['requested', 'rationale'], 'completionClaim');
  if (Array.isArray(contract.surfacePolicies)) for (const [index, policy] of contract.surfacePolicies.entries()) {
    text(policy, ['surfaceId', 'lane', 'technicalDetailPolicy', 'exposure', 'dataMode', 'classificationBasis', 'revisionReason'], `surfacePolicies[${index}]`);
    for (const field of ['audiences', 'visibleProductObjects', 'hiddenImplementationConcepts']) {
      if (Array.isArray(policy?.[field])) strings(policy[field], `surfacePolicies[${index}].${field}`);
    }
  }
  text(contract.visualProduction?.reference, ['path', 'sha256'], 'visualProduction.reference');
  text(contract.uiRefinement?.standard, ['path', 'sha256'], 'uiRefinement.standard');
  for (const axis of ['consistency', 'aesthetics']) {
    const evidence = contract.uiRefinement?.axes?.[axis]?.evidence;
    if (Array.isArray(evidence)) for (const [index, entry] of evidence.entries()) {
      text(entry, ['path', 'sha256'], `uiRefinement.axes.${axis}.evidence[${index}]`);
    }
  }
  return errors;
}

export function blockedTaskContractResult(command, repo, options, reportPath, errors) {
  return { ok: false, command, mode: options.apply === true ? 'apply' : 'dry-run', repo,
    status: 'blocked', errors, actions: [{ action: 'blocked_by_contract_validation', path: reportPath }], exitCode: 2 };
}

export function validateUiActivationInputShape(input) {
  const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const usage = input?.skillUsage;
  const fields = [];
  if (!record(input)) fields.push('input');
  if (usage !== undefined && !record(usage)) fields.push('skillUsage');
  if (record(usage)) {
    for (const field of ['skillId', 'instructionDigest']) if (usage[field] !== undefined && typeof usage[field] !== 'string') fields.push(`skillUsage.${field}`);
    if (usage.usedFor !== undefined && (!Array.isArray(usage.usedFor) || usage.usedFor.some((item) => typeof item !== 'string'))) fields.push('skillUsage.usedFor');
  }
  return fields.length ? [{ code: 'ui_activation_input_shape_invalid', level: 'blocker',
    message: 'UI activation requires a valid Skill usage input shape.', fields }] : [];
}
