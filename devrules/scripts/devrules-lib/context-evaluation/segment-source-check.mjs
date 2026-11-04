import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { replayContextSegmentTrace } from './segment-trace.mjs';
import { contextHandoffState } from '../context-management/handoff.mjs';

const execFileAsync = promisify(execFile);

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const MAX_SEGMENTS = 512;
const PRIVATE_PATH = /(?:^|\/)(?:\.git|\.ssh|\.aws|\.config|\.env(?:\.[^/]*)?|credentials?|secrets?|id_rsa|id_ed25519)(?:\/|$)|\.(?:pem|p12|pfx|key)$/i;
const unsafe = () => Object.assign(new Error('Source unavailable for bounded verification'), { code: 'SOURCE_UNSAFE' });

function safeParts(relative) {
  const parts = relative.split('/');
  if (!relative || parts.some(part => !part || part === '.' || part === '..')
    || /[\\\0:#?%]/.test(relative) || PRIVATE_PATH.test(relative)) throw unsafe();
  return parts;
}

async function inspectPath(root, relative) {
  const parts = safeParts(relative);
  let current = root;
  let stat;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    stat = await fs.lstat(current);
    if (stat.isSymbolicLink() || (index < parts.length - 1 && !stat.isDirectory())) throw unsafe();
  }
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES || await fs.realpath(current) !== current) throw unsafe();
  return { target: current, stat };
}

