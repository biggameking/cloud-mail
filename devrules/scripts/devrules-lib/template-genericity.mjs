import path from 'node:path';

import { mergeRegistryAuthorityRecords } from './device-registry.mjs';
import { findGitRepos, isGitRepo } from './repo-discovery.mjs';

function portable(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/$/, '');
}

function identifierTerms(value) {
  return String(value || '')
    .trim()
    .replace(/\.git$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((term) => term.toLowerCase());
}

function pascalCase(terms) {
  return terms.map((term) => `${term.slice(0, 1).toUpperCase()}${term.slice(1)}`).join('');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function identifierAliases(value) {
  const raw = String(value || '').trim().replace(/\.git$/i, '');
  const terms = identifierTerms(raw);
  if (!raw || terms.join('').length < 4) return [];
  const pascal = pascalCase(terms);
  const aliases = new Set([
    raw,
    terms.join(''),
    terms.join('-'),
    terms.join('_'),
    pascal,
    `${pascal.slice(0, 1).toLowerCase()}${pascal.slice(1)}`,
  ]);
  return [...aliases]
    .filter((alias) => alias.replace(/[^A-Za-z0-9]/g, '').length >= 4)
    .sort((left, right) => right.length - left.length || left.localeCompare(right));
}

function lineStarts(content) {
  const starts = [0];
  for (let index = 0; index < content.length; index += 1) {
    if (content.charCodeAt(index) === 10) starts.push(index + 1);
  }
  return starts;
}

function lineNumberAt(starts, offset) {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle] <= offset) low = middle + 1;
    else high = middle - 1;
  }
  return high + 1;
}

function readableContent(file) {
  const content = Buffer.isBuffer(file?.content)
    ? file.content
    : Buffer.from(String(file?.content || ''), 'utf8');
  if (content.includes(0)) return null;
  return content.toString('utf8');
}

function normalizeExemptionPath(value, kind, entryIndex) {
  const raw = String(value || '').trim();
  const portableRaw = raw.replace(/\\/g, '/');
  const normalized = portable(raw).replace(/^\.\//, '');
  const segments = normalized.split('/').filter(Boolean);
  if (!raw || path.isAbsolute(raw) || /^[A-Za-z]:\//.test(normalized)
      || normalized.startsWith('/') || segments.includes('..')) {
    throw new Error(`genericity scoped exemption ${entryIndex} has unsafe ${kind}: ${raw || '<empty>'}`);
  }
  if (/[*?\[\]{}]/.test(normalized)) {
    throw new Error(`genericity scoped exemption ${entryIndex} ${kind} must not use glob syntax: ${raw}`);
  }
  if (kind === 'pathPrefix') return `${normalized.replace(/\/+$/, '')}/`;
  if (portableRaw.endsWith('/')) {
    throw new Error(`genericity scoped exemption ${entryIndex} exact path must not end with /: ${raw}`);
  }
  return normalized;
}

function normalizeScopedIdentifierExemptions(entries) {
  if (entries === undefined) return [];
  if (!Array.isArray(entries)) throw new Error('genericity.scopedIdentifierExemptions must be an array');
  return entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`genericity scoped exemption ${index} must be an object`);
    }
    const allowedKeys = new Set(['identifier', 'reason', 'paths', 'pathPrefixes']);
    const unknownKeys = Object.keys(entry).filter((key) => !allowedKeys.has(key));
    if (unknownKeys.length) {
      throw new Error(`genericity scoped exemption ${index} has unknown field(s): ${unknownKeys.join(', ')}`);
    }
    const identifier = String(entry.identifier || '').trim();
    const reason = String(entry.reason || '').trim();
    const paths = entry.paths ?? [];
    const pathPrefixes = entry.pathPrefixes ?? [];
    if (!identifier || identifierAliases(identifier).length === 0) {
      throw new Error(`genericity scoped exemption ${index} requires a concrete identifier`);
    }
    if (!reason) throw new Error(`genericity scoped exemption ${index} requires a reason`);
    if (!Array.isArray(paths) || !Array.isArray(pathPrefixes)) {
      throw new Error(`genericity scoped exemption ${index} paths and pathPrefixes must be arrays`);
    }
    const normalizedPaths = [...new Set(paths.map((value) => normalizeExemptionPath(value, 'path', index)))];
    const normalizedPrefixes = [...new Set(pathPrefixes
      .map((value) => normalizeExemptionPath(value, 'pathPrefix', index)))];
    if (normalizedPaths.length === 0 && normalizedPrefixes.length === 0) {
      throw new Error(`genericity scoped exemption ${index} requires at least one path or pathPrefix`);
    }
    return {
      identifier,
      identifierKey: identifier.toLowerCase(),
      reason,
      paths: new Set(normalizedPaths),
      pathPrefixes: normalizedPrefixes,
    };
  });
}

