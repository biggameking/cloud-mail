import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { A4_GATES, AUTHORITY_CLASSES, EVENT_TYPES, RECEIPT_STATUSES } from './constants.mjs';
import { stableFingerprint } from './format.mjs';

export const DEFAULT_TEMPLATE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

async function readJson(target) {
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`project lifecycle registry must be a regular non-symlink file: ${target}`);
  if (stat.size < 2 || stat.size > 1024 * 1024) throw new Error(`project lifecycle registry exceeds 1 MiB: ${target}`);
  return JSON.parse(await fs.readFile(target, 'utf8'));
}

function cycleErrors(capabilities) {
  const byId = new Map(capabilities.map((item) => [item.id, item]));
  const visiting = new Set();
  const visited = new Set();
  const errors = [];
  function visit(id, chain = []) {
    if (visiting.has(id)) {
      errors.push(`capability dependency cycle: ${[...chain, id].join(' -> ')}`);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    const item = byId.get(id);
    for (const dependency of item?.dependencies || []) visit(dependency, [...chain, id]);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of byId.keys()) visit(id);
  return errors;
}

export async function loadLifecycleRegistry(templateRoot = DEFAULT_TEMPLATE_ROOT) {
  const root = path.resolve(templateRoot);
  const directory = path.join(root, 'registry/project-lifecycle');
  const [capabilityDocument, targetDocument] = await Promise.all([
    readJson(path.join(directory, 'capabilities.json')),
    readJson(path.join(directory, 'targets.json')),
  ]);
  const registry = {
    schemaVersion: 1,
    recordType: 'devrules-project-lifecycle-registry',
    templateRoot: root,
    capabilities: capabilityDocument.capabilities || [],
    targets: targetDocument.targets || [],
    defaultTarget: targetDocument.defaultTarget || '',
  };
  registry.fingerprint = stableFingerprint({
    capabilities: registry.capabilities,
    targets: registry.targets,
    defaultTarget: registry.defaultTarget,
  });
  return registry;
}

export async function validateLifecycleRegistry(registry) {
  const errors = [];
  const warnings = [];
  const capabilities = Array.isArray(registry?.capabilities) ? registry.capabilities : [];
  const targets = Array.isArray(registry?.targets) ? registry.targets : [];
  const capabilityIds = new Set();
  const targetIds = new Set();
  const receiptTypes = new Map();

  for (const capability of capabilities) {
    if (!capability || typeof capability !== 'object' || !capability.id) {
      errors.push('capability must be an object with id');
      continue;
    }
    if (capabilityIds.has(capability.id)) errors.push(`duplicate capability id: ${capability.id}`);
    capabilityIds.add(capability.id);
    if (!capability.owner) errors.push(`${capability.id}: owner is required`);
    if (!capability.workflow) errors.push(`${capability.id}: workflow is required`);
    if (!capability.receiptType) errors.push(`${capability.id}: receiptType is required`);
    if (!Object.hasOwn(AUTHORITY_CLASSES, capability.authorityClass)) {
      errors.push(`${capability.id}: invalid authorityClass ${capability.authorityClass || 'missing'}`);
    }
    if (capability.authorityClass === 'A4' && capability.autoDispatch !== false) {
      errors.push(`${capability.id}: A4 capability must set autoDispatch=false`);
    }
    if (capability.authorityClass === 'A4' && capability.approvalGate !== A4_GATES[capability.id]) {
      errors.push(`${capability.id}: A4 capability must declare its exact approvalGate`);
    }
    if (capability.authorityClass !== 'A4' && capability.approvalGate !== undefined) {
      errors.push(`${capability.id}: only A4 capabilities may declare approvalGate`);
    }
    if (!Number.isInteger(capability.maxUnchangedAttempts) || capability.maxUnchangedAttempts < 1) {
      errors.push(`${capability.id}: maxUnchangedAttempts must be a positive integer`);
    }
    if (!Array.isArray(capability.dependencies)) errors.push(`${capability.id}: dependencies must be an array`);
    if (!Array.isArray(capability.invalidatesOn) || !capability.invalidatesOn.length) {
      errors.push(`${capability.id}: invalidatesOn must be a non-empty array`);
    }
    for (const event of capability.invalidatesOn || []) {
      if (!EVENT_TYPES.has(event)) errors.push(`${capability.id}: invalidatesOn contains unknown event ${event}`);
    }
    if (!Array.isArray(capability.acceptedArtifactRecordTypes) || !capability.acceptedArtifactRecordTypes.length) {
      errors.push(`${capability.id}: acceptedArtifactRecordTypes must be non-empty`);
    }
    const previous = receiptTypes.get(capability.receiptType);
    if (previous && previous !== capability.id) {
      errors.push(`receiptType ${capability.receiptType} has multiple producers: ${previous}, ${capability.id}`);
    }
    receiptTypes.set(capability.receiptType, capability.id);
    if (capability.workflow) {
      const workflowPath = path.join(registry.templateRoot, capability.workflow);
      const stat = await fs.lstat(workflowPath).catch(() => null);
      if (!stat?.isFile() || stat.isSymbolicLink()) errors.push(`${capability.id}: workflow owner missing: ${capability.workflow}`);
    }
  }

  for (const capability of capabilities) {
    for (const dependency of capability.dependencies || []) {
      if (!capabilityIds.has(dependency)) errors.push(`${capability.id}: unknown dependency ${dependency}`);
    }
  }
  errors.push(...cycleErrors(capabilities));

  for (const target of targets) {
    if (!target?.id) {
      errors.push('target must have id');
      continue;
    }
    if (targetIds.has(target.id)) errors.push(`duplicate target id: ${target.id}`);
    targetIds.add(target.id);
    if (!Array.isArray(target.allowedKinds) || !target.allowedKinds.length) {
      errors.push(`${target.id}: allowedKinds must be non-empty`);
    }
    if (!Array.isArray(target.requirements) || !target.requirements.length) {
      errors.push(`${target.id}: requirements must be non-empty`);
    }
    const requirementIds = new Set();
    for (const requirement of target.requirements || []) {
      if (!capabilityIds.has(requirement.capabilityId)) {
        errors.push(`${target.id}: unknown capability ${requirement.capabilityId}`);
      }
      if (requirementIds.has(requirement.capabilityId)) {
        errors.push(`${target.id}: duplicate requirement ${requirement.capabilityId}`);
      }
      requirementIds.add(requirement.capabilityId);
      if (!Array.isArray(requirement.acceptedStatuses) || !requirement.acceptedStatuses.length) {
        errors.push(`${target.id}/${requirement.capabilityId}: acceptedStatuses must be non-empty`);
      }
      for (const status of requirement.acceptedStatuses || []) {
        if (!RECEIPT_STATUSES.has(status)) errors.push(`${target.id}: unknown accepted status ${status}`);
      }
    }
  }
  if (!targetIds.has(registry.defaultTarget)) errors.push(`defaultTarget is unknown: ${registry.defaultTarget}`);

  return {
    schemaVersion: 1,
    recordType: 'devrules-project-lifecycle-registry-validation',
    status: errors.length ? 'fail' : 'pass',
    registryFingerprint: registry?.fingerprint || '',
    capabilityCount: capabilities.length,
    targetCount: targets.length,
    errors,
    warnings,
  };
}

export function capabilityMap(registry) {
  return new Map(registry.capabilities.map((item) => [item.id, item]));
}

export function targetMap(registry) {
  return new Map(registry.targets.map((item) => [item.id, item]));
}

export function resolveTargetClosure(registry, targetId) {
  const target = registry.targets.find((item) => item.id === targetId);
  if (!target) throw new Error(`unknown lifecycle target: ${targetId}`);
  const capabilities = capabilityMap(registry);
  const included = new Set();
  const ordered = [];
  function add(capabilityId) {
    if (included.has(capabilityId)) return;
    const capability = capabilities.get(capabilityId);
    if (!capability) throw new Error(`target ${targetId} references unknown capability ${capabilityId}`);
    for (const dependency of capability.dependencies || []) add(dependency);
    included.add(capabilityId);
    ordered.push(capabilityId);
  }
  for (const requirement of target.requirements) add(requirement.capabilityId);
  return ordered;
}
