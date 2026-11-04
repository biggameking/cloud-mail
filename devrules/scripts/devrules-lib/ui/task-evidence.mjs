// Task requirements bind to current passing observations, never to command text.
const ARTIFACT_FIELDS = ['evidence', 'currentEvidence', 'diffEvidence', 'verdictEvidence'];
const ANCHORED_POSITIONS = new Set(['top', 'middle', 'bottom']);
const ANCHORED_DIRECTIONS = new Set(['above', 'below']);
const ANCHORED_ATTACHMENT_MODES = new Set(['connector', 'flush-edge']);

export function passingEvidenceRefs(observations = []) {
  return new Set(observations.filter(({ result }) => result === 'pass')
    .flatMap((observation) => ARTIFACT_FIELDS.map((field) => observation[field])).filter(Boolean));
}

export function normalizeCriterionChecks(input) {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new Error('UI evidence criterionChecks must be an array');
  return input.map((item) => {
    if (!item || typeof item !== 'object' || !Array.isArray(item.evidenceRefs)) {
      throw new Error('Every UI criterion check requires an object and evidenceRefs array');
    }
    return {
      criterionId: String(item.criterionId || '').trim(),
      result: String(item.result || '').trim(),
      evidenceRefs: [...new Set(item.evidenceRefs.map(String))].sort(),
      notes: String(item.notes || '').trim(),
    };
  });
}

function blocker(code, message, extra = {}) {
  return { code, level: 'blocker', protectedClaim: 'current UI task completion', message, ...extra };
}

function matches(observation, target, state, surfaceId, dimension) {
  return observation.platform === target.platform
    && observation.viewportOrDevice === target.viewportOrDevice
    && observation.state === state
    && observation.dimension === dimension
    && (observation.surfaceIds.includes(surfaceId) || observation.surfaceIds.includes('*'));
}

function rows(contract, dimensions) {
  return (contract.targets || []).flatMap((target) => target.states.flatMap((state) =>
    (contract.scope?.surfaceIds || []).flatMap((surfaceId) => dimensions.map((dimension) =>
      ({ target, state, surfaceId, dimension })))));
}

export function validateTaskEvidence(evidence, contract, options = {}) {
  if (!options.requireCoverage || !contract) return [];
  const errors = [];
  const observations = evidence.observations || [];
  const criteria = [...(contract.acceptanceCriteria || []), ...(contract.regressionRisks || [])];
  const dimensions = [...new Set([
    ...(options.requiredDimensions || []),
    ...criteria.flatMap((criterion) => criterion.evidenceDimensions || []),
  ])];
  for (const row of rows(contract, dimensions)) {
    const matching = observations.filter((item) => matches(item, row.target, row.state, row.surfaceId, row.dimension));
    if (!matching.some(({ result }) => result === 'pass')) {
      errors.push(blocker('ui_task_target_not_observed',
        `Missing passing ${row.dimension} evidence for ${row.surfaceId} at ${row.target.platform}/${row.target.viewportOrDevice}/${row.state}.`));
    }
    if (matching.some(({ result }) => result !== 'pass')) {
      errors.push(blocker('ui_task_counterevidence_unresolved',
        `Current ${row.dimension} evidence conflicts for ${row.surfaceId} at ${row.target.platform}/${row.target.viewportOrDevice}/${row.state}.`));
    }
  }

  const byId = new Map();
  const knownIds = new Set(criteria.map(({ id }) => id));
  for (const check of evidence.criterionChecks || []) {
    if (!knownIds.has(check.criterionId) || byId.has(check.criterionId)) {
      errors.push(blocker('ui_criterion_check_identity_invalid', 'Criterion checks require unique current criterion ids.'));
    }
    byId.set(check.criterionId, check);
  }
  const refs = passingEvidenceRefs(observations);
  for (const criterion of criteria) {
    const check = byId.get(criterion.id);
    if (!check) {
      errors.push(blocker('ui_criterion_not_checked', `Criterion ${criterion.id} has no evidence check.`));
      continue;
    }
    if (check.result !== 'pass') errors.push(blocker('ui_criterion_not_satisfied', `Criterion ${criterion.id} is not verified.`));
    if (!check.evidenceRefs.length || check.evidenceRefs.some((ref) => !refs.has(ref))) {
      errors.push(blocker('ui_criterion_evidence_unbound', `Criterion ${criterion.id} requires current passing artifact references.`));
      continue;
    }
    const referenced = observations.filter((item) => item.result === 'pass'
      && ARTIFACT_FIELDS.some((field) => check.evidenceRefs.includes(item[field])));
    for (const dimension of criterion.evidenceDimensions || []) {
      const applicableRows = rows(contract, [dimension]);
      if (!referenced.some((item) => applicableRows.some((row) => matches(item, row.target, row.state, row.surfaceId, dimension)))) {
        errors.push(blocker('ui_criterion_target_unbound', `Criterion ${criterion.id} lacks bound ${dimension} evidence within the current task targets.`));
      }
    }
  }
  errors.push(...validateAnchoredInteractionCoverage(observations, contract));
  return errors;
}

