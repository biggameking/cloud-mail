import {
  CAPABILITIES,
  HOST_CAPABILITY_REGISTRY_REVISION,
  conformance,
} from './host-capability-contract.mjs';
import { DOMAIN_CONTRACTS, LEGACY_WORKFLOW_CAPABILITY_MAP } from './host-capability-definitions.mjs';

function supported(mode, adapterId, evidence, {
  level = 'E1', requiredEvents = [], limitations = [], verifiedAt = '2026-08-20',
} = {}) {
  return {
    mode,
    adapter: { id: adapterId, version: 1 },
    requiredEvents: [...requiredEvents],
    limitations: [...limitations],
    conformance: conformance('pass', level, evidence, verifiedAt),
  };
}

function candidate(adapterId, limitations = ['runtime-conformance-probe-required']) {
  return {
    mode: 'degraded',
    adapter: { id: adapterId, version: 1 },
    requiredEvents: [],
    limitations: [...limitations],
    conformance: conformance('pending', 'E0'),
  };
}

function hostProfile(id, metadata, legacyCapabilities, evidence, options = {}) {
  const support = {};
  for (const legacyId of legacyCapabilities) {
    const capabilityId = LEGACY_WORKFLOW_CAPABILITY_MAP[legacyId];
    const definition = CAPABILITIES[capabilityId];
    const requiredEvent = definition.anyEvent.find((event) => metadata.events.includes(event));
    support[capabilityId] = supported('devrules-adapter', `devrules/routing/${id}`, evidence, {
      level: options.legacyEvidenceLevel || 'E1',
      requiredEvents: requiredEvent ? [requiredEvent] : [],
    });
  }
  return { id, ...metadata, legacyCapabilityOrder: [...legacyCapabilities], support };
}

const PROFILE_FIXTURE = ['test:scripts/workflow-activation-selftest.mjs#host-profile-matrix'];
export const HOSTS = {
  generic: hostProfile('generic', {
    tier: 0,
    adapterStatus: 'reference',
    limitations: ['no-host-specific-event-bridge', 'no-completion-gate'],
    events: ['onPrompt'],
  }, ['context-injection', 'receipt-verification'], PROFILE_FIXTURE),
  codex: hostProfile('codex', {
    tier: 2,
    adapterStatus: 'integrated',
    limitations: ['no-tool-dispatch'],
    events: ['onSessionStart', 'onPrompt', 'onBeforeTool', 'onAfterTool', 'onTurnEnd', 'injectContext'],
  }, ['prompt-routing', 'context-injection', 'path-routing', 'receipt-verification', 'completion-gate'], [
    'test:scripts/global-devrules-selftest.mjs#codex-hooks',
    'test:scripts/workflow-session-selftest.mjs#completion-gate',
  ], { legacyEvidenceLevel: 'E2' }),
  'claude-code': hostProfile('claude-code', {
    tier: 1,
    adapterStatus: 'integrated',
    limitations: ['no-tool-dispatch', 'no-completion-gate'],
    events: ['onSessionStart', 'onPrompt', 'onAfterTool', 'onTurnEnd', 'injectContext'],
  }, ['prompt-routing', 'context-injection', 'path-routing', 'receipt-verification'], [
    'test:scripts/global-devrules-selftest.mjs#claude-code-hooks',
  ], { legacyEvidenceLevel: 'E2' }),
  cursor: hostProfile('cursor', {
    tier: 1,
    adapterStatus: 'integrated',
    limitations: ['no-prompt-routing-hook', 'no-tool-dispatch', 'no-completion-gate'],
    events: ['onSessionStart', 'onPrompt', 'onAfterTool', 'onTurnEnd', 'injectContext'],
  }, ['context-injection', 'path-routing', 'receipt-verification'], [
    'test:scripts/global-devrules-selftest.mjs#cursor-hooks',
  ], { legacyEvidenceLevel: 'E2' }),
  pi: hostProfile('pi', {
    tier: 3,
    adapterStatus: 'integrated',
    limitations: ['no-completion-gate'],
    events: ['onSessionStart', 'onPrompt', 'onBeforeTool', 'onAfterTool', 'onTurnEnd', 'onAgentSettled', 'injectContext', 'appendReceipt'],
  }, [
    'prompt-routing', 'context-injection', 'path-routing', 'command-routing', 'turn-routing',
    'sticky-context', 'skill-dispatch', 'receipt-verification',
  ], [
    'test:scripts/pi-global-routing-extension-selftest.mjs',
    'test:scripts/pi-routing-fast-match-selftest.mjs',
  ], { legacyEvidenceLevel: 'E2' }),
};

