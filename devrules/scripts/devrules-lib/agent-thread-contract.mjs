const SCHEMA_VERSION = 1;
const LANE_STATES = new Set(['idle', 'active', 'awaiting-decision', 'awaiting-review', 'paused']);
const WORK_STATES = new Set([
  'queued',
  'active',
  'awaiting-decision',
  'completed-pending-review',
  'blocked-pending-review',
  'accepted',
  'rejected',
  'cancelled',
]);
export const REPORT_STATUSES = new Set(['completed', 'blocked', 'needs-decision']);
export const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function emptyAgentThreadRegistry() {
  return { schemaVersion: SCHEMA_VERSION, updatedAt: '', initiatives: [] };
}

export function isText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function validLane(lane) {
  return lane
    && isText(lane.id)
    && isText(lane.theme)
    && isText(lane.host)
    && isText(lane.threadId)
    && isText(lane.modelRole)
    && lane.hostCapabilities
    && ['create', 'resume', 'send', 'wait', 'inspect', 'interrupt'].every((key) => typeof lane.hostCapabilities[key] === 'boolean')
    && lane.modelBinding
    && isText(lane.modelBinding.provider)
    && isText(lane.modelBinding.model)
    && isText(lane.modelBinding.effort)
    && isText(lane.modelBinding.observedAt)
    && lane.modelBinding.fallbackPolicy === 'explicit-only'
    && (lane.bridgeAgentId === undefined || typeof lane.bridgeAgentId === 'string')
    && (lane.worktree === undefined || typeof lane.worktree === 'string')
    && LANE_STATES.has(lane.state)
    && typeof lane.activeWorkItemId === 'string';
}

function validWorkItem(item) {
  return item
    && isText(item.id)
    && isText(item.laneId)
    && Number.isInteger(item.sequence) && item.sequence > 0
    && WORK_STATES.has(item.state)
    && isText(item.goal)
    && Array.isArray(item.inScope)
    && Array.isArray(item.nonGoals)
    && Array.isArray(item.ownedPaths)
    && Array.isArray(item.forbiddenPaths)
    && Array.isArray(item.dependencies)
    && Array.isArray(item.doneCriteria)
    && Array.isArray(item.verification)
    && isText(item.anchorRevision)
    && isText(item.planRevision)
    && isText(item.baseSha)
    && isText(item.maxEffect)
    && (item.dispatchActionId === undefined || typeof item.dispatchActionId === 'string')
    && (item.dispatchAttemptKey === undefined || typeof item.dispatchAttemptKey === 'string')
    && isText(item.queuedAt)
    && Array.isArray(item.receipts);
}

function validInitiative(initiative) {
  return initiative
    && isText(initiative.id)
    && isText(initiative.repo)
    && initiative.main
    && isText(initiative.main.threadId)
    && isText(initiative.main.host)
    && Array.isArray(initiative.main.coreResponsibilities)
    && initiative.main.coreResponsibilities.length > 0
    && initiative.main.coreResponsibilities.every(isText)
    && Number.isInteger(initiative.maxExecutors)
    && initiative.maxExecutors >= 1
    && initiative.maxExecutors <= 3
    && isText(initiative.anchorRevision)
    && isText(initiative.planRevision)
    && Number.isInteger(initiative.nextSequence)
    && initiative.nextSequence > 0
    && Array.isArray(initiative.lanes)
    && initiative.lanes.every(validLane)
    && initiative.lanes.length <= initiative.maxExecutors
    && Array.isArray(initiative.workItems)
    && initiative.workItems.every(validWorkItem)
    && Array.isArray(initiative.history);
}

export function validAgentThreadRegistry(registry) {
  return registry?.schemaVersion === SCHEMA_VERSION
    && typeof registry.updatedAt === 'string'
    && Array.isArray(registry.initiatives)
    && registry.initiatives.every(validInitiative);
}
