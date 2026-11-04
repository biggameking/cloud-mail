// Session routing state machine for the Pi routing extension (execution
// guarantee M1). Owns the evidence -> requery -> sticky-injection loop so the
// extension stays a thin adapter and selftests can drive the whole flow with
// an injected query function.
//
// Guarantees provided here:
//   G1 trigger: host-surface evidence (paths/commands/events) schedules an
//      authoritative `devrules routing query` receipt without Agent
//      cooperation; the CLI stays the only selection authority.
//   G2 preparation: the sticky block is re-attached to every observed LLM
//      context event. Live host compaction remains an integration acceptance
//      boundary rather than an assumption made by this module.
//
// Bounded by design: evidence log, sticky routes, and pending accumulators
// all have hard caps so long sessions stay flat.

export const STICKY_MARKER = '<devrules-evidence-routing';
const STICKY_CLOSE = '</devrules-evidence-routing>';
const MAX_EVIDENCE_LOG = 200;
const MAX_STICKY_ROUTES = 8;
const MAX_STICKY_READS = 24;
const MAX_RECEIPT_IDS = 16;
const MAX_SELECTED_IDS = 128;
const MAX_QUERIED_EVIDENCE = 256;
const MAX_PENDING_EVIDENCE = 64;
const MAX_BLOCK_CHARS = 4000;
const MAX_COMMAND_CHARS = 4000;
const MAX_PROMPT_CHARS = 12000;

function clipped(value, limit) {
  return String(value || '').slice(0, limit);
}

function boundedSetAdd(set, value, limit) {
  if (set.has(value)) set.delete(value);
  set.add(value);
  while (set.size > limit) set.delete(set.values().next().value);
}