async function verifyFile(root, relative, expectedHash, budget) {
  let handle;
  try {
    const { target, stat } = await inspectPath(root, relative);
    if (stat.size > budget.remaining) return 'blocked';
    handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    const before = await handle.stat();
    if (before.dev !== stat.dev || before.ino !== stat.ino || before.size !== stat.size
      || before.mtimeMs !== stat.mtimeMs || before.ctimeMs !== stat.ctimeMs) return 'blocked';
    budget.remaining -= stat.size;
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await handle.stat();
    const current = (await inspectPath(root, relative)).stat;
    if (offset !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs
      || after.ctimeMs !== before.ctimeMs || current.dev !== after.dev || current.ino !== after.ino) return 'blocked';
    const actual = `sha256:${createHash('sha256').update(bytes.subarray(0, offset)).digest('hex')}`;
    return actual === expectedHash ? 'verified' : 'changed';
  } catch (error) {
    if (error.code === 'ENOENT') return 'missing';
    if (['SOURCE_UNSAFE', 'ELOOP', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) return 'blocked';
    return 'error';
  } finally { if (handle) await handle.close().catch(() => {}); }
}

// Explicit whole-file sources only. A hash of an extract or dynamic message is
// not comparable with the file bytes and must never be silently upgraded.
export async function verifyContextFileSources(sources, { repo = process.cwd() } = {}) {
  const segments = sources;
  if (!Array.isArray(segments)) throw new Error('Source verification requires an explicit source list');
  if (segments.length > MAX_SEGMENTS) throw new Error('Source verification exceeds bounded segment count');
  let root;
  try {
    root = await fs.realpath(path.resolve(repo));
    if (!(await fs.stat(root)).isDirectory()) throw unsafe();
  } catch { throw new Error('Source verification requires an accessible repository directory'); }
  const budget = { remaining: MAX_TOTAL_BYTES };
  const results = [];
  for (const segment of segments) {
    const match = /^(?:repo|file):(.+)$/.exec(segment.source);
    const status = match && segment.representation === 'exact'
      ? await verifyFile(root, match[1], segment.sourceHash, budget) : 'unverifiable';
    results.push({ segmentId: segment.segmentId, status, mandatory: segment.authority === 'mandatory' });
  }
  const counts = Object.fromEntries(['verified','changed','missing','blocked','unverifiable','error'].map(status=>[status,results.filter(row=>row.status===status).length]));
  return { schemaVersion: 1, command: 'context file-sources',
    status: results.length && results.every(row=>row.status==='verified') ? 'pass' : 'degraded',
    checkedAt: new Date().toISOString(), lifecycleValid: true, sourceFreshnessVerified: counts.verified === results.length && results.length > 0,
    results, counts, rawContentEmitted: false, runtimeMutation: false,
    limitations: ['Whole-file exact repo:/file: sources only.', 'Dynamic, fragment and extractive evidence requires its own recovery provider.', 'No automatic admission, compression or optimization is authorized.'] };
}

export async function verifyContextSegmentSources(input, options = {}) {
  const replay = replayContextSegmentTrace(input);
  const segments = [...replay.state.activeSegments, ...replay.state.evictedSegments];
  return { ...await verifyContextFileSources(segments, options), command: 'context trace-sources' };
}

export async function verifyContextHandoffSources(packet, { repo = process.cwd() } = {}) {
  const state = contextHandoffState(packet);
  const sources = await verifyContextFileSources(state.sources.map(item => ({
    segmentId: item.id, source: item.ref, sourceHash: item.digest, representation: 'exact', authority: 'mandatory',
  })), { repo });
  let workspace;
  try {
    const root = await fs.realpath(path.resolve(repo));
    const git = async args => (await execFileAsync('git', ['-C', root, ...args], { timeout: 10_000, maxBuffer: 2 * 1024 * 1024 })).stdout;
    const [revision, tracked, untracked, staged, index] = await Promise.all([
      git(['rev-parse', 'HEAD']), git(['diff', '--no-renames', '--name-only', '-z', 'HEAD', '--']),
      git(['ls-files', '--others', '--exclude-standard', '-z', '--']),
      git(['diff', '--cached', '--no-renames', '--name-only', '-z', 'HEAD', '--']),
      git(['ls-files', '--stage', '-z', '--']),
    ]);
    const stagedPaths = new Set(staged.split('\0').filter(Boolean));
    const changedPaths = [...new Set([...tracked.split('\0'), ...untracked.split('\0'), ...stagedPaths].filter(Boolean))].sort();
    const expectedPaths = state.workspace.dirtyPaths.map(entry => entry.path).sort();
    const issues = [];
    if (revision.trim() !== state.workspace.revision) issues.push('revision-changed');
    if (JSON.stringify(changedPaths) !== JSON.stringify(expectedPaths)) issues.push('dirty-path-set-changed');
    let indexBudget = MAX_TOTAL_BYTES;
    for (const entry of state.workspace.dirtyPaths) {
      if (!stagedPaths.has(entry.path)) {
        if (Object.hasOwn(entry, 'indexDigest')) issues.push('staged-path-set-changed');
        continue;
      }
      if (!Object.hasOwn(entry, 'indexDigest')) { issues.push('staged-path-unrecorded'); continue; }
      safeParts(entry.path);
      const records = index.split('\0').filter(row => row.slice(row.indexOf('\t') + 1) === entry.path && row.includes('\t'));
      if (!records.length) {
        if (entry.indexDigest !== 'absent') issues.push('staged-bytes-changed');
        continue;
      }
      const match = /^(100644|100755) ([a-f0-9]{40,64}) 0\t/.exec(records[0]);
      if (records.length !== 1 || !match) { issues.push('staged-path-unverifiable'); continue; }
      const { stdout: bytes } = await execFileAsync('git', ['-C', root, 'cat-file', 'blob', match[2]], { encoding: 'buffer', timeout: 10_000, maxBuffer: MAX_FILE_BYTES });
      indexBudget -= bytes.length;
      if (indexBudget < 0) { issues.push('staged-verification-budget-exceeded'); break; }
      if (`sha256:${createHash('sha256').update(bytes).digest('hex')}` !== entry.indexDigest) issues.push('staged-bytes-changed');
    }
    for (const entry of state.workspace.dirtyPaths.filter(item => item.digest === 'absent')) {
      try {
        await inspectPath(root, entry.path);
        issues.push('deleted-path-restored');
      } catch (error) {
        if (error.code !== 'ENOENT') issues.push('deleted-path-unverifiable');
      }
    }
    workspace = { status: issues.length ? 'degraded' : 'pass', issues };
  } catch { workspace = { status: 'degraded', issues: ['workspace-unavailable'] }; }
  return { schemaVersion: 1, command: 'context handoff-sources',
    status: sources.status === 'pass' && workspace.status === 'pass' ? 'pass' : 'degraded', sources, workspace,
    rawContentEmitted: false, runtimeMutation: false };
}
