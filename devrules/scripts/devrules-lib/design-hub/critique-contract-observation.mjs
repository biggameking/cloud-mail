import {
  DESIGN_CRITIQUE_CAPABILITY,
  CRITIC_ROLE_IDS,
  CRITIQUE_DIMENSIONS,
  CRITICAL_VETO_CLASSES,
  SAFE_ID,
  fail,
  exact,
  string,
  booleanValue,
  enumValue,
  array,
  stringArray,
  safeId,
  digest,
} from './critique-contract-primitives.mjs';

function validateCriticRole(value, contractPath) {
  exact(value, [
    'id', 'dimensions', 'requiredForRisks', 'visualObservationRequired',
    'criticalVetoClasses', 'questions',
  ], [
    'id', 'dimensions', 'requiredForRisks', 'visualObservationRequired',
    'criticalVetoClasses', 'questions',
  ], contractPath);
  enumValue(value.id, CRITIC_ROLE_IDS, `${contractPath}.id`);
  stringArray(value.dimensions, `${contractPath}.dimensions`, {
    min: 1, unique: true,
  }).forEach((entry, index) => {
    enumValue(entry, CRITIQUE_DIMENSIONS, `${contractPath}.dimensions[${index}]`);
  });
  stringArray(value.requiredForRisks, `${contractPath}.requiredForRisks`, {
    min: 1, unique: true,
  }).forEach((entry, index) => {
    enumValue(entry, ['low', 'medium', 'high', 'flagship'], `${contractPath}.requiredForRisks[${index}]`);
  });
  booleanValue(value.visualObservationRequired, `${contractPath}.visualObservationRequired`);
  stringArray(value.criticalVetoClasses, `${contractPath}.criticalVetoClasses`, {
    unique: true,
  }).forEach((entry, index) => {
    enumValue(entry, CRITICAL_VETO_CLASSES, `${contractPath}.criticalVetoClasses[${index}]`);
  });
  stringArray(value.questions, `${contractPath}.questions`, {
    min: 1, unique: true, itemMax: 1000,
  });
}

