import {
  assertSystemSnapshot,
  intelligenceDigest,
} from './contract.mjs';
import { inspectDevRulesRepository } from './repository.mjs';
import { rankRelevantCapabilities } from './relevance.mjs';
import { loadExperienceFeedback } from './experience-feedback.mjs';

function evidenceId(prefix, value) {
  return `${prefix}-${intelligenceDigest(value).slice(7, 23)}`;
}

function unique(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

export async function assembleSystemSnapshot(root, proposal, options = {}) {
  const observedAt = options.now || proposal.createdAt || new Date().toISOString();
  const repository = await inspectDevRulesRepository(root, {
    commitSha: options.commitSha,
    repository: options.repository,
  });
  const relevantCapabilities = rankRelevantCapabilities(proposal, repository, {
    limit: options.relevanceLimit || 24,
  });
  const relevantModules = new Map(relevantCapabilities.map((entry) => [
    entry.moduleId,
    repository.modules.find((module) => module.id === entry.moduleId),
  ]));
  const activeOwners = unique([...relevantModules.values()].map((module) => module?.owner));
  const dependencies = unique([...relevantModules.values()].flatMap((module) => [
    ...(module?.requiresModules || []).map((id) => `module:${id}`),
    ...(module?.requiresCapabilities || []).map((id) => `capability:${id}`),
  ]));
  const evidence = [];
  for (const module of [...relevantModules.values()].filter(Boolean)) {
    evidence.push({
      id: evidenceId('ev-module', { id: module.id, digest: module.manifestDigest }),
      kind: 'repository-authority',
      ref: `repo:${module.manifestPath}#${module.manifestDigest}`,
      claim: `${module.id} owns ${module.capabilities.join(', ') || 'no canonical capability'} through ${module.owner}.`,
      freshness: 'fresh',
      observedAt,
    });
  }
  evidence.push({
    id: evidenceId('ev-authority', repository.authority),
    kind: 'repository-authority',
    ref: `repo:authority#${repository.authorityDigest}`,
    claim: `Authority snapshot contains ${repository.modules.length} modules, ${repository.rules.files.length} rules, and ${repository.workflows.files.length} workflows.`,
    freshness: 'fresh',
    observedAt,
  });

  let feedback = { relatedDecisions: [], validatedExperience: [], sourceEpisodeIds: [], stateDigest: '' };
  let feedbackError = '';
  try {
    feedback = await loadExperienceFeedback(root, proposal, {
      now: observedAt,
      maxItems: options.historyLimit ?? 8,
    });
  } catch (error) {
    feedbackError = String(error?.message || error);
  }

  const conflicts = repository.duplicateCapabilities.map(({ capability, owners }) => (
    `Duplicate capability owner ${capability}: ${owners.map(({ moduleId }) => moduleId).join(', ')}`
  ));
  const staleSources = [];
  const unknowns = [];
  if (repository.commitSha === 'unavailable') {
    unknowns.push({
      id: 'repository-commit-unavailable',
      question: 'What exact repository commit does this snapshot represent?',
      impact: ['L2', 'L3'].includes(options.activationLevel) ? 'high' : 'medium',
      blocking: ['L2', 'L3'].includes(options.activationLevel),
      resolution: 'Use a Git worktree with a verifiable HEAD; --commit only asserts the expected observed commit.',
    });
  }
  if (repository.commitVerified && repository.authorityWorktreeStatus !== 'clean' && !repository.workingTreeDigest) {
    unknowns.push({ id: 'repository-authority-worktree-unverified',
      question: 'Do the observed authority bytes match the committed source?', impact: 'high',
      blocking: ['L2','L3'].includes(options.activationLevel),
      resolution: 'Review and commit the owned authority delta or restore a verified source; a dirty or unreadable authority status cannot prove commit identity.' });
  }
  for (const module of [...relevantModules.values()].filter((module)=>module && !module.ownerExists)) {
    unknowns.push({ id: `owner-unavailable-${module.id}`, question: `Where is the current canonical owner ${module.owner}?`,
      impact: 'high', blocking: true, resolution: 'Repair or reconcile the missing owner before recommending reuse or extension.' });
  }
  if (!relevantCapabilities.length) {
    unknowns.push({
      id: 'no-relevant-capability-match',
      question: 'Is the absence of a lexical module match a real stable capability gap or only missing terminology?',
      impact: 'high',
      blocking: false,
      resolution: 'Review adjacent owners and gather one concrete scenario before creating a new owner.',
    });
  }
  if (feedbackError) {
    unknowns.push({
      id: 'validated-experience-unavailable',
      question: 'Can the project-local candidate history be read and validated safely?',
      impact: 'medium',
      blocking: ['L2','L3'].includes(options.activationLevel),
      resolution: 'Run intelligence growth-audit and repair candidate-state or artifact integrity before relying on history.',
    });
    staleSources.push('candidate outcome history unavailable');
  }
  if (repository.rules.missing) staleSources.push('rules authority unavailable');
  if (repository.workflows.missing) staleSources.push('workflows authority unavailable');
  const healthSignals = [
    `module-count:${repository.modules.length}`,
    `capability-count:${repository.capabilityOwners.size}`,
    `rule-count:${repository.rules.files.length}`,
    `workflow-count:${repository.workflows.files.length}`,
    `duplicate-capability-owners:${repository.duplicateCapabilities.length}`,
    `missing-module-owners:${repository.modules.filter((module) => !module.ownerExists).length}`,
    `related-decisions:${feedback.relatedDecisions.length}`,
    `validated-experience:${feedback.validatedExperience.length}`,
  ];
  const semanticIdentity = {
    repository: repository.repository,
    commitSha: repository.commitSha,
    authorityDigest: repository.authorityDigest,
    ...(repository.workingTreeDigest ? { workingTreeDigest: repository.workingTreeDigest } : {}),
    proposalId: proposal.proposalId,
    relevantCapabilities,
    conflicts,
    unknowns,
    relatedDecisions: feedback.relatedDecisions,
    validatedExperience: feedback.validatedExperience,
    historyDigest: feedback.stateDigest,
  };
  const snapshot = {
    schemaVersion: 1,
    snapshotId: `snapshot-${intelligenceDigest(semanticIdentity).slice(7, 23)}`,
    createdAt: observedAt,
    repository: repository.repository,
    commitSha: repository.commitSha,
    authorityDigest: repository.authorityDigest,
    ...(repository.workingTreeDigest ? { workingTreeDigest: repository.workingTreeDigest } : {}),
    moduleDigest: repository.authority.moduleDigest,
    ruleDigest: repository.authority.ruleDigest,
    workflowDigest: repository.authority.workflowDigest,
    relevantCapabilities,
    activeOwners,
    dependencies,
    healthSignals,
    relatedDecisions: feedback.relatedDecisions,
    validatedExperience: feedback.validatedExperience,
    evidence,
    staleSources,
    conflicts,
    unknowns,
  };
  assertSystemSnapshot(snapshot);
  return { snapshot, repository };
}
