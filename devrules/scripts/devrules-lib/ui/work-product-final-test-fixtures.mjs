export const SHA_A = `sha256:${'a'.repeat(64)}`;
export const SHA_B = `sha256:${'b'.repeat(64)}`;

export const codes = (items) => new Set(items.map(({ code }) => code));

export const runtime = {
  target: 'web:fixture',
  sourceRevision: 'revision:1',
  artifactIdentity: 'bundle:1',
  processIdentity: 'process:1',
  instanceIdentity: 'instance:1',
  launchState: 'fresh-launch',
  captureSource: 'browser',
  staleInstanceCheck: 'passed',
  restartCheck: 'passed',
};

export const review = {
  status: 'pass',
  producerId: 'producer:1',
  evaluatorId: 'evaluator:1',
  gateId: 'gate:1',
  independence: 'independent',
  largestResidual: 'No material residual remains in the affected surface.',
  nextRepairHypothesis: 'No further repair is required for this bounded claim.',
  contradictions: [],
};

export const policy = (overrides = {}) => ({
  surfaceId: 'surface.user',
  lane: 'product',
  audiences: ['business_user'],
  technicalDetailPolicy: 'hidden',
  exposure: 'internal',
  dataMode: 'fixture',
  classificationBasis: 'explicit',
  ...overrides,
});

export const contract = (overrides = {}) => ({
  schemaVersion: 1,
  classificationSchemaVersion: 1,
  classificationEnforcement: 'enforced',
  objective: 'Help a business user complete the task.',
  primaryTask: 'Complete the task.',
  workProduct: {
    kind: 'product_increment',
    prototypeFocus: [],
    maturity: 'evaluable',
    exposure: 'internal',
    dataMode: 'fixture',
    classificationBasis: 'explicit',
  },
  surfacePolicies: [policy()],
  completionClaim: {
    requested: 'affected_surface_runtime_verified',
    rationale: 'The current workspace surface and declared states are bound to fresh runtime evidence.',
  },
  ...overrides,
});

export const semanticObservation = (overrides = {}) => ({
  dimension: 'semantic',
  platform: 'web',
  state: 'primary-path',
  viewportOrDevice: 'desktop-1440',
  appearance: 'light',
  locale: 'en-GB',
  result: 'pass',
  method: 'semantic_runtime_review',
  command: 'node scripts/review-semantics.mjs',
  surfaceIds: ['surface.user'],
  evidence: 'artifacts/surface.user.semantic.json',
  evidenceSha256: SHA_A,
  basis: 'rendered_product_semantics non_live_data_disclosed',
  ...overrides,
});

export const performanceObservation = (overrides = {}) => ({
  dimension: 'performance',
  platform: 'web',
  state: 'primary-path',
  viewportOrDevice: 'desktop-1440',
  appearance: 'light',
  locale: 'en-GB',
  result: 'pass',
  method: 'performance_run',
  command: 'npm run perf:ui',
  surfaceIds: ['surface.user'],
  evidence: 'artifacts/surface.user.performance.json',
  evidenceSha256: SHA_B,
  basis: 'target_budget_pass',
  ...overrides,
});

export const semanticCheck = (overrides = {}) => ({
  surfaceId: 'surface.user',
  result: 'pass',
  evidenceRefs: ['artifacts/surface.user.semantic.json'],
  ...overrides,
});

export const evidence = (overrides = {}) => ({
  scope: { coverageMode: 'explicit', surfaceIds: ['surface.user'] },
  runtime,
  review,
  observations: [semanticObservation()],
  semanticChecks: [semanticCheck()],
  ...overrides,
});
