import {
  assertCandidatePackage,
  assertEvaluation,
  assertKnowledgeIr,
  assertSkillPlan,
  assertSourceSet,
  digestObject,
  portableReferenceIssue,
  stableClone,
  stableJson,
} from './contract.mjs';
import {
  ASSESSMENT_FILES,
  BUNDLE_AUTHORITY,
  IMMUTABLE_CANDIDATE_CONTENT_FILES,
  PRIVATE_CANDIDATE_BUNDLE_RECORD_TYPE,
  PRIVATE_CANDIDATE_BUNDLE_SCHEMA_VERSION,
  PRIVATE_CANDIDATE_FILES,
} from './candidate-constants.mjs';
import {
  fileRecord,
  bundleIdFor,
  deepFreeze,
  json,
  parseJsonFile,
  assertNoSensitiveText,
} from './candidate-helpers.mjs';
import {
  renderKnowledgeReferences,
  renderSkill,
} from './candidate-content.mjs';
import {
  assertExtractionAlignment,
  assertPlanMatchesIr,
  assertSourceAndIrAlignment,
  validateCandidateIdentity,
  validateRightsDecision,
  validateSecurityDecision,
} from './candidate-input.mjs';
import {
  buildCandidateReports,
  candidatePackageFrom,
  evaluationReport,
  manifestFrom,
} from './candidate-reports.mjs';

function buildBundle({
  identity,
  sourceSetId,
  knowledgeIrId,
  skillPlanId,
  candidatePackage,
  files,
  bundleRevision,
}) {
  const sortedFiles = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const bundle = {
    schemaVersion: PRIVATE_CANDIDATE_BUNDLE_SCHEMA_VERSION,
    recordType: PRIVATE_CANDIDATE_BUNDLE_RECORD_TYPE,
    bundleRevision,
    bundleId: bundleIdFor(candidatePackage.candidateId, bundleRevision, sortedFiles),
    identity: stableClone(identity),
    sourceSetId,
    knowledgeIrId,
    skillPlanId,
    candidatePackage: stableClone(candidatePackage),
    files: sortedFiles.map((file) => stableClone(file)),
    authority: { ...BUNDLE_AUTHORITY },
  };
  const issues = validatePrivateCandidateBundle(bundle);
  if (issues.length) {
    throw new Error(`rendered candidate bundle is invalid:\n- ${issues.join('\n- ')}`);
  }
  return deepFreeze(stableClone(bundle));
}

export function renderPrivateCandidateBundle({
  sourceSet,
  extractionRecord = null,
  knowledgeIr,
  skillPlan,
  identity,
  securityDecision = {
    state: 'unknown',
    findings: ['security review has not been completed'],
    generatedExecutableReviewed: false,
  },
  rightsDecision = {
    state: 'unknown',
    allowedLanes: ['private-candidate'],
    findings: ['rights review has not been completed'],
  },
} = {}) {
  assertSourceSet(sourceSet);
  assertKnowledgeIr(knowledgeIr);
  assertSkillPlan(skillPlan);
  validateCandidateIdentity(identity);
  validateSecurityDecision(securityDecision);
  validateRightsDecision(rightsDecision, sourceSet);
  assertSourceAndIrAlignment(sourceSet, knowledgeIr);
  assertExtractionAlignment(extractionRecord, knowledgeIr);
  assertPlanMatchesIr(knowledgeIr, skillPlan);

  const reports = buildCandidateReports({
    sourceSet,
    extractionRecord,
    knowledgeIr,
    securityDecision,
    rightsDecision,
  });
  const immutableFiles = [
    fileRecord('SKILL.md', renderSkill({ identity, knowledgeIr, skillPlan })),
    fileRecord('coverage.json', json(reports.coverage)),
    fileRecord('provenance.json', json(reports.provenance)),
    fileRecord('references/knowledge-units.md', renderKnowledgeReferences(knowledgeIr)),
  ];

  const candidateId = digestObject({
    recordType: 'devrules-private-candidate',
    identity: stableClone(identity),
    sourceSetId: sourceSet.sourceSetId,
    sourceDigests: sourceSet.sources.map((source) => ({
      sourceId: source.sourceId,
      contentDigest: source.contentDigest,
    })),
    knowledgeIrId: knowledgeIr.irId,
    skillPlanId: skillPlan.planId,
    files: immutableFiles.map(({ path, contentDigest }) => ({ path, contentDigest })),
  });

  const { candidatePackage, evaluationSummary } = candidatePackageFrom({
    candidateId,
    sourceSet,
    skillPlan,
    knowledgeIr,
    reports,
    evaluation: null,
    state: 'candidate',
  });
  const manifest = manifestFrom({
    identity,
    sourceSet,
    knowledgeIr,
    skillPlan,
    candidateId,
    state: 'candidate',
  });
  const files = [
    ...immutableFiles,
    fileRecord('security-report.json', json(reports.security)),
    fileRecord('rights-report.json', json(reports.rights)),
    fileRecord('evaluation.json', json(evaluationSummary)),
    fileRecord('manifest.json', json(manifest)),
    fileRecord('candidate-package.json', json(candidatePackage)),
  ];

  return buildBundle({
    identity,
    sourceSetId: sourceSet.sourceSetId,
    knowledgeIrId: knowledgeIr.irId,
    skillPlanId: skillPlan.planId,
    candidatePackage,
    files,
    bundleRevision: 1,
  });
}

