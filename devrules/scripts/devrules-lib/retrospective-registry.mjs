import path from 'node:path';

import {
  loadProjectPortfolioSync,
  matchingProjectRecords,
  resolveDeviceProfile,
} from '../../hooks/project-portfolio-records.mjs';
import {
  currentRuntimeDeviceId,
  resolvePortfolioSourceRootSync,
} from '../../hooks/project-portfolio-core.mjs';
import { stableRef } from './retrospective-privacy.mjs';

function oneLine(value) {
  const result = String(value || '').trim();
  return result && !/[\r\n]/.test(result) ? result : '';
}

function portablePath(value) {
  const normalized = oneLine(value).normalize('NFKC').replace(/\\/g, '/');
  if (!normalized) return '';
  if (/^[A-Za-z]:\/$/.test(normalized) || normalized === '/') return normalized.toLocaleLowerCase('en-US');
  return normalized.replace(/\/+$/, '').toLocaleLowerCase('en-US');
}

function pathBase(value) {
  const portable = portablePath(value);
  return portable ? path.posix.basename(portable) : '';
}

function candidatePaths(rawPath, resolvedPath) {
  return [...new Set([portablePath(rawPath), portablePath(resolvedPath)].filter(Boolean))];
}

function projectLocationRows(portfolio) {
  return (portfolio?.projects || []).flatMap((record) => (record.project?.locations || []).map((location) => ({
    record,
    location,
    comparablePath: portablePath(location.path),
  }))).filter((row) => row.comparablePath);
}

function strongestPathMatches(rows, candidates) {
  const matches = [];
  for (const row of rows) {
    for (const candidate of candidates) {
      const exact = candidate === row.comparablePath;
      const descendant = candidate.startsWith(`${row.comparablePath}/`);
      if (!exact && !descendant) continue;
      matches.push({
        ...row,
        matchBasis: exact ? 'exact-path' : 'path-ancestor',
        strength: exact ? Number.MAX_SAFE_INTEGER : row.comparablePath.length,
      });
    }
  }
  if (!matches.length) return [];
  const strongest = Math.max(...matches.map((match) => match.strength));
  return matches.filter((match) => match.strength === strongest);
}

function uniqueProjectMatches(matches) {
  const byProject = new Map();
  for (const match of matches) {
    const projectId = oneLine(match.record?.project?.projectId);
    if (!projectId) continue;
    const existing = byProject.get(projectId);
    if (!existing || match.matchBasis === 'exact-path') byProject.set(projectId, match);
  }
  return [...byProject.values()];
}

function identityMatches(portfolio, rawPath, resolvedPath) {
  const names = [...new Set(candidatePaths(rawPath, resolvedPath).map(pathBase).filter(Boolean))];
  const byProject = new Map();
  for (const name of names) {
    for (const match of matchingProjectRecords(portfolio, name, { compact: false })) {
      const projectId = oneLine(match.record?.project?.projectId);
      if (!projectId) continue;
      byProject.set(projectId, { ...match, location: null, matchBasis: match.matchBasis });
    }
  }
  return [...byProject.values()];
}

function matchedDeviceId(match, logicalDeviceId) {
  if (match.location?.deviceId) return oneLine(match.location.deviceId);
  const locations = match.record?.project?.locations || [];
  if (logicalDeviceId && locations.some((location) => location.deviceId === logicalDeviceId)) {
    return logicalDeviceId;
  }
  const deviceIds = [...new Set(locations.map((location) => oneLine(location.deviceId)).filter(Boolean))];
  return deviceIds.length === 1 ? deviceIds[0] : '';
}

function registryResult(match, logicalDeviceId) {
  const project = match.record.project;
  const projectId = oneLine(project.projectId);
  return {
    state: 'matched',
    matchBasis: match.matchBasis,
    projectId,
    projectDisplayName: oneLine(project.displayName) || projectId,
    projectRef: stableRef('portfolio-project', projectId),
    conversationDeviceId: matchedDeviceId(match, logicalDeviceId),
  };
}

export function createRetrospectiveRegistryContext(options = {}) {
  const runtimeDeviceId = oneLine(options.runtimeDeviceId) || currentRuntimeDeviceId(options);
  const sourceRoot = oneLine(options.registryRoot) || resolvePortfolioSourceRootSync(options);
  let portfolio = options.portfolio || null;
  if (!portfolio && sourceRoot) portfolio = loadProjectPortfolioSync(sourceRoot);
  const portfolioStatus = !portfolio
    ? 'unavailable'
    : portfolio.status === 'pass' ? 'pass' : 'invalid';
  const deviceRecord = portfolioStatus === 'pass' ? resolveDeviceProfile(portfolio, runtimeDeviceId) : null;
  const logicalDeviceId = oneLine(deviceRecord?.deviceProfile?.deviceId);
  const deviceBinding = portfolioStatus !== 'pass'
    ? `portfolio-${portfolioStatus}`
    : logicalDeviceId ? 'bound' : 'unbound';
  const rows = portfolioStatus === 'pass' ? projectLocationRows(portfolio) : [];

  const resolveProject = (rawPath, resolvedPath = '') => {
    if (portfolioStatus !== 'pass') {
      return { state: `portfolio-${portfolioStatus}`, matchBasis: '', projectId: '', conversationDeviceId: '' };
    }
    const candidates = candidatePaths(rawPath, resolvedPath);
    const pathMatches = uniqueProjectMatches(strongestPathMatches(rows, candidates));
    if (pathMatches.length === 1) return registryResult(pathMatches[0], logicalDeviceId);
    if (pathMatches.length > 1) {
      return { state: 'ambiguous', matchBasis: 'path', projectId: '', conversationDeviceId: '' };
    }
    const nameMatches = identityMatches(portfolio, rawPath, resolvedPath);
    if (nameMatches.length === 1) return registryResult(nameMatches[0], logicalDeviceId);
    if (nameMatches.length > 1) {
      return { state: 'ambiguous', matchBasis: 'identity-exact', projectId: '', conversationDeviceId: '' };
    }
    return { state: 'unmatched', matchBasis: '', projectId: '', conversationDeviceId: '' };
  };

  return {
    portfolio,
    portfolioStatus,
    sourceRoot,
    runtimeDeviceId,
    runtimeDeviceRef: stableRef('runtime-device', runtimeDeviceId),
    logicalDeviceId,
    deviceBinding,
    knownDeviceIds: portfolioStatus === 'pass'
      ? (portfolio.deviceProfiles || []).map((record) => record.deviceProfile.deviceId).sort()
      : [],
    projectCount: portfolioStatus === 'pass' ? (portfolio.projects || []).length : 0,
    resolveProject,
  };
}

export function retrospectiveRegistryPublicSummary(context) {
  return {
    portfolioStatus: context?.portfolioStatus || 'unavailable',
    deviceBinding: context?.deviceBinding || 'portfolio-unavailable',
    deviceId: context?.logicalDeviceId || context?.runtimeDeviceRef || 'runtime-device-unknown',
    knownDeviceCount: context?.knownDeviceIds?.length || 0,
    projectCount: Number(context?.projectCount || 0),
  };
}