export function validateAnchoredInteractionAssertions(observations = [], contract) {
  const errors = [];
  const interactionContracts = new Map((contract?.interactionContracts || []).map((item) => [item.id, item]));
  for (const [index, observation] of observations.entries()) {
    for (const [assertionIndex, assertion] of (observation.anchorAssertions || []).entries()) {
      const interaction = interactionContracts.get(assertion.contractId);
      if (!interaction) {
        errors.push(blocker(
          'ui_anchor_assertion_unknown_contract',
          `Observation ${index} anchor assertion ${assertionIndex} references an unknown interaction contract.`,
        ));
        continue;
      }
      if (interaction.kind !== 'anchored-overlay') {
        errors.push(blocker(
          'ui_anchor_assertion_wrong_kind',
          `Observation ${index} anchor assertion ${assertionIndex} references a non-anchored interaction contract.`,
          { interactionId: assertion.contractId },
        ));
      }
      if (observation.dimension !== 'interaction') {
        errors.push(blocker(
          'ui_anchor_assertion_wrong_dimension',
          `Observation ${index} contains anchor geometry outside the interaction dimension.`,
        ));
      }
      if (!ANCHORED_POSITIONS.has(assertion.position)) {
        errors.push(blocker(
          'ui_anchor_assertion_position_invalid',
          `Observation ${index} anchor assertion ${assertionIndex} must identify top, middle, or bottom trigger position.`,
        ));
      }
      if (assertion.coordinateSpace !== interaction.coordinateSpace) {
        errors.push(blocker(
          'ui_anchor_coordinate_space_mismatch',
          `Observation ${index} anchor assertion ${assertionIndex} is not measured in the contract presentation host coordinate space.`,
          { interactionId: assertion.contractId },
        ));
      }
      if (!ANCHORED_DIRECTIONS.has(assertion.direction)) {
        errors.push(blocker(
          'ui_anchor_direction_invalid',
          `Observation ${index} anchor assertion ${assertionIndex} must identify above or below placement.`,
        ));
      }
      if (!ANCHORED_ATTACHMENT_MODES.has(assertion.attachmentMode)) {
        errors.push(blocker(
          'ui_anchor_attachment_mode_invalid',
          `Observation ${index} anchor assertion ${assertionIndex} must identify connector or flush-edge attachment.`,
          { interactionId: assertion.contractId },
        ));
      }
      const frames = [assertion.triggerFrame, assertion.triggerFrameAfter, assertion.menuFrame];
      if (frames.some((frame) => !validRect(frame))) {
        errors.push(blocker(
          'ui_anchor_geometry_invalid',
          `Observation ${index} anchor assertion ${assertionIndex} requires finite trigger, post-open trigger, and menu frames.`,
        ));
        continue;
      }
      if (assertion.result !== 'pass') {
        errors.push(blocker(
          'ui_anchor_assertion_not_passed',
          `Observation ${index} anchor assertion ${assertionIndex} is not a passing spatial assertion.`,
        ));
        continue;
      }
      const gap = assertion.direction === 'above'
        ? minY(assertion.triggerFrame) - maxY(assertion.menuFrame)
        : minY(assertion.menuFrame) - maxY(assertion.triggerFrame);
      const centerOffset = Math.abs(midX(assertion.menuFrame) - midX(assertion.triggerFrame));
      const reflow = rectDelta(assertion.triggerFrame, assertion.triggerFrameAfter);
      if (gap < -0.5 || gap > interaction.maxAttachmentGap + 0.5) {
        errors.push(blocker(
          'ui_anchor_attachment_gap_exceeded',
          `Observation ${index} anchor assertion ${assertionIndex} is not attached to the trigger within the declared gap.`,
          { interactionId: assertion.contractId, measuredGap: gap, maxAttachmentGap: interaction.maxAttachmentGap },
        ));
      }
      if (centerOffset > interaction.spatialTolerance + 0.5) {
        errors.push(blocker(
          'ui_anchor_alignment_exceeded',
          `Observation ${index} anchor assertion ${assertionIndex} is horizontally detached from its trigger.`,
          { interactionId: assertion.contractId, measuredCenterOffset: centerOffset, spatialTolerance: interaction.spatialTolerance },
        ));
      }
      if (assertion.menuFrame.width + 0.5 < assertion.triggerFrame.width) {
        errors.push(blocker(
          'ui_anchor_width_below_trigger',
          `Observation ${index} anchor assertion ${assertionIndex} is narrower than its invoking control.`,
          { interactionId: assertion.contractId, menuWidth: assertion.menuFrame.width, triggerWidth: assertion.triggerFrame.width },
        ));
      }
      if (assertion.menuFrame.width > interaction.maxContentWidth + 0.5) {
        errors.push(blocker(
          'ui_anchor_width_exceeded',
          `Observation ${index} anchor assertion ${assertionIndex} exceeds the declared content-width cap.`,
          { interactionId: assertion.contractId, menuWidth: assertion.menuFrame.width, maxContentWidth: interaction.maxContentWidth },
        ));
      }
      if (reflow > interaction.maxReflow + 0.5) {
        errors.push(blocker(
          'ui_anchor_reflow_detected',
          `Observation ${index} anchor assertion ${assertionIndex} moved the invoking layout beyond the declared reflow tolerance.`,
          { interactionId: assertion.contractId, measuredReflow: reflow, maxReflow: interaction.maxReflow },
        ));
      }
    }
  }
  return errors;
}

