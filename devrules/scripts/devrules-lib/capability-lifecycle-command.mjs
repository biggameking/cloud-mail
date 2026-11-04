import fs from 'node:fs/promises';
import path from 'node:path';

import {
  capabilityLifecycleCatalog,
  capabilityLifecycleConformance,
  capabilityLifecycleImplementation,
  validateCapabilityLifecycleCatalog,
} from './capability-lifecycle-catalog.mjs';
import {
  readCapabilityRuntimeAggregate,
  recordCapabilityRuntimeEvent,
} from './capability-lifecycle-observations.mjs';
import {
  adoptionProjectRef,
  canonicalAdoptionRepo,
} from './external-capability-adoption-store.mjs';

const ACTIONS = new Set(['inventory', 'audit', 'observe', 'review', 'help']);

function optionValue(tokens, index, option) {
  const value = tokens[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

export function parseCapabilityLifecycleArgs(argv) {
  const tokens = [...argv];
  const action = tokens[0] && !tokens[0].startsWith('--') ? tokens.shift() : 'help';
  const options = {
    action,
    repo: path.resolve(process.cwd()),
    implementationId: '',
    capability: '',
    input: '',
    dataRoot: '',
    apply: false,
    json: false,
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (['--repo', '--implementation', '--capability', '--input', '--data-root'].includes(token)) {
      const key = {
        '--repo': 'repo',
        '--implementation': 'implementationId',
        '--capability': 'capability',
        '--input': 'input',
        '--data-root': 'dataRoot',
      }[token];
      options[key] = optionValue(tokens, index, token);
      index += 1;
    } else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error(`unknown capability lifecycle option: ${token}`);
  }
  if (!ACTIONS.has(options.action)) throw new Error(`unknown capability lifecycle action: ${options.action}`);
  options.repo = path.resolve(options.repo);
  return options;
}

export function capabilityLifecycleHelp() {
  return `devrules capability lifecycle

Usage:
  devrules capability lifecycle inventory --repo <repo> [--json]
  devrules capability lifecycle audit [--json]
  devrules capability lifecycle observe --repo <repo> --implementation <id> --input <event.json> [--apply] [--json]
  devrules capability lifecycle review --repo <repo> --implementation <id> [--capability <id@version>] [--json]

inventory, audit, and review are read-only. observe is dry-run by default and
stores only content-free daily aggregates in owner-private device state when
--apply is supplied. Runtime identity mismatch is ignored so a legacy package
failure cannot be attributed to its replacement adapter. No command changes
monitored/proven/revise/native-map/retired state: transitions remain edits under
workflows/devrules-evolution-review.md and project/user decision authority.
`;
}

async function inputJson(filePath) {
  const target = path.resolve(String(filePath || ''));
  if (!filePath) throw new Error('observe requires --input <event.json>');
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('runtime event input must be a regular non-symlink file');
  if (stat.size > 32 * 1024) throw new Error('runtime event input exceeds 32 KiB');
  return JSON.parse(await fs.readFile(target, 'utf8'));
}

function localOptions(options, dependencies) {
  return {
    dataRoot: options.dataRoot || dependencies.dataRoot,
    homeDir: dependencies.homeDir,
    catalog: dependencies.catalog,
  };
}

async function repoIdentity(options) {
  const repo = await canonicalAdoptionRepo(options.repo);
  return { repo, projectRef: await adoptionProjectRef(repo) };
}

async function inventory(options, dependencies) {
  const { repo, projectRef } = await repoIdentity(options);
  const catalog = dependencies.catalog || capabilityLifecycleCatalog();
  const implementations = [];
  for (const implementation of catalog.implementations) {
    const observed = await readCapabilityRuntimeAggregate(
      projectRef,
      implementation.id,
      localOptions(options, dependencies),
    );
    implementations.push({
      ...implementation,
      localObservation: {
        status: observed.status,
        privateStateMode: observed.privateStateMode,
        totalCount: Object.values(observed.capabilities).reduce((sum, value) => sum + value.count, 0),
      },
    });
  }
  return {
    schemaVersion: 1,
    command: 'capability lifecycle inventory',
    status: 'report',
    repo,
    projectRef,
    catalogDigest: catalog.digest,
    implementations,
  };
}

async function audit(_options, dependencies) {
  const catalog = dependencies.catalog || capabilityLifecycleCatalog();
  const issues = validateCapabilityLifecycleCatalog(catalog, dependencies.registry);
  return {
    schemaVersion: 1,
    command: 'capability lifecycle audit',
    status: issues.length ? 'fail' : 'pass',
    catalogRevision: catalog.revision,
    catalogDigest: catalog.digest,
    implementationCount: catalog.implementations.length,
    capabilityCount: catalog.implementations.reduce((count, item) => count + item.capabilities.length, 0),
    stateCounts: catalog.implementations
      .flatMap(({ capabilities }) => capabilities)
      .reduce((counts, { state }) => ({ ...counts, [state]: (counts[state] || 0) + 1 }), {}),
    issues,
  };
}

async function observe(options, dependencies) {
  const { projectRef } = await repoIdentity(options);
  const input = await inputJson(options.input);
  if (options.implementationId && input.implementationId !== options.implementationId) {
    throw new Error('--implementation does not match event implementationId');
  }
  if (!options.implementationId) throw new Error('observe requires --implementation <id>');
  return {
    schemaVersion: 1,
    command: 'capability lifecycle observe',
    ...await recordCapabilityRuntimeEvent(projectRef, input, {
      ...localOptions(options, dependencies),
      apply: options.apply,
    }),
  };
}

function assessment(capability, aggregate, conformance, implementation) {
  const support = conformance.capabilities.find(({ capability: definition }) => definition.identity === capability.identity);
  const p1 = aggregate.issueSeverities.p1;
  const correctnessSecurityAuthority = aggregate.issueClasses.correctness
    + aggregate.issueClasses.security
    + aggregate.issueClasses.authority
    + aggregate.issueClasses.privacy;
  const adverse = aggregate.outcomes.fail
    + aggregate.outcomes.partial
    + aggregate.degradations.fallback
    + aggregate.degradations.blocked
    + aggregate.recoveries.failed;
  const privacy = aggregate.privacyEvents.suspected + aggregate.privacyEvents.confirmed;
  let reviewDisposition = 'remain-monitored';
  if (p1 > 0 || privacy > 0 || adverse > 0 || correctnessSecurityAuthority > 0) reviewDisposition = 'revise';
  else if (support?.mode === 'native') reviewDisposition = 'native-map';
  else if (implementation.release.state === 'released' && aggregate.count > 0
    && support?.conformance?.status === 'pass' && support?.conformance?.level === 'E3') {
    reviewDisposition = 'eligible-for-human-proven-review';
  }
  return {
    identity: capability.identity,
    currentState: capability.state,
    technicalConformance: support ? {
      mode: support.mode,
      status: support.conformance.status,
      evidenceLevel: support.conformance.level,
    } : { mode: 'unavailable', status: 'absent', evidenceLevel: 'E0' },
    localAggregate: aggregate,
    localAggregateIsAuthority: false,
    signals: {
      p1Issues: p1,
      adverseOutcomes: adverse,
      privacyEvents: privacy,
      extraCoordination: aggregate.coordinationCount,
      observedTasks: aggregate.count,
    },
    reviewDisposition,
    transitionAuthorized: false,
    gates: {
      proven: [
        'released-implementation-identity',
        'current-e3-conformance',
        'reviewed-real-task-outcome-evidence',
        'no-unresolved-p1-correctness-security-authority-or-privacy-issue',
        'project-user-decision-through-devrules-evolution-review',
      ],
      nativeMap: ['current-host-native-contract-evidence', 'remove-duplicate-runtime-owner'],
      retire: ['replacement-or-obsolescence-evidence', 'rollback-and-owner-reconciliation'],
    },
  };
}

async function review(options, dependencies) {
  if (!options.implementationId) throw new Error('review requires --implementation <id>');
  const { repo, projectRef } = await repoIdentity(options);
  const implementation = capabilityLifecycleImplementation(options.implementationId, dependencies.catalog);
  if (!implementation) throw new Error(`unknown capability implementation: ${options.implementationId}`);
  const observed = await readCapabilityRuntimeAggregate(
    projectRef,
    implementation.id,
    localOptions(options, dependencies),
  );
  const conformance = capabilityLifecycleConformance(implementation.id, dependencies.catalog);
  let selected = implementation.capabilities;
  if (options.capability) {
    selected = selected.filter(({ identity }) => identity === options.capability);
    if (!selected.length) throw new Error(`${options.capability} is not owned by ${implementation.id}`);
  }
  const capabilities = selected.map((capability) => assessment(
    capability,
    observed.capabilities[capability.identity],
    conformance,
    implementation,
  ));
  const dispositions = [...new Set(capabilities.map(({ reviewDisposition }) => reviewDisposition))];
  return {
    schemaVersion: 1,
    command: 'capability lifecycle review',
    status: dispositions.some((value) => value === 'revise') ? 'revise-candidate' : 'monitored',
    repo,
    projectRef,
    implementation: {
      id: implementation.id,
      revision: implementation.revision,
      runtimeIdentity: implementation.runtimeIdentity,
      release: implementation.release,
      monitoring: implementation.monitoring,
      rollback: implementation.rollback,
    },
    capabilities,
    lifecycleCandidate: {
      dispositions,
      status: 'candidate-only',
      transitionAuthorized: false,
      automaticThreshold: null,
      nextLane: 'devrules evolution collect + workflows/devrules-evolution-review.md',
    },
  };
}

function render(result) {
  if (result.command === 'capability lifecycle audit') {
    return `Capability lifecycle catalog: ${result.status} (${result.implementationCount} implementations, ${result.capabilityCount} capabilities)`;
  }
  if (result.command === 'capability lifecycle inventory') {
    return `Capability lifecycle inventory: ${result.implementations.length} implementation(s)`;
  }
  return `${result.command}: ${result.status}`;
}

export async function runCapabilityLifecycleCli(argv, io = {}, dependencies = {}) {
  const out = (text) => io.stdout?.(text);
  const err = (text) => io.stderr?.(text);
  try {
    const options = parseCapabilityLifecycleArgs(argv);
    if (options.action === 'help') {
      out(capabilityLifecycleHelp());
      return { exitCode: 0 };
    }
    const handlers = { inventory, audit, observe, review };
    const result = await handlers[options.action](options, dependencies);
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: result.status === 'fail' ? 1 : 0, result };
  } catch (error) {
    err(`capability lifecycle error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
