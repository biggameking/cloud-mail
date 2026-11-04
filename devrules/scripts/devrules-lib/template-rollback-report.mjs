import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { atomicWriteFile } from './safe-files.mjs';
import { assertSafeDirectoryChain } from './template-path-safety.mjs';
import { redactRetrospectiveText, assertNoKnownSecrets } from './retrospective-privacy.mjs';

const exec = promisify(execFile);
const MAX_CONTEXT_BYTES = 128 * 1024;
export function rollbackStatePath(options = {}) {
  return path.join(options.homeDir || os.homedir(), '.config', 'devrules', 'template-rollback', 'state.json');
}
export async function readRollbackState(options = {}) {
  const file = rollbackStatePath(options);
  await assertSafeDirectoryChain(path.resolve(options.homeDir || os.homedir()),
    '.config/devrules/template-rollback', 'rollback state');
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) throw new Error('unsafe rollback state file');
    const state = JSON.parse(await fs.readFile(file, 'utf8'));
    if (state.schemaVersion !== 1 || !Array.isArray(state.rejectedVersions)
      || !state.rejectedVersions.every((version) => /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version))) throw new Error('invalid rollback state');
    return state;
  } catch (error) {
    if (error.code === 'ENOENT') return { schemaVersion: 1, rejectedVersions: [] };
    throw error;
  }
}
export function sanitizeRollbackReport(value, options = {}) {
  const sensitiveKey = /^(?:authorization|cookie|set-cookie|password|passwd|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)$/i;
  const redact = (item) => {
    if (Array.isArray(item)) return item.map(redact);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item)
      .map(([key, entry]) => [key, sensitiveKey.test(key) ? '<REDACTED>' : redact(entry)]));
    if (typeof item !== 'string') return item;
    // Redact string values before serialization so quotes and escaped newlines stay valid.
    const text = item.replace(/file:\/\/\/[^\s"\\]+/g, '<LOCAL_REPOSITORY>')
      .replace(/((?:authorization|cookie|set-cookie)\s*:\s*)[^\r\n]*/gi, '$1<REDACTED>')
      .replace(/((?:password|passwd|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)\s*[=:]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/gi, '$1<REDACTED>');
    const result = redactRetrospectiveText(text, { homeDir: options.homeDir || os.homedir(),
      maxChars: 512 * 1024, preserveWhitespace: true });
    if (result.truncated) throw new Error('rollback report exceeds its safe size limit');
    return result.text;
  };
  const result = JSON.stringify(redact(value), null, 2);
  const issues = assertNoKnownSecrets(result);
  if (issues.length || result.length > 512 * 1024) throw new Error(`rollback report cannot be published safely: ${issues.join(', ') || 'size limit'}`);
  return result;
}
async function contextFile(file) {
  if (!file) return '';
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_CONTEXT_BYTES) throw new Error('context/log must be a bounded regular file (128 KiB maximum)');
  return fs.readFile(file, 'utf8');
}
export async function backupRollbackFiles(paths, directory) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const entries = [];
  for (const file of [...new Set(paths.filter(Boolean))]) {
    const stat = await fs.lstat(file).catch((error) => error.code === 'ENOENT' ? null : Promise.reject(error));
    const backup = path.join(directory, crypto.createHash('sha256').update(file).digest('hex'));
    if (stat) await fs.cp(file, backup, { recursive: stat.isDirectory(), dereference: false, preserveTimestamps: true });
    entries.push({ path: file, present: Boolean(stat), backup: stat ? backup : null, mode: stat ? stat.mode & 0o777 : null });
  }
  await atomicWriteFile(path.join(directory, 'manifest.json'), `${JSON.stringify(entries, null, 2)}\n`, { mode: 0o600 });
  return { directory, entryCount: entries.length };
}
export async function prepareRollbackIncident(plan, history, options = {}) {
  const incidentId = crypto.randomUUID();
  const directory = path.join(path.dirname(rollbackStatePath(options)), incidentId);
  const incident = { schemaVersion: 1, incidentId, recordedAt: new Date().toISOString(),
    environment: { platform: options.platform || process.platform, arch: process.arch,
      node: process.version, osRelease: os.release(), deviceId: options.deviceId || 'unknown; see project selection' },
    symptom: options.reason || 'User requested version rollback; symptom details were not supplied.',
    context: await contextFile(options.contextFile), logs: await contextFile(options.logFile),
    missingEvidence: ['reason', 'contextFile', 'logFile'].filter((field) => !options[field]),
    history: { status: history.status, total: history.total, latestEntryDigest: history.latestEntryDigest,
      records: (history.records || []).slice(-20), scope: 'latest 20 attempts; full digest-checked history remains on the device' }, rollback: plan };
  const prepared = sanitizeRollbackReport(incident, options);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const reportPath = path.join(directory, 'report.md');
  await atomicWriteFile(reportPath, `# DevRules release regression and rollback\n\nStatus: prepared; rollback has not completed.\n\n\`\`\`json\n${prepared}\n\`\`\`\n`, { mode: 0o600 });
  await backupRollbackFiles([options.runtimeConfigPath, options.pinPath], path.join(directory, 'configuration-backup'));
  const state = await readRollbackState(options);
  if (plan.from.version !== plan.to.version) state.rejectedVersions = [...new Set([...state.rejectedVersions, plan.from.version])];
  state.lastIncident = { incidentId, reportPath, from: plan.from.version, to: plan.to.version, status: 'prepared', fromRoot: options.rollbackFromRoot || plan.from.root };
  await atomicWriteFile(rollbackStatePath(options), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  return { incident, reportPath, directory };
}
export async function finishRollbackIncident(prepared, result, options = {}) {
  const report = sanitizeRollbackReport({ ...prepared.incident, rollback: result }, options);
  const body = `# DevRules release regression and rollback\n\nRollback result: **${result.status}**.\n\nThis is a diagnostic report; it changes no runtime code.\n\n\`\`\`json\n${report}\n\`\`\`\n`;
  await atomicWriteFile(prepared.reportPath, body, { mode: 0o600 });
  const state = await readRollbackState(options);
  state.lastIncident = { ...state.lastIncident, status: result.status };
  await atomicWriteFile(rollbackStatePath(options), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  return body;
}
function githubRepository(remote) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(String(remote || ''));
  if (!match) throw new Error('diagnostic PR target is not an exact github.com source repository');
  return match[1];
}
export async function publishRollbackIncident(prepared, body, remote, options = {}) {
  let createdUrl;
  if (options.report === false) return { status: 'local-only', reportPath: prepared.reportPath };
  try {
    if (assertNoKnownSecrets(body).length) throw new Error('diagnostic report contains unsafe publication content');
    const repository = githubRepository(remote);
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-rollback-pr-'));
    try {
      const api = options.githubApi || (async (endpoint, payload) => {
        const args = ['api', '--hostname', 'github.com', endpoint];
        if (payload) {
          const file = path.join(directory, 'request.json');
          await atomicWriteFile(file, JSON.stringify(payload), { mode: 0o600 });
          args.push('--method', 'POST', '--input', file);
        }
        const result = await exec('gh', args, { encoding: 'utf8', env: options.env || process.env,
          timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true });
        return JSON.parse(result.stdout);
      });
      const prefix = `repos/${repository}`;
      const metadata = await api(prefix);
      if (metadata.full_name?.toLowerCase() !== repository.toLowerCase() || metadata.permissions?.push !== true) {
        throw new Error('diagnostic PR repository identity or push authority could not be verified');
      }
      const base = metadata.default_branch;
      const head = await api(`${prefix}/git/ref/heads/${encodeURIComponent(base)}`);
      const commit = await api(`${prefix}/git/commits/${head.object.sha}`);
      const reportFile = `evidence/release-regressions/${prepared.incident.incidentId}.md`;
      const tree = await api(`${prefix}/git/trees`, { base_tree: commit.tree.sha,
        tree: [{ path: reportFile, mode: '100644', type: 'blob', content: body }] });
      const change = await api(`${prefix}/git/commits`, { message: `docs: report rollback from v${prepared.incident.rollback.from.version}`,
        tree: tree.sha, parents: [head.object.sha] });
      const branch = `codex/rollback-report-${prepared.incident.incidentId}`;
      await api(`${prefix}/git/refs`, { ref: `refs/heads/${branch}`, sha: change.sha });
      const pull = await api(`${prefix}/pulls`, { title: `Release regression: v${prepared.incident.rollback.from.version} rollback`,
        head: branch, base, draft: true,
        body: `User-requested runtime rollback. The committed [diagnostic report](${metadata.html_url}/blob/${branch}/${reportFile}) contains the symptom, supplied background/logs, device environment, upgrade history, target selection, preservation and per-project result.\n\nRollback reporting is independent of recovery; deferred projects and unverified observations remain explicit.` });
      if (pull.html_url !== `https://github.com/${repository}/pull/${pull.number}`) throw new Error('diagnostic PR creation returned no verifiable URL');
      createdUrl = pull.html_url;
      const readback = await api(`${prefix}/pulls/${pull.number}`);
      if (readback.head?.sha !== change.sha || readback.html_url !== pull.html_url) throw new Error('diagnostic PR readback does not match the submitted report');
      return { status: 'submitted', url: pull.html_url, head: change.sha, branch, reportPath: prepared.reportPath };
    } finally { await fs.rm(directory, { recursive: true, force: true }); }
  } catch (error) {
    return { status: 'pending', ...(createdUrl ? { url: createdUrl } : {}), reportPath: prepared.reportPath,
      reason: redactRetrospectiveText(error.message, { homeDir: options.homeDir || os.homedir(), maxChars: 1000 }).text };
  }
}

export async function recordRollbackPublication(prepared, report, options = {}) {
  const text = sanitizeRollbackReport(report, options);
  await fs.appendFile(prepared.reportPath, `\n## Publication result\n\n\`\`\`json\n${text}\n\`\`\`\n`);
  const state = await readRollbackState(options);
  state.lastIncident = { ...state.lastIncident, report };
  await atomicWriteFile(rollbackStatePath(options), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}