function validateAnchoredInteractionCoverage(observations, contract) {
  const errors = [];
  const anchored = (contract?.interactionContracts || []).filter(({ kind }) => kind === 'anchored-overlay');
  for (const interaction of anchored) {
    const surfaceIds = interaction.surfaceIds.includes('*')
      ? contract.scope?.surfaceIds || []
      : interaction.surfaceIds;
    for (const target of contract.targets || []) {
      for (const state of target.states || []) {
        for (const surfaceId of surfaceIds) {
          for (const position of interaction.requiredPositions || []) {
            const observed = observations.some((observation) => (
              matches(observation, target, state, surfaceId, 'interaction')
              && observation.result === 'pass'
              && (observation.anchorAssertions || []).some((assertion) => (
                assertion.contractId === interaction.id
                && assertion.position === position
                && assertion.result === 'pass'
              ))
            ));
            if (!observed) {
              errors.push(blocker(
                'ui_anchor_position_not_observed',
                `Missing passing anchored interaction evidence for ${interaction.id} at ${surfaceId}/${target.platform}/${target.viewportOrDevice}/${state}/${position}.`,
                { interactionId: interaction.id, position, surfaceId, platform: target.platform, viewportOrDevice: target.viewportOrDevice, state },
              ));
            }
          }
        }
      }
    }
  }
  return errors;
}

function validRect(rect) {
  return rect && ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(rect[key]))
    && rect.width > 0
    && rect.height > 0;
}

function minY(rect) {
  return rect.y;
}

function maxY(rect) {
  return rect.y + rect.height;
}

function midX(rect) {
  return rect.x + (rect.width / 2);
}

function rectDelta(left, right) {
  return Math.max(
    Math.abs(left.x - right.x),
    Math.abs(left.y - right.y),
    Math.abs(left.width - right.width),
    Math.abs(left.height - right.height),
  );
}
