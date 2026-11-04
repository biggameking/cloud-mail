// Observing conversations are not yet eligible for semantic review. Keep them
// visible in counts without turning them into actionable model work.
export function retrospectiveSemanticPendingCount(counts = {}) {
  return Object.entries(counts)
    .filter(([status]) => !['complete', 'source-absent', 'observing'].includes(status))
    .reduce((total, [, count]) => total + Number(count || 0), 0);
}
