import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRuntimeLauncherSource } from './runtime-launcher-source.mjs';
import { resolveRuntimeLocation } from './runtime-location.mjs';

export const ARTIFACT_RESOURCE_DEFERRED_EXIT = 75;
const receipts = new WeakMap();
const ownCli = fileURLToPath(new URL('../devrules.mjs', import.meta.url));
const identityKey = ({ lane, projectId, taskId, attemptKey }) =>
  JSON.stringify([lane, projectId, taskId, attemptKey]);

function resolveExecutable(executable, cwd, env) {
  if (path.isAbsolute(executable) || executable.includes(path.sep)) return path.resolve(cwd, executable);
  return (env.PATH || '').split(path.delimiter).map(dir => path.join(dir, executable))
    .find(candidate => { try { fs.accessSync(candidate, fs.constants.X_OK); return true; } catch { return false; } });
}

export async function officialArtifactRun(command, identity, cwd = process.cwd(), env = process.env) {
  try {
    if (command.some(value => value === '--config-path' || value.startsWith('--config-path='))) return false;
    let args;
    if (fs.realpathSync(resolveExecutable(command[0], cwd, env)) === fs.realpathSync(process.execPath)
      && fs.realpathSync(path.resolve(cwd, command[1])) === fs.realpathSync(ownCli)) args = command.slice(2);
    else if (fs.readFileSync(resolveExecutable(command[0], cwd, env), 'utf8') === createRuntimeLauncherSource()) {
      const location = await resolveRuntimeLocation({ env, cwd });
      if (fs.realpathSync(path.join(location.templateRoot, 'scripts/devrules.mjs')) !== fs.realpathSync(ownCli)) return false;
      args = command.slice(1);
    }
    else return false;
    const boundary = args.indexOf('--');
    if (boundary < 0) return false;
    const outer = args.slice(0, boundary);
    const option = name => outer.filter(value => value === name).length === 1 ? outer[outer.indexOf(name) + 1] : undefined;
    return outer[0] === 'idle' && outer[1] === 'artifact-run' && outer.includes('--apply')
      && option('--project-id') === identity.projectId && option('--task-id') === identity.taskId;
  } catch { return false; }
}

export async function artifactResourceDeferralReceipt(command, identity, cwd, env) {
  if (!await officialArtifactRun(command, identity, cwd, env)) throw new Error('resource deferral requires the exact official artifact-run owner');
  const receipt = {};
  receipts.set(receipt, { key: identityKey(identity), metadata: { source: 'official-artifact-run', reasonCode: 'resource-preflight-refused', executed: false } });
  return receipt;
}

export function retainedResourceDeferralReceipt(entry, { logPath, digest, artifactPath }) {
  const stat = fs.lstatSync(logPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) throw new Error('retained resource proof must be a bounded regular file');
  const bytes = fs.readFileSync(logPath);
  if (`sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}` !== digest) throw new Error('retained resource proof digest mismatch');
  const text = bytes.toString('utf8');
  const prefix = `Task artifact artifact-run: FAIL\nRegistry: n/a\nExecuted: no\nArtifact: ${path.resolve(artifactPath)}\nError: artifact root lacks the declared build budget plus recovery reserve; hold the new material lane and run a triggered read-only audit\nHeavy run: FAILED\nStarted: yes\nExit code: 1\n`;
  if (entry.outcome !== 'failed' || !entry.attemptId || !entry.dependencyDigest
    || !text.startsWith(prefix) || !text.includes('\nLane release: pass\n')) throw new Error('retained proof does not establish a released pre-execution resource refusal');
  if (Math.abs(stat.mtimeMs - Date.parse(entry.finishedAt)) > 120000) throw new Error('retained resource proof is not contemporaneous with the exact terminal attempt');
  const receipt = {};
  receipts.set(receipt, { key: identityKey(entry), attemptId: entry.attemptId, dependencyDigest: entry.dependencyDigest, metadata: { source: 'retained-artifact-run-log', reasonCode: 'resource-preflight-refused', executed: false, originalOutcome: entry.outcome, logPath: path.resolve(logPath), digest } });
  return receipt;
}

export function resourceDeferralMetadata(receipt, identity) {
  const verified = receipts.get(receipt);
  if (!verified || verified.key !== identityKey(identity)
    || verified.attemptId && verified.attemptId !== identity.attemptId
    || verified.dependencyDigest && verified.dependencyDigest !== identity.dependencyDigest) throw new Error('resource deferral lacks exact verified owner evidence');
  return verified.metadata;
}

export function resourceDeferralFields(receipt, identity) {
  return receipt ? { resourceDeferral: resourceDeferralMetadata(receipt, identity) } : {};
}

export function isResourceDeferredTerminal(entry) {
  const proof = entry.resourceDeferral;
  return entry.outcome === 'failed' && proof?.executed === false && proof.reasonCode === 'resource-preflight-refused'
    && (proof.source === 'official-artifact-run' || proof.source === 'retained-artifact-run-log'
      && proof.originalOutcome === 'failed' && /^sha256:[a-f0-9]{64}$/.test(proof.digest || '') && path.isAbsolute(proof.logPath || ''));
}

export function resourceAwareRetryHistory(entries, matchesScope) {
  const history = entries.filter(entry => matchesScope(entry) && !isResourceDeferredTerminal(entry));
  const failures = new Set(['failed', 'blocked']);
  const priorTaskTerminal = history.at(-1);
  return { priorTaskTerminal, priorNeedsRetryGuard: failures.has(priorTaskTerminal?.outcome), failedTaskAttempts: history.filter(entry => failures.has(entry.outcome)) };
}

export function correctTerminalResourceDeferral(registry, terminal, ownerEntry, receipt, timestamp, result) {
  if (ownerEntry) throw new Error('terminal correction requires no active attempt for this owner');
  const metadata = resourceDeferralMetadata(receipt, terminal);
  if (terminal.resourceDeferral) {
    if (terminal.resourceDeferral.digest !== metadata.digest || terminal.resourceDeferral.logPath !== metadata.logPath) throw new Error('terminal resource correction already has different evidence');
    return result(registry, { status: 'released', mutates: false, state: 'terminal', entry: terminal, reason: 'exact terminal resource correction already recorded' });
  }
  const corrected = { ...terminal, resourceDeferral: { ...metadata, correctedAt: timestamp } };
  return result({ ...registry, updatedAt: timestamp, terminalAttempts: registry.terminalAttempts.map(entry => entry === terminal ? corrected : entry) }, {
    status: 'released', state: 'terminal', entry: corrected, reason: 'retained pre-execution resource refusal corrected with exact evidence',
  });
}
