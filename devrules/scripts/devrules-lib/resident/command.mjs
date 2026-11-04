import {
  ensureResidentAgent,
  residentAgentStatus,
  uninstallResidentAgent,
} from './agent.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { loadAgents, listAgentTargets, notifyViaAgent, saveAgents } from './agents.mjs';
import { codexStatus, discoverCodexSessions, resumeCodexOperatorCheck } from './codex-host.mjs';
import { residentPaths, sessionKey } from './contract.mjs';
import { ensureConversation } from './conversation.mjs';
import { runResidentAudit } from './audit.mjs';
import { runResidentReflection } from './reflect.mjs';
import { loadSurprises, readSurpriseInput, reportSurprise, reviewSurprise } from './surprises.mjs';
import { loadResearch, researchAction, researchStatus } from './research.mjs';
import { buildOperatorCheckDirective, directiveTicket, operatorCheckMessage, writeDirective } from './directive.mjs';
import {
  applyOwnedRepoScope,
  loadResidentPolicy,
  maybeAdvanceMissions,
  maybeScanPortfolio,
  maybeScanUnderstanding,
  maybeWriteBrief,
  notifyPendingEscalations,
  residentPlan,
  residentReport,
  residentScan,
  residentStatus,
  residentTick,
  runSessionCheck,
  saveResidentPolicy,
  setResidentAllow,
  setResidentPaused,
} from './supervisor.mjs';
import { loadUnderstanding } from './understanding.mjs';
import { dispatchSettled, drainSettled } from './settled-supervisor.mjs';
import { loadResidentState, updateResidentState } from './store.mjs';
import {
  addEscalation,
  closeEscalation,
  loadEscalations,
  openEscalations,
} from './escalations.mjs';

const HELP = `devrules resident — device-resident continuation operator

Usage:
  devrules resident status [--json]
  devrules resident scan [--sessions-root <dir>] [--json]
  devrules resident plan [--sessions-root <dir>] [--json]
  devrules resident tick [--apply] [--sessions-root <dir>] [--max-actions <n>] [--json]
  devrules resident pause [--reason <text>]
  devrules resident resume
  devrules resident assist <repo> / unassist <repo>
  devrules resident allow <session-id|key|path> [--json]
  devrules resident disallow <session-id|key|path> [--json]
  devrules resident report [--limit <n>] [--json]
  devrules resident brief [--apply] [--json]
  devrules resident notify [--target <platform[:chat]>] [--list] [--subject <line>] [--file <path>] [message...]
  devrules resident escalate <title> [--detail <text>] [--source <text>]
  devrules resident escalations [--all] [--json]
  devrules resident resolve <id> [--note <text>]
  devrules resident dismiss <id> [--note <text>]
  devrules resident codex status|scan [--json]
  devrules resident codex check <session-id> [--apply] [--json]
  devrules resident check <session-id|key|file> [--after-settle] [--json]
  devrules resident settled dispatch <session-file> | drain [--apply] [--json]
  devrules resident portfolio scan [--workspace-root <dir>] [--apply] [--json]
  devrules resident understanding scan [--workspace-root <dir>] [--apply] [--force] [--json]
  devrules resident missions [--json]
  devrules resident mission-run <repo> [--apply] [--json]
  devrules resident decide <repo> "<decision>" [--json]
  devrules resident assist-owned [--apply] [--json]
  devrules resident check <session-id|session-file> [--json]
  devrules resident ensure-conversation [--dry-run|--apply] [--json]
  devrules resident audit [--alert] [--json]
  devrules resident reflect [--apply] [--json]
  devrules resident research list [--all] [--json]
  devrules resident research start|plan|begin|observe|review|stop [id] --file <JSON> [--apply] [--json]
  devrules resident surprise report --file <redacted-event.json> [--apply] [--json]
  devrules resident surprise list [--all] [--json]
  devrules resident surprise review <id> --file <review.json> [--apply] [--json]
  devrules resident ensure-agent [--interval-minutes <n>] [--watchdog] [--dry-run|--apply] [--json]
  devrules resident agent-status [--json]
  devrules resident uninstall-agent [--dry-run|--apply] [--json]

The operator only adopts sessions that carry an active durable DevRules goal.
A live Pi session's heartbeat blocks adoption; sessions without a heartbeat are
adopted only when allowlisted. Tick defaults to a dry run without --apply.`;

