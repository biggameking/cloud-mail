import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { addEscalation, loadEscalations, openEscalations } from './escalations.mjs';
import { modelAllowed } from './mission-runner.mjs';
import { loadResidentPolicy } from './supervisor.mjs';
import { loadResidentState } from './store.mjs';
import { loadUnderstanding } from './understanding.mjs';

const execFileAsync = promisify(execFile);
const AUDIT_SOURCE = 'resident-audit';

// Resolve the configured local model endpoint from the pi models.json the same
// way pi does, so the audit checks what a run would actually call.
async function localModelBaseUrl(spec) {
  const [provider] = String(spec).split('/');
  for (const candidate of [
    path.join(os.homedir(), '.pi', 'agent', 'models.json'),
  ]) {
    try {
      const config = JSON.parse(await fs.readFile(candidate, 'utf8'));
      const baseUrl = config?.providers?.[provider]?.baseUrl;
      if (typeof baseUrl === 'string' && baseUrl) return baseUrl.replace(/\/$/, '').replace(/\/v1$/, '') + '/v1';
    } catch {
      // A missing config means the provider is not a models.json endpoint.
    }
  }
  return '';
}

function defaultRun(command, args) {
  return execFileAsync(command, args, { encoding: 'utf8', timeout: 20_000 }).then(
    (result) => ({ ok: true, stdout: String(result.stdout || ''), stderr: '' }),
    (error) => ({ ok: false, stdout: String(error?.stdout || ''), stderr: String(error?.stderr || error?.message || error) }),
  );
}

