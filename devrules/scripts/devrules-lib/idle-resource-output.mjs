// JSON output is read by Agents. The full host process inventory can exceed a
// megabyte on a busy host, so it and long report lists are opt-in (--detail);
// counts, lane membership and every decision field stay in the default output.
const LANE_PROCESS_LIMIT = 20;
const REPORT_LIMIT = 20;

function capped(list, limit) {
  return list.length > limit ? { items: list.slice(0, limit), omitted: list.length - limit } : { items: list, omitted: 0 };
}

function compactBuildActivity(activity) {
  const { processes, ...lanes } = activity;
  const next = {};
  for (const [lane, value] of Object.entries(lanes)) {
    if (!value || typeof value !== 'object' || !Array.isArray(value.processes)) { next[lane] = value; continue; }
    const { items, omitted } = capped(value.processes, LANE_PROCESS_LIMIT);
    next[lane] = omitted ? { ...value, processes: items, processesOmitted: omitted } : value;
  }
  return { ...next, processInventory: { count: processes.length, included: false, detailFlag: '--detail' } };
}

export function compactIdleResourceResult(result, { detail = false } = {}) {
  if (detail || !result || typeof result !== 'object') return result;
  const next = { ...result };
  if (Array.isArray(result.buildActivity?.processes)) next.buildActivity = compactBuildActivity(result.buildActivity);
  const reports = result.hostCompanion?.duplicateReports;
  if (Array.isArray(reports) && reports.length > REPORT_LIMIT) {
    const { items, omitted } = capped(reports, REPORT_LIMIT);
    next.hostCompanion = { ...result.hostCompanion, duplicateReports: items, duplicateReportsOmitted: omitted };
  }
  return next;
}