function output(io, text) {
  if (typeof io?.stdout === 'function') io.stdout(text);
  else process.stdout.write(text);
}

function parseOptions(argv) {
  const options = { apply: false, json: false, quiet: false, maxActions: null, limit: null, intervalMinutes: null, reason: '', workspaceRoots: [], positional: [], target: null, list: false, subject: '', file: null, detail: '', source: '', note: '', all: false, watchdog: false, force: false, alert: false };
  const rest = [...argv];
  while (rest.length > 0) {
    const token = rest.shift();
    if (token === '--json') options.json = true;
    else if (token === '--quiet') options.quiet = true;
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') { options.apply = false; options.dryRun = true; }
    else if (token === '--sessions-root' || token === '--session-dir') options.sessionsRoot = rest.shift();
    else if (token === '--workspace-root') options.workspaceRoots.push(rest.shift());
    else if (token === '--target') options.target = rest.shift() || '';
    else if (token === '--list') options.list = true;
    else if (token === '--all') options.all = true;
    else if (token === '--subject') options.subject = rest.shift() || '';
    else if (token === '--file') options.file = rest.shift() || '';
    else if (token === '--detail') options.detail = rest.shift() || '';
    else if (token === '--source') options.source = rest.shift() || '';
    else if (token === '--note') options.note = rest.shift() || '';
    else if (token === '--alert') options.alert = true;
    else if (token === '--force') options.force = true;
    else if (token === '--after-settle') options.afterSettlement = true;
    else if (token === '--watchdog') options.watchdog = true;
    else if (token === '--max-actions') options.maxActions = Number(rest.shift());
    else if (token === '--limit') options.limit = Number(rest.shift());
    else if (token === '--interval-minutes') options.intervalMinutes = Number(rest.shift());
    else if (token === '--reason') options.reason = rest.shift() || '';
    else if (token === '--home') options.homeDir = rest.shift();
    else if (token === '--data-root') options.dataRoot = rest.shift();
    else if (token === '--config-root') options.configRoot = rest.shift();
    else if (token === '--help' || token === '-h') options.help = true;
    else if (token.startsWith('--')) throw new Error(`unknown option: ${token}`);
    else options.positional.push(token);
  }
  return options;
}

function renderStatus(result) {
  const lines = [
    `resident operator: ${result.enabled ? 'enabled' : 'disabled'} (mode ${result.mode})`,
    `policy: ${result.policyPath} (${result.policyValid ? 'valid' : `invalid: ${result.policyError}`})`,
    `paused: ${result.paused ? `yes since ${result.pausedAt}${result.pausedReason ? ` (${result.pausedReason})` : ''}` : 'no'}`,
    `budget: ${result.budget.rounds}/${result.budget.dailyRounds ?? 'unlimited'} rounds today`,
    `schedule: every ${result.schedule.intervalMinutes} min, max ${result.schedule.maxRunMinutes} min/run, ${result.schedule.maxActionsPerTick} action(s)/tick`,
    `allowlist: ${result.adoption.allowlistSize} entr${result.adoption.allowlistSize === 1 ? 'y' : 'ies'}${result.adoption.allowUnknownPresence ? ' (unknown presence allowed)' : ''}`,
    `last tick: ${result.lastTick?.at || 'never'} (${result.lastTick?.actions ?? 0} action(s))`,
    ...(result.notify ? [`notify: ${result.notify.enabled ? 'enabled' : 'disabled'} via ${result.notify.agent}${result.notify.target ? ` -> ${result.notify.target}` : ' (no target: idle)'}`] : []),
    ...(result.escalations ? [`escalations: ${result.escalations.open} open${result.escalations.unNotified ? ` (${result.escalations.unNotified} 未通知)` : ''}`] : []),
    ...(result.understanding ? [`understanding: GitHub ${result.understanding.githubAvailable ? `${result.understanding.github} repos (${result.understanding.privateCount} private, ${result.understanding.activeCount} active/30d)` : 'unavailable'}; local missions: ${result.understanding.missions}`] : []),
  ];
  return `${lines.join('\n')}\n`;
}

function renderInventory(result) {
  const lines = [];
  for (const item of result.inventory) {
    const goal = item.goalObjective ? ` — ${item.goalObjective}` : '';
    lines.push(`${item.eligible ? 'ADOPT' : 'skip '} ${item.reason.padEnd(24)} presence=${item.presence.padEnd(6)} ${item.repoKey || '(no repo)'} ${item.sessionId || item.sessionFile}${goal}`);
  }
  return `${lines.join('\n')}\n`;
}

