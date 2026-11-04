import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { goalFuseConfig, advanceGoalFuse, classifyGoalProbe, goalWaitClass, goalFuseProbeLimit, GOAL_FUSE_INSTRUCTION, goalFuseInstruction } from './goal-fuse-policy.mjs';
import { goalFuseProductDigest } from './goal-fuse-progress.mjs';
import { codexGoalFuseTrigger } from './codex-continuity-recovery.mjs';
import { workflowWaitReceiptFromText } from './workflow-wait-admission.mjs';
import { withFileLock } from './safe-files.mjs';

export const GOAL_PRODUCT_STALL_TURNS = 3;
export const GOAL_PRODUCT_STALL_REASON = GOAL_FUSE_INSTRUCTION;
export const GOAL_FUSE_STATE_LOCK_ERROR_CODE = 'DEVRULES_GOAL_FUSE_STATE_LOCKED';
const ref = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const dataDirectory = (repo, sessionKey, home) => path.join(home, '.local', 'share', 'devrules', 'goal-fuse-v1',
  ref(path.resolve(repo)).slice(0, 20), ref(sessionKey).slice(0, 24));

class GoalFuseStateLockError extends Error {
  constructor() {
    super('Goal-fuse enforcement could not verify state because another observation is still active.');
    this.name = 'GoalFuseStateLockError';
    this.code = GOAL_FUSE_STATE_LOCK_ERROR_CODE;
  }
}