function validateFinding(value, contractPath) {
  exact(value, [
    'id', 'dimension', 'region', 'polarity', 'severity', 'status',
    'evidenceRefs', 'finding', 'repairHypothesis', 'vetoClass',
  ], [
    'id', 'dimension', 'region', 'polarity', 'severity', 'status',
    'evidenceRefs', 'finding', 'repairHypothesis', 'vetoClass',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  enumValue(value.dimension, CRITIQUE_DIMENSIONS, `${contractPath}.dimension`);
  string(value.region, `${contractPath}.region`, { min: 2, max: 400 });
  enumValue(value.polarity, ['support', 'concern'], `${contractPath}.polarity`);
  enumValue(value.severity, ['info', 'minor', 'major', 'critical'], `${contractPath}.severity`);
  enumValue(value.status, ['observed', 'not-observed'], `${contractPath}.status`);
  stringArray(value.evidenceRefs, `${contractPath}.evidenceRefs`, {
    max: 64, unique: true, pattern: SAFE_ID,
  });
  string(value.finding, `${contractPath}.finding`, {
    allowEmpty: value.status === 'not-observed',
    min: value.status === 'not-observed' ? 0 : 12,
    max: 1600,
  });
  string(value.repairHypothesis, `${contractPath}.repairHypothesis`, {
    allowEmpty: value.polarity === 'support' || value.status === 'not-observed',
    min: value.polarity === 'support' || value.status === 'not-observed' ? 0 : 12,
    max: 1600,
  });
  string(value.vetoClass, `${contractPath}.vetoClass`, {
    allowEmpty: true, min: 0, max: 120,
  });
  if (value.vetoClass) {
    enumValue(value.vetoClass, CRITICAL_VETO_CLASSES, `${contractPath}.vetoClass`);
  }
  if (value.status === 'observed' && !value.evidenceRefs.length) {
    fail('observed-finding-evidence-required', `${contractPath}.evidenceRefs`);
  }
  if (value.status === 'not-observed' && value.evidenceRefs.length) {
    fail('not-observed-evidence-forbidden', `${contractPath}.evidenceRefs`);
  }
  if (value.polarity === 'support' && ['major', 'critical'].includes(value.severity)) {
    fail('support-severity-invalid', `${contractPath}.severity`);
  }
  if (value.vetoClass && (
    value.status !== 'observed'
    || value.polarity !== 'concern'
    || value.severity !== 'critical'
  )) {
    fail('veto-finding-invalid', contractPath);
  }
}

export function validateCriticObservation(value, contractPath) {
  exact(value, [
    'role', 'candidateId', 'evaluatorActorId', 'verdict', 'findings',
    'largestResidualFamily', 'limitations',
  ], [
    'role', 'candidateId', 'evaluatorActorId', 'verdict', 'findings',
    'largestResidualFamily', 'limitations',
  ], contractPath);
  enumValue(value.role, CRITIC_ROLE_IDS, `${contractPath}.role`);
  safeId(value.candidateId, `${contractPath}.candidateId`);
  safeId(value.evaluatorActorId, `${contractPath}.evaluatorActorId`);
  enumValue(value.verdict, ['pass', 'partial', 'fail', 'not-observed'], `${contractPath}.verdict`);
  const findings = array(value.findings, `${contractPath}.findings`, { max: 128 });
  const ids = new Set();
  findings.forEach((entry, index) => {
    validateFinding(entry, `${contractPath}.findings[${index}]`);
    if (ids.has(entry.id)) fail('finding-id-duplicate', `${contractPath}.findings[${index}].id`);
    ids.add(entry.id);
  });
  string(value.largestResidualFamily, `${contractPath}.largestResidualFamily`, {
    allowEmpty: true,
    min: 0,
    max: 120,
    pattern: value.largestResidualFamily ? SAFE_ID : null,
  });
  stringArray(value.limitations, `${contractPath}.limitations`, {
    unique: true, itemMax: 1000,
  });
  const observed = findings.filter(({ status }) => status === 'observed');
  const concerns = observed.filter(({ polarity }) => polarity === 'concern');
  const critical = concerns.filter(({ severity }) => severity === 'critical');
  if (value.verdict === 'not-observed' && (
    observed.length || !value.limitations.length || value.largestResidualFamily
  )) {
    fail('not-observed-state-invalid', contractPath);
  }
  if (value.verdict !== 'not-observed' && !observed.length) {
    fail('observed-verdict-finding-required', `${contractPath}.findings`);
  }
  if (value.verdict === 'pass'
    && concerns.some(({ severity }) => ['major', 'critical'].includes(severity))) {
    fail('pass-with-major-concern', contractPath);
  }
  if (value.verdict === 'fail'
    && !concerns.some(({ severity }) => ['major', 'critical'].includes(severity))) {
    fail('fail-without-major-concern', contractPath);
  }
  if (critical.some(({ vetoClass }) => !vetoClass)) {
    fail('critical-finding-veto-required', contractPath);
  }
  if (concerns.length && value.verdict !== 'not-observed' && !value.largestResidualFamily) {
    fail('residual-family-required', `${contractPath}.largestResidualFamily`);
  }
}

export function validateCriticRegistry(value) {
  exact(value, ['schemaVersion', 'id', 'capability', 'roles', 'policies'], [
    'schemaVersion', 'id', 'capability', 'roles', 'policies',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.id, '$.id');
  if (value.capability !== DESIGN_CRITIQUE_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  const ids = new Set();
  array(value.roles, '$.roles', {
    min: CRITIC_ROLE_IDS.length,
    max: CRITIC_ROLE_IDS.length,
  }).forEach((entry, index) => {
    validateCriticRole(entry, `$.roles[${index}]`);
    if (ids.has(entry.id)) fail('critic-role-duplicate', `$.roles[${index}].id`);
    ids.add(entry.id);
  });
  if (CRITIC_ROLE_IDS.some((id) => !ids.has(id))) fail('critic-role-coverage', '$.roles');
  exact(value.policies, [
    'scalarScore', 'criticalVeto', 'contradiction', 'generatorSoleEvaluator',
    'userMayOverrideVeto', 'missingVisualEvidence',
  ], [
    'scalarScore', 'criticalVeto', 'contradiction', 'generatorSoleEvaluator',
    'userMayOverrideVeto', 'missingVisualEvidence',
  ], '$.policies');
  if (value.policies.scalarScore !== 'forbidden') {
    fail('scalar-score-policy', '$.policies.scalarScore');
  }
  if (value.policies.criticalVeto !== 'non-overridable') {
    fail('critical-veto-policy', '$.policies.criticalVeto');
  }
  if (value.policies.contradiction !== 'preserve') {
    fail('contradiction-policy', '$.policies.contradiction');
  }
  if (value.policies.generatorSoleEvaluator !== 'forbidden') {
    fail('self-evaluation-policy', '$.policies.generatorSoleEvaluator');
  }
  if (value.policies.userMayOverrideVeto !== false) {
    fail('veto-override-policy', '$.policies.userMayOverrideVeto');
  }
  if (value.policies.missingVisualEvidence !== 'not-observed') {
    fail('missing-visual-policy', '$.policies.missingVisualEvidence');
  }
}

export function validateCritiqueRequest(value) {
  exact(value, [
    'schemaVersion', 'requestId', 'candidateSetDigest', 'evidenceBundleDigest',
    'evidenceVerificationDigest', 'criticRegistryDigest', 'risk',
    'selectedCriticRoles', 'visualObservationMode', 'evaluatorSeparation',
    'policies', 'repairContext',
  ], [
    'schemaVersion', 'requestId', 'candidateSetDigest', 'evidenceBundleDigest',
    'evidenceVerificationDigest', 'criticRegistryDigest', 'risk',
    'selectedCriticRoles', 'visualObservationMode', 'evaluatorSeparation',
    'policies', 'repairContext',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.requestId, '$.requestId');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  digest(value.evidenceBundleDigest, '$.evidenceBundleDigest');
  digest(value.evidenceVerificationDigest, '$.evidenceVerificationDigest');
  digest(value.criticRegistryDigest, '$.criticRegistryDigest');
  enumValue(value.risk, ['low', 'medium', 'high', 'flagship'], '$.risk');
  stringArray(value.selectedCriticRoles, '$.selectedCriticRoles', {
    min: 1, unique: true,
  }).forEach((entry, index) => {
    enumValue(entry, CRITIC_ROLE_IDS, `$.selectedCriticRoles[${index}]`);
  });
  enumValue(value.visualObservationMode, ['available', 'unavailable'], '$.visualObservationMode');
  exact(value.evaluatorSeparation, [
    'generatorActorId', 'criticActorIds', 'independentCriticRequired',
  ], [
    'generatorActorId', 'criticActorIds', 'independentCriticRequired',
  ], '$.evaluatorSeparation');
  safeId(value.evaluatorSeparation.generatorActorId, '$.evaluatorSeparation.generatorActorId');
  stringArray(value.evaluatorSeparation.criticActorIds, '$.evaluatorSeparation.criticActorIds', {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  if (value.evaluatorSeparation.independentCriticRequired !== true) {
    fail('independent-critic-required', '$.evaluatorSeparation.independentCriticRequired');
  }
  if (value.evaluatorSeparation.criticActorIds
    .every((id) => id === value.evaluatorSeparation.generatorActorId)) {
    fail('generator-sole-evaluator', '$.evaluatorSeparation');
  }
  exact(value.policies, [
    'scalarScore', 'criticalVeto', 'contradiction', 'userMayOverrideVeto',
  ], [
    'scalarScore', 'criticalVeto', 'contradiction', 'userMayOverrideVeto',
  ], '$.policies');
  if (value.policies.scalarScore !== 'forbidden') {
    fail('scalar-score-policy', '$.policies.scalarScore');
  }
  if (value.policies.criticalVeto !== 'non-overridable') {
    fail('critical-veto-policy', '$.policies.criticalVeto');
  }
  if (value.policies.contradiction !== 'preserve') {
    fail('contradiction-policy', '$.policies.contradiction');
  }
  if (value.policies.userMayOverrideVeto !== false) {
    fail('veto-override-policy', '$.policies.userMayOverrideVeto');
  }
  exact(value.repairContext, [
    'status', 'previousEvidenceBundleDigest', 'repairPlanDigest',
  ], [
    'status', 'previousEvidenceBundleDigest', 'repairPlanDigest',
  ], '$.repairContext');
  enumValue(value.repairContext.status, ['none', 'repair-iteration'], '$.repairContext.status');
  digest(value.repairContext.previousEvidenceBundleDigest,
    '$.repairContext.previousEvidenceBundleDigest', { allowEmpty: true });
  digest(value.repairContext.repairPlanDigest,
    '$.repairContext.repairPlanDigest', { allowEmpty: true });
  if (value.repairContext.status === 'none'
    && (value.repairContext.previousEvidenceBundleDigest
      || value.repairContext.repairPlanDigest)) {
    fail('repair-context-state', '$.repairContext');
  }
  if (value.repairContext.status === 'repair-iteration'
    && (!value.repairContext.previousEvidenceBundleDigest
      || !value.repairContext.repairPlanDigest)) {
    fail('repair-context-state', '$.repairContext');
  }
  if (value.repairContext.status === 'repair-iteration'
    && value.repairContext.previousEvidenceBundleDigest === value.evidenceBundleDigest) {
    fail('fresh-evidence-required', '$.repairContext.previousEvidenceBundleDigest');
  }
}

export function validateCriticObservationSet(value) {
  exact(value, [
    'schemaVersion', 'observationSetId', 'requestDigest', 'candidateSetDigest',
    'evidenceBundleDigest', 'observations', 'status',
  ], [
    'schemaVersion', 'observationSetId', 'requestDigest', 'candidateSetDigest',
    'evidenceBundleDigest', 'observations', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.observationSetId, '$.observationSetId');
  digest(value.requestDigest, '$.requestDigest');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  digest(value.evidenceBundleDigest, '$.evidenceBundleDigest');
  const keys = new Set();
  const findingIds = new Set();
  array(value.observations, '$.observations', { min: 1, max: 2048 })
    .forEach((entry, index) => {
      validateCriticObservation(entry, `$.observations[${index}]`);
      const key = `${entry.role}:${entry.candidateId}`;
      if (keys.has(key)) {
        fail('critic-candidate-observation-duplicate', `$.observations[${index}]`);
      }
      keys.add(key);
      for (const finding of entry.findings) {
        if (findingIds.has(finding.id)) {
          fail('finding-id-global-duplicate', `$.observations[${index}].findings`);
        }
        findingIds.add(finding.id);
      }
    });
  if (value.status !== 'submitted') fail('observation-set-status', '$.status');
}
