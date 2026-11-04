import fs from 'node:fs/promises';
import path from 'node:path';

import {
  activeWorkflowSessionContext,
  bindWorkflowAuthorization,
  completeWorkflowSession,
  gateWorkflowSession,
  initializeWorkflowSession,
  observeWorkflowSession,
  updateWorkflowAttempt,
  workflowSessionStatus,
} from '../../hooks/workflow-session-core.mjs';

async function json(file, label) {
  if (!file) throw new Error(`${label} requires a JSON file`);
  return JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
}

export async function runWorkflowSessionCommand(action, args) {
  const shared = {
    repo: args.repo,
    dataRoot: args.dataRoot || undefined,
    sessionId: args.session,
    apply: args.apply,
    stage: args.stage || 'before_completion',
    completionScope: args.completionScope || 'all-obligations',
  };
  if (action === 'init') return initializeWorkflowSession(await json(args.plan, '--plan'), { ...shared, sessionRef: args.sessionRef });
  if (action === 'observe') return observeWorkflowSession(await json(args.input, '--input'), shared);
  if (action === 'bind-authority') return bindWorkflowAuthorization(args.receipt, shared);
  if (action === 'attempt') return updateWorkflowAttempt(await json(args.input, '--input'), shared);
  if (action === 'status') return workflowSessionStatus(shared);
  if (action === 'gate') return gateWorkflowSession(shared);
  if (action === 'complete') return completeWorkflowSession(shared);
  if (action === 'context') return activeWorkflowSessionContext(shared);
  throw new Error(`Unknown workflow session action: ${action || ''}`);
}
