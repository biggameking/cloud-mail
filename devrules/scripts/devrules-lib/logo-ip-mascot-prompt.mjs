const CORNERS = new Set(['lower-left', 'lower-right']);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function addIssue(issues, path, message) {
  issues.push({ path, message });
}

export function validateLogoIpMascotPlan(plan) {
  const issues = [];
  if (!isRecord(plan)) return { valid: false, issues: [{ path: '$', message: 'must be a JSON object' }] };
  if (plan.schemaVersion !== 1) addIssue(issues, 'schemaVersion', 'must equal 1');
  if (plan.recordType !== 'devrules-logo-ip-mascot-plan') {
    addIssue(issues, 'recordType', 'must equal devrules-logo-ip-mascot-plan');
  }
  if (!nonEmpty(plan.productContext)) {
    addIssue(issues, 'productContext', 'must summarize the grounded product promise, audience, or personality');
  }

  const variantsPerDirection = plan.variantsPerDirection ?? 2;
  if (!Number.isInteger(variantsPerDirection) || variantsPerDirection < 1) {
    addIssue(issues, 'variantsPerDirection', 'must be a positive integer');
  }
  if (plan.subtleDepth !== undefined && typeof plan.subtleDepth !== 'boolean') {
    addIssue(issues, 'subtleDepth', 'must be true or false when present');
  }

  const cornerSequence = plan.cornerSequence ?? ['lower-left', 'lower-right'];
  if (!Array.isArray(cornerSequence) || cornerSequence.length === 0) {
    addIssue(issues, 'cornerSequence', 'must contain at least one supported corner');
  } else {
    cornerSequence.forEach((corner, index) => {
      if (!CORNERS.has(corner)) addIssue(issues, `cornerSequence[${index}]`, 'must be lower-left or lower-right');
    });
  }

  if (!Array.isArray(plan.directions) || plan.directions.length === 0) {
    addIssue(issues, 'directions', 'must contain at least one grounded mascot direction');
  } else {
    const ids = new Set();
    plan.directions.forEach((direction, index) => {
      const base = `directions[${index}]`;
      if (!isRecord(direction)) {
        addIssue(issues, base, 'must be an object');
        return;
      }
      if (!nonEmpty(direction.id) || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(direction.id)) {
        addIssue(issues, `${base}.id`, 'must be a stable letter-led identifier');
      } else if (ids.has(direction.id)) {
        addIssue(issues, `${base}.id`, 'must be unique');
      } else {
        ids.add(direction.id);
      }
      for (const field of ['subject', 'productConnection', 'definingFeature', 'backgroundColor']) {
        if (!nonEmpty(direction[field])) addIssue(issues, `${base}.${field}`, 'must be a non-empty string');
      }
      if (!Array.isArray(direction.characterColors) || direction.characterColors.length === 0) {
        addIssue(issues, `${base}.characterColors`, 'must contain at least one named character color');
      } else {
        direction.characterColors.forEach((color, colorIndex) => {
          if (!nonEmpty(color)) addIssue(issues, `${base}.characterColors[${colorIndex}]`, 'must be a non-empty string');
        });
      }
      if (direction.variantNotes !== undefined) {
        if (!Array.isArray(direction.variantNotes)) {
          addIssue(issues, `${base}.variantNotes`, 'must be an array when present');
        } else {
          direction.variantNotes.forEach((note, noteIndex) => {
            if (!nonEmpty(note)) addIssue(issues, `${base}.variantNotes[${noteIndex}]`, 'must be a non-empty string');
          });
        }
      }
    });
  }

  return { valid: issues.length === 0, issues };
}

function compilePrompt(plan, direction, variantIndex, corner) {
  const characterColors = direction.characterColors.join(' and ');
  const semanticColorCount = direction.characterColors.length + 1;
  const variantNote = direction.variantNotes?.[variantIndex];
  const depth = plan.subtleDepth === false
    ? ''
    : 'Depth: use only a barely perceptible soft dimensional cue; avoid glossy, toy-like, clay, plastic, or photorealistic material rendering.';
  return [
    'Create one complete full-canvas 1:1 square image.',
    `Subject: show one extremely simplified, cute ${direction.subject} mascot with a calm, friendly expression. Make ${direction.definingFeature} the single defining feature.`,
    'Shape: use one heavy continuous silhouette built from roughly 4–7 broad rounded forms. Keep every necessary tip blunt, every gap wide, and both members of any paired identifying feature visible. Remove anatomy and decoration that do not carry identity.',
    `Color: use ${semanticColorCount} semantic color families in the complete image: ${characterColors} for the character and ${direction.backgroundColor} for a solid uniform background. Reuse character colors for the simple eyes and any tiny mouth; introduce no decorative accent color.`,
    `Composition: keep the character upright and emerging from the ${corner}, visually occupying about 85–95% of the square. A bottom or side crop may strengthen the emergence, but do not center the subject.`,
    'Recognition: make the black silhouette understandable before internal details and keep the character recognizable at 32 × 32. Use two simple eyes; include one tiny mouth only when it improves the expression.',
    variantNote ? `Variant: ${variantNote}` : 'Variant: make an independent interpretation without referring to another candidate.',
    depth,
    'Finish: keep the open canvas a single flat background with no scenery, texture, halo, vignette, lighting variation, border, frame, presentation card, text, watermark, extra subject, fragile line, sharp point, strong bevel, extrusion, or external cast shadow.',
  ].filter(Boolean).join('\n');
}

export function compileLogoIpMascotPlan(plan) {
  const validation = validateLogoIpMascotPlan(plan);
  if (!validation.valid) return { status: 'blocked', ...validation, candidateCount: 0, candidates: [] };

  const variantsPerDirection = plan.variantsPerDirection ?? 2;
  const cornerSequence = plan.cornerSequence ?? ['lower-left', 'lower-right'];
  const candidates = [];
  for (const direction of plan.directions) {
    for (let variantIndex = 0; variantIndex < variantsPerDirection; variantIndex += 1) {
      const corner = cornerSequence[variantIndex % cornerSequence.length];
      candidates.push({
        label: `${direction.id}${variantIndex + 1}`,
        directionId: direction.id,
        subject: direction.subject,
        productConnection: direction.productConnection,
        definingFeature: direction.definingFeature,
        characterColors: [...direction.characterColors],
        backgroundColor: direction.backgroundColor,
        semanticColorCount: direction.characterColors.length + 1,
        corner,
        prompt: compilePrompt(plan, direction, variantIndex, corner),
      });
    }
  }
  return {
    status: 'pass',
    valid: true,
    issues: [],
    sourceProfile: 'templates/design/logo-ip-mascot-profile.md',
    productContext: plan.productContext,
    candidateCount: candidates.length,
    candidates,
  };
}