HOSTS.hermes = hostProfile('hermes', {
  tier: 1,
  adapterStatus: 'integrated',
  limitations: [
    'explicit-plugin-install-and-native-enable-required',
    'real-hermes-lifecycle-conformance-pending',
    'no-tool-dispatch', 'no-receipt-verification', 'no-completion-gate',
    'no-devrules-supervision-runner', 'native-tools-are-not-sandboxed',
  ],
  events: ['onPrompt', 'injectContext'],
}, ['prompt-routing', 'context-injection'], [
  'test:integrations/hermes-host/selftest.mjs',
], { legacyEvidenceLevel: 'E1' });
for (const support of Object.values(HOSTS.hermes.support)) support.conformance.verifiedAt = '2026-09-06';

// WorkBuddy (Tencent) command hooks share the Claude Code hook protocol
// byte-for-byte: same event names, same stdin/stdout JSON contract, same
// matcher semantics, same exit-code meaning. The two host-specific differences
// are the config location (~/.workbuddy/settings.json, WORKBUDDY_CONFIG_DIR)
// and the absence of an `args` array on a command handler, so the adapter is a
// projection of the claude-code runtime rather than a copy of it.
HOSTS.workbuddy = hostProfile('workbuddy', {
  tier: 1,
  adapterStatus: 'integrated',
  limitations: [
    'no-tool-dispatch',
    'no-completion-gate',
    'interim-bridge-projects-the-claude-code-runtime-hook',
    'host-identity-is-parameterized-but-liveness-core-is-not-yet-host-native',
  ],
  events: ['onSessionStart', 'onPrompt', 'onAfterTool', 'onTurnEnd', 'injectContext'],
}, ['prompt-routing', 'context-injection', 'path-routing', 'receipt-verification'], [
  'test:integrations/workbuddy-host/selftest.mjs',
], { legacyEvidenceLevel: 'E2' });
for (const support of Object.values(HOSTS.workbuddy.support)) support.conformance.verifiedAt = '2026-09-23';

// WorkBuddy exposes the same turn-end signal surface as Claude Code
// (`Stop` carries `stop_hook_active` plus `last_assistant_message`, verified on
// device), so ordinary-workflow liveness projects onto it unchanged.
HOSTS.workbuddy.support['workflow.continuation'] = supported(
  'devrules-adapter',
  'devrules/workflow-liveness/workbuddy',
  ['test:integrations/workbuddy-host/selftest.mjs'],
  {
    level: 'E2',
    requiredEvents: ['onPrompt', 'onTurnEnd'],
    verifiedAt: '2026-09-23',
    limitations: [
      'ordinary-continuation-awaits-hidden-native-channel',
      'no-background-runner',
      'completion-receipt-is-host-visible-but-self-attested',
      'wait-evidence-is-structured-but-self-attested',
    ],
  },
);

HOSTS.codex.support['workflow.continuation'] = supported(
  'devrules-adapter', 'devrules/workflow-liveness/codex', [
    'test:scripts/codex-workflow-liveness-hook-selftest.mjs',
    'test:scripts/workflow-liveness-module-selftest.mjs',
  ], { level: 'E2', requiredEvents: ['onPrompt', 'onTurnEnd', 'onBeforeTool'], verifiedAt: '2026-10-07',
    limitations: ['native-goal-owns-scheduling-no-hook-wakeup', 'private-receipts-remain-self-attested', 'native-goal-state-and-limits-remain-host-owned', 'ordinary-continuation-awaits-hidden-native-channel', 'stop-emits-no-visible-continuation', 'goal-fuse-cannot-call-host-goal-api'] },
);

