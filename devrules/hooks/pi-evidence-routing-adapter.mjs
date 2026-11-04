import {
  MUTATION_TOOLS,
  buildFastIndex,
  extractToolPaths,
  fastIndexNodeCount,
  matchCommandEvidence,
  matchPathEvidence,
  nodesForEvent,
  normalizeRepoRelativePaths,
} from './pi-routing-fast-match.mjs';
import { createRouteStateMachine } from './pi-routing-state-machine.mjs';

function toolCallId(value) {
  return String(value?.toolCallId || value?.id || '');
}

export function createPiEvidenceRoutingAdapter({
  resolveRepoRoot,
  loadRegistry,
  query,
  render,
  onReceipt,
} = {}) {
  if (typeof resolveRepoRoot !== 'function') throw new Error('evidence routing requires resolveRepoRoot');
  if (typeof loadRegistry !== 'function') throw new Error('evidence routing requires loadRegistry');
  if (typeof query !== 'function') throw new Error('evidence routing requires query');
  if (typeof render !== 'function') throw new Error('evidence routing requires render');

  let repoRoot = '';
  let currentCwd = '';
  let fastIndex = null;
  let machine = null;
  const pendingMutations = new Map();

  function clearTurnState() {
    pendingMutations.clear();
  }

  async function ensure(cwd, { reset = false } = {}) {
    const requestedCwd = String(cwd || '');
    if (machine && fastIndex && requestedCwd === currentCwd) {
      if (reset) {
        machine.noteTurnReceipt('', null, { scopeKey: repoRoot, reset: true });
        clearTurnState();
      }
      return { repoRoot, changed: false };
    }
    const nextRepo = await resolveRepoRoot(cwd);
    currentCwd = String(cwd || nextRepo);
    if (machine && fastIndex && nextRepo === repoRoot) {
      if (reset) {
        machine.noteTurnReceipt('', null, { scopeKey: nextRepo, reset: true });
        clearTurnState();
      }
      return { repoRoot, changed: false };
    }

    machine?.noteTurnReceipt('', null, { scopeKey: nextRepo, reset: true });
    repoRoot = nextRepo;
    fastIndex = null;
    machine = null;
    clearTurnState();
    const registry = await loadRegistry(nextRepo);
    fastIndex = registry?.index || (registry?.hooks ? buildFastIndex(registry) : null);
    if (!fastIndex) throw new Error(`No compiled routing registry found for ${nextRepo}`);
    const scopedRepo = repoRoot;
    machine = createRouteStateMachine({
      render,
      query: (evidence) => query(scopedRepo, evidence),
      onReceipt,
    });
    machine.noteTurnReceipt('', null, { scopeKey: repoRoot, reset: true });
    clearTurnState();
    return { repoRoot, changed: true };
  }

  function noteTurnReceipt(prompt, payload) {
    machine?.noteTurnReceipt(prompt, payload, { scopeKey: repoRoot });
  }

  function observeToolCall(event, cwd = currentCwd) {
    if (!machine || !fastIndex) return false;
    const toolName = String(event?.toolName || '');
    if (MUTATION_TOOLS.has(toolName)) {
      pendingMutations.set(toolCallId(event) || '`anonymous:${pendingMutations.size}`', toolName);
    }

    const rawPaths = extractToolPaths(toolName, event?.input);
    const relPaths = normalizeRepoRelativePaths(rawPaths, { repoRoot, cwd });
    const command = toolName === 'bash' ? String(event?.input?.command || '') : '';
    const events = MUTATION_TOOLS.has(toolName) ? ['before_edit'] : [];
    if (!relPaths.length && !command && !events.length) return false;

    const candidates = new Set([
      ...matchPathEvidence(fastIndex, relPaths),
      ...matchCommandEvidence(fastIndex, command),
    ]);
    for (const name of events) {
      for (const id of nodesForEvent(fastIndex, name)) candidates.add(id);
    }
    return machine.observeEvidence({ relPaths, command, events, candidates });
  }

  function observeTurnEnd(event) {
    if (!machine || !fastIndex) {
      clearTurnState();
      return false;
    }
    let hadFailure = ['error', 'aborted'].includes(String(event?.message?.stopReason || ''));
    let hadSuccessfulMutation = false;
    for (const result of event?.toolResults || []) {
      if (result?.isError) hadFailure = true;
      const submittedTool = pendingMutations.get(toolCallId(result));
      const resultTool = String(result?.toolName || submittedTool || '');
      if (MUTATION_TOOLS.has(resultTool) && !result?.isError) hadSuccessfulMutation = true;
    }
    clearTurnState();

    const events = [];
    if (hadSuccessfulMutation) events.push('after_code_change');
    if (hadFailure) events.push('on_failure');
    if (!events.length) return false;
    const candidates = new Set();
    for (const name of events) {
      for (const id of nodesForEvent(fastIndex, name)) candidates.add(id);
    }
    return machine.observeEvidence({ relPaths: [], command: '', events, candidates });
  }

  return {
    ensure,
    noteTurnReceipt,
    observeToolCall,
    observeTurnEnd,
    messagesPatch(messages) {
      return machine?.messagesPatch(messages);
    },
    status() {
      return {
        ...(machine?.status() || {
          selectedCount: 0,
          requeryCount: 0,
          stickyActive: false,
          stickyRoutes: [],
          pendingPaths: 0,
          evidenceLogged: 0,
        }),
        repoRoot,
        fastIndexNodes: fastIndexNodeCount(fastIndex),
      };
    },
    active() {
      return Boolean(machine && fastIndex);
    },
    flush(options) {
      return machine?.drain(options) || Promise.resolve({
        status: 'degraded', timedOut: false, inFlight: false, pending: 0, requeryCount: 0,
      });
    },
  };
}