export function createRouteStateMachine({
  query,
  render,
  onReceipt,
  now = () => Date.now(),
  schedule = (fn) => Promise.resolve().then(fn),
} = {}) {
  if (typeof query !== 'function') throw new Error('route state machine requires a query function');
  if (typeof render !== 'function') throw new Error('route state machine requires a render function');

  const state = {
    selectedIds: new Set(),
    queriedPaths: new Set(),
    queriedEvents: new Set(),
    queriedCommand: '',
    pendingPaths: new Set(),
    pendingEvents: new Set(),
    pendingCommand: '',
    evidenceLog: [],
    sticky: null,
    requeryCount: 0,
    lastPrompt: '',
    scopeKey: '',
    generation: 0,
    inFlight: false,
    rerunNeeded: false,
    idleWaiters: new Set(),
  };

  function reset(scopeKey = '') {
    state.generation += 1;
    state.selectedIds.clear();
    state.queriedPaths.clear();
    state.queriedEvents.clear();
    state.queriedCommand = '';
    state.pendingPaths.clear();
    state.pendingEvents.clear();
    state.pendingCommand = '';
    state.evidenceLog = [];
    state.sticky = null;
    state.requeryCount = 0;
    state.lastPrompt = '';
    state.scopeKey = String(scopeKey || '');
    state.rerunNeeded = false;
  }

  function log(kind, detail) {
    state.evidenceLog.push({ t: new Date(now()).toISOString(), kind, ...detail });
    if (state.evidenceLog.length > MAX_EVIDENCE_LOG) {
      state.evidenceLog.splice(0, state.evidenceLog.length - MAX_EVIDENCE_LOG);
    }
  }

  function registerReceipt(payload, via, { replaceSelection = false } = {}) {
    if (replaceSelection) {
      state.selectedIds.clear();
      for (const route of state.sticky?.routes || []) {
        if (route?.id) boundedSetAdd(state.selectedIds, route.id, MAX_SELECTED_IDS);
      }
    }
    if (!payload) return;
    for (const route of payload?.routes || []) {
      if (route?.id) boundedSetAdd(state.selectedIds, route.id, MAX_SELECTED_IDS);
    }
    log('receipt', {
      via,
      receiptId: payload?.receiptId || '',
      routes: (payload?.routes || []).map((route) => route.id).filter(Boolean),
    });
  }

  async function flush() {
    if (state.inFlight) {
      state.rerunNeeded = true;
      return;
    }
    const relPaths = [...state.pendingPaths];
    const events = [...state.pendingEvents];
    const command = state.pendingCommand;
    const generation = state.generation;
    if (!relPaths.length && !events.length && !command) return;
    state.inFlight = true;
    state.pendingPaths.clear();
    state.pendingEvents.clear();
    state.pendingCommand = '';
    try {
      let payload = null;
      let queryFailed = false;
      try {
        payload = await query({ prompt: state.lastPrompt, relPaths, command, events });
      } catch (error) {
        queryFailed = true;
        log('query-failed', { detail: String(error?.message || error).slice(0, 240) });
      }
      if (generation !== state.generation) {
        log('stale-query-discarded', { scopeKey: state.scopeKey });
        return;
      }
      state.requeryCount += 1;
      if (queryFailed) {
        for (const p of relPaths) boundedSetAdd(state.pendingPaths, p, MAX_PENDING_EVIDENCE);
        for (const e of events) boundedSetAdd(state.pendingEvents, e, MAX_PENDING_EVIDENCE);
        if (command) state.pendingCommand = command;
        return;
      }
      for (const p of relPaths) boundedSetAdd(state.queriedPaths, p, MAX_QUERIED_EVIDENCE);
      for (const e of events) boundedSetAdd(state.queriedEvents, e, MAX_QUERIED_EVIDENCE);
      if (command) state.queriedCommand = command;
      if (payload && (payload.routes?.length || payload.requiredReads?.length)) {
        registerReceipt(payload, `evidence:${events[0] || 'path/command'}`);
        state.sticky = mergeSticky(state.sticky, payload);
        log('sticky-updated', { receiptId: payload.receiptId || '', routes: payload.routes?.length || 0 });
        if (typeof onReceipt === 'function') {
          try { onReceipt(payload); } catch { /* adapter callbacks must not break routing */ }
        }
      } else if (payload) {
        log('no-new-route', { receiptId: payload.receiptId || '' });
      }
    } finally {
      state.inFlight = false;
      if (state.rerunNeeded) {
        state.rerunNeeded = false;
        schedule(flush);
      } else {
        for (const resolve of state.idleWaiters) resolve();
        state.idleWaiters.clear();
      }
    }
  }

  async function drain({ timeoutMs = 1500 } = {}) {
    const boundedTimeout = Math.max(1, Math.min(5000, Number(timeoutMs) || 1500));
    let timedOut = false;
    const waitBounded = async (operation) => {
      let timer;
      try {
        await Promise.race([
          operation,
          new Promise((resolve) => {
            timer = setTimeout(() => { timedOut = true; resolve(); }, boundedTimeout);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };
    if (state.inFlight) {
      await waitBounded(new Promise((resolve) => state.idleWaiters.add(resolve)));
    } else if (state.pendingPaths.size || state.pendingEvents.size || state.pendingCommand) {
      await waitBounded(flush());
    }
    const pending = state.pendingPaths.size + state.pendingEvents.size + (state.pendingCommand ? 1 : 0);
    return {
      status: timedOut || state.inFlight || pending ? 'degraded' : 'pass',
      timedOut,
      inFlight: state.inFlight,
      pending,
      requeryCount: state.requeryCount,
    };
  }

  function mergeSticky(current, payload) {
    const routes = [...(current?.routes || []), ...(payload.routes || [])]
      .filter((route) => route?.id)
      .filter((route, index, all) => all.findIndex((other) => other.id === route.id) === index)
      .map((route) => ({
        id: clipped(route.id, 160),
        target: clipped(route.target, 800),
        dependency: route.dependency === true,
        activation: route.activation && typeof route.activation === 'object' ? {
          requiredSkills: (route.activation.requiredSkills || []).map((value) => clipped(value, 160)).slice(0, 4),
          requiredEvidence: (route.activation.requiredEvidence || []).map((value) => clipped(value, 160)).slice(0, 8),
        } : null,
      }))
      .slice(-MAX_STICKY_ROUTES);
    const reads = [...new Set([...(current?.requiredReads || []), ...(payload.requiredReads || [])].map((value) => clipped(value, 800)))]
      .slice(-MAX_STICKY_READS);
    const receiptIds = [...new Set([...(current?.receiptIds || []), payload.receiptId].filter(Boolean).map((value) => clipped(value, 160)))]
      .slice(-MAX_RECEIPT_IDS);
    return { routes, requiredReads: reads, receiptIds };
  }

  return {
    // Called at turn start with the authoritative prompt receipt. Selection is
    // current-turn plus sticky evidence, never an unbounded session history.
    noteTurnReceipt(prompt, payload, { scopeKey = state.scopeKey, reset: resetRequested = false } = {}) {
      const nextScope = String(scopeKey || '');
      if (resetRequested || (state.scopeKey && nextScope && state.scopeKey !== nextScope)) reset(nextScope);
      else if (nextScope) state.scopeKey = nextScope;
      state.lastPrompt = clipped(prompt, MAX_PROMPT_CHARS);
      registerReceipt(payload, 'turn-start', { replaceSelection: true });
    },

    // Feed host-surface evidence. `candidates` is the fast-path node-id set
    // for this evidence; already-selected nodes suppress the requery.
    observeEvidence({ relPaths = [], command = '', events = [], candidates = new Set() }) {
      const unselected = [...candidates].filter((id) => !state.selectedIds.has(id));
      if (!unselected.length) {
        log('evidence', {
          paths: relPaths.filter(Boolean).slice(0, 8),
          events: events.filter(Boolean),
          candidates: [],
        });
        return false;
      }
      let novel = false;
      for (const p of relPaths.map(String).filter(Boolean)) {
        if (!state.queriedPaths.has(p)) {
          boundedSetAdd(state.pendingPaths, p, MAX_PENDING_EVIDENCE);
          novel = true;
        }
      }
      for (const e of events.map(String).filter(Boolean)) {
        if (!state.queriedEvents.has(e)) {
          boundedSetAdd(state.pendingEvents, e, MAX_PENDING_EVIDENCE);
          novel = true;
        }
      }
      const cmd = clipped(command, MAX_COMMAND_CHARS);
      if (cmd && cmd !== state.queriedCommand) { state.pendingCommand = cmd; novel = true; }
      log('evidence', {
        paths: relPaths.filter(Boolean).slice(0, 8),
        events: events.filter(Boolean),
        candidates: unselected.slice(0, 8),
      });
      if (!novel || !unselected.length) return false;
      schedule(flush);
      return true;
    },

    // Sticky context block; empty string when no evidence route is active.
    stickyBlock() {
      if (!state.sticky) return '';
      const footer = [
        'Automated devrules routing context derived from in-task evidence; not a user request.',
        'Read the listed targets before acting in their domain.',
        STICKY_CLOSE,
      ].join('\n');
      const candidate = {
        routes: [...(state.sticky.routes || [])],
        requiredReads: [...(state.sticky.requiredReads || [])],
        receiptIds: [...(state.sticky.receiptIds || [])],
      };
      while (true) {
        const body = render(candidate);
        if (!body) return '';
        const header = `${STICKY_MARKER} receipts="${candidate.receiptIds.join(',')}">`;
        const block = `${header}\n${body}\n${footer}`;
        if (block.length <= MAX_BLOCK_CHARS) return block;
        if (candidate.requiredReads.length) candidate.requiredReads.pop();
        else if (candidate.routes.length > 1) candidate.routes.pop();
        else {
          return `${header}\nEvidence routing is active; use /devroutes for the complete bounded status.\n${footer}`;
        }
      }
    },

    // `context`-event patch: replace any previous sticky message and append
    // the current one at the tail so guidance sits near the current turn.
    messagesPatch(messages) {
      const list = Array.isArray(messages) ? messages : [];
      const cleaned = list.filter((message) => !(
        message?.role === 'user' && typeof message?.content === 'string' && message.content.startsWith(STICKY_MARKER)
      ));
      const block = this.stickyBlock();
      if (!block) return cleaned.length === list.length ? undefined : { messages: cleaned };
      cleaned.push({ role: 'user', content: block });
      return { messages: cleaned };
    },

    status() {
      return {
        selectedCount: state.selectedIds.size,
        requeryCount: state.requeryCount,
        stickyActive: Boolean(state.sticky),
        stickyRoutes: (state.sticky?.routes || []).map((route) => route.id),
        pendingPaths: state.pendingPaths.size,
        scopeKey: state.scopeKey,
        evidenceLogged: state.evidenceLog.length,
      };
    },

    evidenceLog() {
      return [...state.evidenceLog];
    },

    drain,
  };
}
