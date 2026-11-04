import {
  createAgentCapability,
  createAgentResult,
} from './agent-execution-contract.mjs';
import {
  APPLE_LAUNCH_CAPABILITY_IDS,
  submissionClosureWorkItems,
} from './apple-app-store-launch-submission-closure.mjs';

const RETAINED_APPROVAL_GATES = [
  'first build upload',
  'tester invitation or public TestFlight link',
  'metadata, privacy, price, or region save',
  'Add for Review',
  'Submit for Review',
  'manual release or availability change',
];

function capabilities() {
  return [
    createAgentCapability({
      id: APPLE_LAUNCH_CAPABILITY_IDS.localWorkflow,
      availability: 'available',
      effects: ['local-read', 'local-write'],
      description: 'Inspect, edit, verify, and materialize repository-local Apple release evidence',
    }),
    createAgentCapability({
      id: APPLE_LAUNCH_CAPABILITY_IDS.providerRead,
      availability: 'available',
      effects: ['provider-read'],
      description: 'Read current provider state without mutating Apple or commercial configuration',
    }),
    createAgentCapability({
      id: APPLE_LAUNCH_CAPABILITY_IDS.deviceInteraction,
      availability: 'approval-required',
      effects: ['device-interaction', 'provider-read'],
      description: 'Collect exact-build device and distribution evidence with the named user boundary',
    }),
    createAgentCapability({
      id: APPLE_LAUNCH_CAPABILITY_IDS.humanDecision,
      availability: 'approval-required',
      effects: ['human-decision', 'financial-or-legal'],
      description: 'Obtain product, legal, pricing, region, or release decisions from the named owner',
    }),
    createAgentCapability({
      id: APPLE_LAUNCH_CAPABILITY_IDS.providerWrite,
      availability: 'not-exposed',
      effects: ['provider-write', 'public-release'],
      description: 'Apple provider mutations remain outside Apple Launch local execution',
    }),
  ];
}

function candidateId(result) {
  return result.candidateId
    || result.audit?.release?.candidateId
    || '';
}

function localWriteAttempted(result) {
  if (result.apply !== true) return false;
  return (result.actions || result.write?.actions || []).some(
    (action) => ['write', 'delete'].includes(action.action),
  );
}

function evidenceRefs(result) {
  const refs = [];
  if (result.plan) refs.push(result.plan);
  const candidate = candidateId(result);
  if (result.audit && candidate) {
    refs.push(`docs/app-store/releases/${candidate}/generated/submission-readiness-receipt.json`);
  }
  return refs;
}

export function buildAppleLaunchExecutionResult(result) {
  const audit = result.audit || null;
  const nextActions = audit
    ? submissionClosureWorkItems(audit).map(({ action }) => action)
    : [];
  const writeAttempted = localWriteAttempted(result);
  return createAgentResult({
    status: result.status,
    scope: {
      system: 'apple-app-store-launch',
      command: result.command,
      candidateId: candidateId(result),
      stage: audit?.stage?.stage || '',
    },
    authority: {
      maximumEffect: writeAttempted ? 'local-write' : 'local-read',
      externalWritesAllowed: false,
      retainedApprovalGates: RETAINED_APPROVAL_GATES,
    },
    freshness: {
      status: result.generatedPackage?.status || (audit ? 'audited' : 'not-audited'),
      asOfDate: audit?.asOfDate || '',
      releaseFingerprint: audit?.releaseFingerprint || '',
    },
    writeAttempted,
    externalWriteAttempted: false,
    capabilities: capabilities(),
    nextActions,
    evidenceRefs: evidenceRefs(result),
  });
}