export function rebuildPrivateCandidateAssessment({
  bundle,
  candidatePackage,
  evaluation,
} = {}) {
  const existingIssues = validatePrivateCandidateBundle(bundle);
  if (existingIssues.length) {
    throw new Error(`invalid candidate bundle:\n- ${existingIssues.join('\n- ')}`);
  }
  assertCandidatePackage(candidatePackage);
  assertEvaluation(evaluation);
  if (candidatePackage.candidateId !== bundle.candidatePackage.candidateId) {
    throw new Error('assessment cannot change candidateId');
  }
  if (evaluation.candidateId !== candidatePackage.candidateId) {
    throw new Error('evaluation.candidateId does not match candidate package');
  }
  if (!['candidate', 'verified', 'blocked', 'deprecated', 'revoked'].includes(candidatePackage.state)) {
    throw new Error('candidate package state is not materializable in P4');
  }

  const manifest = parseJsonFile(bundle.files, 'manifest.json');
  const evaluationFile = evaluationReport(candidatePackage.candidateId, evaluation);
  const replacements = new Map([
    ['candidate-package.json', json(candidatePackage)],
    ['evaluation.json', json(evaluationFile)],
    ['manifest.json', json({ ...manifest, state: candidatePackage.state })],
  ]);
  const files = bundle.files.map((file) => (
    replacements.has(file.path)
      ? fileRecord(file.path, replacements.get(file.path))
      : stableClone(file)
  ));

  return buildBundle({
    identity: bundle.identity,
    sourceSetId: bundle.sourceSetId,
    knowledgeIrId: bundle.knowledgeIrId,
    skillPlanId: bundle.skillPlanId,
    candidatePackage,
    files,
    bundleRevision: bundle.bundleRevision + 1,
  });
}

