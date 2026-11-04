import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertNoKnownSecrets,
  privateProjectIdentity,
  stableRef,
} from './retrospective-privacy.mjs';
import { USER_GOVERNANCE_SIGNAL_CATEGORIES } from './retrospective-signal-rules.mjs';

const PROJECT_CONTEXT_CATEGORIES = USER_GOVERNANCE_SIGNAL_CATEGORIES;

const CATEGORY_PRIORITY = new Map([
  ['user-correction', 0],
  ['external-fact', 1],
  ['causal-constraint', 2],
  ['user-preference', 3],
  ['product-intent', 4],
  ['scope-feedback', 5],
  ['durable-priority', 6],
  ['repeated-manual-work', 7],
]);

async function pathKind(target) {
  try {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink()) return '';
    if (stat.isDirectory()) return 'directory';
    if (stat.isFile()) return 'file';
    return '';
  } catch {
    return '';
  }
}

async function realpathOrResolved(target) {
  try {
    return await fs.realpath(target);
  } catch {
    return path.resolve(target);
  }
}

export async function resolveRetrospectiveProjectPath(rawPath) {
  const value = String(rawPath || '').trim();
  if (!value) return { path: '', kind: 'unknown' };

  const initialKind = await pathKind(value);
  if (!initialKind) {
    const historicalAbsolutePath = path.posix.isAbsolute(value) || path.win32.isAbsolute(value);
    return {
      path: historicalAbsolutePath ? value.replace(/\\/g, '/').replace(/\/+$/, '') : path.resolve(value),
      kind: 'unknown',
    };
  }
  let current = initialKind === 'file'
    ? path.dirname(await realpathOrResolved(value))
    : await realpathOrResolved(value);

  while (true) {
    const gitKind = await pathKind(path.join(current, '.git'));
    if (gitKind === 'directory' || gitKind === 'file') {
      return { path: current, kind: 'git-root' };
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return {
    path: initialKind === 'file'
      ? path.dirname(await realpathOrResolved(value))
      : await realpathOrResolved(value),
    kind: 'directory',
  };
}

export async function retrospectiveProjectIdentity(rawPath, options = {}) {
  const resolved = await resolveRetrospectiveProjectPath(rawPath);
  const includeLabel = options.includeLabel ?? options.includeProjectLabels;
  const fallback = privateProjectIdentity(resolved.path, { includeLabel });
  const registryMatch = options.registryContext?.resolveProject?.(rawPath, resolved.path) || {
    state: 'portfolio-unavailable',
    matchBasis: '',
    projectId: '',
    conversationDeviceId: '',
  };
  if (registryMatch.state === 'matched') {
    return {
      projectRef: registryMatch.projectRef,
      projectLabel: includeLabel === false
        ? registryMatch.projectRef.slice(0, 26)
        : registryMatch.projectDisplayName,
      projectIdentityKind: 'portfolio-project',
      portfolioProjectId: registryMatch.projectId,
      pathProjectRef: fallback.projectRef,
      conversationDeviceId: registryMatch.conversationDeviceId,
      registryMatch: {
        state: registryMatch.state,
        matchBasis: registryMatch.matchBasis,
      },
    };
  }
  return {
    ...fallback,
    projectIdentityKind: resolved.kind,
    portfolioProjectId: '',
    pathProjectRef: fallback.projectRef,
    conversationDeviceId: '',
    registryMatch: {
      state: registryMatch.state,
      matchBasis: registryMatch.matchBasis,
    },
  };
}

export function retrospectiveWorkspaceProjectIdentity(sourceId, workspaceId, options = {}) {
  const hasWorkspace = Boolean(String(workspaceId || '').trim());
  return {
    projectRef: hasWorkspace ? stableRef('project', `${sourceId}:${workspaceId}`) : '',
    projectLabel: '',
    projectIdentityKind: hasWorkspace ? 'workspace-id' : 'unknown',
    portfolioProjectId: '',
    pathProjectRef: '',
    conversationDeviceId: '',
    registryMatch: {
      state: options.registryContext?.portfolioStatus === 'pass'
        ? 'unmatched'
        : `portfolio-${options.registryContext?.portfolioStatus || 'unavailable'}`,
      matchBasis: '',
    },
  };
}

function timestampValue(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizedEvidenceText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function contextSignalRows(sessions) {
  const rows = [];
  for (const session of sessions) {
    if (session.parentSessionId) continue;
    for (const signal of session.signals || []) {
      if (!PROJECT_CONTEXT_CATEGORIES.has(signal.category)) continue;
      if (signal.role !== 'user') continue;
      rows.push({
        evidenceRef: signal.evidenceRef,
        category: signal.category,
        evidenceType: signal.strength === 'direct' ? 'direct' : 'inferred',
        timestamp: signal.timestamp || session.lastAt || '',
        text: signal.text,
        sourceId: session.sourceId,
        sessionRef: stableRef('session', `${session.sourceId}:${session.sessionId}`),
      });
    }
  }
  rows.sort((left, right) => (
    timestampValue(right.timestamp) - timestampValue(left.timestamp)
    || (CATEGORY_PRIORITY.get(left.category) ?? 99) - (CATEGORY_PRIORITY.get(right.category) ?? 99)
    || left.evidenceRef.localeCompare(right.evidenceRef)
  ));

  const seenText = new Set();
  const deduplicated = [];
  for (const row of rows) {
    const textKey = normalizedEvidenceText(row.text);
    if (!textKey || seenText.has(textKey)) continue;
    seenText.add(textKey);
    deduplicated.push(row);
  }
  return deduplicated;
}

function contextLimit(value) {
  const parsed = value === undefined ? 40 : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new Error('--limit must be an integer from 1 to 100');
  }
  return parsed;
}

function contextEpisodeRows(episodes, projectRef) {
  const rows = (Array.isArray(episodes) ? episodes : [])
    .filter((episode) => episode.projectRefs?.includes(projectRef))
    .map((episode) => ({
      episodeId: episode.episodeId,
      problemFingerprint: episode.problemFingerprint,
      category: episode.category,
      theme: episode.theme,
      signature: episode.signature,
      symptom: episode.symptom,
      environment: episode.environment || [],
      causalStatus: episode.causalStatus || 'unresolved',
      rootCause: episode.rootCause || '',
      hypotheses: episode.hypotheses || [],
      recovery: episode.recovery || '',
      betterFirstCheck: episode.betterFirstCheck || '',
      counterexamples: episode.counterexamples || [],
      observedAt: episode.observedAt || '',
      devrulesRuntime: episode.devrulesRuntime || null,
    }))
    .sort((left, right) => timestampValue(right.observedAt) - timestampValue(left.observedAt));
  const seen = new Set();
  return rows.filter((row) => {
    const key = `${row.problemFingerprint}:${row.causalStatus}:${row.rootCause}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function actionableAutomationCandidates(candidates, projectEvidence) {
  const projectEvidenceRefs = new Set(projectEvidence
    .filter((row) => row.category === 'repeated-manual-work')
    .map((row) => row.evidenceRef));
  const terminalLifecycles = new Set(['rejected', 'proven']);
  return (Array.isArray(candidates) ? candidates : [])
    .filter((candidate) => (
      candidate?.category === 'repeated-manual-work'
      && Number(candidate.observationCount || 0) >= 2
      && Number(candidate.currentPeriodCount || 0) > 0
      && candidate.absorption?.action !== 'skip'
      && !terminalLifecycles.has(candidate.lifecycle)
    ))
    .map((candidate) => ({
      candidateId: candidate.candidateId,
      category: candidate.category,
      lifecycle: candidate.lifecycle,
      observationCount: Number(candidate.observationCount || 0),
      currentPeriodCount: Number(candidate.currentPeriodCount || 0),
      familyCount: Number(candidate.familyCount || 0),
      evidenceRefs: (candidate.evidence || [])
        .map((row) => row.evidenceRef)
        .filter((evidenceRef) => projectEvidenceRefs.has(evidenceRef)),
    }))
    .filter((candidate) => candidate.evidenceRefs.length >= 2)
    .sort((left, right) => left.candidateId.localeCompare(right.candidateId));
}

export async function buildRetrospectiveProjectContext(state, options = {}) {
  if (!options.repo) throw new Error('retrospective project-context requires --repo <repo>');
  const identity = await retrospectiveProjectIdentity(options.repo, {
    includeLabel: options.includeProjectLabels !== false,
    registryContext: options.registryContext,
  });
  const limit = contextLimit(options.limit);
  const base = {
    schemaVersion: 2,
    command: 'project-context',
    projectRef: identity.projectRef,
    projectLabel: identity.projectLabel,
    projectIdentityKind: identity.projectIdentityKind,
    repositoryWrite: false,
    automationAuthority: 'candidate-evidence-only',
    lastCompletedRunAt: state.lastCompletedRunAt,
    order: 'newest-first',
    limit,
  };
  const identityLimitations = identity.projectIdentityKind === 'unknown'
    ? ['The requested repository path could not be resolved to an existing file or directory; exact historical matching may be unavailable.']
    : [];

  if (!state.lastCompletedRunAt) {
    return {
      ...base,
      status: 'not-run',
      summary: {
        indexedSessionCount: 0,
        matchedSessionCount: 0,
        totalEvidenceCount: 0,
        returnedEvidenceCount: 0,
        totalExperienceEpisodeCount: 0,
        returnedExperienceEpisodeCount: 0,
        actionableAutomationCandidateCount: 0,
      },
      evidence: [],
      automationCandidates: [],
      experienceEpisodes: [],
      suggestedFirstChecks: [],
      truncated: false,
      limitations: [
        ...identityLimitations,
        'No completed private retrospective index exists. Run `devrules retrospective backfill --apply` before requesting historical project evidence.',
      ],
    };
  }

  const indexedSessions = Object.values(state.sessions || {});
  const matchedSessions = indexedSessions.filter((session) => session.projectRef === identity.projectRef);
  const allEvidence = contextSignalRows(matchedSessions);
  const evidence = allEvidence.slice(0, limit);
  const automationCandidates = actionableAutomationCandidates(state.candidates, evidence);
  const allEpisodes = contextEpisodeRows(state.episodes, identity.projectRef);
  const experienceEpisodes = allEpisodes.slice(0, limit);
  const suggestedFirstChecks = [...new Set(
    experienceEpisodes.map((episode) => episode.betterFirstCheck).filter(Boolean),
  )].slice(0, limit);
  const categoryCounts = {};
  for (const row of allEvidence) {
    categoryCounts[row.category] = (categoryCounts[row.category] || 0) + 1;
  }
  const nonPathSessionCount = indexedSessions.filter((session) => (
    ['unknown', 'workspace-id'].includes(session.projectIdentityKind)
  )).length;
  const limitations = [...identityLimitations];
  if (nonPathSessionCount > 0) {
    limitations.push(
      `${nonPathSessionCount} indexed session unit(s) lack a path-resolvable project identity and are excluded from exact project matching.`,
    );
  }
  if (matchedSessions.length === 0) {
    limitations.push(
      'No indexed session unit matched this exact canonical Git project identity; this does not prove that no historical conversation exists.',
    );
  }

  const result = {
    ...base,
    status: matchedSessions.length > 0 ? 'pass' : 'no-project-evidence',
    summary: {
      indexedSessionCount: indexedSessions.length,
      matchedSessionCount: matchedSessions.length,
      totalEvidenceCount: allEvidence.length,
      returnedEvidenceCount: evidence.length,
      totalExperienceEpisodeCount: allEpisodes.length,
      returnedExperienceEpisodeCount: experienceEpisodes.length,
      actionableAutomationCandidateCount: automationCandidates.length,
      categoryCounts,
    },
    evidence,
    automationCandidates,
    experienceEpisodes,
    suggestedFirstChecks,
    truncated: allEvidence.length > evidence.length || allEpisodes.length > experienceEpisodes.length,
    limitations,
    reconciliationGuidance: 'Treat these redacted excerpts as candidate evidence only. Reconcile selected claims explicitly with current user instructions, approved sources, project-truth.md, and observable project state. Classify authority, verification, scope, freshness, consequence, conflict, and supersession before changing project authority or satisfaction status.',
  };
  const privacyIssues = assertNoKnownSecrets(JSON.stringify(result));
  if (privacyIssues.length > 0) {
    throw new Error(`retrospective project-context privacy gate rejected output: ${privacyIssues.join(', ')}`);
  }
  return result;
}
