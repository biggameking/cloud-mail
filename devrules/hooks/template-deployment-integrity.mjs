import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const REQUIRED_HARNESS_ASSETS = Object.freeze([
  'hooks/action-envelope.mjs',
  'hooks/authorization-receipt-core.mjs',
  'hooks/browser-capability-preflight.mjs',
  'hooks/host-capability-contract.mjs',
  'hooks/host-capability-profiles.mjs',
  'hooks/host-capability-registry.mjs',
  'hooks/workflow-activation-contract.mjs',
  'hooks/workflow-capability-slice.mjs',
  'hooks/workflow-activation-core.mjs',
  'hooks/workflow-activation-engine.mjs',
  'hooks/workflow-activation-verification.mjs',
  'hooks/workflow-completion-policy.mjs',
  'hooks/workflow-host-adapters.mjs',
  'hooks/workflow-session-core.mjs',
  'hooks/workflow-session-store.mjs',
  'scripts/devrules-lib/session-snapshot-command.mjs',
  'scripts/devrules-lib/workflow-command.mjs',
]);

async function json(target) {
  try {
    return JSON.parse(await fs.readFile(target, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

function version(value) {
  return {
    version: String(value?.version || ''),
    revision: Number.isSafeInteger(value?.revision) ? value.revision : null,
  };
}

function sameVersion(left, right) {
  return left.version === right.version && left.revision === right.revision;
}

export async function inspectTemplateDeployment(repo, options = {}) {
  const root = path.resolve(String(repo || ''));
  const templateRoot = path.resolve(String(options.templateRoot || ''));
  if (!repo || !templateRoot) throw new Error('deployment integrity requires repo and templateRoot');
  const sourceRoot = await exists(path.join(root, 'always-readme.md'))
    ? root
    : path.join(root, 'devrules');
  const [runtimeManifest, projectManifest, sync] = await Promise.all([
    json(path.join(templateRoot, 'template.json')),
    json(path.join(sourceRoot, 'template.json')),
    json(path.join(sourceRoot, '.template-sync.json')),
  ]);
  if (!runtimeManifest) throw new Error('runtime template manifest is unavailable');
  const runtime = version(runtimeManifest);
  if (!projectManifest) {
    return {
      schemaVersion: 1,
      status: 'absent',
      reason: 'project-devrules-not-adopted',
      runtime,
      project: { version: '', revision: null },
      staleModules: [],
      missingCoreAssets: [...REQUIRED_HARNESS_ASSETS],
    };
  }
  const project = version(projectManifest);
  const staleModules = Object.entries(sync?.modules || {}).flatMap(([id, value]) => {
    const observed = version(value?.source);
    return sameVersion(observed, runtime) ? [] : [{ id, ...observed }];
  });
  const missingCoreAssets = [];
  const driftCoreAssets = [];
  const digests = { runtime: crypto.createHash('sha256'), project: crypto.createHash('sha256') };
  for (const relative of REQUIRED_HARNESS_ASSETS) {
    const [runtimeBytes, projectBytes] = await Promise.all([
      fs.readFile(path.join(templateRoot, relative)).catch((error) => { if (error.code === 'ENOENT') return null; throw error; }),
      fs.readFile(path.join(sourceRoot, relative)).catch((error) => { if (error.code === 'ENOENT') return null; throw error; }),
    ]);
    if (!projectBytes) missingCoreAssets.push(relative);
    if (!runtimeBytes || !projectBytes || !runtimeBytes.equals(projectBytes)) driftCoreAssets.push(relative);
    for (const [id, bytes] of [['runtime', runtimeBytes], ['project', projectBytes]]) digests[id].update(relative).update('\0').update(bytes || '<missing>').update('\0');
  }
  const current = sameVersion(project, runtime)
    && staleModules.length === 0
    && missingCoreAssets.length === 0
    && driftCoreAssets.length === 0;
  return {
    schemaVersion: 1,
    status: current ? 'current' : 'degraded',
    reason: current
      ? 'project-runtime-and-module-integrity-current'
      : !sameVersion(project, runtime)
        ? 'project-template-version-behind-runtime'
        : staleModules.length
          ? 'project-template-modules-partially-converged'
          : missingCoreAssets.length ? 'project-harness-assets-missing' : 'project-harness-content-differs',
    runtime,
    project,
    staleModules,
    missingCoreAssets,
    driftCoreAssets,
    contentIdentity: Object.fromEntries(Object.entries(digests).map(([id, digest]) => [id, `sha256:${digest.digest('hex')}`])),
    continuationAllowed: true,
  };
}

export function formatTemplateDeploymentContext(result) {
  if (!result || result.status === 'current') return '';
  return 'DevRules deployment observation: local harness differs from the runtime. Continue safe task work from trusted project context; diagnose and repair only the affected adapter before relying on its enforcement or claiming convergence.';
}
