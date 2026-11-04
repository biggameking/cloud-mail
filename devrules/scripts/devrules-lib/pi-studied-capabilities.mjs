function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

// Fixed compatibility mapping for the five source-reviewed Pi packages. This
// file contains capability identities only; package surfaces and cutover policy
// remain in the Pi migration adapter.
export const STUDIED_PI_CAPABILITY_IDS = deepFreeze({
  'pi-web-access': ['web.search', 'web.fetch', 'web.check', 'web.retrieve'],
  '@narumitw/pi-btw': [
    'conversation.snapshot', 'conversation.isolated-thread', 'conversation.selective-transfer',
  ],
  '@plannotator/pi-extension': [
    'review.plan-mode', 'review.action-gate', 'review.annotations', 'review.async-recovery', 'review.handoff',
  ],
  '@narumitw/pi-goal': [
    'goal.persistence', 'goal.proof-gate', 'goal.continuation', 'goal.external-wait', 'goal.managed-run',
  ],
  '@quintinshaw/pi-dynamic-workflows': [
    'orchestration.fanout', 'orchestration.pipeline', 'orchestration.structured-result',
    'orchestration.budget', 'orchestration.journal', 'orchestration.isolation', 'orchestration.background',
  ],
});

// Fixed source identities are compatibility evidence shared by migration,
// rollback, and lifecycle reporting. Operational cutover policy does not live
// here, so consumers cannot gain package-mutation authority from this table.
export const STUDIED_PI_PACKAGE_SOURCES = deepFreeze({
  'pi-web-access': {
    source: 'npm:pi-web-access@0.24.0',
    sourceRevision: '3b875f574840eebae39e5fede0d99a5f7c71f482',
  },
  '@narumitw/pi-btw': {
    source: 'npm:@narumitw/pi-btw@0.54.1',
    sourceRevision: '854a742e0b8e0f79a5c30b30d4bb9783322390ef',
  },
  '@plannotator/pi-extension': {
    source: 'npm:@plannotator/pi-extension@0.27.4',
    sourceRevision: '2a22e5805aac6296ce925a3aa2e629d8f01c9d76',
  },
  '@narumitw/pi-goal': {
    source: 'npm:@narumitw/pi-goal@0.52.1',
    sourceRevision: '854a742e0b8e0f79a5c30b30d4bb9783322390ef',
  },
  '@quintinshaw/pi-dynamic-workflows': {
    source: 'npm:@quintinshaw/pi-dynamic-workflows@3.7.0',
    sourceRevision: 'fad6ef36990394621b08b245b16d355ccdfcc175',
  },
});
