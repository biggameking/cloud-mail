#!/usr/bin/env node
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { runGuardedVerification, recordGuardedVerification, checkGuardedVerificationStage,
  beginGuardedVerification } from './codex-verification-execution.mjs';

let subject;
try { subject = JSON.parse(Buffer.from(process.argv[2], 'base64url').toString('utf8')); }
catch { process.stderr.write('DevRules check input is invalid.\n'); process.exit(1); }
if (!subject || !subject.command || !subject.cwd || !subject.repo || !subject.key || !subject.identity) {
  process.stderr.write('DevRules check input is incomplete.\n'); process.exit(1);
}
const relative = path.relative(subject.repo, subject.cwd);
const identity = JSON.stringify([relative, subject.command.trim()]);
const key = `native-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 32)}`;
if (relative.startsWith('..') || path.isAbsolute(relative) || subject.identity !== identity || subject.key !== key) {
  process.stderr.write('DevRules check identity is inconsistent.\n'); process.exit(1);
}
const options = subject.templateRoot ? { templateRoot: subject.templateRoot } : {};
function deferred(reason) {
  process.stderr.write(`DevRules: ${reason}\n`);
  return 75;
}
async function stage() {
  try { return await checkGuardedVerificationStage(subject, options); }
  catch { return { status: 'deferred', reason: 'The check declaration is unavailable. Repair it before retrying this check; no test ran.' }; }
}

async function execute() {
  let admission;
  try { admission = await runGuardedVerification(subject, options); }
  catch { admission = { status: 'run', fingerprint: null }; }
  if (admission.status === 'deferred') return deferred(admission.reason);
  if (admission.status === 'reused') {
    process.stdout.write('DevRules: this check already passed with unchanged inputs; reused its previous result.\n');
    return 0;
  }
  // Recheck after lock waiting and input scanning; stage deferral is not success.
  const currentStage = await stage();
  if (currentStage.status === 'deferred') return deferred(currentStage.reason);
  try { await beginGuardedVerification(subject, options); }
  catch { return deferred('The prior cached result could not be retired safely. Repair this check\'s cache before retrying; no test ran.'); }
  if (!admission.fingerprint) {
    process.stderr.write('DevRules: reusable input evidence is unavailable; running this check without caching.\n');
  }
  let code;
  try {
    const child = spawn(subject.command, { shell: true, cwd: subject.cwd, stdio: 'inherit' });
    code = await new Promise((resolve) => {
      child.once('error', () => resolve(1));
      child.once('close', (exitCode, signal) => resolve(signal ? 1 : exitCode ?? 1));
    });
  } catch { code = 1; }
  if (code === 0 && admission.fingerprint) {
    try {
      const recorded = await recordGuardedVerification(subject, admission.fingerprint, options);
      if (recorded.status !== 'recorded') {
        process.stderr.write('DevRules: inputs or the owning checkpoint changed during the check; its result was not saved for reuse.\n');
      }
    } catch {
      process.stderr.write('DevRules: this check finished, but its result could not be saved for reuse.\n');
    }
  }
  return code;
}

async function main() {
  // Ineligible repeats are read-only: no cache, lock directory or new report.
  const initialStage = await stage();
  if (initialStage.status === 'deferred') return deferred(initialStage.reason);
  const lock = path.join(subject.repo, 'devrules/runtime/cache/executions/locks', `${subject.key}.lock`);
  let ownsLock = false;
  try {
    await fs.mkdir(path.dirname(lock), { recursive: true });
    const deadline = Date.now() + 120_000;
    while (!ownsLock) {
      try { await fs.mkdir(lock); ownsLock = true; }
      catch (error) {
        if (error?.code !== 'EEXIST') throw error;
        if (Date.now() >= deadline) {
          return deferred('The same check is still running or its lock needs review; no test ran and no result was reused.');
        }
        await delay(250);
      }
    }
    return await execute();
  } catch {
    return deferred('This check\'s coordination state is unavailable; no duplicate test was started. Repair that state or remove its optional reuse declaration; independent work can continue.');
  } finally {
    if (ownsLock) await fs.rmdir(lock).catch(() => {});
  }
}
process.exitCode = await main();
