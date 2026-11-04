#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runGit, readGitBlobs } from './devrules-lib/git-repository.mjs';

const file = fileURLToPath(import.meta.url);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (process.argv[2] === '--worker') {
  const root = process.argv[3];
  const mode = process.argv[4];
  const originalKill = process.kill;
  let deniedProbes = 0;
  if (mode.startsWith('group-')) {
    process.kill = (pid, signal) => {
      if (pid < 0 && (mode === 'group-permission-denied' || (signal === 0 && deniedProbes === 0))) {
        deniedProbes += 1;
        throw Object.assign(new Error('fixture group permission denied'), { code: 'EPERM' });
      }
      return originalKill.call(process, pid, signal);
    };
  }
  process.on('uncaughtExceptionMonitor', (error) => {
    writeFileSync(path.join(root, mode, 'uncaught.json'), JSON.stringify({ stdinPipeError: error.code === 'EPIPE' }));
  });
  // Ordinary API checks must not measure Node fixture startup. Timeout cases
  // retain a short deadline and separately require proof that the handler ran.
  const options = { timeout: mode.includes('timeout') ? 2_500 : 10_000, allowFailure: true };
  let passed = false;
  let observation = {};
  try {
    if (mode.startsWith('blob-')) {
      const ids = mode === 'blob-early-exit'
        ? Array.from({ length: 4_000 }, (_, index) => index.toString(16).padStart(40, '0'))
        : ['a'.repeat(40)];
      if (mode.includes('descendant')) {
        assert.deepEqual(await readGitBlobs(root, ids, options), new Map([[ids[0], Buffer.from('x')]]));
      } else await assert.rejects(readGitBlobs(root, ids, options));
    } else if (mode === 'throw-error') {
      await assert.rejects(runGit(root, ['fixture'], { timeout: options.timeout }), /git fixture failed in .*: fixture error/);
    } else {
      const result = await runGit(root, ['fixture'], { ...options, trimOutput: mode === 'raw-output' ? false : undefined });
      observation = { ok: result.ok, code: result.code, timedOut: /timed out/.test(result.stderr) };
      if (mode.includes('timeout')) assert.equal(result.ok, false);
      else if (mode === 'group-permission-denied') {
        assert.equal(result.ok, false);
        assert.equal(result.code, 1);
        assert(deniedProbes >= 3, 'actual signal permission failure must remain visible');
      }
      else if (mode === 'allow-error') assert.deepEqual(result, { ok: false, stdout: 'fixture output', stderr: 'fixture error', code: 7 });
      else if (mode.endsWith('-limit')) {
        assert.equal(result.ok, false);
        assert.equal(result.code, 1);
        assert.equal(observation.timedOut, false);
        assert.equal(Buffer.byteLength(result[mode.startsWith('stdout') ? 'stdout' : 'stderr']), 8 * 1024 * 1024);
      } else if (mode === 'spawn-error' || mode === 'signal-exit') {
        assert.equal(result.ok, false);
        assert.equal(result.code, 1);
        if (mode === 'spawn-error') assert.match(result.stderr, /ENOENT/);
      } else if (mode === 'utf8-output') {
        assert.equal(result.ok, true);
        assert.equal(result.stdout, '🙂中文');
      }
      else {
        assert.equal(result.ok, true);
        if (!mode.includes('descendant')) {
          assert.equal(result.stdout, mode === 'raw-output' ? '  fixture output\n' : 'fixture output');
          assert.equal(result.stderr, 'fixture error');
        }
      }
    }
    if (mode === 'group-probe-denied') assert.equal(deniedProbes, 1);
    passed = true;
  } catch (error) { observation.errorType = error.name; }
  process.kill = originalKill;
  writeFileSync(path.join(root, mode, 'verdict.json'), JSON.stringify(observation));
  process.exitCode = passed ? 0 : 1;
} else {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-git-process-'));
  let sentinel;
  try {
    // Real Git verifies the public binary API independently of signal fixtures.
    await runGit(root, ['init', '--initial-branch=main']);
    const bytes = Buffer.from([0, 1, 10, 255, 0, 65]);
    await fs.writeFile(path.join(root, 'blob.bin'), bytes);
    const oid = (await runGit(root, ['hash-object', '-w', 'blob.bin'])).stdout;
    assert.deepEqual(await readGitBlobs(root, []), new Map());
    assert.deepEqual(await readGitBlobs(root, [oid, oid]), new Map([[oid, bytes]]));
    await fs.writeFile(path.join(root, 'empty.bin'), Buffer.alloc(0));
    const emptyOid = (await runGit(root, ['hash-object', '-w', 'empty.bin'])).stdout;
    assert.deepEqual((await readGitBlobs(root, [emptyOid])).get(emptyOid), Buffer.alloc(0));
    const largeBlob = Buffer.alloc(9 * 1024 * 1024, 0x61);
    await fs.writeFile(path.join(root, 'large.bin'), largeBlob);
    const largeOid = (await runGit(root, ['hash-object', '-w', 'large.bin'])).stdout;
    assert.deepEqual((await readGitBlobs(root, [largeOid])).get(largeOid), largeBlob);
    assert.equal((await runGit(root, ['not-a-devrules-git-command'], { allowFailure: true })).ok, false);
    await assert.rejects(runGit(root, ['not-a-devrules-git-command']), /git not-a-devrules-git-command failed/);

    if (process.platform !== 'win32') {
      const alive = (pid) => {
        try {
          process.kill(pid, 0);
          const state = execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
          return Boolean(state) && !state.startsWith('Z');
        } catch (error) { if (error.code === 'ESRCH' || error.status === 1) return false; throw error; }
      };
      const failures = [];
      const results = [];
      sentinel = spawn(process.execPath, ['-e', "process.send('ready'); setInterval(() => {}, 1000);"], {
        detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { PATH: '/usr/bin:/bin', HOME: root },
      });
      await new Promise((resolve, reject) => { sentinel.once('message', resolve); sentinel.once('error', reject); });
      for (const mode of ['trimmed-output', 'raw-output', 'allow-error', 'throw-error', 'timeout-ignore', 'timeout-clean-exit', 'descendant', 'descendant-pipes', 'blob-descendant-pipes', 'blob-timeout-ignore', 'blob-timeout-clean-exit', 'blob-early-exit', 'blob-truncated-body', 'blob-missing-separator', 'utf8-output', 'stdout-limit', 'stderr-limit', 'spawn-error', 'signal-exit', 'group-probe-denied', 'group-permission-denied']) {
        const bin = path.join(root, mode);
        await fs.mkdir(bin);
        const record = path.join(bin, 'processes.jsonl');
        const recordFunction = `const record = (event) => fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify({pid:process.pid,event})+'\\n');`;
        const descendant = "const fs=require('node:fs');" + recordFunction + "process.on('SIGTERM',()=>{});record('descendant-ready');process.send('ready');setInterval(()=>{},1000);";
        const fixture = [
          '#!' + process.execPath,
          "const fs = require('node:fs');",
          "const { spawn } = require('node:child_process');",
          `const mode = ${JSON.stringify(mode)};`,
          recordFunction,
          "if (mode.includes('descendant')) {",
          `  if (mode.startsWith('blob-')) process.stdout.write('${'a'.repeat(40)} blob 1\\nx\\n');`,
          `  const child = spawn(process.execPath, ['-e', ${JSON.stringify(descendant)}], { stdio: mode.endsWith('pipes') ? ['ignore',1,2,'ipc'] : ['ignore','ignore','ignore','ipc'] });`,
          "  child.once('message', () => { record('parent-exit'); process.exit(0); });",
          "} else if (mode.endsWith('ignore')) {",
          "  process.on('SIGTERM', () => record('term')); record('ready'); setInterval(() => {}, 1000);",
          "} else if (mode.endsWith('clean-exit')) {",
          `  if (mode.startsWith('blob-')) process.stdout.write('${'a'.repeat(40)} blob 1\\nx\\n');`,
          "  process.on('SIGTERM', () => { record('term'); process.exit(0); }); record('ready'); setInterval(() => {}, 1000);",
          "} else if (mode === 'blob-early-exit') { process.exit(7);",
          `} else if (mode === 'blob-truncated-body') { process.stdout.write('${'a'.repeat(40)} blob 8\\nx\\n');`,
          `} else if (mode === 'blob-missing-separator') { process.stdout.write('${'a'.repeat(40)} blob 1\\nx');`,
          "} else if (mode === 'utf8-output') {",
          "  const data = Buffer.from('🙂中文\\n'); process.stdout.write(data.subarray(0,1)); setImmediate(() => process.stdout.write(data.subarray(1)));",
          "} else if (mode.endsWith('-limit')) {",
          "  const stream = mode.startsWith('stdout') ? process.stdout : process.stderr; stream.write(Buffer.alloc(9*1024*1024, 'x'));",
          "} else if (mode === 'signal-exit') { process.kill(process.pid, 'SIGTERM');",
          "} else {",
          "  process.stdout.write('  fixture output\\n'); process.stderr.write('  fixture error\\n');",
          "  process.exit(mode === 'allow-error' || mode === 'throw-error' ? 7 : 0);",
          "}",
        ].join('\n');
        if (mode !== 'spawn-error') await fs.writeFile(path.join(bin, 'git'), fixture, { mode: 0o755 });
        // No ambient credentials or environment are inherited by mock Git.
        const child = spawn(process.execPath, [file, '--worker', root, mode], {
          detached: true,
          env: { PATH: mode === 'spawn-error' ? bin : [bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter), HOME: root, LANG: 'C', LC_ALL: 'C' },
          stdio: 'ignore',
        });
        let watchdog = false;
        const timer = setTimeout(() => { watchdog = true; child.kill('SIGKILL'); }, mode.includes('timeout') ? 7_000 : 6_000);
        let code;
        try {
          code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
        } finally {
          clearTimeout(timer);
        }
        const events = (await fs.readFile(record, 'utf8').catch((error) => { if (error.code === 'ENOENT') return ''; throw error; }))
          .trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
        const ownedPids = [...new Set(events.map((event) => event.pid))];
        // Observe leaks first; teardown is limited to recorded fixture PIDs and
        // this worker's own group, including when the tested implementation hangs.
        const leaked = ownedPids.filter(alive);
        for (const pid of leaked) { try { process.kill(pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
        try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
        await wait(50);
        const uncaught = JSON.parse(await fs.readFile(path.join(bin, 'uncaught.json'), 'utf8').catch((error) => { if (error.code === 'ENOENT') return '{}'; throw error; }));
        const verdict = JSON.parse(await fs.readFile(path.join(bin, 'verdict.json'), 'utf8').catch((error) => { if (error.code === 'ENOENT') return '{}'; throw error; }));
        const result = { mode, watchdog, workerPassed: code === 0, leaked: leaked.length, ready: events.some((event) => event.event === 'ready'), stdinPipeError: uncaught.stdinPipeError === true, verdict, teardownRemaining: ownedPids.filter(alive).length, unrelatedAlive: alive(sentinel.pid) };
        results.push(result);
        if (watchdog || code !== 0 || leaked.length || result.teardownRemaining || !result.unrelatedAlive || (mode.includes('timeout') && !result.ready)) failures.push(result);
      }
      console.log(JSON.stringify({ processFixtures: results }));
      assert.deepEqual(failures, [], 'Git process contract failures');
    } else {
      console.log('POSIX signal fixtures not exercised on Windows; real Git binary/result checks passed.');
    }
  } finally {
    if (sentinel?.pid) {
      const closed = new Promise((resolve) => sentinel.once('close', resolve));
      try { process.kill(-sentinel.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      if (sentinel.exitCode === null && sentinel.signalCode === null) await closed;
    }
    await fs.rm(root, { recursive: true, force: true });
  }
  console.log('git process selftest: PASS');
}
