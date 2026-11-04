import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { withFileLock } from './safe-files.mjs';
import { contextHandoffState, renderContextHandoff } from './context-management/handoff.mjs';
import { verifyContextHandoffSources } from './context-evaluation/segment-source-check.mjs';
import { applyGoalEvent, createGoalExecutionImportEvent, createGoalExecutionReleaseEvent,
  goalExecutionIsReleased, goalExecutionStateDigest, goalEventsFromBranch, replayGoalEvents,
  createContinuationScheduledEvent, createGoalStatusEvent, continuationPrompt, emptyGoalRuntimeState } from './goal/index.mjs';

const CAPSULE = 'devrules-context-rotation';
const CONTINUATION = 'devrules-context-rotation-continuation';
const GOAL_RECEIPT = 'devrules-context-rotation-goal-transfer';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const branchLookups = new WeakMap();
function latestEntry(manager, key, matches) {
  let cache = branchLookups.get(manager);
  if (!cache) { cache = new Map(); branchLookups.set(manager, cache); }
  const prior = cache.get(key), leafId = manager.getLeafId();
  let cursor = leafId, found = null, walked = 0;
  while (cursor) {
    if (cursor === prior?.leafId) { found = prior.entry; break; }
    const entry = manager.getEntry(cursor);
    if (!entry || ++walked > manager.getEntryCount()) throw new Error('Pi native branch identity is inconsistent');
    if (matches(entry)) { found = entry; break; }
    cursor = entry.parentId;
  }
  cache.set(key, { leafId, entry: found });
  return found;
}
const customEntry = (manager, type) => latestEntry(manager, `custom:${type}`, entry => entry.type === 'custom' && entry.customType === type);
const last = (manager, type) => customEntry(manager, type)?.data;
const latestUserId = manager => latestEntry(manager, 'user', entry => entry.type === 'message' && entry.message?.role === 'user')?.id;

export function piRotationGoalConfigurationDigest(session) {
  const loaded = session.resourceLoader?.getExtensions?.();
  if (!Array.isArray(loaded?.extensions) || !Array.isArray(loaded.errors) || loaded.errors.length) return null;
  if (loaded.extensions.some(extension => !extension.tools?.keys || !extension.commands?.keys || !extension.handlers?.keys)) return null;
  const extensions = loaded.extensions.map(extension => ({ path: extension.resolvedPath || extension.path,
    tools: [...extension.tools.keys()].sort(), commands: [...extension.commands.keys()].sort(), handlers: [...extension.handlers.keys()].sort() }));
  if (extensions.some(extension => typeof extension.path !== 'string' || !extension.path)) return null;
  return `sha256:${hash(JSON.stringify({ extensions, tools: session.getActiveToolNames().slice().sort() }))}`;
}

