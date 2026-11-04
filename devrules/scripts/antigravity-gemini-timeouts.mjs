export const ANTIGRAVITY_ROUTE_TIMEOUT_MS = Object.freeze({
  modelCatalog: 120_000,
  livePreflight: 180_000,
  generation: 330_000,
});

export const ANTIGRAVITY_POOL_TIMEOUT_MS = Object.freeze({
  other: 100_000,
  preflight: 360_000,
  run: 720_000,
});

export function poolRouteTimeoutMs(command) {
  if (command === 'preflight') return ANTIGRAVITY_POOL_TIMEOUT_MS.preflight;
  if (command === 'run') return ANTIGRAVITY_POOL_TIMEOUT_MS.run;
  return ANTIGRAVITY_POOL_TIMEOUT_MS.other;
}

export function timeoutBudgetIssues() {
  const issues = [];
  const preflightInner = ANTIGRAVITY_ROUTE_TIMEOUT_MS.modelCatalog
    + ANTIGRAVITY_ROUTE_TIMEOUT_MS.livePreflight;
  const runInner = preflightInner + ANTIGRAVITY_ROUTE_TIMEOUT_MS.generation;
  if (ANTIGRAVITY_POOL_TIMEOUT_MS.preflight <= preflightInner) {
    issues.push('pool-preflight-deadline-does-not-contain-route-preflight');
  }
  if (ANTIGRAVITY_POOL_TIMEOUT_MS.run <= runInner) {
    issues.push('pool-run-deadline-does-not-contain-route-run');
  }
  return issues;
}
