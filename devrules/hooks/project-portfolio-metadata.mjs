import fs from 'node:fs';
import path from 'node:path';

import { validateProjectServiceAccounts } from './project-service-account.mjs';

function oneLine(value) {
  const result = String(value || '').trim();
  return result && !/[\r\n]/.test(result) ? result : '';
}

function uniqueOneLine(values) {
  const cleaned = (Array.isArray(values) ? values : []).map(oneLine).filter(Boolean);
  return cleaned.length === values?.length && new Set(cleaned).size === cleaned.length;
}

function isIsoDate(value) {
  return Boolean(oneLine(value)) && Number.isFinite(Date.parse(value));
}

function isRelativeDocumentPath(value) {
  const candidate = oneLine(value).replace(/\\/g, '/');
  return Boolean(candidate) && !path.posix.isAbsolute(candidate)
    && !path.win32.isAbsolute(candidate)
    && !path.posix.normalize(candidate).startsWith('../');
}

function remoteContainsCredentials(value) {
  try {
    const remote = new URL(value);
    return Boolean(remote.password || (/^https?:$/i.test(remote.protocol) && remote.username));
  } catch {
    return /^(?:https?):\/\/[^/@\s]+@/i.test(String(value || ''));
  }
}

export function projectIdentityKey(value) {
  return oneLine(value).normalize('NFKC').toLocaleLowerCase('en-US');
}

export function projectCompactIdentityKey(value) {
  return projectIdentityKey(value).replace(/[^\p{Letter}\p{Number}]+/gu, '');
}

export function projectActiveDeviceId(project = {}) {
  return oneLine(project.activeDeviceId || project.assignedDeviceId);
}

export function projectIdentityValues(project = {}) {
  return [...new Set([
    project.projectId,
    project.displayName,
    ...(Array.isArray(project.aliases) ? project.aliases : []),
    ...(Array.isArray(project.repositoryNames) ? project.repositoryNames : []),
    ...(Array.isArray(project.locations) ? project.locations.flatMap((location) => [
      location?.directoryName,
      location?.repositoryName,
    ]) : []),
  ].map(oneLine).filter(Boolean))];
}

export function matchingProjectRecords(portfolio, value, options = {}) {
  const exact = projectIdentityKey(value);
  const compact = projectCompactIdentityKey(value);
  if (!exact) return [];
  const matches = [];
  for (const record of portfolio?.projects || []) {
    const identities = projectIdentityValues(record.project);
    const matchBasis = identities.some((candidate) => projectIdentityKey(candidate) === exact)
      ? 'identity-exact'
      : options.compact !== false && compact
        && identities.some((candidate) => projectCompactIdentityKey(candidate) === compact)
        ? 'identity-compact'
        : '';
    if (matchBasis) matches.push({ record, matchBasis });
  }
  return matches;
}

export function portableProjectPath(value) {
  return oneLine(value).replace(/\\/g, '/').replace(/\/$/, '');
}

export function comparableProjectPath(value, platform = process.platform) {
  const portable = portableProjectPath(value);
  return ['darwin', 'win32'].includes(platform)
    ? portable.toLocaleLowerCase('en-US')
    : portable;
}

export function locationIdentityKey(location, platform = process.platform) {
  let locationPath = location?.path;
  if (path.isAbsolute(String(locationPath || ''))) {
    try { locationPath = fs.realpathSync.native(locationPath); }
    catch { locationPath = path.resolve(locationPath); }
  }
  return `${oneLine(location?.deviceId)}:${comparableProjectPath(locationPath, platform)}`;
}

