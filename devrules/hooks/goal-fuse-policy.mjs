// Pure policy shared by live hooks and feature-only replay. No text or paths
// enter the ledger: callers supply opaque product/probe identities.
import { executedCommandText, parseShellCommand } from './safeguard-shell-segments.mjs';
export const GOAL_FUSE_DEFAULTS = Object.freeze({ mode: 'shadow', noProgressTurns: 3,
  waitRepeatLimit: 2, waitMaxMinutes: 90, probeLimit: 8, probeWindowMinutes: 30 });
export const GOAL_FUSE_PROBE_CLASSES = Object.freeze(['device-probe', 'publish-gate', 'xcresult',
  'network', 'git-read', 'devrules-cli', 'xcodebuild', 'simulator', 'poll-stdin']);
const EXTERNAL_PROBES = new Set(['device-probe', 'publish-gate', 'xcresult', 'network']);

export function goalFuseProbeLimit(config, probeClass) {
  if (Object.hasOwn(config.probeLimits || {}, probeClass)) return config.probeLimits[probeClass];
  // The legacy scalar remains the default for external-condition probes only.
  // Routine analysis reads are not a wall-polling signal.
  return EXTERNAL_PROBES.has(probeClass) ? config.probeLimit : null;
}

export function goalFuseConfig(project = {}, global = {}) {
  const input = project.goalFuse || {};
  const config = { ...GOAL_FUSE_DEFAULTS, ...input };
  if (!['shadow', 'enforce', 'off'].includes(config.mode)) throw new Error('invalid goalFuse mode');
  for (const key of ['noProgressTurns', 'waitRepeatLimit', 'waitMaxMinutes', 'probeLimit', 'probeWindowMinutes']) {
    if (!Number.isSafeInteger(config[key]) || config[key] < 1) throw new Error(`invalid goalFuse ${key}`);
  }
  if (input.probeLimits !== undefined) {
    if (!input.probeLimits || typeof input.probeLimits !== 'object' || Array.isArray(input.probeLimits)) throw new Error('invalid goalFuse probeLimits');
    for (const [probeClass, limit] of Object.entries(input.probeLimits)) {
      if (!GOAL_FUSE_PROBE_CLASSES.includes(probeClass) || (limit !== null && (!Number.isSafeInteger(limit) || limit < 1))) throw new Error('invalid goalFuse probeLimits entry');
    }
  }
  if (global.goalFuse?.mode === 'off') config.mode = 'off';
  return config;
}

export function goalWaitClass(wait = {}) {
  if (wait.reasonId) return String(wait.reasonId).slice(0, 160);
  const text = String(wait.reason || wait.wait_class || '').toLowerCase();
  for (const [id, pattern] of [['device', /device|locked|unlock|设备|锁屏/],
    ['account', /auth|login|account|登录|账号/], ['release', /apple|store|review|release|审核|发布/],
    ['network', /network|tls|fetch|网络/], ['resource', /resource|lease|busy|资源/]]) {
    if (pattern.test(text)) return id;
  }
  return 'external-other';
}

