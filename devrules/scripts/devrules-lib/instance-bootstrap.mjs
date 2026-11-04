import path from 'node:path';

export * from './instance-bootstrap-core.mjs';

import {
  ADOPTION_LEVEL_BY_PROFILE,
} from './repo-config.mjs';
import {
  normalizeRel,
  nowIso,
  pathExists,
  readText,
  writeText,
} from './fs-actions.mjs';
import { INSTALLABLE_MODULES } from './repo-init-assets.mjs';
import {
  assertValidProjectInstanceManifest,
  readProjectInstanceManifest,
} from './project-instance-manifest.mjs';

/**
 * Context fractal is now a baseline project-instance capability rather than a
 * full-profile-only footprint. Keep all other adoption-profile module choices
 * unchanged while making the manifest owner express that invariant directly.
 */
export async function ensureManifest(
  repoPath,
  config,
  configPath,
  entryFileResults,
  sourceRoots,
  semanticModules,
  anchorCandidates,
  stack,
  adoptionProfile,
  observedAdoptionLevel,
  legacyImports,
  syncTemplate,
  apply,
  actions,
  version,
) {
  const manifestPath = path.join(repoPath, 'devrules', 'manifest.json');
  const existing = (await readProjectInstanceManifest(manifestPath)) || {};

  const installedModules = [...INSTALLABLE_MODULES];
  const enabledModules = [
    'core-orchestration',
    ...(adoptionProfile === 'minimal' ? [] : ['core-rules', 'workflow-management', 'memory']),
    ...(adoptionProfile === 'minimal' || config.hooks.enabled === false ? [] : ['hooks']),
    'context-fractal',
  ];
  const manifest = {
    ...existing,
    schemaVersion: 1,
    system: 'devrules',
    devrulesVersion: version,
    initializedAt: existing.initializedAt || nowIso(),
    updatedAt: nowIso(),
    adoptionProfile,
    selectedProfileLevel: ADOPTION_LEVEL_BY_PROFILE[adoptionProfile],
    observedAdoptionLevel,
    maturityLevel: observedAdoptionLevel,
    entryBindings: {
      agents: await pathExists(path.join(repoPath, 'AGENTS.md')),
      claude: await pathExists(path.join(repoPath, 'CLAUDE.md')),
      files: entryFileResults.map((result) => ({
        file: result.file,
        required: result.required,
        exists: result.exists,
        bound: result.bound,
        created: result.created,
      })),
    },
    installedModules,
    enabledModules,
    dormantModules: installedModules.filter((moduleId) => !enabledModules.includes(moduleId)),
    configPath: configPath ? normalizeRel(path.relative(repoPath, configPath)) : 'devrules/config.json',
    configSchemaVersion: config.schemaVersion,
    sourceRoots,
    semanticModules,
    anchorCandidates,
    detectedStack: stack,
    legacyImports,
    templateSyncApplied: syncTemplate,
  };
  const normalizedManifest = assertValidProjectInstanceManifest(manifest, manifestPath);

  const comparableExisting = { ...existing, updatedAt: normalizedManifest.updatedAt };
  if (JSON.stringify(comparableExisting) === JSON.stringify(normalizedManifest)) {
    actions.push({ action: 'skip', path: manifestPath, reason: 'manifest already current' });
    return;
  }

  await writeText(manifestPath, `${JSON.stringify(normalizedManifest, null, 2)}\n`, apply, actions, 'write devrules manifest');
}
