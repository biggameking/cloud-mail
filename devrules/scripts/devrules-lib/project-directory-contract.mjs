import path from 'node:path';
import { pathExists, writeTextIfChanged } from './fs-actions.mjs';
import { PROJECT_DIRECTORY_CONTRACT_SCHEMA_VERSION, PROJECT_DIRECTORY_RUNTIME_ROOT, readJson, resolveProjectDirectoryContract, scanProjectDirectoryViolations } from './project-directory-layout.mjs';
import { stableJson } from './project-directory-runtime.mjs';

export { PROJECT_DIRECTORY_CONTRACT_SCHEMA_VERSION, PROJECT_DIRECTORY_CATALOG_SCHEMA_VERSION, PROJECT_DIRECTORY_RUNTIME_ROOT, loadProjectDirectoryCatalog, detectProjectDirectoryProfile, resolveProjectDirectoryContract, guardProjectDirectoryPath, scanProjectDirectoryViolations } from './project-directory-layout.mjs';
export { computeProjectExecutionFingerprint, checkProjectExecutionCache, recordProjectExecutionCache, evaluateDirectoryContractPromotion, recordDirectoryContractObservation, planDirectoryRuntimeGc } from './project-directory-runtime.mjs';

const CONTRACT_PATH = 'devrules/project-directory-contract.json';
const EXTENSION_PATH = 'devrules/project-directory-contract.extend.json';
const MIGRATION_PATH = 'devrules/project-directory-migration-plan.json';
const GUIDE_PATH = 'devrules/project-directory-contract.md';
const RUNTIME_IGNORE_PATH = `${PROJECT_DIRECTORY_RUNTIME_ROOT}/.gitignore`;

function contractMarkdown(contract, violations) {
  const lines = [
    '# Project Directory Contract',
    '',
    `- Catalog: \`${contract.catalogVersion}\``,
    `- Profile: \`${contract.profile}\` (${contract.profileLabel})`,
    `- Runtime root: \`${contract.runtimeRoot}\``,
    `- Project extension: \`${contract.extensionPath}\``,
    '',
    '## Directory ownership',
    '',
    '| Intent | Active roots |',
    '| --- | --- |',
  ];
  for (const [category, value] of Object.entries(contract.roots)) {
    lines.push(`| ${category} | ${(value.active || []).map((root) => `\`${root}\``).join(', ') || 'none'} |`);
  }
  lines.push('', '## Agent rules', '',
    '1. Classify every new file by intent before selecting a path.',
    '2. Run `devrules directory guard --repo <repo> --path <path> --intent <intent> --json` before uncertain writes.',
    '3. Never write through `..`, an absolute path, or a symlink that leaves the repository.',
    '4. Build, report, log, cache, and temporary output must stay in their owned roots.',
    '5. Existing business files are never moved by `devrules apply`; migration remains an explicit reviewed task.',
    '', '## Current migration observations', '');
  if (!violations.length) lines.push('- No root-level transient placement observations.');
  for (const violation of violations) lines.push(`- \`${violation.path}\` → \`${violation.suggestedPath || 'review required'}\` (${violation.kind})`);
  return `${lines.join('\n')}\n`;
}

function comparableManifest(value) {
  const copy = structuredClone(value || {});
  delete copy.updatedAt;
  if (copy.directoryContractProjection) delete copy.directoryContractProjection.appliedAt;
  return copy;
}

async function updateProjectManifest(repo, contract, apply, actions) {
  const manifestPath = path.join(repo, 'devrules/manifest.json');
  const current = await readJson(manifestPath);
  if (!current) return { changed: false, status: 'missing' };
  const next = structuredClone(current);
  next.directoryContractProjection = {
    schemaVersion: PROJECT_DIRECTORY_CONTRACT_SCHEMA_VERSION,
    catalogVersion: contract.catalogVersion,
    profile: contract.profile,
    runtimeRoot: contract.runtimeRoot,
    contractPath: CONTRACT_PATH,
    extensionPath: EXTENSION_PATH,
    appliedAt: current.directoryContractProjection?.appliedAt || new Date().toISOString(),
  };
  if (stableJson(comparableManifest(next)) === stableJson(comparableManifest(current))) {
    actions.push({ action: 'skip', path: manifestPath, reason: 'project directory contract projection already current' });
    return { changed: false, status: 'current' };
  }
  next.updatedAt = new Date().toISOString();
  next.directoryContractProjection.appliedAt = next.updatedAt;
  await writeTextIfChanged(manifestPath, `${JSON.stringify(next, null, 2)}\n`, apply, actions, 'record project directory contract projection');
  return { changed: true, status: apply ? 'applied' : 'planned' };
}

export async function convergeProjectDirectoryContract(repoPath, apply, actions = [], options = {}) {
  const repo = path.resolve(repoPath);
  const hasInstance = await pathExists(path.join(repo, 'devrules/always-readme.md'));
  const plannedInstance = !hasInstance && options.allowPlannedInstance === true && apply !== true;
  if (!hasInstance && !plannedInstance) {
    return { schemaVersion: 1, repo, status: 'skipped', reason: 'no-project-local-devrules-instance', changed: false };
  }
  const contract = await resolveProjectDirectoryContract(repo, options);
  const violations = await scanProjectDirectoryViolations(repo, { ...options, contract });
  const state = {
    schemaVersion: PROJECT_DIRECTORY_CONTRACT_SCHEMA_VERSION,
    catalogVersion: contract.catalogVersion,
    profile: contract.profile,
    profileLabel: contract.profileLabel,
    confidence: contract.confidence,
    runtimeRoot: contract.runtimeRoot,
    roots: contract.roots,
    rootFiles: contract.rootFiles,
    extensionPath: contract.extensionPath,
    exceptions: contract.exceptions,
  };
  const migration = {
    schemaVersion: 1,
    mode: 'plan-only',
    profile: contract.profile,
    violations,
    invariant: 'devrules apply never moves, renames, or deletes business files',
  };
  const start = actions.length;
  await writeTextIfChanged(path.join(repo, CONTRACT_PATH), `${JSON.stringify(state, null, 2)}\n`, apply, actions, 'converge versioned project directory contract');
  await writeTextIfChanged(path.join(repo, MIGRATION_PATH), `${JSON.stringify(migration, null, 2)}\n`, apply, actions, 'record non-destructive project directory migration plan');
  await writeTextIfChanged(path.join(repo, GUIDE_PATH), contractMarkdown(contract, violations), apply, actions, 'project directory contract Agent projection');
  await writeTextIfChanged(path.join(repo, RUNTIME_IGNORE_PATH), '*\n!.gitignore\n', apply, actions, 'keep reusable build and test runtime state project-local');
  const manifest = await updateProjectManifest(repo, contract, apply, actions);
  return {
    schemaVersion: PROJECT_DIRECTORY_CONTRACT_SCHEMA_VERSION,
    repo,
    apply: apply === true,
    plannedInstance,
    status: actions.slice(start).some((item) => item.action === 'write') ? apply ? 'applied' : 'planned' : 'current',
    changed: actions.slice(start).some((item) => item.action === 'write'),
    contract,
    violations,
    manifest,
  };
}