export function mergeProjectLocation(locations, incoming, options = {}) {
  const platform = options.platform || process.platform;
  const incomingKey = locationIdentityKey(incoming, platform);
  const next = [];
  let merged = false;
  for (const location of Array.isArray(locations) ? locations : []) {
    if (locationIdentityKey(location, platform) === incomingKey) {
      next.push({ ...location, ...incoming });
      merged = true;
      continue;
    }
    if (incoming.status === 'active' && location.status === 'active') {
      next.push({ ...location, status: 'replica' });
      continue;
    }
    next.push(location);
  }
  if (!merged) next.push(incoming);
  return next.sort((left, right) => (
    left.deviceId.localeCompare(right.deviceId)
    || comparableProjectPath(left.path, platform).localeCompare(comparableProjectPath(right.path, platform))
  ));
}

export function projectOverviewDocumentCandidates() {
  return [
    ['readme', 'README.md'],
    ['agent-guidance', 'AGENTS.md'],
    ['agent-guidance', 'CLAUDE.md'],
    ['design-overview', 'DESIGN.md'],
    ['product-requirements', 'PRD.md'],
    ['documentation-overview', 'docs/README.md'],
    ['documentation-overview', 'docs/overview.md'],
    ['project-truth', 'devrules/memory/project-truth.md'],
    ['project-profile', 'devrules/memory/project-profile.md'],
    ['devrules-entry', 'devrules/always-readme.md'],
  ].map(([kind, relativePath]) => ({ kind, relativePath: path.posix.normalize(relativePath) }));
}

export function validateProjectMetadata(project, prefix, issues) {
  const activeDeviceId = projectActiveDeviceId(project);
  if (project.activeDeviceId != null && oneLine(project.activeDeviceId) !== activeDeviceId) {
    issues.push(`${prefix} activeDeviceId is invalid`);
  }
  if (project.assignedDeviceId != null && oneLine(project.assignedDeviceId) !== activeDeviceId) {
    issues.push(`${prefix} assignedDeviceId must equal activeDeviceId`);
  }
  if (project.repositoryNames != null
    && (!Array.isArray(project.repositoryNames) || !uniqueOneLine(project.repositoryNames))) {
    issues.push(`${prefix} repositoryNames must contain unique one-line values`);
  }
  if (project.overviewDocuments != null && !Array.isArray(project.overviewDocuments)) {
    issues.push(`${prefix} overviewDocuments must be an array`);
  } else if (Array.isArray(project.overviewDocuments)) {
    const documentKeys = new Set();
    for (const [index, document] of project.overviewDocuments.entries()) {
      const documentPrefix = `${prefix} overviewDocuments[${index}]`;
      if (!oneLine(document?.kind)) issues.push(`${documentPrefix}.kind must be one line`);
      if (!isRelativeDocumentPath(document?.relativePath)) {
        issues.push(`${documentPrefix}.relativePath must stay inside the project root`);
      }
      const key = `${oneLine(document?.kind)}:${oneLine(document?.relativePath).replace(/\\/g, '/')}`;
      if (documentKeys.has(key)) issues.push(`${documentPrefix} duplicates another document`);
      documentKeys.add(key);
    }
  }
  validateProjectServiceAccounts(project, prefix, issues);
  for (const [index, location] of (Array.isArray(project.locations) ? project.locations : []).entries()) {
    const locationPrefix = `${prefix} locations[${index}]`;
    for (const field of ['directoryName', 'repositoryName', 'repositoryOwner', 'provider', 'remoteUrl', 'branch']) {
      if (location?.[field] != null && !oneLine(location[field])) {
        issues.push(`${locationPrefix}.${field} must be one line`);
      }
    }
    if (location?.remoteUrl && remoteContainsCredentials(location.remoteUrl)) {
      issues.push(`${locationPrefix}.remoteUrl must not contain credentials`);
    }
    if (location?.lastObservedAt != null && !isIsoDate(location.lastObservedAt)) {
      issues.push(`${locationPrefix}.lastObservedAt must be ISO-8601`);
    }
    if (location?.evidence != null) {
      const evidence = location.evidence;
      if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)
        || !oneLine(evidence.source) || !oneLine(evidence.matchBasis)
        || !isIsoDate(evidence.observedAt)) {
        issues.push(`${locationPrefix}.evidence is invalid`);
      }
    }
  }
}