// The embedding host supplies an actual SDK session and current human authority.
// Native session branches own creation, Goal transfer and continuation receipts;
// the lifecycle registry remains the sole orchestration transaction owner.
export function createPiContextRotationPort({ sdk, sourceSession, sessionDir, authority, agentDir, sessionOptions,
  nativeCliContinuation, retainSuccessorSession = true, goalCarrierCoverage } = {}) {
  if (!sdk?.SessionManager || !sdk?.createAgentSession || !sourceSession?.sessionManager) throw new Error('Pi rotation requires the native SDK and its current session');
  const sourceTaskId = sourceSession.sessionManager.getSessionId();
  const cwd = path.resolve(sourceSession.sessionManager.getCwd());
  const root = path.resolve(sessionDir || sourceSession.sessionManager.getSessionDir());
  const targetRef = `pi-session-dir:${hash(root)}`;
  const sourceFile = sourceSession.sessionManager.getSessionFile();
  const goalExecutionTransfer = nativeCliContinuation ? nativeCliContinuation.retainsGoalExecutor === true : retainSuccessorSession;
  let successorSession = null;
  const receipt = label => `host-receipt:pi-${hash(label)}`;
  const goalStates = new WeakMap();
  const goalState = manager => {
    const eventId = customEntry(manager, 'devrules-goal')?.id ?? null, saved = goalStates.get(manager);
    if (saved?.eventId === eventId) return saved.state;
    const state = eventId === null ? emptyGoalRuntimeState()
      : replayGoalEvents(goalEventsFromBranch(manager.getBranch()), { strict: true }).state;
    goalStates.set(manager, { eventId, state });
    return state;
  };
  const nativeGoalView = async session => {
    const reader = session.agent?.state?.tools?.find(tool => tool.name === 'get_goal');
    if (typeof reader?.execute !== 'function') return null;
    const result = await reader.execute(`rotation-read-${sourceTaskId}`, {});
    return !result?.isError && result?.details?.schemaVersion === 1 ? result.details : null;
  };
  const covered = async state => {
    const coverage = typeof goalCarrierCoverage === 'function' ? await goalCarrierCoverage() : goalCarrierCoverage;
    const configurationDigest = piRotationGoalConfigurationDigest(sourceSession);
    return coverage?.complete === true && coverage.sourceTaskId === sourceTaskId && configurationDigest
      && coverage.configurationDigest === configurationDigest && /^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(coverage.evidenceRef || '')
      && Array.isArray(coverage.carriers) && coverage.carriers.every(carrier => carrier === 'devrules-adapter')
      && (!state.goal || coverage.carriers.includes('devrules-adapter'));
  };
  const openSource = () => {
    if (!sourceFile) throw new Error('Pi source must have a persistent native session');
    // This port owns the live SDK writer. Reopening its entire JSONL history
    // for every authority/Goal check defeats rotation on very large sessions
    // and leaves the live writer stale after executor release.
    return sourceSession.sessionManager;
  };
  const settled = () => !sourceSession.isStreaming && !sourceSession.isCompacting && !sourceSession.isRetrying
    && !sourceSession.isBashRunning && !sourceSession.hasPendingBashMessages && sourceSession.pendingMessageCount === 0;
  const matches = async request => {
    const grant = typeof authority === 'function' ? await authority(request) : authority;
    const userEntryId = latestUserId(openSource());
    return request.sourceTaskId === sourceTaskId && request.targetRef === targetRef
      && grant?.sourceTaskId === sourceTaskId && grant.targetRef === targetRef && grant.initiativeId === request.initiativeId
      && grant.authorized === true && Boolean(userEntryId) && grant.sourceUserEntryId === userEntryId;
  };
  async function directory(key) {
    if (typeof key !== 'string' || !key) throw new Error('Pi rotation needs the exact dispatch key');
    const dir = path.join(root, 'devrules-rotation', hash(key));
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    if (await fs.realpath(dir) !== dir) throw new Error('Pi rotation session directory must not traverse symlinks');
    return dir;
  }
  async function lookup(key) {
    const dir = await directory(key);
    const candidates = [];
    for (const file of await fs.readdir(dir)) {
      if (!file.endsWith('.jsonl')) continue;
      const filePath = path.join(dir, file);
      const stat = await fs.lstat(filePath);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) throw new Error('Pi successor session is unavailable for bounded verification');
      const manager = sdk.SessionManager.open(filePath);
      const capsule = last(manager, CAPSULE);
      if (capsule?.dispatchAttemptKey !== key || capsule.sourceTaskId !== sourceTaskId || capsule.targetRef !== targetRef
        || path.resolve(manager.getCwd()) !== cwd) throw new Error('Pi successor directory contains a foreign or incomplete session');
      candidates.push({ manager, capsule, filePath });
    }
    if (candidates.length > 1) throw new Error('Pi dispatch resolves to more than one successor');
    return candidates[0] || null;
  }
  function creation(found, key) {
    return found ? { status: 'created', dispatchAttemptKey: key, taskId: found.manager.getSessionId(), goal: contextHandoffState(found.capsule.packet).objective.text }
      : { status: 'failed', dispatchAttemptKey: key, definitelyNotCreated: true, receiptRef: receipt(`absent:${key}`) };
  }
  async function exact(request) {
    const found = await lookup(request.dispatchAttemptKey);
    if (!found || found.manager.getSessionId() !== request.successorTaskId || found.capsule.handoffId !== request.handoffId) throw new Error('Pi successor identity does not match the durable transfer');
    return found;
  }
  async function continued(request) {
    const found = await exact(request);
    const saved = last(found.manager, CONTINUATION);
    if (saved?.status !== 'continued' || saved.continuationAttemptKey !== request.continuationAttemptKey
      || saved.nextActionId !== request.nextActionId || saved.successorUserEntryId !== latestUserId(found.manager)) return { status: saved ? 'unknown' : 'absent' };
    return { ...request, status: 'continued', receiptRef: saved.receiptRef, goalTransfer: last(found.manager, GOAL_RECEIPT) || null };
  }
  async function transferGoal(request) {
    const found = await exact(request);
    const contract = contextHandoffState(found.capsule.packet);
    if (found.capsule.successorUserEntryId !== latestUserId(found.manager)) throw new Error('Pi successor received a new user instruction before Goal transfer');
    if (!await matches({ sourceTaskId, targetRef, initiativeId: contract.initiativeId })) throw new Error('Pi Goal transfer lost current human alignment');
    const source = openSource();
    let state = goalState(source);
    if (!await covered(state)) throw new Error('Pi Goal carrier coverage is incomplete or changed');
    if (!state.goal || state.goal.status === 'complete') return { status: 'absent' };
    if (!goalExecutionTransfer) throw new Error('Pi continuation lane cannot retain the live Goal executor');
    const fields = { attemptKey: request.dispatchAttemptKey, sourceSessionId: sourceTaskId,
      successorSessionId: request.successorTaskId, receiptRef: receipt(`goal:${request.dispatchAttemptKey}`) };
    if (!goalExecutionIsReleased(state)) {
      if (!settled()) throw new Error('Pi source acquired new work before Goal release');
      const event = createGoalExecutionReleaseEvent(state, fields);
      if (request.stateDigest !== event.transfer.stateDigest) throw new Error('Goal state changed before execution transfer');
      source.appendCustomEntry('devrules-goal', event);
      state = applyGoalEvent(state, event);
    }
    sourceSession.dispose();
    const imported = createGoalExecutionImportEvent(state, fields);
    let targetState = goalState(found.manager);
    if (!targetState.goal) {
      found.manager.appendCustomEntry('devrules-goal', imported);
      targetState = goalState(sdk.SessionManager.open(found.filePath));
    }
    if (targetState.goal.id !== state.goal.id || targetState.executionTransfer?.status !== 'adopted'
      || targetState.executionTransfer.attemptKey !== fields.attemptKey || targetState.sessionId !== fields.successorSessionId
      || goalExecutionStateDigest(targetState) !== goalExecutionStateDigest(applyGoalEvent(emptyGoalRuntimeState(), imported))) throw new Error('Pi successor Goal readback failed');
    const transferred = { status: 'transferred', sourceTaskId, successorTaskId: request.successorTaskId,
      goalId: state.goal.id, stateDigest: state.executionTransfer.stateDigest, carrier: 'devrules-adapter', receiptRef: fields.receiptRef };
    if (!last(found.manager, GOAL_RECEIPT)) found.manager.appendCustomEntry(GOAL_RECEIPT, transferred);
    return transferred;
  }
  return Object.freeze({
    hostId: 'pi', targetRef,
    getSuccessorSession: () => successorSession,
    readHeldSuccessor: async request => {
      if (!successorSession || nativeCliContinuation) return null;
      const manager = successorSession.sessionManager, capsule = last(manager, CAPSULE);
      if (capsule?.handoffId !== request.handoffId || capsule.sourceTaskId !== sourceTaskId || capsule.targetRef !== targetRef) return null;
      const current = await exact({ handoffId: capsule.handoffId, dispatchAttemptKey: capsule.dispatchAttemptKey, successorTaskId: manager.getSessionId() });
      if (current.manager.getLeafId() !== manager.getLeafId()) return null;
      const contract = contextHandoffState(capsule.packet);
      if (!await matches({ sourceTaskId, targetRef, initiativeId: contract.initiativeId })
        || capsule.successorUserEntryId !== latestUserId(manager)) return null;
      const source = goalState(openSource()), target = goalState(manager);
      const proof = last(manager, GOAL_RECEIPT);
      if (!await covered(source) || !goalExecutionIsReleased(source) || target.goal?.status !== 'paused'
        || target.goal.id !== source.goal.id || target.sessionId !== manager.getSessionId()
        || target.executionTransfer?.status !== 'adopted' || target.executionTransfer.attemptKey !== capsule.dispatchAttemptKey
        || proof?.status !== 'transferred' || proof.sourceTaskId !== sourceTaskId || proof.successorTaskId !== manager.getSessionId()
        || proof.goalId !== source.goal.id || proof.stateDigest !== source.executionTransfer.stateDigest
        || successorSession.isStreaming || successorSession.isCompacting || successorSession.isRetrying
        || successorSession.isBashRunning || successorSession.hasPendingBashMessages || successorSession.pendingMessageCount) return null;
      return { session: successorSession, successorTaskId: manager.getSessionId(),
        receiptRef: receipt(`held-owner:${capsule.dispatchAttemptKey}`) };
    },
    capabilities: { quiescentCreation: true, idempotentContinuation: true, goalExecutionTransfer, liveSuccessorSession: !nativeCliContinuation && retainSuccessorSession },
    restoreAcceptedSuccessor: async request => {
      if (nativeCliContinuation || !retainSuccessorSession) throw new Error('Pi live ownership recovery requires the retained SDK lane');
      if (successorSession?.sessionManager.getSessionId() === request.successorTaskId) return successorSession;
      const found = await exact(request);
      const state = contextHandoffState(found.capsule.packet);
      if (!await matches({ sourceTaskId, targetRef, initiativeId: state.initiativeId })) throw new Error('Pi live ownership recovery lost current human alignment');
      if ((await continued(request)).status !== 'continued') throw new Error('Pi live ownership recovery lacks its exact completed continuation receipt');
      const target = goalState(found.manager), source = goalState(openSource());
      if (!await covered(source)) throw new Error('Pi live recovery cannot account for all Goal carriers');
      if (source.goal && source.goal.status !== 'complete' && (!goalExecutionIsReleased(source) || target.goal?.id !== source.goal.id
        || target.sessionId !== request.successorTaskId || target.executionTransfer?.attemptKey !== request.dispatchAttemptKey)) throw new Error('Pi recovery cannot prove the existing Goal owner');
      const options = typeof sessionOptions === 'function' ? await sessionOptions({ sourceSession, sessionManager: found.manager }) : {};
      const { session } = await sdk.createAgentSession({ ...options, cwd, agentDir, model: sourceSession.model,
        thinkingLevel: sourceSession.thinkingLevel, modelRuntime: sourceSession.modelRuntime, settingsManager: sourceSession.settingsManager,
        tools: sourceSession.getActiveToolNames(), sessionManager: found.manager,
        sessionStartEvent: { type: 'session_start', reason: 'resume', previousSessionFile: sourceFile } });
      if (sourceSession.getActiveToolNames().some(name => !session.getActiveToolNames().includes(name))
        || piRotationGoalConfigurationDigest(session) !== piRotationGoalConfigurationDigest(sourceSession)) {
        session.dispose(); throw new Error('Pi recovered successor changed reviewed tools or extensions');
      }
      sourceSession.dispose(); successorSession = session;
      return session; // Bind only after the embedding runtime adopts this pointer.
    },
    authorizeRotation: async request => ({ ...request, authorized: await matches(request) && settled() }),
    readGoalState: async request => {
      const state = goalState(openSource());
      if (!await covered(state)) return { schemaVersion: 1, hostId: 'pi', sourceTaskId, state: 'unknown', carrier: 'unknown', canRebind: false,
        evidenceRef: receipt(`goal-coverage-unknown:${sourceTaskId}`) };
      const live = state.goal && state.goal.status !== 'complete';
      const native = live && state.goal.status === 'active' && goalExecutionTransfer ? await nativeGoalView(sourceSession) : null;
      const kernelSupported = native && Object.hasOwn(native, 'executionTransfer') && !native.corrupt;
      return { schemaVersion: 1, hostId: 'pi', sourceTaskId,
        state: live ? (state.goal.status === 'active' ? 'active' : 'paused') : 'absent', carrier: live ? 'devrules-adapter' : 'none',
        goalId: live ? state.goal.id : null,
        stateDigest: live ? (state.executionTransfer?.status === 'released' ? state.executionTransfer.stateDigest : goalExecutionStateDigest(state)) : null,
        canRebind: Boolean(kernelSupported) && goalExecutionTransfer && live && state.goal.status === 'active' && (!goalExecutionIsReleased(state) || state.executionTransfer.attemptKey === request.dispatchAttemptKey)
          && !state.continuation && !state.waiting && !['running', 'cancelling'].includes(state.managedRun?.status),
        evidenceRef: receipt(`goal-read:${request.sourceTaskId}:${state.goal?.id || 'absent'}`) };
    },
    createSuccessor: async action => {
      const state = contextHandoffState(action.handoffPacket);
      if (!await matches({ sourceTaskId: state.sourceTaskId, initiativeId: state.initiativeId, targetRef: action.targetRef }) || !settled()) throw new Error('Pi creation lacks exact current authority and a settled source');
      const goal = goalState(openSource()).goal;
      if (!await covered(goalState(openSource()))) throw new Error('Pi creation cannot account for all Goal carriers');
      if (goal && goal.status !== 'complete' && goal.objective !== state.objective.text) throw new Error('Pi handoff objective differs from the existing Goal contract');
      const dir = await directory(action.dispatchAttemptKey);
      return withFileLock(path.join(dir, '.creation.lock'), async () => {
        const existing = await lookup(action.dispatchAttemptKey);
        if (existing) return creation(existing, action.dispatchAttemptKey);
        const manager = sdk.SessionManager.create(cwd, dir);
        const capsule = { schemaVersion: 1, sourceTaskId, targetRef,
          handoffId: action.handoffId, dispatchAttemptKey: action.dispatchAttemptKey, packet: action.handoffPacket, pendingAttempts: action.pendingAttempts };
        manager.appendCustomEntry(CAPSULE, capsule);
        manager.appendSessionInfo(action.title);
        const successorUserEntryId = manager.appendMessage({ role: 'user', content: renderContextHandoff(action.handoffPacket), timestamp: Date.now() });
        manager.appendCustomEntry(CAPSULE, { ...capsule, successorUserEntryId });
        await fs.chmod(manager.getSessionFile(), 0o600);
        return creation(await lookup(action.dispatchAttemptKey), action.dispatchAttemptKey);
      });
    },
    findSuccessor: async request => creation(await lookup(request.dispatchAttemptKey), request.dispatchAttemptKey),
    observeSuccessor: async request => {
      let found = await exact(request);
      if (found.capsule.successorUserEntryId !== latestUserId(found.manager)) throw new Error('Pi successor entry changed through a new user instruction');
      if (found.capsule.packet.packetDigest !== request.packet.packetDigest) {
        if (last(found.manager, CONTINUATION)) throw new Error('Pi cannot refresh an executing successor');
        found.manager.appendCustomEntry(CAPSULE, { ...found.capsule, packet: request.packet });
        found.manager.appendCustomMessageEntry(CAPSULE, renderContextHandoff(request.packet), false);
        found = await exact(request);
      }
      const state = contextHandoffState(found.capsule.packet);
      if ((await verifyContextHandoffSources(found.capsule.packet, { repo: cwd })).status !== 'pass') throw new Error('Pi successor cannot verify current workspace and authority sources');
      return { successorTaskId: found.manager.getSessionId(), dispatchAttemptKey: found.capsule.dispatchAttemptKey,
        goal: state.objective.text, entryIdentity: state.entryIdentity, pendingAttempts: found.capsule.pendingAttempts,
        handoff: { packetDigest: found.capsule.packet.packetDigest, entryIdentity: state.entryIdentity,
          workspace: state.workspace, accounting: state.accounting, nextActionId: state.nextActions[0].id } };
    },
    rebindGoalExecution: request => withFileLock(`${sourceFile}.rotation.lock`, () => transferGoal(request)),
    readContinuation: continued,
    ensureContinued: async request => {
      const dir = await directory(request.dispatchAttemptKey);
      return withFileLock(path.join(dir, '.continuation.lock'), async () => {
        const prior = await continued(request);
        if (prior.status !== 'absent') return prior; // Ambiguous execution never repeats tools.
        const found = await exact(request);
        if (found.capsule.successorUserEntryId !== latestUserId(found.manager)) throw new Error('Pi successor received a new user instruction before continuation');
        const state = contextHandoffState(found.capsule.packet);
        if (!await matches({ sourceTaskId, targetRef, initiativeId: state.initiativeId })) throw new Error('Pi continuation lost current human alignment');
        if (state.nextActions[0].id !== request.nextActionId) throw new Error('Pi continuation action differs from the accepted handoff');
        const targetGoal = goalState(found.manager);
        const sourceGoal = goalState(openSource());
        if (!await covered(sourceGoal)) throw new Error('Pi continuation cannot account for all Goal carriers');
        if (sourceGoal.goal && sourceGoal.goal.status !== 'complete' && (!goalExecutionIsReleased(sourceGoal)
          || targetGoal.goal?.status !== 'active' || targetGoal.sessionId !== request.successorTaskId)) throw new Error('Pi continuation requires the transferred active Goal owner');
        let prompt = `继续已核验的交接。当前动作 ${request.nextActionId}：${state.nextActions[0].text}`;
        const intent = { ...request, status: 'started', receiptRef: receipt(`continue:${request.continuationAttemptKey}`) };
        if (nativeCliContinuation) {
          sourceSession.dispose(); found.manager.appendCustomEntry(CONTINUATION, intent);
          const outcome = await nativeCliContinuation({ sourceSession, sessionManager: found.manager, request, prompt,
            goalState: targetGoal, cwd, agentDir });
          const resumed = await exact(request);
          if (outcome?.settled !== true || outcome.sessionId !== request.successorTaskId) throw new Error('Pi CLI successor did not settle');
          if (targetGoal.goal) {
            const observed = last(resumed.manager, 'devrules-goal-runtime-readback');
            if (!outcome.goalReadbackAccepted || observed?.requestKey !== outcome.requestKey || observed.state?.corrupt
              || observed.state?.goal?.id !== targetGoal.goal.id || observed.state.sessionId !== request.successorTaskId
              || observed.state.goal.objective !== targetGoal.goal.objective || observed.state.goal.tokenBudget !== targetGoal.goal.tokenBudget
              || observed.state.goal.tokensUsed < targetGoal.goal.tokensUsed || observed.state.goal.timeUsedSeconds < targetGoal.goal.timeUsedSeconds
              || JSON.stringify(observed.state.goal.acceptanceCriteria) !== JSON.stringify(targetGoal.goal.acceptanceCriteria)
              || observed.state.executionTransfer?.stateDigest !== targetGoal.executionTransfer?.stateDigest) throw new Error('Pi CLI Goal owner readback changed the inherited contract or accounting');
          }
          resumed.manager.appendCustomEntry(CONTINUATION, { ...intent, status: 'continued', successorUserEntryId: latestUserId(resumed.manager) });
          return continued(request);
        }
        if (targetGoal.goal) {
          const scheduled = createContinuationScheduledEvent(targetGoal, { sessionId: request.successorTaskId,
            leafId: found.manager.getLeafId(), at: Math.max(targetGoal.goal.updatedAt, Math.floor(Date.now() / 1000)) });
          if (!scheduled.event) throw new Error(`Pi transferred Goal cannot continue: ${scheduled.disposition.reason}`);
          found.manager.appendCustomEntry('devrules-goal', scheduled.event);
          const pending = applyGoalEvent(targetGoal, scheduled.event);
          prompt = `${continuationPrompt(pending, scheduled.event.ticket)}\n\n${prompt}`;
        }
        const options = typeof sessionOptions === 'function' ? await sessionOptions({ sourceSession, sessionManager: found.manager }) : {};
        const { session } = await sdk.createAgentSession({ ...options, cwd, agentDir,
          model: sourceSession.model, thinkingLevel: sourceSession.thinkingLevel, modelRuntime: sourceSession.modelRuntime,
          settingsManager: sourceSession.settingsManager, tools: sourceSession.getActiveToolNames(), sessionManager: found.manager,
          sessionStartEvent: { type: 'session_start', reason: 'new', previousSessionFile: sourceFile } });
        if (sourceSession.getActiveToolNames().some(name => !session.getActiveToolNames().includes(name))
          || piRotationGoalConfigurationDigest(session) !== piRotationGoalConfigurationDigest(sourceSession)) {
          session.dispose(); throw new Error('Pi successor changed reviewed tools or extensions');
        }
        sourceSession.dispose();
        found.manager.appendCustomEntry(CONTINUATION, intent);
        if (retainSuccessorSession) successorSession = session;
        let invocationObserved = false;
        const unsubscribe = session.subscribe(event => { if (event.type === 'agent_start') invocationObserved = true; });
        try {
          await session.bindExtensions({ mode: 'json' });
          if (targetGoal.goal) {
            const native = await nativeGoalView(session);
            if (!native?.goal || native.corrupt || native.goal.status !== 'active' || native.waiting
              || ['running', 'cancelling'].includes(native.managedRun?.status) || native.sessionId !== request.successorTaskId
              || native.goal.id !== targetGoal.goal.id || native.goal.objective !== targetGoal.goal.objective
              || native.goal.tokenBudget !== targetGoal.goal.tokenBudget || native.goal.tokensUsed < targetGoal.goal.tokensUsed
              || native.goal.timeUsedSeconds < targetGoal.goal.timeUsedSeconds
              || JSON.stringify(native.goal.acceptanceCriteria) !== JSON.stringify(targetGoal.goal.acceptanceCriteria)
              || native.executionTransfer?.status !== 'adopted' || native.executionTransfer.attemptKey !== request.dispatchAttemptKey
              || native.executionTransfer.stateDigest !== targetGoal.executionTransfer.stateDigest
              || goalExecutionStateDigest(native) !== goalExecutionStateDigest(goalState(session.sessionManager)))
              throw new Error('Pi live Goal controller did not adopt the inherited owner and accounting');
          }
          const aligned = await matches({ sourceTaskId, targetRef, initiativeId: state.initiativeId });
          const sourceUserEntryId = latestUserId(openSource());
          const current = await exact(request);
          if (!aligned || current.capsule.successorUserEntryId !== latestUserId(current.manager)
            || sourceUserEntryId !== latestUserId(openSource())) throw new Error('Pi continuation lost user alignment during runtime preparation');
          try {
            await session.sendCustomMessage({ customType: CONTINUATION, content: prompt, display: false,
              details: { continuationAttemptKey: request.continuationAttemptKey, nextActionId: request.nextActionId } }, { triggerTurn: true });
          } catch (error) { if (!invocationObserved) throw error; }
          if (!invocationObserved || session.isStreaming || session.pendingMessageCount || session.messages.at(-1)?.role !== 'assistant') throw new Error('Pi continuation has no settled native invocation proof');
          // Continuation acknowledges ownership and one invocation; work
          // acceptance remains a separate criterion. An errored native turn
          // keeps its live Goal owner, counters and paused/limited disposition.
          const executionStatus = ['error', 'aborted'].includes(session.messages.at(-1)?.stopReason) ? 'failed' : 'settled';
          found.manager.appendCustomEntry(CONTINUATION, { ...intent, status: 'continued', executionStatus,
            successorUserEntryId: latestUserId(found.manager) });
        } catch (error) {
          if (!invocationObserved && retainSuccessorSession) {
            const current = await exact(request);
            if (current.manager.getLeafId() !== session.sessionManager.getLeafId()) session.dispose();
            else {
              const held = goalState(session.sessionManager);
              if (held.goal?.status === 'active') session.sessionManager.appendCustomEntry('devrules-goal', createGoalStatusEvent(held,
                { status: 'paused', source: 'runtime', reason: 'Successor runtime preparation failed before its first native invocation.',
                  at: Math.max(held.goal.updatedAt + 1, Math.floor(Date.now() / 1000)) }));
            }
          }
          throw error;
        } finally { unsubscribe(); if (!retainSuccessorSession) session.dispose(); }
        return continued(request);
      });
    },
  });
}
