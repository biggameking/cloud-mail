import fs from 'node:fs/promises';
import path from 'node:path';

import { normalizeExternalCapabilitySource } from './external-capability-adoption-record.mjs';
import {
  RESOURCE_TYPES,
  adoptionSnapshots,
  adoptionSource,
  canonicalRepo,
  globalSettingsSnapshot,
  packageEntries,
  packageSource,
  parseSource,
  pathExists,
  projectSettingsSnapshot,
  readPackageManifest,
  resourceInventoryFromPackage,
} from './pi-plugin-source-contract.mjs';

async function listObservedResources(repo) {
  const observed = [];
  for (const type of RESOURCE_TYPES) {
    const dir = path.join(repo, '.pi', type);
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === '.gitignore') continue;
        observed.push({
          type,
          path: path.join(dir, entry.name),
          kind: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'symlink' : 'file',
        });
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        observed.push({ type, path: dir, kind: 'unreadable', error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return observed;
}

function expectedRecordResources(entry) {
  const values = Array.isArray(entry?.resources) ? entry.resources : [];
  return values.map((value) => (typeof value === 'string' ? value : value?.kind))
    .filter((value) => RESOURCE_TYPES.includes(value));
}

function piAdoptionEntries(entries) {
  return entries.filter((entry) => !entry?.host || (entry.host === 'pi' && entry.kind === 'package'));
}

function parsedRegistryIdentity(parsed, repo) {
  return normalizeExternalCapabilitySource(parsed.input, repo, { piParsed: parsed }).identity;
}

function attributedResourcePaths(entries, repo) {
  const paths = new Set();
  for (const entry of entries) {
    const candidates = [
      ...(Array.isArray(entry?.resourcePaths) ? entry.resourcePaths : []),
      ...(Array.isArray(entry?.resources) ? entry.resources.filter((value) => typeof value === 'object') : []),
    ];
    for (const candidate of candidates) {
      const value = typeof candidate === 'string' ? candidate : candidate?.path;
      if (typeof value === 'string' && value) paths.add(path.resolve(repo, value));
    }
  }
  return paths;
}

export async function auditPlugins(options, dependencies = {}) {
  options = { ...options, repo: await canonicalRepo(options.repo) };
  const project = await projectSettingsSnapshot(options.repo);
  const global = await globalSettingsSnapshot(dependencies);
  const adoption = await adoptionSnapshots(options.repo);
  const findings = [];
  if (project.error) findings.push({ code: 'project-settings-invalid', severity: 'error', path: project.path, detail: project.error });
  if (global.error) findings.push({ code: 'global-settings-invalid', severity: 'error', path: global.path, detail: global.error });
  if (adoption.legacy.error) findings.push({ code: 'legacy-manifest-invalid', severity: 'error', path: adoption.legacy.path, detail: adoption.legacy.error });
  if (adoption.generic.error) findings.push({ code: 'adoption-registry-invalid', severity: 'error', path: adoption.generic.path, detail: adoption.generic.error });
  if (adoption.legacy.exists && adoption.generic.exists) {
    findings.push({ code: 'dual-adoption-authority', severity: 'error', paths: [adoption.legacy.path, adoption.generic.path] });
  }

  const projectSources = packageEntries(project.value).map(packageSource).filter(Boolean);
  const globalSources = packageEntries(global.value).map(packageSource).filter(Boolean);
  const globalIdentities = new Map();
  for (const source of globalSources) {
    try {
      const parsed = parseSource(source, options.repo, { fromSettings: true });
      globalIdentities.set(parsed.identity, source);
    } catch (error) {
      findings.push({ code: 'invalid-global-source', severity: 'error', source, detail: error instanceof Error ? error.message : String(error) });
    }
  }
  const records = piAdoptionEntries(adoption.entries);
  const recordByIdentity = new Map();
  for (const entry of records) {
    const source = adoptionSource(entry);
    if (!source) continue;
    try {
      const identity = entry?.source?.identity || parsedRegistryIdentity(parseSource(source, options.repo), options.repo);
      recordByIdentity.set(identity, entry);
    } catch (error) {
      findings.push({ code: 'invalid-adoption-source', severity: 'error', source, detail: error instanceof Error ? error.message : String(error) });
    }
  }

  const packages = [];
  const seenIdentities = new Set();
  for (const source of projectSources) {
    try {
      const parsed = parseSource(source, options.repo, { fromSettings: true });
      const registryIdentity = parsedRegistryIdentity(parsed, options.repo);
      seenIdentities.add(registryIdentity);
      const present = await pathExists(parsed.expectedPath);
      const manifest = present ? await readPackageManifest(parsed.expectedPath) : { value: null, error: null };
      const resources = resourceInventoryFromPackage(manifest.value);
      const record = recordByIdentity.get(registryIdentity);
      packages.push({
        source,
        identity: parsed.identity,
        type: parsed.type,
        pinned: parsed.pinned,
        installedPath: parsed.expectedPath,
        present,
        resources,
      });
      if (!present) findings.push({ code: 'missing-package', severity: 'error', source, path: parsed.expectedPath });
      if (manifest.error) findings.push({ code: 'package-manifest-invalid', severity: 'error', source, path: path.join(parsed.expectedPath, 'package.json'), detail: manifest.error });
      if (!record) findings.push({ code: 'unmanaged-observed', severity: 'warning', source, identity: registryIdentity });
      if (!parsed.pinned) findings.push({ code: 'unpinned-source', severity: 'warning', source, type: parsed.type });
      if (globalIdentities.has(parsed.identity)) {
        findings.push({ code: 'global-leakage', severity: 'warning', source, globalSource: globalIdentities.get(parsed.identity), identity: parsed.identity });
      }
      if (record && present) {
        for (const type of expectedRecordResources(record)) {
          if (resources[type].length === 0) {
            findings.push({ code: 'missing-resource', severity: 'error', source, resourceType: type, path: parsed.expectedPath });
          }
        }
      }
    } catch (error) {
      findings.push({ code: 'invalid-project-source', severity: 'error', source, detail: error instanceof Error ? error.message : String(error) });
    }
  }
  for (const [identity, entry] of recordByIdentity) {
    if (!seenIdentities.has(identity)) findings.push({ code: 'adoption-without-settings', severity: 'warning', source: adoptionSource(entry), identity });
  }

  const observedResources = await listObservedResources(options.repo);
  const attributedPaths = attributedResourcePaths(records, options.repo);
  for (const resource of observedResources) {
    if (!attributedPaths.has(path.resolve(resource.path))) {
      findings.push({ code: 'extraneous-resource', severity: 'warning', ...resource, disposition: 'unmanaged-observed; never auto-remove' });
    }
  }
  const errors = findings.filter((finding) => finding.severity === 'error').length;
  const warnings = findings.filter((finding) => finding.severity === 'warning').length;
  const byCode = (code) => findings.filter((finding) => finding.code === code);
  return {
    schemaVersion: 1,
    command: 'pi-plugin audit',
    status: errors ? 'fail' : warnings ? 'degraded' : 'pass',
    repo: options.repo,
    settings: { project: project.path, global: global.path },
    project: projectSources,
    global: globalSources,
    packages,
    resources: observedResources,
    adoption: {
      authority: adoption.authority,
      path: adoption.authority === 'external-capability-adoptions' ? adoption.generic.path : adoption.legacy.path,
      recordCount: records.length,
    },
    findings,
    summary: { errors, warnings },
    missing: [...byCode('missing-package'), ...byCode('missing-resource')],
    extraneous: byCode('extraneous-resource'),
    unmanagedObserved: byCode('unmanaged-observed'),
    globalLeakage: byCode('global-leakage'),
    unpinned: byCode('unpinned-source'),
  };
}