export function validatePrivateCandidateBundle(bundle) {
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    return ['bundle must be an object'];
  }
  const issues = [];
  const allowedTop = new Set([
    'schemaVersion',
    'recordType',
    'bundleRevision',
    'bundleId',
    'identity',
    'sourceSetId',
    'knowledgeIrId',
    'skillPlanId',
    'candidatePackage',
    'files',
    'authority',
  ]);
  for (const key of Object.keys(bundle)) {
    if (!allowedTop.has(key)) issues.push(`bundle.${key} is not allowed`);
  }
  if (bundle.schemaVersion !== PRIVATE_CANDIDATE_BUNDLE_SCHEMA_VERSION) {
    issues.push('bundle.schemaVersion is unsupported');
  }
  if (bundle.recordType !== PRIVATE_CANDIDATE_BUNDLE_RECORD_TYPE) {
    issues.push('bundle.recordType is unsupported');
  }
  if (!Number.isSafeInteger(bundle.bundleRevision) || bundle.bundleRevision < 1) {
    issues.push('bundle.bundleRevision must be a positive integer');
  }
  try { validateCandidateIdentity(bundle.identity); } catch (error) { issues.push(error.message); }
  try { assertCandidatePackage(bundle.candidatePackage); } catch (error) { issues.push(error.message); }

  if (!Array.isArray(bundle.files) || bundle.files.length !== PRIVATE_CANDIDATE_FILES.length) {
    issues.push('bundle.files is incomplete');
  } else {
    const seen = new Set();
    for (const [index, file] of bundle.files.entries()) {
      const issue = portableReferenceIssue(file.path);
      if (issue) issues.push(`bundle.files[${index}].path: ${issue}`);
      if (!PRIVATE_CANDIDATE_FILES.includes(file.path)) {
        issues.push(`bundle.files[${index}].path is outside the private candidate contract`);
      }
      if (seen.has(file.path)) issues.push('bundle.files contains duplicate paths');
      seen.add(file.path);
      if (typeof file.content !== 'string') {
        issues.push(`bundle.files[${index}].content must be text`);
      }
      if (file.bytes !== Buffer.byteLength(file.content || '', 'utf8')) {
        issues.push(`bundle.files[${index}].bytes is stale`);
      }
      if (file.contentDigest !== digestObject({ encoding: 'utf-8', content: file.content })) {
        issues.push(`bundle.files[${index}].contentDigest is stale`);
      }
      try {
        assertNoSensitiveText(file.content, `bundle.files[${index}].content`);
      } catch (error) {
        issues.push(error.message);
      }
    }
    for (const required of PRIVATE_CANDIDATE_FILES) {
      if (!seen.has(required)) issues.push(`bundle.files is missing ${required}`);
    }
  }

  let manifest;
  let candidatePackageFile;
  let evaluationFile;
  try { manifest = parseJsonFile(bundle.files || [], 'manifest.json'); } catch (error) { issues.push(error.message); }
  try {
    candidatePackageFile = parseJsonFile(bundle.files || [], 'candidate-package.json');
  } catch (error) {
    issues.push(error.message);
  }
  try { evaluationFile = parseJsonFile(bundle.files || [], 'evaluation.json'); } catch (error) { issues.push(error.message); }

  if (candidatePackageFile && stableJson(candidatePackageFile) !== stableJson(bundle.candidatePackage)) {
    issues.push('candidate-package.json does not match bundle.candidatePackage');
  }
  if (manifest) {
    if (manifest.candidateId !== bundle.candidatePackage?.candidateId) {
      issues.push('manifest candidateId does not match candidate package');
    }
    if (manifest.state !== bundle.candidatePackage?.state) {
      issues.push('manifest state does not match candidate package');
    }
    if (manifest.skillId !== bundle.identity?.skillId) issues.push('manifest skillId does not match identity');
    if (manifest.sourceSetId !== bundle.sourceSetId) issues.push('manifest sourceSetId mismatch');
    if (manifest.irId !== bundle.knowledgeIrId) issues.push('manifest irId mismatch');
    if (manifest.planId !== bundle.skillPlanId) issues.push('manifest planId mismatch');
    if (manifest.maintainedAuthority !== false) issues.push('manifest maintainedAuthority must be false');
    if (manifest.hostProjection !== false) issues.push('manifest hostProjection must be false');
    if (manifest.publicationAuthorized !== false) {
      issues.push('manifest publicationAuthorized must be false');
    }
  }
  if (evaluationFile) {
    if (evaluationFile.candidateId !== bundle.candidatePackage?.candidateId) {
      issues.push('evaluation.json candidateId does not match candidate package');
    }
    if (evaluationFile.state !== bundle.candidatePackage?.evaluation?.state) {
      issues.push('evaluation.json state does not match candidate package');
    }
    if (evaluationFile.baselineCompared !== bundle.candidatePackage?.evaluation?.baselineCompared) {
      issues.push('evaluation.json baselineCompared does not match candidate package');
    }
    if (stableJson(evaluationFile.unknownMetrics) !== stableJson(bundle.candidatePackage?.evaluation?.unknownMetrics)) {
      issues.push('evaluation.json unknownMetrics do not match candidate package');
    }
    if (evaluationFile.evaluation !== null) {
      try { assertEvaluation(evaluationFile.evaluation); } catch (error) { issues.push(error.message); }
    }
  }

  for (const [key, expected] of Object.entries(BUNDLE_AUTHORITY)) {
    if (bundle.authority?.[key] !== expected) {
      issues.push(`bundle.authority.${key} must be false`);
    }
  }
  const expectedBundleId = bundleIdFor(
    bundle.candidatePackage?.candidateId,
    bundle.bundleRevision,
    bundle.files || [],
  );
  if (bundle.bundleId !== expectedBundleId) issues.push('bundle.bundleId is stale');

  const immutablePaths = new Set(IMMUTABLE_CANDIDATE_CONTENT_FILES);
  const assessmentPaths = new Set(ASSESSMENT_FILES);
  for (const file of bundle.files || []) {
    if (!immutablePaths.has(file.path) && !assessmentPaths.has(file.path)) {
      issues.push(`bundle file has no ownership class: ${file.path}`);
    }
  }
  return [...new Set(issues)];
}
