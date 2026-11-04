import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { hostCapabilityRegistry } from '../../../hooks/host-capability-registry.mjs';
import { capabilityLifecycleCatalog } from '../capability-lifecycle-catalog.mjs';
import {
  STUDIED_PI_CAPABILITY_IDS,
  STUDIED_PI_PACKAGE_SOURCES,
} from '../pi-studied-capabilities.mjs';
import { atomicWriteFile } from '../safe-files.mjs';
import { COPY_DIRS, TEMPLATE_SYNC_DIRS } from '../repo-init-assets.mjs';
import { compileModuleCatalog, moduleCatalogInventory } from './catalog.mjs';
import {
  buildHostProjection,
  renderManagedSkillManifest,
  renderPiCompositionFromCatalog,
} from './projection.mjs';

async function text(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

function check(name, ok, detail) {
  return { name, ok: Boolean(ok), detail };
}

function sorted(values) {
  return [...values].sort((left, right) => left.localeCompare(right));
}

function sourcePackageName(source) {
  return String(source).replace(/^npm:/, '').replace(/@\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/, '');
}

function conformancePath(reference) {
  const match = /^(?:test|repo):([^#]+)(?:#.*)?$/.exec(reference);
  return match?.[1] || '';
}

export function capabilityModuleGeneratedArtifacts(catalog) {
  return [
    {
      id: 'pi-composition',
      path: 'hooks/pi-global-extension-index.ts',
      content: renderPiCompositionFromCatalog(catalog),
    },
    {
      id: 'managed-skill-manifest',
      path: 'templates/global-skills/manifest.json',
      content: renderManagedSkillManifest(catalog),
    },
  ];
}

export async function auditCapabilityModules(templateRoot) {
  const root = path.resolve(String(templateRoot || ''));
  const catalog = await compileModuleCatalog(root);
  const inventory = moduleCatalogInventory(catalog);
  const checks = [
    check('module-catalog-contract', catalog.modules.length > 0, `${catalog.modules.length} modules; ${catalog.digest}`),
    check('module-capability-owner-uniqueness', catalog.graph.issues.length === 0, `${catalog.graph.capabilityOwners.size} module-owned capabilities`),
    check('module-catalog-initialization-distribution', COPY_DIRS.includes('modules'), COPY_DIRS.join(', ')),
    check('module-catalog-template-sync', TEMPLATE_SYNC_DIRS.includes('modules'), TEMPLATE_SYNC_DIRS.join(', ')),
  ];

  const piPlan = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
  checks.push(check('pi-module-projection', piPlan.status === 'pass', `${piPlan.files.length} files; ${piPlan.planDigest}; ${piPlan.issues.join(', ') || 'no issues'}`));
  checks.push(check(
    'pi-module-registration-order',
    piPlan.registrations.map(({ service }) => service).join(',')
      === 'computer-use,routing-runtime,project-memory,context-management,goal-kernel,side-inquiry,review-exchange,web-acquisition,governed-orchestration,pi-plugin-management,resident-operator,super-watcher,workflow-liveness',
    piPlan.registrations.map(({ service }) => service).join(' -> '),
  ));

  for (const host of ['codex', 'claude-code', 'cursor']) {
    const plan = buildHostProjection(catalog, { host, channel: 'global-hooks' });
    checks.push(check(`${host}-global-hook-projection`, plan.status === 'pass' && plan.files.length > 0, `${plan.files.length} files; ${plan.issues.join(', ') || 'no issues'}`));
  }

  const registry = hostCapabilityRegistry();
  const lifecycle = capabilityLifecycleCatalog();
  let mappedCapabilities = 0;
  for (const [packageName, expectedCapabilities] of Object.entries(STUDIED_PI_CAPABILITY_IDS)) {
    const source = STUDIED_PI_PACKAGE_SOURCES[packageName];
    const module = catalog.modules.find(({ manifest }) => manifest.origin.source === source.source);
    const label = `studied-${packageName.replace(/[^a-z0-9]+/gi, '-')}`;
    checks.push(check(`${label}-module`, Boolean(module), module?.id || 'missing'));
    if (!module) continue;
    const actualCapabilities = sorted(module.manifest.provides.capabilities.map((identity) => identity.replace(/@1$/, '')));
    checks.push(check(
      `${label}-capabilities`,
      JSON.stringify(actualCapabilities) === JSON.stringify(sorted(expectedCapabilities)),
      actualCapabilities.join(', '),
    ));
    checks.push(check(
      `${label}-source-revision`,
      module.manifest.origin.sourceRevision === source.sourceRevision
        && module.manifest.compatibility.supersedes.includes(`npm:${packageName}`),
      `${module.manifest.origin.source}@${module.manifest.origin.sourceRevision}`,
    ));
    const lifecycleImplementation = lifecycle.implementations.find(({ id }) => id === module.manifest.lifecycle?.implementationId);
    const lifecycleCapabilities = sorted((lifecycleImplementation?.capabilities || []).map(({ identity }) => identity));
    checks.push(check(
      `${label}-lifecycle-link`,
      Boolean(lifecycleImplementation)
        && JSON.stringify(lifecycleCapabilities) === JSON.stringify(sorted(module.manifest.provides.capabilities))
        && lifecycleImplementation.rollback.identity === source.source
        && lifecycleImplementation.rollback.sourceRevision === source.sourceRevision,
      lifecycleImplementation?.id || 'missing',
    ));
    const projection = module.manifest.projections.pi;
    const hostOwnerCurrent = module.manifest.provides.capabilities.every((identity) => {
      const support = registry.hosts.pi.support[identity.replace(/@1$/, '')];
      return support?.mode === 'devrules-adapter'
        && support.adapter?.id === projection.adapterId
        && support.conformance?.status === 'pass'
        && support.conformance?.level === 'E3';
    });
    checks.push(check(`${label}-pi-e3-owner`, hostOwnerCurrent, projection.adapterId));
    mappedCapabilities += expectedCapabilities.length;
  }
  checks.push(check('studied-pi-capability-count', mappedCapabilities === 24, `${mappedCapabilities}/24`));

  const archetypes = new Set(catalog.modules.flatMap(({ manifest }) => manifest.archetypes));
  for (const archetype of ['skill', 'mcp', 'workflow', 'connector']) {
    checks.push(check(`module-archetype-${archetype}`, archetypes.has(archetype), archetypes.has(archetype) ? 'present' : 'missing'));
  }

  for (const module of catalog.modules) {
    for (const reference of module.manifest.conformance.fixtures) {
      const relativePath = conformancePath(reference);
      if (!relativePath) continue;
      const exists = await fs.access(path.join(root, ...relativePath.split('/'))).then(() => true, () => false);
      checks.push(check(`module-fixture-${module.id}-${path.posix.basename(relativePath)}`, exists, relativePath));
    }
  }

  for (const artifact of capabilityModuleGeneratedArtifacts(catalog)) {
    const current = await text(path.join(root, ...artifact.path.split('/')));
    checks.push(check(`generated-${artifact.id}`, current === artifact.content, artifact.path));
  }
  const failed = checks.filter(({ ok }) => !ok);
  return {
    schemaVersion: 1,
    command: 'module audit',
    status: failed.length ? 'fail' : 'pass',
    catalog: inventory,
    checks,
    summary: { passed: checks.length - failed.length, failed: failed.length },
  };
}

async function assertGeneratedTargetSafe(root, relativePath) {
  const target = path.join(root, ...relativePath.split('/'));
  const segments = relativePath.split('/');
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    const state = await fs.lstat(current).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
    if (state?.isSymbolicLink()) throw new Error(`refusing to update generated module artifact through a symbolic link: ${relativePath}`);
    if (!state?.isDirectory()) throw new Error(`generated module artifact parent is unavailable: ${relativePath}`);
  }
  const stat = await fs.lstat(target).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (stat?.isSymbolicLink()) throw new Error(`refusing to update generated module artifact through a symbolic link: ${relativePath}`);
  const parent = await fs.realpath(path.dirname(target));
  const relative = path.relative(root, parent);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`generated module artifact escapes template root: ${relativePath}`);
  return target;
}

export async function compileCapabilityModuleArtifacts(templateRoot, { apply = false } = {}) {
  const root = await fs.realpath(path.resolve(String(templateRoot || '')));
  const catalog = await compileModuleCatalog(root);
  const actions = [];
  for (const artifact of capabilityModuleGeneratedArtifacts(catalog)) {
    const target = await assertGeneratedTargetSafe(root, artifact.path);
    const current = await text(target);
    if (current === artifact.content) continue;
    actions.push({
      kind: current ? 'update' : 'create',
      id: artifact.id,
      path: artifact.path,
      beforeDigest: current ? `sha256:${crypto.createHash('sha256').update(current).digest('hex')}` : null,
      afterDigest: `sha256:${crypto.createHash('sha256').update(artifact.content).digest('hex')}`,
    });
    if (apply) await atomicWriteFile(target, artifact.content);
  }
  return {
    schemaVersion: 1,
    command: 'module compile',
    status: actions.length ? apply ? 'applied' : 'dry-run' : 'current',
    catalogDigest: catalog.digest,
    actions,
  };
}

export function studiedSourcePackage(module) {
  return sourcePackageName(module?.manifest?.origin?.source || '');
}
