import { DEFAULT_STATE_DIR } from './constants.mjs';
import {
  addReceipt,
  createAdoptionReceipt,
  importCapabilityReceipt,
} from './receipts.mjs';
import { loadLifecycleRegistry, validateLifecycleRegistry } from './registry.mjs';
import { resolveStatePaths, withStateLock } from './state.mjs';
import { baseContext, persistContext, rebuildContextPlan, summary } from './command-context.mjs';
import { eventRecord, option } from './command-options.mjs';

export async function commandValidateRegistry(options) {
  const registry = await loadLifecycleRegistry(option(options, 'templateRoot', 'template-root') || undefined);
  return validateLifecycleRegistry(registry);
}

export async function commandAdopt(repo, options) {
  const execute = async () => {
    const context = await baseContext(repo, options);
    const adoption = createAdoptionReceipt(context.snapshot, context.registry.fingerprint);
    const added = addReceipt(context.receiptIndex, adoption);
    const plan = rebuildContextPlan(context, { receiptIndex: added.index });
    const events = context.state.snapshot
      ? context.events
      : [...context.events, eventRecord('project_adopted', { reason: 'first read-only repository adoption and state initialization' })];
    const result = {
      schemaVersion: 1,
      command: 'project lifecycle adopt',
      status: options.apply ? 'applied' : 'dry-run',
      apply: options.apply === true,
      stateDirectory: context.paths.relative,
      adoptionReceipt: adoption,
      receiptStatus: added.status,
      ...summary({ ...context, plan }),
    };
    if (options.apply) await persistContext(context, { receiptIndex: added.index, plan, events });
    return result;
  };
  const paths = await resolveStatePaths(repo, option(options, 'stateDir', 'state-dir') || DEFAULT_STATE_DIR);
  return options.apply ? withStateLock(paths, execute) : execute();
}

export async function commandStatus(repo, options) {
  const context = await baseContext(repo, options);
  return {
    schemaVersion: 1,
    command: 'project lifecycle status',
    status: context.state.snapshot ? 'observed' : 'unadopted-preview',
    persisted: Boolean(context.state.snapshot),
    stateDirectory: context.paths.relative,
    receiptIntegrityChanges: context.receiptIntegrityChanges,
    receiptReconciliationChanges: context.receiptReconciliationChanges,
    ...summary(context),
    tasks: context.plan.tasks,
  };
}

export async function commandPlan(repo, options) {
  const execute = async () => {
    const context = await baseContext(repo, options);
    if (options.apply) await persistContext(context);
    return {
      schemaVersion: 1,
      command: 'project lifecycle plan',
      status: options.apply ? 'applied' : 'dry-run',
      apply: options.apply === true,
      stateDirectory: context.paths.relative,
      plan: context.plan,
    };
  };
  const paths = await resolveStatePaths(repo, option(options, 'stateDir', 'state-dir') || DEFAULT_STATE_DIR);
  return options.apply ? withStateLock(paths, execute) : execute();
}

export async function commandReconcile(repo, options, explicitEvents = []) {
  const execute = async () => {
    const context = await baseContext(repo, options, explicitEvents);
    if (options.apply) await persistContext(context);
    return {
      schemaVersion: 1,
      command: 'project lifecycle reconcile',
      status: options.apply ? 'applied' : 'dry-run',
      apply: options.apply === true,
      stateDirectory: context.paths.relative,
      events: context.events,
      receiptIntegrityChanges: context.receiptIntegrityChanges,
      receiptReconciliationChanges: context.receiptReconciliationChanges,
      ...summary(context),
    };
  };
  const paths = await resolveStatePaths(repo, option(options, 'stateDir', 'state-dir') || DEFAULT_STATE_DIR);
  return options.apply ? withStateLock(paths, execute) : execute();
}

export async function commandRecord(repo, options) {
  const capabilityId = option(options, 'capability');
  const artifactPath = option(options, 'artifact');
  if (!capabilityId || !artifactPath) throw new Error('record requires --capability <id> and --artifact <repo-relative-json>');
  const execute = async () => {
    const context = await baseContext(repo, options);
    const capability = context.capabilities.get(capabilityId);
    if (!capability) throw new Error(`unknown lifecycle capability: ${capabilityId}`);
    const receipt = await importCapabilityReceipt({
      repo,
      stateRoot: context.paths.root,
      artifactPath,
      capability,
      snapshot: context.snapshot,
      requestedStatus: option(options, 'status'),
      rationale: option(options, 'rationale'),
      decisionRef: option(options, 'decisionRef', 'decision-ref'),
      producerCommand: option(options, 'producerCommand', 'producer-command'),
    });
    const added = addReceipt(context.receiptIndex, receipt);
    const plan = rebuildContextPlan(context, { receiptIndex: added.index });
    const events = [...context.events, eventRecord('specialist_receipt_recorded', {
      reason: `${capabilityId}:${added.status}:${receipt.status}`,
    })];
    if (options.apply) await persistContext(context, { receiptIndex: added.index, plan, events });
    return {
      schemaVersion: 1,
      command: 'project lifecycle record',
      status: options.apply ? added.status : 'dry-run',
      apply: options.apply === true,
      receipt,
      ...summary({ ...context, plan }),
    };
  };
  const paths = await resolveStatePaths(repo, option(options, 'stateDir', 'state-dir') || DEFAULT_STATE_DIR);
  return options.apply ? withStateLock(paths, execute) : execute();
}

export async function commandEvent(repo, options) {
  const type = option(options, 'event', 'type');
  if (!type || !/^[a-z0-9][a-z0-9._-]*$/.test(type)) throw new Error('event requires a lowercase path-safe --event <type>');
  const record = eventRecord(type, { source: 'explicit', reason: option(options, 'reason') });
  return commandReconcile(repo, options, [record]);
}