// The audit answers one question: can the resident be trusted to run by itself?
// Each finding is a fact the device can check read-only; `--alert` files a single
// deduplicated escalation when something is unhealthy, so a silent failure
// becomes visible instead of waiting for the owner to notice.
export async function runResidentAudit({
  paths,
  run = defaultRun,
  now = new Date(),
  homeDir = os.homedir(),
  userName = os.userInfo().username,
  alert = false,
} = {}) {
  const findings = [];
  const add = (id, ok, detail, severity = 'required') => findings.push({ id, ok: Boolean(ok), detail: String(detail || ''), severity });

  const policyLoad = await loadResidentPolicy(paths);
  add('policy', policyLoad.valid && policyLoad.policy.enabled && policyLoad.policy.mode !== 'off', policyLoad.valid ? (policyLoad.policy.enabled ? `enabled (${policyLoad.policy.mode})` : 'disabled') : `invalid: ${policyLoad.error}`);
  const policy = policyLoad.valid ? policyLoad.policy : null;

  const { state } = await loadResidentState(paths, { now });
  add('paused', state.paused !== true, state.paused ? `paused since ${state.pausedAt} (${state.pausedReason || 'no reason'})` : 'running');

  if (policy?.runtimeEntry) {
    const exists = await run('test', ['-f', policy.runtimeEntry]);
    add('runtime-entry', exists.ok, policy.runtimeEntry);
  } else {
    add('runtime-entry', false, 'no runtime entry recorded in the policy');
  }

  const timer = await run('systemctl', ['--user', 'is-active', 'devrules-resident.timer']);
  add('unit:timer', /^(active|activating)$/.test(timer.stdout.trim()), timer.stdout.trim() || timer.stderr);
  const supervisor = await run('systemctl', ['--user', 'is-active', 'pi-supervisor.service']);
  add('unit:pi-supervisor', /^(active|activating)$/.test(supervisor.stdout.trim()), supervisor.stdout.trim() || supervisor.stderr);
  const watchdog = await run('systemctl', ['is-active', 'devrules-resident-watchdog.timer']);
  add('unit:watchdog', /^(active|activating)$/.test(watchdog.stdout.trim()), watchdog.stdout.trim() || watchdog.stderr);
  const linger = await run('loginctl', ['show-user', userName, '-p', 'Linger']);
  add('linger', /Linger=yes/.test(linger.stdout), linger.stdout.trim() || linger.stderr);

  // A quiet tick (nothing due) updates state.lastTick without writing a log line,
  // so the state is the source of truth for freshness; the log is only a fallback.
  const serviceNow = await run('systemctl', ['--user', 'is-active', 'devrules-resident.service']);
  const busy = /^activating$/.test(serviceNow.stdout.trim());
  let tickAt = state.lastTick?.at || '';
  if (!tickAt) {
    const log = await run('bash', ['-lc', `tail -n 1 ${JSON.stringify(paths.logPath)} 2>/dev/null`]);
    try {
      tickAt = JSON.parse(log.stdout.trim()).ts || '';
    } catch {
      tickAt = '';
    }
  }
  const tickAgeMinutes = tickAt ? (new Date(now).getTime() - Date.parse(tickAt)) / 60_000 : Number.POSITIVE_INFINITY;
  const interval = policy?.schedule?.intervalMinutes || 5;
  add('tick-freshness', busy || tickAgeMinutes <= interval * 3, busy ? 'a tick is running' : (Number.isFinite(tickAgeMinutes) ? `${tickAgeMinutes.toFixed(1)} min since the last tick` : 'no tick recorded'));

  const understanding = await loadUnderstanding(paths);
  const understandingAgeHours = understanding ? (new Date(now).getTime() - Date.parse(understanding.generatedAt)) / 3600_000 : Number.POSITIVE_INFINITY;
  const intervalHours = policy?.portfolio?.intervalHours || 24;
  add('understanding-freshness', Number.isFinite(understandingAgeHours) && understandingAgeHours <= intervalHours * 2, Number.isFinite(understandingAgeHours) ? `${understandingAgeHours.toFixed(1)} h old, ${(understanding?.missions || []).length} missions` : 'no understanding record');
  // A missing GitHub inventory silently degrades understanding to local signals.
  // The GitHub side is required: without it the understanding silently degrades
  // to local signals, which is exactly the kind of quiet failure the audit is for.
  add('understanding-github', understanding?.github?.available === true, understanding?.github?.available === true ? `${understanding.github.total} repositories` : `unavailable (${understanding?.github?.reason || 'unknown'})`);

  if (policy) {
    const allowed = Array.isArray(policy.missions.allowedModels) ? policy.missions.allowedModels : [];
    const specs = [
      `${policy.missions.provider || ''}/${policy.missions.model || ''}`,
      policy.missions.fallbackModel ? `${policy.missions.fallbackProvider || policy.missions.provider || ''}/${policy.missions.fallbackModel}` : '',
    ].filter(Boolean);
    const disallowed = specs.filter((spec) => !modelAllowed(spec, allowed));
    add('model-policy', disallowed.length === 0, disallowed.length === 0 ? `${specs.join(' → ')}` : `not allowed: ${disallowed.join(', ')}`);
    // The local model is what an idle device runs on; if its endpoint moves
    // (the service IP changes when the app is reinstalled) the lane would fall
    // back to the paid model silently, so it is worth seeing.
    if (policy.missions.localModel && policy.missions.localProvider) {
      const spec = `${policy.missions.localProvider}/${policy.missions.localModel}`;
      const baseUrl = await localModelBaseUrl(spec);
      const probe = baseUrl
        ? await run('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '5', `${baseUrl}/models`])
        : { ok: false, stdout: '', stderr: 'no base url configured' };
      const reachable = /200/.test(probe.stdout || '');
      add('local-model', reachable, reachable ? `${spec} reachable` : `${spec} unreachable (${probe.stderr || probe.stdout || 'no response'})`, 'advisory');
    }
    const backoff = Date.parse(state.usageLimit?.until || '');
    const backoffActive = Number.isFinite(backoff) && backoff > new Date(now).getTime();
    add('usage-limit', !backoffActive, backoffActive ? `backoff until ${state.usageLimit.until}` : 'no backoff', 'advisory');
    add('scope', (policy.repos.assisted || []).length > 0, `${(policy.repos.assisted || []).length} assisted repositories`, 'advisory');
  }

  const escalations = await loadEscalations(paths, { now });
  const open = openEscalations(escalations.record);
  add('escalations', true, `${open.length} open${open.length > 0 ? `: ${open.slice(0, 3).map((entry) => entry.title.slice(0, 40)).join('; ')}` : ''}`, 'advisory');

  const unhealthy = findings.filter((finding) => !finding.ok && finding.severity === 'required');
  const healthy = unhealthy.length === 0;
  if (alert && !healthy) {
    await addEscalation(paths, {
      title: `常驻代理自检发现 ${unhealthy.length} 项异常`,
      detail: unhealthy.map((finding) => `${finding.id}: ${finding.detail}`).join('\n').slice(0, 1500),
      source: AUDIT_SOURCE,
      now,
    }).catch(() => null);
  }
  return {
    command: 'audit',
    status: healthy ? 'pass' : 'unhealthy',
    healthy,
    checkedAt: new Date(now).toISOString(),
    findings,
    openEscalations: open.length,
    alert: alert && !healthy,
  };
}
