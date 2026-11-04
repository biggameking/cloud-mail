import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GOAL_FUSE_PROBE_CLASSES } from '../../hooks/goal-fuse-policy.mjs';

const RULES = new Set(['no-product-progress', 'wait-repeat', 'wait-duration',
  'probe-repeat', 'fuse-noncompliance', 'product-observation-unavailable']);
const KEYS = new Set(['rule', 'at', 'mode', 'wouldBlock', 'probeClass']);
const invalid = () => new Error('Invalid Goal fuse event metadata; no event text is returned');

async function safeDirectory(target) {
  const info = await fs.lstat(target);
  if (!info.isDirectory() || info.isSymbolicLink() || await fs.realpath(target) !== target) {
    throw new Error('Goal fuse report requires canonical regular directories');
  }
}

function eventMetadata(line) {
  let event;
  try { event = JSON.parse(line); } catch { throw invalid(); }
  if (!event || Array.isArray(event) || typeof event !== 'object'
    || Object.keys(event).some((key) => !KEYS.has(key)) || !RULES.has(event.rule)
    || !['shadow', 'enforce', 'off'].includes(event.mode) || typeof event.wouldBlock !== 'boolean'
    || !Number.isSafeInteger(event.at) || event.at < 0 || !Number.isFinite(new Date(event.at).getTime())
    || (event.probeClass !== undefined && !GOAL_FUSE_PROBE_CLASSES.includes(event.probeClass))) throw invalid();
  return event;
}

async function readEvents(file, consume) {
  const info = await fs.lstat(file);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Goal fuse report refuses non-regular event ledgers');
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  let pending = '';
  try {
    for await (const chunk of handle.createReadStream({ encoding: 'utf8', highWaterMark: 8192, autoClose: false })) {
      pending += chunk;
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        if (end > 16384) throw invalid();
        const line = pending.slice(0, end); pending = pending.slice(end + 1);
        if (line) consume(eventMetadata(line));
      }
      if (pending.length > 16384) throw invalid();
    }
    // A concurrent append can leave an incomplete final record. Report it,
    // never fabricate an event or print its bytes; a later read will see it.
    return pending.length ? 1 : 0;
  } finally { await handle.close(); }
}

export async function readGoalFuseReport({ dataRoot = path.join(os.homedir(), '.local', 'share', 'devrules', 'goal-fuse-v1') } = {}) {
  const root = path.resolve(dataRoot);
  try { await safeDirectory(root); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { schemaVersion: 1, command: 'goal-fuse report', status: 'absent', readOnly: true,
      dateTimezone: 'UTC', summary: { observedEvents: null, shadowWouldBlockEvents: null, projects: null, partialLines: 0 }, groups: [] };
  }
  const groups = new Map(); let observedEvents = 0; let shadowWouldBlockEvents = 0; let partialLines = 0;
  for (const project of await fs.readdir(root, { withFileTypes: true })) {
    if (!/^[a-f0-9]{20}$/u.test(project.name)) continue;
    const projectDir = path.join(root, project.name); await safeDirectory(projectDir);
    for (const session of await fs.readdir(projectDir, { withFileTypes: true })) {
      if (!/^[a-f0-9]{24}$/u.test(session.name)) continue;
      const sessionDir = path.join(projectDir, session.name); await safeDirectory(sessionDir);
      const file = path.join(sessionDir, 'events.jsonl');
      try {
        partialLines += await readEvents(file, (event) => {
          observedEvents++;
          if (event.mode !== 'shadow' || !event.wouldBlock) return;
          shadowWouldBlockEvents++;
          const at = new Date(event.at).toISOString(), date = at.slice(0, 10);
          const projectRef = `project-${project.name}`, key = `${event.rule}:${projectRef}:${date}`;
          const group = groups.get(key) || { rule: event.rule, projectRef, date, count: 0, firstAt: at, lastAt: at };
          group.count++; if (at < group.firstAt) group.firstAt = at; if (at > group.lastAt) group.lastAt = at;
          groups.set(key, group);
        });
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  const rows = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || a.projectRef.localeCompare(b.projectRef) || a.rule.localeCompare(b.rule));
  return { schemaVersion: 1, command: 'goal-fuse report', status: 'ok', readOnly: true, dateTimezone: 'UTC',
    summary: { observedEvents, shadowWouldBlockEvents, projects: new Set(rows.map((row) => row.projectRef)).size, partialLines }, groups: rows };
}

export async function runGoalFuseReportCli(argv, { stdout = (text) => process.stdout.write(text) } = {}) {
  if (!argv.length || ['--help', '-h', 'help'].includes(argv[0])) {
    stdout('devrules goal-fuse report [--data-root <canonical-ledger-directory>] [--json]\nRead-only shadow would-block counts by rule, opaque project and UTC date; no text or paths. Missing ledgers are absent, not zero.\n');
    return { exitCode: 0 };
  }
  const [action, ...tokens] = argv;
  if (action !== 'report') throw new Error('Goal fuse supports only the read-only report action');
  let dataRoot; let json = false;
  while (tokens.length) {
    const token = tokens.shift();
    if (token === '--json') json = true;
    else if (token === '--data-root' && tokens[0] && !tokens[0].startsWith('--')) dataRoot = tokens.shift();
    else throw new Error('Unsupported Goal fuse report option; mutation flags are forbidden');
  }
  let result;
  try { result = await readGoalFuseReport({ dataRoot }); }
  catch (error) { throw new Error(`Goal fuse report failed: ${error.code || 'invalid-ledger'}`); }
  stdout(json ? `${JSON.stringify(result, null, 2)}\n` : result.status === 'absent'
    ? 'Goal fuse ledger: absent; observation counts are unavailable.\n'
    : `Goal fuse shadow: ${result.summary.shadowWouldBlockEvents} would-block events; UTC dates.\n${result.groups.map((row) => `${row.date} ${row.projectRef} ${row.rule}: ${row.count}, first ${row.firstAt}`).join('\n')}\n`);
  return { exitCode: 0 };
}
