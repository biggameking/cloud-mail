import { assertDesignHubPublicSafe, designHubDigest } from './contract.mjs';
import { DESIGN_ADAPTER_CONTRACT_KINDS, fail, digest } from './adapter-contract-primitives.mjs';
import { validateProductionAdapterRegistry, validateProductionAdapterDescriptor } from './adapter-contract-registry.mjs';
import { validateProjectAdapterSnapshot, validateProjectCompilationRequest, validateProjectCompilationPlan, validateProjectCompilationReceipt } from './adapter-contract-project.mjs';

export { DESIGN_PROJECT_COMPILATION_CAPABILITY, DESIGN_ADAPTER_CONTRACT_KINDS, ADAPTER_TARGETS, ADAPTER_KINDS, ADAPTER_CAPABILITIES, ADAPTER_PREREQUISITES, DesignAdapterContractError } from './adapter-contract-primitives.mjs';

const VALIDATORS = Object.freeze({
  'production-adapter-registry': validateProductionAdapterRegistry,
  'production-adapter-descriptor': (value) => validateProductionAdapterDescriptor(value, '$'),
  'project-adapter-snapshot': validateProjectAdapterSnapshot,
  'project-compilation-request': validateProjectCompilationRequest,
  'project-compilation-plan': validateProjectCompilationPlan,
  'project-compilation-receipt': validateProjectCompilationReceipt,
});

export function validateDesignAdapterContract(kind, value) {
  if (!DESIGN_ADAPTER_CONTRACT_KINDS.includes(kind)) {
    fail('unknown-contract-kind', '$kind');
  }
  assertDesignHubPublicSafe(value);
  VALIDATORS[kind](value);
  return {
    schemaVersion: 1,
    status: 'valid',
    kind,
    digest: designHubDigest(value),
  };
}