function renderPlan(result) {
  const lines = [
    `eligible actions: ${result.actions.length} (budget ${result.budget.rounds}/${result.budget.dailyRounds ?? 'unlimited'})`,
    ...result.actions.map((item) => `- ${item.reason} ${item.repoKey} ${item.sessionId} — ${item.goalObjective || '(goal)'}`),
  ];
  const skips = new Map();
  for (const item of result.skipped || []) skips.set(item.reason, (skips.get(item.reason) || 0) + 1);
  if (skips.size > 0) {
    lines.push('skipped:');
    for (const [reason, count] of [...skips.entries()].sort()) lines.push(`  ${reason}: ${count}`);
  }
  return `${lines.join('\n')}\n`;
}

export function renderTick(result) {
  const lines = [`tick ${result.applied ? 'applied' : 'dry-run'}: ${result.executed.length} action(s)`];
  for (const item of result.executed) {
    if (item.action === 'check') {
      const lane = item.lane ? `${item.lane} lane` : 'lane';
      const detail = item.reason ? `, reason: ${item.reason}` : '';
      const ticket = item.ticket ? `, ticket: ${item.ticket}` : '';
      lines.push(`- ${item.status} check (${lane}) ${item.repoKey} ${item.sessionId}${detail}${ticket}`);
      continue;
    }
    lines.push(`- ${item.status} ${item.repoKey} ${item.sessionId}: ${item.goalStatusBefore} -> ${item.goalStatusAfter} (${item.attempts} launch(es), ${Math.round((item.durationMs || 0) / 1000)}s${item.error ? `, error: ${item.error}` : ''})`);
  }
  if (!result.applied) lines.push(renderPlan(result).trimEnd());
  return `${lines.join('\n')}\n`;
}

function renderPortfolio(result) {
  const lines = [
    `portfolio ${result.status}: ${result.repoCount} repos (${result.readOnlyCount} read-only, ${result.dirtyCount} dirty)`,
    ...result.recentlyActive.map((repo) => `- ${repo.name} [${repo.policy}] ${repo.branch || '(no branch)'} ${repo.lastCommitAt ? repo.lastCommitAt.slice(0, 10) : 'no commits'} dirty=${repo.dirtyFiles}`),
  ];
  return `${lines.join('\n')}\n`;
}

function renderReport(result) {
  const portfolio = result.portfolio
    ? [
        `portfolio: ${result.portfolio.repoCount} repos (${result.portfolio.readOnlyCount} read-only, ${result.portfolio.dirtyCount} dirty), scanned ${result.portfolio.generatedAt}`,
      ]
    : [];
  const notify = [];
  const escalations = Array.isArray(result.escalations) && result.escalations.length > 0
    ? ['待你决策（open）：', ...result.escalations.slice(0, 10).map((entry) => `- [${entry.id}] ${entry.title}${entry.source ? ` (${entry.source})` : ''}`)]
    : [];
  const missions = result.understanding?.missions?.length > 0
    ? ['进行中任务（理解层发现）：', ...result.understanding.missions.slice(0, 8).map((mission) => `- ${mission.repo}: ${(mission.evidence || []).join(' ')}`)]
    : [];
  const lines = [
    `resident report ${result.generatedAt}`,
    renderStatus(result.status).trimEnd(),
    ...notify,
    ...escalations,
    ...missions,
    ...portfolio,
    'session dispositions:',
    ...[...Object.entries(result.counts).sort()].map(([reason, count]) => `  ${reason}: ${count}`),
    `planned actions: ${result.actions.length}`,
    'recent activity:',
    ...result.recentLogs.map((log) => `  ${log.ts} ${log.action} ${log.status || ''} ${log.sessionId || ''} ${log.reason || ''}${log.error ? ` error=${log.error}` : ''}`),
  ];
  return `${lines.join('\n')}\n`;
}

