import { createHash } from 'node:crypto';

export const ASSURANCE_TRACKS = {
  'product-acceptance': {
    title: 'Product acceptance',
    requiredItems: [
      ['PRD_SCOPE', 'PRD scope and release exclusions are reconciled', ['requirements-trace', 'scope-reconciliation']],
      ['CORE_JOURNEYS', 'Every release-critical user journey passes acceptance', ['integration-test', 'physical-device', 'runtime-scenario']],
      ['UX_ACCEPTANCE', 'UI, interaction, localization, and accessibility acceptance is complete', ['accessibility-check', 'localization-check', 'runtime-observation', 'visual-comparison']],
      ['DATA_AND_RECOVERY', 'Persistence, migration, backup, restore, and recovery behavior is accepted', ['integration-test', 'migration-test', 'recovery-test', 'runtime-scenario']],
      ['PRODUCT_RISKS', 'Known product limitations have an owner and ship decision', ['risk-reconciliation', 'specialist-receipt']],
    ],
  },
  'full-repository-audit': {
    title: 'Full repository audit',
    requiredItems: [
      ['INVENTORY', 'The complete in-scope repository inventory is classified', ['repository-inventory']],
      ['ARCHITECTURE', 'Architecture, boundaries, and critical data flows are audited', ['architecture-analysis']],
      ['CODE_HEALTH', 'Correctness, security, privacy, concurrency, and maintainability are audited', ['code-audit', 'security-check', 'static-analysis']],
      ['VERIFICATION', 'Project-native focused and integrated checks are current', ['build-receipt', 'integration-test', 'runtime-scenario', 'test-receipt']],
      ['COUNTER_AUDIT', 'Findings, evidence freshness, and residual risks are independently reconciled', ['independent-reconciliation']],
      ['GIT_HANDOFF', 'The accepted source boundary and Git handoff are recorded', ['git-readback']],
    ],
  },
  aso: {
    title: 'App Store optimization',
    requiredItems: [
      ['POSITIONING', 'Audience, job, promise, differentiation, and primary intent are approved', ['positioning-reconciliation', 'research-synthesis']],
      ['CLAIMS', 'Every listing claim is shipped and bound to release evidence', ['claim-to-product-readback']],
      ['METADATA', 'Name, subtitle, keywords, categories, description, and field limits are reviewed', ['metadata-validation', 'provider-readback']],
      ['LOCALIZATION', 'Every launch locale has competent native review', ['locale-review']],
      ['CREATIVE_ASSETS', 'Icon, screenshots, previews, and their story are release-accurate', ['creative-comparison', 'runtime-capture']],
      ['POLICY_AND_IP', 'Current policy, trademark, regulated-claim, and sensitive-audience risks are cleared', ['policy-review', 'rights-reconciliation']],
    ],
  },
};

export const CANDIDATE_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

export const SHA_PATTERN = /^[a-f0-9]{40,64}$/i;

export const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

export const FINAL_STATUSES = new Set(['passed', 'not_applicable']);

export const EVIDENCE_RESULTS = new Set(['passed', 'failed', 'not_observed']);

export const EVIDENCE_STATUS = 'candidate';

export const DECISION_METHOD = 'decision-record';

export function nonEmptyText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function canonicalJson(value) {
  return `${JSON.stringify(canonicalize(value), null, 2)}\n`;
}

export function assuranceFingerprint(value) {
  return createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');
}

export function createAssurancePlan({ track, candidateId, sourceCommit = '', displayName = '' }) {
  const profile = requireTrack(track);
  if (!CANDIDATE_PATTERN.test(candidateId)) throw new Error('candidateId must be lowercase and path-safe');
  return {
    schemaVersion: 2,
    recordType: 'devrules-release-assurance-plan',
    track,
    project: { displayName },
    candidate: {
      candidateId,
      sourceCommit,
      marketingVersion: '',
      buildNumber: '',
    },
    items: profile.requiredItems.map(([id, title]) => ({
      id,
      title,
      status: 'blocked',
      acceptanceCriterion: '',
      observedOutcome: '',
      rationale: '',
      evidenceRefs: [],
      decisionRef: '',
    })),
    evidence: [],
    findings: [],
    residualRisks: [],
  };
}

export function requireTrack(track) {
  const profile = assuranceTrack(track);
  if (!profile) throw new Error(`unknown assurance track: ${track || 'missing'}`);
  return profile;
}

export function assuranceTrack(track) {
  return typeof track === 'string' && Object.hasOwn(ASSURANCE_TRACKS, track)
    ? ASSURANCE_TRACKS[track]
    : undefined;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}