export function codexGoalStoppedReadback(tool, input, response) {
  const direct = /(?:^|[._])(?:update_goal|get_goal)$/u.test(tool);
  // Code-mode may expose only functions.exec. Admit only one exact API
  // forwarding call, never arbitrary code mentioning a Goal status.
  const forwarded = /(?:^|[._])exec$/u.test(tool) && /^\s*text\(await tools\.(?:get_goal\(\{\s*\}\)|update_goal\(\{\s*(?:status|"status")\s*:\s*["'](?:paused|blocked|complete)["']\s*\}\))\);?\s*$/u.test(String(input.code || ''));
  if ((!direct && !forwarded) || response?.isError === true) return false;
  const candidates = [response];
  if (forwarded) {
    for (const part of response?.content || []) {
      if (part.type !== 'text' || typeof part.text !== 'string' || part.text.length > 65536) continue;
      try { candidates.push(JSON.parse(part.text)); } catch { /* transport label, not a Goal result */ }
    }
  }
  return candidates.some((value) => value && value.isError !== true
    && ['paused', 'blocked', 'complete', 'completed'].includes(value.status || value.goal?.status || value.structuredContent?.status));
}

async function jsonFile(file, missing = {}) {
  let info;
  try { info = await fs.lstat(file); } catch (error) { if (error.code === 'ENOENT') return missing; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || info.size > 1024 * 1024) throw new Error('unsafe goalFuse JSON file');
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

export async function loadGoalFuseConfig(repo, home = os.homedir()) {
  const project = await jsonFile(path.join(repo, 'devrules', 'config.json'));
  const global = await jsonFile(path.join(home, '.config', 'devrules', 'goal-fuse.json'));
  if (process.env.DEVRULES_GOAL_FUSE_MODE === 'off') global.goalFuse = { mode: 'off' };
  return goalFuseConfig(project, global);
}

async function directory(target) {
  await fs.mkdir(target, { recursive: true, mode: 0o700 });
  const info = await fs.lstat(target);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('unsafe goalFuse directory');
}

async function writeState(target, state) {
  const temporary = path.join(target, `${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  await fs.writeFile(temporary, `${JSON.stringify(state)}\n`, { mode: 0o600, flag: 'wx' });
  await fs.rename(temporary, path.join(target, 'state.json'));
}

// Device-local metadata ledger; hook events are serialized without stealing
// locks. Replay calls the pure policy, never this persistence adapter.
export async function observeCodexGoalProductTurn({ repo, sessionKey, triggerKind, homeDir = os.homedir(),
  event = {}, config: supplied, digest: suppliedDigest } = {}) {
  if (!repo || !sessionKey) return { block: false, stalledTurns: 0 };
  const config = supplied || await loadGoalFuseConfig(repo, homeDir);
  if (config.mode === 'off') return { block: false, stalledTurns: 0, mode: 'off' };
  // A direct turn seeds a baseline before the first automatic turn. Unknown
  // triggers never invent a Goal or human progress.
  if (triggerKind === 'unknown') return { block: false, stalledTurns: 0, mode: config.mode };
  // A probe without a configured budget contributes no policy state. Avoid
  // creating directories, computing product digests, and contending on the
  // session ledger for routine reads such as the default unmetered git-read.
  if (event.type === 'probe' && goalFuseProbeLimit(config, event.probeClass) === null) {
    return { block: false, stalledTurns: 0, mode: config.mode, observed: false };
  }
  const target = dataDirectory(repo, sessionKey, homeDir);
  try {
    let privateDirectory = homeDir;
    for (const segment of path.relative(homeDir, target).split(path.sep)) {
      privateDirectory = path.join(privateDirectory, segment);
      await directory(privateDirectory);
    }
    return await withFileLock(path.join(target, 'state-v2.lock'), async () => {
      const previous = await jsonFile(path.join(target, 'state.json'));
      let digest = suppliedDigest;
      // Product changes are compared at a completed turn. Tool probes and
      // native resume use that last completed observation; they do not rehash
      // the entire worktree before every command or poll.
      if (digest === undefined && ['probe','post','resume'].includes(event.type)) {
        digest = previous.observationKnown === false ? '' : previous.digest || '';
      }
      if (digest === undefined) {
        try { digest = await goalFuseProductDigest(repo, config.progressPaths); }
        catch (error) {
          // A missing or failed product observation is unknown, not unchanged
          // progress or evidence that the caller's tool is unsafe. Preserve the
          // last known digest and counters; never reset or advance them here.
          await fs.appendFile(path.join(target, 'events.jsonl'), `${JSON.stringify({
            rule: 'product-observation-unavailable', mode: config.mode, at: Date.now(), wouldBlock: false })}\n`, { mode: 0o600 });
          const unavailable = { ...previous, observationKnown: false };
          await writeState(target, unavailable);
          return { block: false, mode: config.mode, unavailable: true, stalledTurns: previous.stalledTurns || 0 };
        }
      }
      const result = advanceGoalFuse(previous, { ...event, digest, kind: triggerKind,
        type: event.type || 'stop', at: event.at ?? Date.now() }, config);
      const nativeInstruction = event.type === 'resume' && config.mode === 'enforce'
        && result.state.fuse && !result.state.goalStopped && result.state.fuse.attempts < 2
        && result.state.fuse.contextTurn !== event.turnRef;
      if (nativeInstruction) result.state.fuse = { ...result.state.fuse,
        contextTurn: event.turnRef, attempts: result.state.fuse.attempts + 1 };
      await writeState(target, result.state);
      for (const entry of result.events) await fs.appendFile(path.join(target, 'events.jsonl'),
        `${JSON.stringify({ ...entry, mode: config.mode, wouldBlock: result.wouldBlock === true })}\n`, { mode: 0o600 });
      return { ...result, stalledTurns: result.state.stalledTurns, mode: config.mode, digest,
        ...(nativeInstruction
          ? { instruction: goalFuseInstruction(result.state.fuse.rule, config) } : {}) };
      }, { waitMs: 2_000, retryDelayMs: 20, staleMs: 1_000 });
  } catch (error) {
    // Shadow mode is telemetry only: a failure to record telemetry cannot
    // deny an otherwise permitted command. Enforce mode remains fail-closed,
    // but its lock diagnostic is deliberately path- and payload-free.
    if (config.mode === 'shadow') {
      return { block: false, mode: 'shadow', unavailable: true,
        reasonCode: error?.code === 'ELOCKED' ? 'state-lock-busy' : 'state-observation-failed' };
    }
    if (error?.code === 'ELOCKED') throw new GoalFuseStateLockError();
    throw error;
  }
}

export async function codexGoalFuseEvent(payload, repo, type, { protocolText = '', wait, homeDir, trigger: suppliedTrigger } = {}) {
  if (!repo || !payload.session_id) return { block: false };
  const trigger = suppliedTrigger || await codexGoalFuseTrigger(payload, repo);
  if (!['direct', 'goal'].includes(trigger.kind) || trigger.hostLimited) return { block: false };
  const config = await loadGoalFuseConfig(repo, homeDir);
  if (config.mode === 'off') return { block: false, mode: 'off' };
  if (trigger.kind === 'direct' && !trigger.nativeGoal) {
    let prior;
    try { prior = await jsonFile(path.join(dataDirectory(repo, payload.session_id, homeDir || os.homedir()), 'state.json'), null); }
    catch (error) {
      if (config.mode === 'shadow') return { block: false, mode: 'shadow', unavailable: true, reasonCode: 'state-read-failed' };
      throw error;
    }
    if (!prior) return { block: false, mode: config.mode };
  }
  const tool = String(payload.tool_name || payload.toolName || payload.tool || '');
  const input = payload.tool_input || payload.toolInput || {};
  const command = input.command || input.cmd || input.code || '';
  const event = { type, turnRef: ref(payload.turn_id), at: Date.now(),
    nativeScheduling: type === 'stop',
    // Tool response content is never retained. Only a successful goal API
    // readback may discharge an issued instruction, never assistant prose.
    goalStopped: false };
  event.probeRef = ref(JSON.stringify([tool, path.resolve(input.workdir || input.cwd || payload.cwd || repo), command.trim()]));
  event.eventRef = payload.tool_use_id ? ref(payload.tool_use_id) : '';
  if (type === 'probe') {
    event.probeClass = classifyGoalProbe(command);
    if (!event.probeClass) return { block: false, mode: config.mode };
  } else if (type === 'post') {
    const response = payload.tool_response || payload.tool_result;
    event.goalStopped = codexGoalStoppedReadback(tool, input, response);
    const probe = classifyGoalProbe(command);
    event.probeClass = probe;
    // A new output identity must come from the tool lane, never evidence refs.
    // Hash only a bounded successful response; failed/oversized output stays unknown.
    if (probe && response && response.isError !== true
      && (response.exit_code === undefined || response.exit_code === 0)) {
      // Only structured observable state can refresh WAIT evidence. Changing
      // log timestamps, filenames or generic successful command output cannot.
      const observed = response.observableState || response.structuredContent?.observableState;
      if (observed && typeof observed === 'object') {
        const facts = Object.entries(observed).filter(([key, value]) =>
          /^(locked|available|connected|ready|approvalState|authState)$/u.test(key)
          && ['string', 'boolean', 'number'].includes(typeof value)).sort();
        if (facts.length) { event.probeClass = probe; event.probeEvidence = ref(JSON.stringify(facts)); }
      }
    }
  } else {
    const size = payload.transcript_path ? (await fs.stat(payload.transcript_path)).size : 0;
    event.stopRef = ref([payload.turn_id, payload.stop_hook_active, payload.last_assistant_message, protocolText, size].join(':'));
    const receipt = workflowWaitReceiptFromText(protocolText) || wait;
    // Preserve equality of reason IDs/categories without retaining arbitrary
    // receipt text (including malformed or accidentally private reason IDs).
    event.wait = receipt ? { reasonId: `reason-${ref(goalWaitClass(receipt)).slice(0, 32)}` } : undefined;
  }
  return observeCodexGoalProductTurn({ repo, sessionKey: payload.session_id, triggerKind: trigger.kind,
    homeDir, event, config });
}