HOSTS['claude-code'].support['workflow.continuation'] = supported(
  'devrules-adapter',
  'devrules/workflow-liveness/claude-code',
  [
    'test:scripts/workflow-liveness-selftest.mjs',
    'test:scripts/claude-code-workflow-liveness-hook-selftest.mjs',
  ],
  {
    level: 'E2',
    requiredEvents: ['onPrompt', 'onTurnEnd'],
    verifiedAt: '2026-09-05',
    limitations: [
      'claude-code-native-eight-stop-continuation-cap-also-applies',
      'ordinary-continuation-awaits-hidden-native-channel',
      'completion-receipt-is-host-visible-but-self-attested',
      'no-background-runner',
    ],
  },
);
HOSTS.cursor.support['workflow.continuation'] = supported(
  'devrules-adapter',
  'devrules/workflow-liveness/cursor',
  [
    'test:scripts/workflow-liveness-selftest.mjs',
    'test:scripts/cursor-workflow-liveness-hook-selftest.mjs',
  ],
  {
    level: 'E2',
    requiredEvents: ['onPrompt', 'onTurnEnd'],
    verifiedAt: '2026-09-04',
    limitations: ['cursor-native-loop-limit-also-applies', 'completion-receipt-is-host-visible-but-self-attested', 'ordinary-continuation-awaits-hidden-native-channel'],
  },
);
HOSTS.pi.support['workflow.continuation'] = supported(
  'devrules-adapter',
  'devrules/workflow-liveness/pi',
  [
    'test:scripts/workflow-liveness-selftest.mjs',
    'test:scripts/pi-workflow-liveness-selftest.mjs',
    'test:scripts/pi-workflow-liveness-runtime-smoke.mjs',
  ],
  {
    level: 'E2',
    requiredEvents: ['onPrompt', 'onTurnEnd', 'onAgentSettled'],
    verifiedAt: '2026-10-07',
    limitations: ['ordinary-workflow-only', 'durable-goal-retains-precedence', 'no-background-runner', 'requires-native-agent-before-settle-pi-v1', 'windows-live-run-unverified'],
  },
);

for (const id of ['windsurf', 'droid', 'antigravity', 'grok', 'opencode', 'future-agent']) {
  HOSTS[id] = hostProfile(id, {
    tier: 0,
    adapterStatus: 'entry-only',
    limitations: id === 'future-agent'
      ? ['capabilities-must-be-negotiated', 'no-completion-gate']
      : ['no-runtime-event-bridge', 'no-receipt-verification', 'no-completion-gate'],
    events: ['injectContext'],
  }, ['context-injection'], PROFILE_FIXTURE);
}

