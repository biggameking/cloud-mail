import fs from 'node:fs/promises';
import path from 'node:path';

import {
  capabilityMap,
  loadLifecycleRegistry,
  validateLifecycleRegistry,
} from './registry.mjs';
import { resolveStatePaths } from './state.mjs';

export async function runCoreSelftest(harness) {
  const {
    project,
    templateRoot,
    check,
    equal,
    rejects,
    git,
    command,
    commit,
    writeArtifact,
  } = harness;

  const initialCommit = await harness.setup();
  const registry = await loadLifecycleRegistry(templateRoot);
  const registryAudit = await validateLifecycleRegistry(registry);
  equal(registryAudit.status, 'pass', registryAudit.errors.join('; '));
  equal(registryAudit.capabilityCount, 12, 'capability registry count');
  equal(registryAudit.targetCount, 6, 'target registry count');
  const productionCapability = capabilityMap(registry).get('apple.store-release');
  equal(productionCapability.authorityClass, 'A4', 'production release remains protected');
  equal(productionCapability.autoDispatch, false, 'A4 is never automatically dispatched');

  const dryAdopt = await command('adopt');
  equal(dryAdopt.status, 'dry-run', 'adopt defaults to dry-run');
  const statePaths = await resolveStatePaths(project);
  await rejects(fs.access(statePaths.snapshot));

  const adopted = await command('adopt', { apply: true });
  equal(adopted.status, 'applied', 'adopt writes only under explicit apply');
  check((await fs.lstat(statePaths.authority)).isFile(), 'atomic state authority persisted');
  check((await fs.lstat(statePaths.snapshot)).isFile(), 'snapshot projection persisted');
  check((await fs.lstat(statePaths.receipts)).isFile(), 'receipt index projection persisted');
  const status1 = await command('status');
  equal(status1.persisted, true, 'status sees adopted state');
  equal(status1.dimensions.product_definition.status, 'in_progress', 'PRD presence is not completion');
  equal(status1.dimensions.engineering.status, 'in_progress', 'source presence is not completion');
  equal(status1.dimensions.quality_reliability.status, 'in_progress', 'test presence is not completion');
  check(!Object.values(status1.dimensions).some((item) => item.status === 'evidence_ready'), 'scan alone never creates completion evidence');
  check(status1.nextTaskIds.includes('lifecycle:product.lifecycle-assessment'), 'lifecycle assessment is the next owner');

  const firstAdvance = await command('advance', { apply: true, limit: 1 });
  equal(firstAdvance.status, 'dispatched', 'advance writes one bounded dispatch');
  equal(firstAdvance.selectedTaskIds[0], 'lifecycle:product.lifecycle-assessment', 'correct first dispatch');
  const secondAdvance = await command('advance', { apply: true, limit: 1 });
  equal(secondAdvance.status, 'no-progress-blocked', 'unchanged attempt fuse blocks repeated dispatch');

  const lifecycleArtifact = await writeArtifact('lifecycle-assessment', {
    schemaVersion: 1,
    recordType: 'project-lifecycle-assessment-receipt',
    status: 'passed',
    sourceCommit: initialCommit,
    observedOutcome: 'Scope and next phase were reconciled.',
  });
  const lifecycleRecord = await command('record', {
    apply: true,
    capability: 'product.lifecycle-assessment',
    artifact: lifecycleArtifact,
    producerCommand: 'agent workflow product-development-lifecycle',
  });
  equal(lifecycleRecord.status, 'added', 'specialist receipt imports');
  equal(lifecycleRecord.receipt.binding.sourceCompatibilityMode, 'ancestor-with-control-plane-only-diff', 'evidence-only commits do not invalidate product binding');
  const duplicateRecord = await command('record', {
    apply: true,
    capability: 'product.lifecycle-assessment',
    artifact: lifecycleArtifact,
    producerCommand: 'agent workflow product-development-lifecycle',
  });
  equal(duplicateRecord.status, 'unchanged', 'same evidence import is idempotent');

  const releasePlan = await command('plan', { apply: true, target: 'software.release-candidate' });
  equal(releasePlan.plan.status, 'actionable', 'release candidate target compiles gaps');
  check(releasePlan.plan.nextTaskIds.includes('lifecycle:product.acceptance'), 'product acceptance is scheduled');
  check(releasePlan.plan.nextTaskIds.includes('lifecycle:repository.full-audit'), 'full audit is scheduled independently');

  const selfReference = path.join(statePaths.root, 'self-reference.json');
  await fs.writeFile(selfReference, JSON.stringify({ recordType: 'devrules-release-assurance-receipt', track: 'product-acceptance', status: 'passed' }));
  await rejects(command('record', {
    apply: true,
    capability: 'product.acceptance',
    artifact: '.devrules/project-lifecycle/self-reference.json',
  }), /cannot be the lifecycle state/);

  const acceptanceSource = git(['rev-parse', 'HEAD']);
  const acceptanceArtifact = await writeArtifact('product-acceptance', {
    schemaVersion: 1,
    recordType: 'devrules-release-assurance-receipt',
    track: 'product-acceptance',
    status: 'passed',
    candidate: { sourceCommit: acceptanceSource },
  });
  await command('record', { apply: true, capability: 'product.acceptance', artifact: acceptanceArtifact });
  const auditSource = git(['rev-parse', 'HEAD']);
  const auditArtifact = await writeArtifact('full-audit', {
    schemaVersion: 1,
    recordType: 'devrules-release-assurance-receipt',
    track: 'full-repository-audit',
    status: 'passed',
    candidate: { sourceCommit: auditSource },
  });
  await command('record', { apply: true, capability: 'repository.full-audit', artifact: auditArtifact });
  const completeCandidate = await command('status');
  equal(completeCandidate.complete, true, 'accepted product and full audit complete local candidate target');
  equal(completeCandidate.dimensions.engineering.status, 'evidence_ready', 'full audit elevates engineering dimension');

  await fs.mkdir(path.join(project, 'docs/marketing'), { recursive: true });
  await fs.writeFile(path.join(project, 'docs/marketing/readme.md'), '# marketing note\n');
  await commit('docs: add marketing note');
  const marketingReconcile = await command('reconcile', { apply: true });
  check(marketingReconcile.events.some((item) => item.type === 'release_material_changed'), 'release material event derived');
  equal(marketingReconcile.complete, true, 'unrelated release material does not invalidate local candidate evidence');

  await fs.writeFile(path.join(project, 'src/app.js'), 'export const ready = true;\n');
  await commit('feat: change implementation');
  const sourceReconcile = await command('reconcile', { apply: true });
  check(sourceReconcile.events.some((item) => item.type === 'implementation_changed'), 'implementation event derived');
  equal(sourceReconcile.complete, false, 'implementation change invalidates affected receipts');
  check(sourceReconcile.nextTaskIds.includes('lifecycle:product.lifecycle-assessment'), 'lifecycle must be reassessed after implementation change');

  return { registry, statePaths };
}
