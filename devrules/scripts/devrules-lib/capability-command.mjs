import {
  HOST_CAPABILITY_EVIDENCE_LEVELS,
  hostCapabilityProfile,
  hostCapabilityRegistry,
  resolveHostCapabilities,
  validateHostCapabilityRegistry,
} from '../../hooks/host-capability-registry.mjs';

function parseArgs(argv) {
  const values = [...argv];
  const action = values[0] && !values[0].startsWith('--') ? values.shift() : 'help';
  const options = { action, host: 'generic', capabilities: [], minimumLevel: 'E1', json: false };
  while (values.length) {
    const token = values.shift();
    if (token === '--host') options.host = values.shift() || '';
    else if (token === '--capability') options.capabilities.push(values.shift() || '');
    else if (token === '--minimum-level') options.minimumLevel = String(values.shift() || '').toUpperCase();
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error(`unknown capability option: ${token}`);
  }
  if (!['resolve', 'profile', 'audit', 'help'].includes(options.action)) {
    throw new Error(`unknown capability action: ${options.action}`);
  }
  if (!options.host) throw new Error('--host requires a value');
  if (options.capabilities.some((value) => !value)) throw new Error('--capability requires a value');
  if (!HOST_CAPABILITY_EVIDENCE_LEVELS.includes(options.minimumLevel)) {
    throw new Error(`--minimum-level must be ${HOST_CAPABILITY_EVIDENCE_LEVELS.join('|')}`);
  }
  return options;
}

function helpText() {
  return `devrules capability

Usage:
  devrules capability resolve --host <host> --capability <id[@version]>... [--minimum-level E0|E1|E2|E3] [--json]
  devrules capability profile --host <host> [--json]
  devrules capability audit [--json]
  devrules capability external resolve|plan ...
  devrules capability sidecar plan|realize|inventory|audit ...
  devrules capability federated resolve ...
  devrules capability adoption candidates|plan|inventory|audit|compare|cutover|observe|review|migrate ...
  devrules capability lifecycle inventory|audit|observe|review ...

resolve returns only the requested capability slice. Unknown IDs and unavailable
capabilities fail closed with an explicit fallback. profile is an explicit cold-path
inspection command and may return the complete declared host profile.
Unqualified “外挂 / sidecar” intent is universal and Git-synchronized; current-device
installation and enablement are handled by capability sidecar realization.
The external protocol validates the complete portable request, adoption, binding,
Adapter, realization, match, invocation-plan, and receipt contract. Its resolve and
plan commands are read-only and never execute an Adapter.
`;
}

function render(result) {
  if (result.command === 'capability resolve') {
    const lines = result.capabilities.map((entry) => (
      `- ${entry.capability.identity}: ${entry.mode} (${entry.conformance.level})`
    ));
    for (const entry of result.unknown) lines.push(`- ${entry.id}@${entry.version}: unknown`);
    return `Capability resolution: ${result.status}\n${lines.join('\n') || '(none)'}`;
  }
  if (result.command === 'capability audit') {
    return `Capability registry: ${result.status} (${result.capabilityCount} capabilities, ${result.hostCount} hosts)`;
  }
  return `Host capability profile: ${result.id} (${Object.keys(result.support).length} declarations)`;
}

export async function runCapabilityCli(argv, io = {}, dependencies = {}) {
  const out = (text) => io.stdout?.(text);
  const err = (text) => io.stderr?.(text);
  try {
    if (argv[0] === 'external') {
      const { runFederatedExternalCapabilityCli } = await import('./federated-external-capability-command.mjs');
      return runFederatedExternalCapabilityCli(argv.slice(1), io, dependencies);
    }
    if (argv[0] === 'federated') {
      const { runFederatedExternalCapabilityCli } = await import('./federated-external-capability.mjs');
      return runFederatedExternalCapabilityCli(argv.slice(1), io, dependencies);
    }
    if (argv[0] === 'sidecar') {
      const { runExternalSidecarCli } = await import('./external-capability-sidecar-command.mjs');
      return runExternalSidecarCli(argv.slice(1), io, dependencies);
    }
    if (argv[0] === 'adoption' && argv[1] === 'candidates') {
      const { runExternalCapabilityProviderCandidatesCli } = await import('./external-capability-provider-command.mjs');
      return runExternalCapabilityProviderCandidatesCli(argv.slice(2), io, dependencies);
    }
    if (argv[0] === 'adoption') {
      const { runExternalCapabilityAdoptionCli } = await import('./external-capability-adoption-command.mjs');
      return runExternalCapabilityAdoptionCli(argv.slice(1), io, dependencies);
    }
    if (argv[0] === 'lifecycle') {
      const { runCapabilityLifecycleCli } = await import('./capability-lifecycle-command.mjs');
      return runCapabilityLifecycleCli(argv.slice(1), io, dependencies);
    }
    const options = parseArgs(argv);
    if (options.action === 'help') {
      out(helpText());
      return { exitCode: 0 };
    }
    let result;
    if (options.action === 'resolve') {
      if (!options.capabilities.length) throw new Error('resolve requires at least one --capability <id>');
      result = resolveHostCapabilities(options.host, options.capabilities, {
        minimumEvidenceLevel: options.minimumLevel,
        sessionRef: dependencies.sessionRef,
        sessionObservation: dependencies.sessionObservation,
      });
    } else if (options.action === 'profile') {
      result = { command: 'capability profile', ...hostCapabilityProfile(options.host) };
    } else {
      const registry = hostCapabilityRegistry();
      const issues = validateHostCapabilityRegistry(registry);
      result = {
        schemaVersion: 1,
        command: 'capability audit',
        status: issues.length ? 'fail' : 'pass',
        registryRevision: registry.revision,
        registryDigest: registry.digest,
        capabilityCount: Object.keys(registry.capabilities).length,
        hostCount: Object.keys(registry.hosts).length,
        issues,
      };
    }
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: ['fail', 'blocked'].includes(result.status) ? 1 : 0, result };
  } catch (error) {
    err(`capability error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}

export { helpText, parseArgs };
