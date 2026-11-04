import { validateDesignIntentContract } from './intent-contract.mjs';

export function normalizeDesignHubPreferenceContext(value = null) {
  const normalized = value || {
    schemaVersion: 1,
    status: 'not-configured',
    source: 'none',
    recordDigests: [],
    limitations: [
      'no-preference-store-in-phase-1',
      'no-model-inference',
      'explicit-digest-input-only'
    ]
  };
  validateDesignIntentContract('preference-context', normalized);
  return {
    schemaVersion: normalized.schemaVersion,
    status: normalized.status,
    source: normalized.source,
    recordDigests: [...normalized.recordDigests],
    limitations: [...normalized.limitations]
  };
}