function scopedExemptionFor(exemptions, identifier, relPath) {
  const identifierKey = String(identifier || '').toLowerCase();
  const normalizedPath = portable(relPath).replace(/^\.\//, '');
  return exemptions.find((entry) => entry.identifierKey === identifierKey
    && (entry.paths.has(normalizedPath)
      || entry.pathPrefixes.some((prefix) => normalizedPath.startsWith(prefix))));
}

export function inspectManagedTemplatePayloadGenericity(managedFiles, projectIdentifiers, options = {}) {
  const excluded = new Set((options.excludedIdentifiers || []).map((value) => String(value).toLowerCase()));
  const scopedExemptions = normalizeScopedIdentifierExemptions(options.scopedIdentifierExemptions);
  const candidates = [...new Set((projectIdentifiers || []).map((value) => String(value || '').trim()).filter(Boolean))]
    .filter((value) => !excluded.has(value.toLowerCase()))
    .map((identifier) => ({ identifier, aliases: identifierAliases(identifier) }))
    .filter((candidate) => candidate.aliases.length)
    .sort((left, right) => left.identifier.localeCompare(right.identifier));
  const matches = [];
  const exemptedMatches = [];
  let binaryFileCount = 0;

  for (const file of managedFiles || []) {
    const content = readableContent(file);
    if (content === null) {
      binaryFileCount += 1;
      continue;
    }
    const starts = lineStarts(content);
    const seen = new Set();
    for (const candidate of candidates) {
      for (const alias of candidate.aliases) {
        const pattern = new RegExp(`(^|[^A-Za-z0-9])(${escapeRegExp(alias)})(?![A-Za-z0-9])`, 'gm');
        let match;
        while ((match = pattern.exec(content)) !== null) {
          const identifierOffset = match.index + match[1].length;
          if (identifierOffset > 0 && content[identifierOffset - 1] === '.') continue;
          const key = `${candidate.identifier}\0${file.relPath}\0${identifierOffset}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const result = {
            projectIdentifier: candidate.identifier,
            matchedAlias: alias,
            relPath: file.relPath,
            line: lineNumberAt(starts, identifierOffset),
          };
          const exemption = scopedExemptionFor(scopedExemptions, candidate.identifier, file.relPath);
          if (exemption) {
            exemptedMatches.push({
              ...result,
              exemptionIdentifier: exemption.identifier,
              exemptionReason: exemption.reason,
            });
          } else {
            matches.push(result);
          }
        }
      }
    }
  }

  matches.sort((left, right) => left.relPath.localeCompare(right.relPath)
    || left.line - right.line
    || left.projectIdentifier.localeCompare(right.projectIdentifier));
  exemptedMatches.sort((left, right) => left.relPath.localeCompare(right.relPath)
    || left.line - right.line
    || left.projectIdentifier.localeCompare(right.projectIdentifier));
  return {
    schemaVersion: 1,
    status: matches.length ? 'fail' : 'pass',
    candidateCount: candidates.length,
    scannedFileCount: (managedFiles || []).length - binaryFileCount,
    binaryFileCount,
    matches,
    scopedExemptionCount: scopedExemptions.length,
    exemptedMatchCount: exemptedMatches.length,
    exemptedMatches,
  };
}

export async function collectRegisteredProjectIdentifiers(options) {
  const templateRoot = path.resolve(options.templateRoot);
  const sourceRoot = path.resolve(options.sourceRoot || templateRoot);
  const excludedPaths = new Set((options.excludedPaths || [templateRoot, sourceRoot])
    .map((value) => portable(path.resolve(value)).toLowerCase()));
  const identifiers = new Set();
  const unavailableWorkspaceRoots = [];
  const registryLoader = options.registryLoader || (async () =>
    mergeRegistryAuthorityRecords(path.join(templateRoot, 'registry'), null));
  const discoverRepositories = options.discoverRepositories || (async (workspaceRoot) => {
    const root = path.resolve(workspaceRoot);
    const nested = await findGitRepos(root, false);
    return await isGitRepo(root) ? [root, ...nested] : nested;
  });

  const registry = await registryLoader();
  for (const project of registry?.projects?.projects || []) {
    const projectPath = project?.path ? portable(path.resolve(project.path)).toLowerCase() : '';
    if (projectPath && excludedPaths.has(projectPath)) continue;
    if (project?.name) identifiers.add(String(project.name));
    if (project?.path) identifiers.add(path.basename(project.path));
  }

  for (const workspaceRoot of options.workspaceRoots || []) {
    if (!workspaceRoot) continue;
    try {
      for (const repository of await discoverRepositories(workspaceRoot)) {
        const repositoryPath = portable(path.resolve(repository)).toLowerCase();
        if (excludedPaths.has(repositoryPath)) continue;
        identifiers.add(path.basename(repository));
      }
    } catch (error) {
      unavailableWorkspaceRoots.push({
        workspaceRoot: path.resolve(workspaceRoot),
        reason: error?.code || error?.message || 'repository discovery failed',
      });
    }
  }

  return {
    identifiers: [...identifiers].filter(Boolean).sort((left, right) => left.localeCompare(right)),
    unavailableWorkspaceRoots,
  };
}
