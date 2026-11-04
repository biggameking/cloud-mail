const CAPABILITIES = Object.freeze({
  pi: Object.freeze({
    host: 'pi',
    preTool: Object.freeze({ status: 'integrated', semantics: 'block-before-execution' }),
    compiledGates: Object.freeze({ status: 'integrated', semantics: 'installed-registry-floor-plus-additive-repository-rules' }),
    modelContextOutput: Object.freeze({ status: 'unproven', semantics: 'host-rewrite-not-verified' }),
    telemetryOutput: Object.freeze({ status: 'unproven', semantics: 'host-owned' }),
    persistence: Object.freeze({ status: 'integrated', semantics: 'content-free-append-entry' }),
    controlledCommandOutput: Object.freeze({ status: 'integrated', semantics: 'devrules-safeguard-run-buffer-inspect-release' }),
    limitations: Object.freeze(['output-rewrite-not-proven']),
  }),
  codex: Object.freeze({
    host: 'codex',
    preTool: Object.freeze({ status: 'integrated', semantics: 'pretool-hook-block' }),
    compiledGates: Object.freeze({ status: 'integrated', semantics: 'installed-registry-pretool-block' }),
    modelContextOutput: Object.freeze({ status: 'unproven', semantics: 'posttool-replacement-not-proven' }),
    telemetryOutput: Object.freeze({ status: 'unproven', semantics: 'host-owned' }),
    persistence: Object.freeze({ status: 'bounded', semantics: 'hook-and-workflow-receipts' }),
    controlledCommandOutput: Object.freeze({ status: 'integrated', semantics: 'devrules-safeguard-run-buffer-inspect-release' }),
    limitations: Object.freeze(['output-rewrite-not-proven']),
  }),
  'claude-code': Object.freeze({
    host: 'claude-code',
    preTool: Object.freeze({ status: 'integrated', semantics: 'PreToolUse-deny-adapter' }),
    compiledGates: Object.freeze({ status: 'integrated', semantics: 'installed-registry-PreToolUse-deny' }),
    // Bash output replacement was observed; Read and other structured results
    // were not shown to be replaced by the host, so this stays partial.
    modelContextOutput: Object.freeze({ status: 'partial', semantics: 'PostToolUse-updatedToolOutput-bash-observed-structured-unproven' }),
    telemetryOutput: Object.freeze({ status: 'residual-risk', semantics: 'original-output-recorded-before-PostToolUse' }),
    persistence: Object.freeze({ status: 'bounded', semantics: 'hook-response-only' }),
    controlledCommandOutput: Object.freeze({ status: 'integrated', semantics: 'devrules-safeguard-run-buffer-inspect-release' }),
    limitations: Object.freeze(['telemetry-sees-original-output', 'structured-output-replacement-unproven']),
  }),
  cursor: Object.freeze({
    host: 'cursor',
    preTool: Object.freeze({ status: 'integrated', semantics: 'beforeShell-beforeRead-beforeMCP-failClosed-adapter' }),
    compiledGates: Object.freeze({ status: 'partial', semantics: 'beforeShell-only-no-pre-edit-event' }),
    modelContextOutput: Object.freeze({ status: 'unavailable', semantics: 'after-hooks-are-audit-only' }),
    telemetryOutput: Object.freeze({ status: 'unproven', semantics: 'host-owned' }),
    persistence: Object.freeze({ status: 'bounded', semantics: 'hook-response-only' }),
    controlledCommandOutput: Object.freeze({ status: 'integrated', semantics: 'devrules-safeguard-run-buffer-inspect-release' }),
    limitations: Object.freeze(['no-output-replacement-contract', 'cloud-early-readonly-hooks-not-active', 'compiled-path-gates-not-applied-to-edits']),
  }),
  generic: Object.freeze({
    host: 'generic',
    preTool: Object.freeze({ status: 'unavailable', semantics: 'manual-fail-closed' }),
    compiledGates: Object.freeze({ status: 'unavailable', semantics: 'no-pretool-bridge' }),
    modelContextOutput: Object.freeze({ status: 'unavailable', semantics: 'no-host-contract' }),
    telemetryOutput: Object.freeze({ status: 'unavailable', semantics: 'no-host-contract' }),
    persistence: Object.freeze({ status: 'manual', semantics: 'content-free-contract-only' }),
    controlledCommandOutput: Object.freeze({ status: 'integrated', semantics: 'devrules-safeguard-run-buffer-inspect-release' }),
    limitations: Object.freeze(['no-runtime-event-bridge']),
  }),
});

export const SAFEGUARD_HOST_CAPABILITY_REVISION = 4;

export function safeguardHostCapability(host = 'generic') {
  const key = String(host || 'generic').trim().toLowerCase();
  return CAPABILITIES[key] || CAPABILITIES.generic;
}

export function safeguardHostCoverage(host = 'generic') {
  const capability = safeguardHostCapability(host);
  const protectedSourcePreflight = capability.preTool.status === 'integrated';
  const completeOutputBoundary = capability.modelContextOutput.status === 'integrated'
    && capability.telemetryOutput.status === 'integrated';
  return Object.freeze({
    schemaVersion: 1,
    revision: SAFEGUARD_HOST_CAPABILITY_REVISION,
    host: capability.host,
    status: protectedSourcePreflight && completeOutputBoundary ? 'enforced'
      : protectedSourcePreflight ? 'partial' : 'degraded',
    protectedSourcePreflight,
    completeOutputBoundary,
    controlledCommandOutput: capability.controlledCommandOutput.status === 'integrated',
    compiledGates: capability.compiledGates.status,
    capability,
  });
}

export function safeguardHostMatrix() {
  return Object.freeze(Object.keys(CAPABILITIES).sort().map((host) => safeguardHostCoverage(host)));
}