for (const id of ['web.search', 'web.fetch', 'web.check', 'web.retrieve', 'review.plan-mode', 'review.annotations']) {
  HOSTS.codex.support[id] = candidate('host-native/codex');
}
for (const id of ['goal.persistence', 'goal.proof-gate', 'goal.continuation', 'goal.external-wait', 'goal.managed-run']) {
  HOSTS.codex.support[id] = candidate('host-native/codex');
}
const CODEX_NATIVE_GOAL_EVIDENCE = [
  'test:scripts/codex-goal-native-compatibility-selftest.mjs',
];
HOSTS.codex.support['goal.persistence'] = supported('native', 'host-native/codex', CODEX_NATIVE_GOAL_EVIDENCE, {
  level: 'E2',
  verifiedAt: '2026-08-24',
  limitations: ['host-owned-goal-state', 'no-devrules-strict-state-bridge'],
});
HOSTS.codex.support['goal.continuation'] = candidate('host-native/codex', [
  'host-owned-continuation',
  'no-devrules-ticket-readback',
  'no-observable-latest-user-alignment-gate',
  'no-observable-acceptance-progress-circuit-breaker',
  'no-observable-human-presence-suspension',
  'incident-2026-09-01-long-running-no-progress-continuation',
]);
HOSTS.codex.support['conversation.context-management'] = candidate('host-native/codex', [
  'native-compaction-retained', 'game-production-task-packet-hook-supported',
  'session-resume-and-compact-rehydration-supported', 'no-devrules-transcript-rewrite',
  'full-context-management-conformance-remains-unprobed',
]);
for (const id of Object.keys(DOMAIN_CONTRACTS).filter((value) => value.startsWith('orchestration.'))) {
  HOSTS.codex.support[id] = candidate('host-native/codex');
  HOSTS['claude-code'].support[id] = candidate('host-native/claude-code', [
    'native-subset-does-not-meet-complete-capability-contract',
  ]);
}
const NATIVE_ORCHESTRATION_MAPPING_EVIDENCE = ['test:scripts/native-orchestration-mapping-selftest.mjs'];
HOSTS.codex.support['orchestration.fanout'] = supported('native', 'host-native/codex', NATIVE_ORCHESTRATION_MAPPING_EVIDENCE, {
  level: 'E2',
  limitations: ['main-task-collects-worker-results', 'token-use-multiplies-across-workers'],
});
HOSTS.codex.support['orchestration.isolation'] = supported('native', 'host-native/codex', NATIVE_ORCHESTRATION_MAPPING_EVIDENCE, {
  level: 'E2',
  limitations: ['worktree-selection-is-explicit', 'native-worktree-lifecycle-remains-host-owned'],
});
HOSTS.codex.support['orchestration.background'] = supported('native', 'host-native/codex', NATIVE_ORCHESTRATION_MAPPING_EVIDENCE, {
  level: 'E2',
  limitations: ['host-task-identity-and-controls', 'no-devrules-journal-claim'],
});
HOSTS['claude-code'].support['orchestration.fanout'] = supported('native', 'host-native/claude-code', NATIVE_ORCHESTRATION_MAPPING_EVIDENCE, {
  level: 'E2',
  limitations: ['host-runtime-caps-apply', 'token-use-multiplies-across-workers'],
});
HOSTS['claude-code'].support['orchestration.structured-result'] = supported('native', 'host-native/claude-code', NATIVE_ORCHESTRATION_MAPPING_EVIDENCE, {
  level: 'E2',
  limitations: ['workflow-script-owns-schema-and-synthesis', 'acceptance-owner-remains-devrules-governance'],
});
HOSTS['claude-code'].support['orchestration.isolation'] = supported('native', 'host-native/claude-code', NATIVE_ORCHESTRATION_MAPPING_EVIDENCE, {
  level: 'E2',
  limitations: ['workflow-must-explicitly-request-isolated-copies', 'native-worktree-lifecycle-remains-host-owned'],
});
HOSTS['claude-code'].support['orchestration.background'] = supported('native', 'host-native/claude-code', NATIVE_ORCHESTRATION_MAPPING_EVIDENCE, {
  level: 'E2',
  limitations: ['same-session-progress-control', 'subagents-inherit-native-permission-rules'],
});
for (const id of ['goal.persistence', 'goal.proof-gate', 'goal.continuation']) {
  HOSTS.pi.support[id] = supported('devrules-adapter', 'devrules/goal-kernel', [
    'test:scripts/goal-kernel-selftest.mjs',
    'test:scripts/goal-kernel-generative-selftest.mjs',
    'test:scripts/pi-global-goal-extension-selftest.mjs',
  ], { level: 'E3', requiredEvents: ['onTurnEnd'] });
}
HOSTS.pi.support['watcher.mission-supervision'] = supported('devrules-adapter', 'devrules/super-watcher', [
  'test:scripts/super-watcher-selftest.mjs',
  'test:scripts/pi-super-watcher-selftest.mjs',
], {
  level: 'E3',
  verifiedAt: '2026-09-05',
  limitations: ['execution-remains-adapter-owned', 'explicit-mission-mutations-only', 'device-private-state'],
});
HOSTS.codex.support['watcher.mission-supervision'] = candidate('host-native/codex', [
  'cli-surface-only', 'native-goal-retains-authority',
]);
HOSTS.pi.support['resident.supervision'] = supported('devrules-adapter', 'devrules/resident-operator', [
  'test:scripts/resident-operator-selftest.mjs',
  'test:scripts/resident-operator-agent-selftest.mjs',
  'test:scripts/resident-operator-runtime-smoke.mjs',
], {
  level: 'E2',
  verifiedAt: '2026-09-29',
  requiredEvents: ['onSessionStart'],
  limitations: [
    'pi-projection-provides-the-presence-heartbeat-only',
    'adoption-executes-through-the-cli-goal-runner',
    'goal-only-adoption',
    'scheduler-installation-requires-explicit-ensure-agent',
  ],
});
HOSTS.codex.support['resident.supervision'] = candidate('host-native/codex', [
  'adapter-not-implemented', 'cli-entry-reserved',
]);
for (const id of ['conversation.snapshot', 'conversation.isolated-thread', 'conversation.selective-transfer']) {
  HOSTS.pi.support[id] = supported('devrules-adapter', 'devrules/side-inquiry', [
    'test:scripts/side-inquiry-kernel-selftest.mjs',
    'test:scripts/pi-side-inquiry-extension-selftest.mjs',
    'test:scripts/pi-side-inquiry-runtime-smoke.mjs',
  ], {
    level: 'E3',
    requiredEvents: ['onSessionStart'],
    limitations: ['ephemeral-session-retention', 'no-mutating-tools', 'explicit-editor-transfer-only'],
  });
}
HOSTS.pi.support['conversation.context-management'] = supported('devrules-adapter', 'devrules/context-management', [
  'test:scripts/context-management-selftest.mjs',
  'test:scripts/context-evaluation-selftest.mjs',
  'test:scripts/game-context-packet-selftest.mjs',
  'test:scripts/pi-context-management-extension-selftest.mjs',
  'test:scripts/pi-context-management-runtime-smoke.mjs',
], {
  level: 'E3',
  verifiedAt: '2026-08-25',
  requiredEvents: ['onSessionStart', 'onPrompt', 'onAgentSettled', 'injectContext'],
  limitations: ['native-overflow-compaction-retained', 'game-packet-specialization-is-game-production-only'],
});
HOSTS.pi.support['memory.project'] = supported('devrules-adapter', 'devrules/project-memory', [
  'test:scripts/project-memory-selftest.mjs',
  'test:scripts/game-production-memory-selftest.mjs',
  'test:scripts/game-context-packet-selftest.mjs',
  'test:scripts/pi-project-memory-extension-selftest.mjs',
  'test:scripts/pi-context-management-runtime-smoke.mjs',
], {
  level: 'E3',
  verifiedAt: '2026-08-25',
  requiredEvents: ['onPrompt', 'injectContext'],
  limitations: ['device-private-candidates', 'game-production-domain-candidates-remain-candidate-only', 'no-automatic-truth-promotion'],
});
HOSTS.pi.support['goal.external-wait'] = supported('devrules-adapter', 'devrules/goal-kernel', [
  'test:scripts/goal-wait-managed-run-selftest.mjs#absolute-deadline-single-flight',
  'test:scripts/pi-goal-advanced-selftest.mjs#reload-external-wake-fork',
  'test:scripts/pi-goal-runner-selftest.mjs#waiting-no-launch',
], { level: 'E3', requiredEvents: ['onSessionStart', 'onTurnEnd'] });
HOSTS.pi.support['goal.managed-run'] = supported('devrules-adapter', 'devrules/goal-kernel', [
  'test:scripts/goal-wait-managed-run-selftest.mjs#managed-run-proof-isolation',
  'test:scripts/pi-goal-advanced-selftest.mjs#managed-run-collision',
], {
  level: 'E3',
  requiredEvents: ['onTurnEnd'],
  limitations: ['default-disabled', 'explicit-user-enable-required', 'run-summary-is-not-proof'],
});
for (const id of ['review.plan-mode', 'review.action-gate', 'review.annotations', 'review.async-recovery', 'review.handoff']) {
  HOSTS.pi.support[id] = supported('devrules-adapter', 'devrules/review-exchange', [
    'test:scripts/review-exchange-kernel-selftest.mjs',
    'test:scripts/review-exchange-cli-selftest.mjs',
    'test:scripts/pi-review-exchange-extension-selftest.mjs',
    'test:scripts/pi-review-exchange-runtime-smoke.mjs',
  ], {
    level: 'E3',
    requiredEvents: id === 'review.action-gate' ? ['onBeforeTool'] : id === 'review.async-recovery' ? ['onSessionStart'] : [],
    limitations: ['tui-and-cli-only', 'browser-annotation-ui-not-implemented', 'planning-command-writes-forbidden'],
  });
}
for (const id of ['web.search', 'web.fetch', 'web.check', 'web.retrieve']) {
  HOSTS.pi.support[id] = supported('devrules-adapter', 'devrules/web-acquisition', [
    'test:scripts/web-acquisition-selftest.mjs',
    'test:scripts/pi-web-capability-extension-selftest.mjs',
    'test:scripts/pi-web-capability-runtime-smoke.mjs',
  ], {
    level: 'E3',
    limitations: [
      'search-provider-requires-explicit-configuration',
      'public-direct-fetch-only-on-pi-tool-surface',
      'browser-cookie-and-hosted-fetch-disabled',
      'compatibility-tool-aliases-disabled-during-shadow',
    ],
  });
}
for (const id of ['browser.control', 'desktop.control', 'automation.fast-goal']) {
  HOSTS.pi.support[id] = supported('devrules-adapter', 'devrules/computer-use', [
    'test:scripts/computer-use-selftest.mjs',
    'test:scripts/computer-use-browser-runtime-smoke.mjs',
  ], {
    level: 'E3',
    limitations: [
      'desktop-control-macos-only',
      'desktop-requires-host-accessibility-permission',
      'jev-goal-requires-typesafe-credential',
    ],
    verifiedAt: '2026-09-25',
  });
}
for (const id of Object.keys(DOMAIN_CONTRACTS).filter((value) => value.startsWith('orchestration.'))) {
  HOSTS.pi.support[id] = supported('devrules-adapter', 'devrules/governed-orchestration', [
    'test:scripts/orchestration-contract-selftest.mjs',
    'test:scripts/pi-declarative-orchestration-extension-selftest.mjs',
    'test:scripts/pi-declarative-orchestration-runtime-smoke.mjs',
  ], {
    level: 'E3',
    requiredEvents: id === 'orchestration.background' ? ['onSessionStart'] : [],
    limitations: [
      'declarative-graph-only',
      'no-graph-supplied-source-or-functions',
      'private-device-journal',
      'mutating-nodes-require-task-owned-git-worktree',
      'result-remains-pending-acceptance-owner-verification',
    ],
  });
}