export async function runResidentCli(argv = [], io = {}) {
  const subcommand = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'status';
  const options = parseOptions(subcommand === argv[0] ? argv.slice(1) : argv);
  if (options.help || subcommand === 'help') {
    output(io, `${HELP}\n`);
    return { exitCode: 0 };
  }
  const paths = residentPaths(options);
  const common = {
    paths,
    sessionsRoot: options.sessionsRoot,
    homeDir: options.homeDir,
    maxActions: options.maxActions,
    workspaceRoots: options.workspaceRoots.length > 0 ? options.workspaceRoots : undefined,
  };
  const emit = (result, render) => {
    if (options.json) output(io, `${JSON.stringify(result, null, 2)}\n`);
    else output(io, render(result));
  };
  const exitCodeOf = (result) => (result?.status === 'blocked' ? 1 : 0);

  if (subcommand === 'status') {
    const result = await residentStatus(common);
    emit(result, renderStatus);
    return { exitCode: 0 };
  }
  if (subcommand === 'scan') {
    const result = await residentScan(common);
    emit(result, renderInventory);
    return { exitCode: 0 };
  }
  if (subcommand === 'plan') {
    const result = await residentPlan({ ...common, maxActions: options.maxActions ?? undefined });
    emit(result, renderPlan);
    return { exitCode: 0 };
  }
  if (subcommand === 'tick') {
    const result = await residentTick({ ...common, maxActions: options.maxActions ?? undefined, apply: options.apply });
    if (options.quiet) {
      output(io, `resident tick applied=${result.applied} executed=${result.executed.length} reason=${result.reason || 'ok'}\n`);
    } else {
      emit(result, renderTick);
    }
    return { exitCode: result.reason === 'invalid-policy' ? 1 : 0 };
  }
  if (subcommand === 'pause') {
    const result = await setResidentPaused({ ...common, paused: true, reason: options.reason });
    emit(result, (value) => `resident operator paused${value.pausedAt ? ` at ${value.pausedAt}` : ''}\n`);
    return { exitCode: 0 };
  }
  if (subcommand === 'resume') {
    const result = await setResidentPaused({ ...common, paused: false });
    emit(result, () => 'resident operator resumed\n');
    return { exitCode: 0 };
  }
  if (subcommand === 'assist' || subcommand === 'unassist') {
    const repo = options.positional[0];
    if (!repo) throw new Error(`${subcommand} requires a repository name`);
    const policyLoad = await loadResidentPolicy(paths);
    if (!policyLoad.valid) throw new Error(`resident policy is invalid: ${policyLoad.error}`);
    const list = new Set(policyLoad.policy.repos.assisted || []);
    const readOnly = new Set(policyLoad.policy.repos.readOnly || []);
    if (subcommand === 'assist') {
      list.add(repo);
      // An explicit opt-in overrides the blanket read-only default; keeping the
      // repository in both lists would be contradictory device policy.
      readOnly.delete(repo);
    } else {
      list.delete(repo);
    }
    const saved = await saveResidentPolicy(paths, {
      ...policyLoad.policy,
      repos: { ...policyLoad.policy.repos, assisted: [...list], readOnly: [...readOnly] },
    });
    emit(
      { command: subcommand, repo, assisted: saved.repos.assisted },
      (value) => `${value.command}: ${value.repo} (assisted repositories: ${value.assisted.length})\n`,
    );
    return { exitCode: 0 };
  }
  if (subcommand === 'allow' || subcommand === 'disallow') {
    const entry = options.positional[0];
    if (!entry) throw new Error(`${subcommand} requires a session id, key, or session path`);
    const result = await setResidentAllow({ ...common, entry, remove: subcommand === 'disallow' });
    emit(result, (value) => `${value.command}: ${value.entry} (allowlist size ${value.allowlist.length})\n`);
    return { exitCode: 0 };
  }
  if (subcommand === 'brief') {
    const plan = await residentPlan(common);
    const text = await maybeWriteBrief({ ...common, plan, apply: options.apply, now: new Date() });
    if (!text) {
      emit({ command: 'brief', status: 'not-due' }, () => 'brief: not due (next brief after the configured interval)\n');
      return { exitCode: 0 };
    }
    if (options.json) {
      emit({ command: 'brief', status: options.apply ? 'applied' : 'dry-run', path: paths.briefPath }, () => '');
    } else {
      output(io, text.endsWith('\n') ? text : `${text}\n`);
    }
    return { exitCode: 0 };
  }
  if (subcommand === 'notify') {
    if (options.target !== null) {
      const load = await loadAgents(paths);
      if (!load.valid) throw new Error(`resident agents config is invalid: ${load.error}`);
      const agentName = load.agents.notify.agent;
      const next = JSON.parse(JSON.stringify(load.agents));
      next.agents[agentName].target = options.target;
      const saved = await saveAgents(paths, next);
      emit(
        { command: 'notify', status: 'target-set', agent: agentName, target: saved.agents[agentName].target },
        (value) => `notify target: ${value.agent} -> ${value.target || '(empty: notifications idle)'}\n`,
      );
      return { exitCode: 0 };
    }
    if (options.list) {
      const result = await listAgentTargets({ paths });
      emit(result, (value) => (value.status === 'ok' ? `${value.stdout}\n` : `targets: ${value.status} (${value.reason || ''})\n`));
      return { exitCode: result.status === 'ok' ? 0 : 1 };
    }
    const message = options.file
      ? await fs.readFile(options.file, 'utf8')
      : options.positional.join(' ').trim();
    if (!message) throw new Error('notify requires a message, --file, --list, or --target');
    const result = await notifyViaAgent({
      paths,
      subject: options.subject || '[devrules resident]',
      body: message,
      now: new Date(),
    });
    emit(result, (value) => `notify: ${value.status}${value.reason ? ` (${value.reason})` : ''}${value.agent ? ` via ${value.agent}` : ''}${value.stderr ? `\n  ${String(value.stderr).split('\n')[0].slice(0, 220)}` : ''}\n`);
    return { exitCode: result.status === 'failed' ? 1 : 0 };
  }
  if (subcommand === 'decide') {
    const repo = options.positional[0];
    const note = options.positional.slice(1).join(' ').trim() || options.note;
    if (!repo || !note) throw new Error('decide requires <repo> "<decision>"');
    const now = new Date();
    // A decision is a targeted field: merge it into the current state instead of
    // writing the snapshot this command loaded.
    await updateResidentState(paths, (fresh) => {
      fresh.decisions = { ...(fresh.decisions || {}), [repo]: { note: note.slice(0, 2000), at: new Date(now).toISOString() } };
    }, { now });
    // The decision answers any open question for that repository, and the next
    // mission run for it receives the note as a constraint.
    const open = openEscalations((await loadEscalations(paths, { now })).record);
    const matching = open.filter((entry) => entry.source === `resident-mission:${repo}` || entry.title.includes(repo));
    const resolved = [];
    for (const entry of matching) {
      await closeEscalation(paths, entry.id, { note: `决定：${note}`.slice(0, 1000), now });
      resolved.push(entry.id);
    }
    emit(
      { command: 'decide', repo, note, resolved },
      (value) => `decide: ${value.repo} — 已记录决定并关闭 ${value.resolved.length} 条相关待决项\n`,
    );
    return { exitCode: 0 };
  }
  if (subcommand === 'escalate') {
    const title = options.positional.join(' ').trim();
    if (!title) throw new Error('escalate requires a title');
    const result = await addEscalation(paths, {
      title,
      detail: options.detail,
      source: options.source || 'cli',
      now: new Date(),
    });
    if (result.created) {
      await notifyPendingEscalations({ paths }).catch(() => null);
    }
    emit(
      { command: 'escalate', created: result.created, entry: result.entry },
      (value) => (value.created
        ? `escalation ${value.entry.id}: ${value.entry.title}\n`
        : `already open: ${value.entry.id}: ${value.entry.title}\n`),
    );
    return { exitCode: 0 };
  }
  if (subcommand === 'escalations') {
    const loaded = await loadEscalations(paths, { now: new Date() });
    const items = options.all ? loaded.record.escalations : openEscalations(loaded.record);
    emit(
      { command: 'escalations', valid: loaded.valid, count: items.length, escalations: items },
      (value) => (value.count === 0
        ? 'no escalations\n'
        : `${value.escalations.map((entry) => `[${entry.id}] ${entry.status} ${entry.title}${entry.source ? ` (${entry.source})` : ''}`).join('\n')}\n`),
    );
    return { exitCode: 0 };
  }
  if (subcommand === 'resolve' || subcommand === 'dismiss') {
    const id = options.positional[0];
    if (!id) throw new Error(`${subcommand} requires an escalation id`);
    const result = await closeEscalation(paths, id, {
      status: subcommand === 'resolve' ? 'resolved' : 'dismissed',
      note: options.note,
      now: new Date(),
    });
    if (!result.closed) throw new Error(`cannot ${subcommand} ${id}: ${result.reason}`);
    emit(
      { command: subcommand, entry: result.entry },
      (value) => `${value.command} ${value.entry.id}: ${value.entry.title}\n`,
    );
    return { exitCode: 0 };
  }
  if (subcommand === 'codex') {
    const action = options.positional[0] || 'status';
    if (action === 'status') {
      const status = await codexStatus({ homeDir: options.homeDir });
      emit(status, (value) => `codex: ${value.ready ? 'ready' : 'unavailable'}${value.reason ? ` (${value.reason})` : ''} binary=${value.binary || '(none)'} sessions=${value.sessions}\n`);
      return { exitCode: 0 };
    }
    if (action === 'scan') {
      const sessions = await discoverCodexSessions({ homeDir: options.homeDir });
      emit({ command: 'codex scan', count: sessions.length, sessions }, (value) => (value.count === 0
        ? 'no codex sessions\n'
        : `${value.sessions.map((session) => `- ${session.sessionId} ${session.cwd} last-user=${session.lastUserAt || 'unknown'}`).join('\n')}\n`));
      return { exitCode: 0 };
    }
    if (action === 'check') {
      const target = options.positional[1];
      if (!target) throw new Error('codex check requires a session id');
      const sessions = await discoverCodexSessions({ homeDir: options.homeDir });
      const session = sessions.find((item) => item.sessionId === target || (target.length >= 8 && item.sessionId.startsWith(target)));
      if (!session) throw new Error(`codex session not found: ${target}`);
      const prompt = operatorCheckMessage(directiveTicket());
      if (options.apply !== true) {
        emit(
          { command: 'codex check', status: 'dry-run', sessionFile: session.sessionFile, sessionId: session.sessionId, promptLength: prompt.length },
          (value) => `codex check dry-run: ${value.sessionId} (prompt ${value.promptLength} chars; rerun with --apply)\n`,
        );
        return { exitCode: 0 };
      }
      const status = await codexStatus({ homeDir: options.homeDir, sessions: sessions.length });
      if (!status.ready) {
        emit({ command: 'codex check', status: 'unavailable', reason: status.reason, host: status }, (value) => `codex check unavailable: ${value.reason}\n`);
        return { exitCode: 0 };
      }
      const result = await resumeCodexOperatorCheck({
        binary: status.binary,
        sessionId: session.sessionId,
        cwd: session.cwd && path.isAbsolute(session.cwd) ? session.cwd : process.cwd(),
        prompt,
        timeoutMs: 600_000,
      });
      emit({ command: 'codex check', sessionId: session.sessionId, ...result }, (value) => `codex check: ${value.status}${value.reason ? ` (${value.reason})` : ''}\n`);
      return { exitCode: result.status === 'failed' ? 1 : 0 };
    }
    throw new Error(`unknown codex action: ${action}`);
  }
  if (subcommand === 'research') {
    const action = options.positional[0] || 'list';
    const result = action === 'list'
      ? { requests: (await loadResearch(paths)).requests
        .filter((entry) => options.all || researchStatus(entry) !== 'settled')
        .map((entry) => ({ ...entry, status: researchStatus(entry) })) }
      : await researchAction(paths, action, options.positional[1], await readSurpriseInput(options.file), {
        apply: options.apply, understanding: await loadUnderstanding(paths),
      });
    emit(result, (value) => `${JSON.stringify(value, null, 2)}\n`);
    return { exitCode: 0 };
  }
  if (subcommand === 'surprise') {
    const action = options.positional[0] || 'list';
    let result;
    if (action === 'list') {
      const record = await loadSurprises(paths);
      const events = record.events.filter((entry) => options.all || entry.status === 'pending');
      result = { command: 'surprise list', count: events.length, events };
    } else if (action === 'report') {
      result = await reportSurprise(paths, await readSurpriseInput(options.file), { apply: options.apply });
    } else if (action === 'review') {
      const id = options.positional[1];
      if (!id) throw new Error('surprise review requires an event id');
      result = await reviewSurprise(paths, id, await readSurpriseInput(options.file), { apply: options.apply });
    } else throw new Error(`unknown surprise action: ${action}`);
    emit(result, (value) => `${JSON.stringify(value, null, 2)}\n`);
    return { exitCode: 0 };
  }
  if (subcommand === 'reflect') {
    const stateLoad = await loadResidentState(paths, { now: new Date() });
    const result = await runResidentReflection({ paths, state: stateLoad.state, now: new Date(), apply: options.dryRun !== true });
    emit(result, (value) => {
      const lines = [`resident reflect: ${value.findings.length === 0 ? 'clean' : 'repaired'}${value.applied ? '' : '（dry-run）'}`];
      for (const finding of value.findings) lines.push(`  · ${finding}`);
      if (value.actions.length > 0) lines.push(`  动作: ${value.actions.join(', ')}`);
      return `${lines.join('\n')}\n`;
    });
    return { exitCode: 0 };
  }
  if (subcommand === 'audit') {
    const result = await runResidentAudit({ ...common, now: new Date(), alert: options.alert === true });
    emit(result, (value) => {
      const lines = [`resident audit: ${value.status}`];
      for (const finding of value.findings || []) {
        lines.push(`  ${finding.ok ? 'ok  ' : (finding.severity === 'required' ? 'FAIL' : 'warn')} ${finding.id}: ${finding.detail}`);
      }
      return `${lines.join('\n')}\n`;
    });
    return { exitCode: result.healthy ? 0 : 1 };
  }
  if (subcommand === 'ensure-conversation') {
    const result = await ensureConversation({ homeDir: options.homeDir, apply: options.apply === true });
    emit(result, (value) => {
      const lines = [`ensure-conversation: ${value.status}${value.reason ? ` — ${value.reason}` : ''}`];
      for (const action of value.actions || []) lines.push(`  write ${action.path}`);
      for (const id of value.identical || []) lines.push(`  ok    ${id}`);
      for (const item of value.conflicting || []) lines.push(`  keep  ${item.path} (已有定制内容，未覆盖)`);
      for (const check of value.checks || []) lines.push(`  check ${check.ok ? 'ok' : 'FAIL'} ${check.id}: ${check.detail}`);
      return `${lines.join('\n')}\n`;
    });
    return { exitCode: exitCodeOf(result) };
  }
  if (subcommand === 'settled') {
    const action = options.positional[0];
    if (!['dispatch', 'drain'].includes(action)) throw new Error('settled requires dispatch <session-file> or drain');
    const target = options.positional[1];
    if (action === 'dispatch' && !target) throw new Error('settled dispatch requires an exact session file');
    const result = !options.apply
      ? { status: 'dry-run', requiresApply: true, action }
      : action === 'dispatch'
        ? await dispatchSettled({ paths, sessionFile: target })
        : { status: 'applied', results: await drainSettled({ paths, maxActions: options.maxActions ?? 1 }) };
    if (options.quiet) output(io, `resident settled status=${result.status} reason=${result.reason || 'ok'}\n`);
    else emit(result, (value) => `${JSON.stringify(value, null, 2)}\n`);
    return { exitCode: result.status === 'blocked' ? 1 : 0 };
  }
  if (subcommand === 'check') {
    const target = options.positional[0];
    if (!target) throw new Error('check requires a session id, session key, or session file');
    // Serves the session on request: a live session receives a mailbox directive,
    // an ownerless one is continued by the bounded offline lane. Presence and
    // readability still apply; the idle/cooldown/budget gates give way to the
    // explicit request.
    const result = await runSessionCheck({ ...common, session: target, now: new Date(), afterSettlement: options.afterSettlement === true });
    emit(result, (value) => {
      const lines = [`check ${value.status}${value.lane ? ` (${value.lane} lane)` : ''}: ${value.sessionId || target}`];
      if (value.ticket) lines.push(`ticket: ${value.ticket}`);
      if (value.reason) lines.push(`reason: ${value.reason}`);
      return `${lines.join('\n')}\n`;
    });
    return { exitCode: exitCodeOf(result) };
  }
  if (subcommand === 'understanding') {
    const result = await maybeScanUnderstanding({ ...common, apply: options.apply, force: options.force === true, now: new Date() });
    if (!result) {
      emit({ command: 'understanding', status: 'not-due' }, () => 'understanding: not due (next scan after the configured interval)\n');
      return { exitCode: 0 };
    }
    emit({ command: 'understanding', status: options.apply ? 'applied' : 'dry-run', ...result }, (value) => {
      const github = value.github || {};
      const lines = [
        `understanding ${value.status}: github=${github.available ? `${github.total} repos (${github.privateCount} private, ${github.activeCount} active/30d)` : `unavailable (${github.reason || 'unknown'})`}`, `local repos: ${value.localRepoCount}, missions: ${value.missionCount}`,
      ];
      for (const mission of value.missions || []) lines.push(`- ${mission.repo}: ${mission.evidence.join(' ')}`);
      return `${lines.join('\n')}\n`;
    });
    return { exitCode: 0 };
  }
  if (subcommand === 'assist-owned') {
    const result = await applyOwnedRepoScope({ ...common, apply: options.apply === true, now: new Date() });
    emit(result, (value) => {
      const lines = [`assist-owned ${value.status}: +${(value.added || []).length} new (assisted ${value.scope?.length ?? 0})`];
      if ((value.refreshed?.added || []).length > 0 || (value.refreshed?.removed || []).length > 0) {
        lines.push(`workspace refresh: +${(value.refreshed.added || []).join(',') || '0'} -${(value.refreshed.removed || []).join(',') || '0'}`);
      }
      for (const repo of value.added || []) lines.push(`+ ${repo}`);
      for (const repo of value.localOnly || []) lines.push(`~ ${repo}: local-only (no GitHub origin)`);
      for (const item of value.skipped || []) lines.push(`- ${item.repo}: ${item.reason}`);
      if (value.reason) lines.push(`reason: ${value.reason}`);
      return `${lines.join('\n')}\n`;
    });
    return { exitCode: exitCodeOf(result) };
  }
  if (subcommand === 'missions' || subcommand === 'mission-run') {
    const repo = options.positional[0];
    if (subcommand === 'mission-run' && !repo) throw new Error('mission-run requires a repository name');
    const understanding = repo
      ? await loadUnderstanding(paths).then((record) => (record
        ? { ...record, missions: record.missions.filter((mission) => mission.repo === repo) }
        : null))
      : undefined;
    const inventory = (await residentScan(common)).inventory;
    const result = await maybeAdvanceMissions({
      ...common,
      understanding,
      inventory,
      repoFilter: repo,
      apply: options.apply === true,
      now: new Date(),
    });
    if (!result) {
      emit({ command: subcommand, status: 'disabled' }, () => 'missions: disabled (set missions.enabled in the resident policy)\n');
      return { exitCode: 0 };
    }
    const planned = result.planned || [];
    emit({ command: subcommand, status: options.apply ? 'applied' : 'dry-run', ...result }, (value) => {
      const lines = [`missions ${value.status}: ${planned.length} candidate(s)`];
      for (const item of planned.slice(0, 20)) lines.push(`- ${item.repo}: ${item.reason}`);
      for (const run of value.results || []) lines.push(`* ${run.repo}: ${run.status}${run.reason ? ` (${run.reason})` : ''}${run.summary ? `\n${run.summary}` : ''}`);
      return `${lines.join('\n')}\n`;
    });
    return { exitCode: 0 };
  }
  if (subcommand === 'portfolio') {
    const result = await maybeScanPortfolio({ ...common, apply: options.apply, now: new Date() });
    if (!result) {
      emit({ command: 'portfolio', status: 'not-due' }, () => 'portfolio: not due (next scan after the configured interval)\n');
      return { exitCode: 0 };
    }
    emit({ command: 'portfolio', status: options.apply ? 'applied' : 'dry-run', ...result }, renderPortfolio);
    return { exitCode: 0 };
  }
  if (subcommand === 'report') {
    const result = await residentReport({ ...common, limit: options.limit ?? undefined });
    emit(result, renderReport);
    return { exitCode: 0 };
  }
  if (subcommand === 'ensure-agent') {
    const result = await ensureResidentAgent({ ...common, intervalMinutes: options.intervalMinutes ?? undefined, watchdog: options.watchdog, apply: options.apply });
    emit(result, (value) => `ensure-agent: ${value.status}${value.reason ? ` — ${value.reason}` : ''}\n`);
    return { exitCode: exitCodeOf(result) };
  }
  if (subcommand === 'agent-status') {
    const result = await residentAgentStatus(common);
    emit(result, (value) => `resident agent: ${value.status}${value.reason ? ` — ${value.reason}` : ''} (timer ${value.timerName || 'n/a'})\n`);
    return { exitCode: exitCodeOf(result) };
  }
  if (subcommand === 'uninstall-agent') {
    const result = await uninstallResidentAgent({ ...common, apply: options.apply });
    emit(result, (value) => `uninstall-agent: ${value.status}${value.reason ? ` — ${value.reason}` : ''}\n`);
    return { exitCode: exitCodeOf(result) };
  }
  throw new Error(`unknown resident command: ${subcommand}`);
}