// Metadata exemptions are exact standalone reads, never substring matches.
export function classifyGoalProbe(command) {
  const raw = String(command || '').trim();
  const parsed = parseShellCommand(raw);
  const text = parsed.complete ? executedCommandText(parsed).replace(/;\s*$/u, '').trim() : raw;
  if (/^(?:git\s+(?:-C\s+(?:"[^"]+"|'[^']+'|[^\s;&|]+)\s+)?)?(?:rev-parse\s+(?:--show-toplevel|--git-dir|--show-object-format)|symbolic-ref\s+--short\s+HEAD)$/u.test(text)
    || /^devrules\s+(?:--version|location\s+(?:source|show))$/u.test(text)) return '';
  if (/device[- ]probe|devicectl\s+(?:list|device\s+info)|simctl\s+list/iu.test(text)) return 'device-probe';
  if (/publish[- ]readiness|publish[- ]gate/iu.test(text)) return 'publish-gate';
  if (/xcresulttool/iu.test(text)) return 'xcresult';
  if (/\bgit\s+(?:-C\s+(?:"[^"]+"|'[^']+'|\S+)\s+)?(?:fetch|ls-remote)\b/u.test(text)
    || /\bopenssl\s+s_client\b/u.test(text)
    || (/\bcurl\b/u.test(text) && !/(?:--data\b|--data-|--upload-file\b|\s-[dT]\b|(?:--request|\s-X)\s*(?:POST|PUT|PATCH|DELETE)\b)/iu.test(text))
    || /\bwget\s+[^;&|]*--spider\b/u.test(text)) return 'network';
  if (/\bgit\s+(?:-C\s+(?:"[^"]+"|'[^']+'|\S+)\s+)?(?:status|diff|log|show|ls-files|ls-tree|rev-list|rev-parse|branch)\b/u.test(text)) return 'git-read';
  if (/\bdevrules\b/u.test(text)) return 'devrules-cli';
  return '';
}

export const GOAL_FUSE_INSTRUCTION = 'devrules Goal fuse is enabled by project configuration (goalFuse.mode=enforce). Diagnose the repeated lack of progress and repair task-owned causes; continue every safe executable requirement. Stop only the unchanged attempt while an actual external or protected action waits. Use update_goal with "blocked" only when its real external-blocker conditions are met, "paused" only at the user\'s explicit request, and "complete" only after verifying the whole outcome. Do not create a replacement Goal or more evidence-only work. Read back the Goal status before ending.';
export function goalFuseInstruction(rule, config) {
  const condition = {
    'no-product-progress': `${config.noProgressTurns} native Goal turns without product progress`,
    'wait-repeat': `${config.waitRepeatLimit} same-reason WAITs without new verified probe evidence or product progress`,
    'wait-duration': `WAIT parking reached ${config.waitMaxMinutes} minutes`,
  }[rule];
  return `${GOAL_FUSE_INSTRUCTION} Trigger: ${rule}; ${condition}.`;
}
export const GOAL_PROBE_INSTRUCTION = 'Repeated probes produced no product progress. Stop this probe loop; consult the known walls in the project profile (memory/project-profile.md or personal-records/source-project-profile.md), use a bounded polling plan with an owner and resume condition, and escalate the unchanged obstacle to the user or supervisor.';

export function advanceGoalFuse(previous = {}, event, config = GOAL_FUSE_DEFAULTS) {
  if (config.mode === 'off') return { state: previous, events: [], block: false };
  const at = Number(event.at);
  if (!Number.isFinite(at)) throw new Error('goalFuse requires an event time');
  const state = { digest: '', stalledTurns: 0, probes: [], waits: {}, ...previous };
  state.probes = [...state.probes]; state.waits = { ...state.waits };
  const events = [];
  let instruction = ''; let wouldBlock = false;
  const record = (rule) => { events.push({ rule, at }); wouldBlock = true; };
  const changed = Boolean(event.digest && state.digest && event.digest !== state.digest);
  const observed = Boolean(event.digest);
  const baseline = observed && (!state.digest || state.observationKnown === false);
  const comparable = observed && Boolean(state.digest) && state.observationKnown !== false;
  const human = event.kind === 'direct' && event.turnRef !== state.lastHumanTurn;
  if (changed || human) {
    state.stalledTurns = 0; state.probes = []; state.waits = {};
    state.lastProgressAt = at; state.productTurn = event.turnRef;
    // A user message realigns the task. Product edits alone cannot bypass a
    // previously issued stop instruction without a stopped Goal readback.
    if (human) { state.fuse = null; state.lastHumanTurn = event.turnRef; }
  }
  if (event.digest) state.digest = event.digest;
  if (baseline) {
    state.stalledTurns = 0;
    state.lastProgressAt = at;
    state.productTurn = event.turnRef;
  }
  if (observed || event.type === 'stop') state.observationKnown = observed;
  if (event.goalStopped === true) { state.fuse = null; state.goalStopped = true; }
  if (human) state.goalStopped = false;
  if (state.goalStopped && event.kind === 'goal') return { state, events, block: false };
  if (event.kind === 'goal') state.goalSeen = true;
  const active = event.kind === 'goal' || state.goalSeen;
  if (!active) return { state, events, block: false };
  const evidenceKey = event.probeRef || event.probeClass || 'probe';
  if (event.type === 'post' && event.probeRef && event.probeClass && !event.probeEvidence) {
    // An attempted command or unreadable result cannot establish an unchanged
    // external condition. Break this operation's result-comparison chain.
    state.probes = state.probes.filter((probe) => probe.action !== event.probeRef);
    state.probeEvidence = { ...state.probeEvidence };
    delete state.probeEvidence[evidenceKey];
  }
  if (event.probeEvidence && event.probeEvidence !== state.probeEvidence?.[evidenceKey]) {
    const previouslyObserved = Boolean(state.probeEvidence?.[evidenceKey]);
    state.probeEvidence = { ...state.probeEvidence, [evidenceKey]: event.probeEvidence };
    state.probes = state.probes.filter((probe) => probe.action !== event.probeRef);
    // New verified probe results forgive repetition, never product stagnation
    // or the elapsed parking bound. Receipt filenames are not probe results.
    if (previouslyObserved) state.waits = Object.fromEntries(Object.entries(state.waits).map(([key, wait]) => [key, { ...wait, count: 0 }]));
  }
  const probeLimit = goalFuseProbeLimit(config, event.probeClass);
  const activeWaits = Object.values(state.waits).filter((wait) => wait.count > 0);
  const waiting = activeWaits.length > 0;
  // Class alone does not prove wall polling: early device/build exploration
  // can contain many reads before its first product edit. Budget external
  // probes only after an admitted WAIT; explicit routine-read budgets remain
  // independent and still require the no-product-progress window below.
  const probeAdmitted = !EXTERNAL_PROBES.has(event.probeClass) || waiting;
  if (['probe','post'].includes(event.type) && event.probeClass && event.probeRef && state.observationKnown
    && state.probeEvidence?.[event.probeRef]
    && probeLimit !== null && probeAdmitted) {
    const cutoff = Math.max(at - config.probeWindowMinutes * 60000,
      EXTERNAL_PROBES.has(event.probeClass) ? Math.min(...activeWaits.map((wait) => wait.since)) : -Infinity);
    state.probes = state.probes.filter((probe) => probe.at >= cutoff);
    if (event.type === 'post') {
      if (event.eventRef && state.probes.some((probe) => probe.ref === event.eventRef)) return { state, events, block: false };
      state.probes.push({ at, class: event.probeClass, action: event.probeRef, ref: event.eventRef || '' });
    }
    // Bound storage even when a host ignores every denied action.
    state.probes = state.probes.slice(-1024);
    if (event.type === 'probe' && event.kind === 'goal' && at - (state.lastProgressAt ?? -Infinity) > config.probeWindowMinutes * 60000
      && state.probes.filter((probe) => probe.class === event.probeClass && probe.action === event.probeRef).length >= probeLimit) {
      record('probe-repeat'); events.at(-1).probeClass = event.probeClass; instruction = GOAL_PROBE_INSTRUCTION;
    }
  }
  if (event.type === 'stop') {
    if (event.stopRef && event.stopRef === state.lastStop) {
      // A second final with no intervening work is still noncompliance. Do not
      // let an identical reply bypass the mandatory instruction; do not count
      // it as another no-progress turn or WAIT claim either.
      if (config.mode === 'enforce' && state.fuse) {
        if (event.nativeScheduling === true) return { state, events, block: false };
        if (state.fuse.attempts < 2) {
          state.fuse = { ...state.fuse, attempts: state.fuse.attempts + 1 };
          return { state, events, wouldBlock: true, block: true, instruction: goalFuseInstruction(state.fuse.rule, config) };
        }
        events.push({ rule: 'fuse-noncompliance', at });
      }
      return { state, events, block: false };
    }
    state.lastStop = event.stopRef;
    const freshTurn = event.turnRef !== state.lastTurn;
    if (event.kind === 'goal' && freshTurn && comparable && !changed && state.productTurn !== event.turnRef) state.stalledTurns++;
    state.lastTurn = event.turnRef;
    if (event.kind === 'goal' && comparable && state.stalledTurns >= config.noProgressTurns) record('no-product-progress');
    if (event.wait && event.kind === 'goal') {
      const id = goalWaitClass(event.wait);
      const before = state.waits[id] || { since: at, count: 0 };
      const wait = { ...before, count: before.count + (freshTurn ? 1 : 0) };
      state.waits[id] = wait;
      if (wait.count >= config.waitRepeatLimit) record('wait-repeat');
    }
    if (event.kind === 'goal' && Object.values(state.waits).some((wait) => at - wait.since >= config.waitMaxMinutes * 60000)) record('wait-duration');
    if (events.length && config.mode === 'enforce' && !state.fuse) state.fuse = { rule: events[0].rule, attempts: 0 };
    if (state.fuse && event.kind === 'goal' && config.mode === 'enforce') {
      instruction = goalFuseInstruction(state.fuse.rule, config);
      if (event.nativeScheduling === true) {
        // Stop has delivered nothing. Only the native tool-context adapter
        // acknowledges an instruction and spends its two-delivery allowance.
        wouldBlock = false;
        if (state.fuse.attempts >= 2) events.push({ rule: 'fuse-noncompliance', at });
      }
      else if (state.fuse.attempts < 2) { state.fuse = { ...state.fuse, attempts: state.fuse.attempts + 1 }; wouldBlock = true; }
      else { events.push({ rule: 'fuse-noncompliance', at }); wouldBlock = false; }
    }
  }
  return { state, events, wouldBlock, block: config.mode === 'enforce' && wouldBlock, instruction };
}
