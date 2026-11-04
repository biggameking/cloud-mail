import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

// Goal progress is measured by what a user could run, not by the paperwork
// around it. Observed in 18 Codex Goals (2026-08/10): hundreds of continuation
// turns committed only receipts, readbacks, evidence notes, audits and
// governance projections, and every such commit counted as progress.
const PAPERWORK_DIR = /(^|\/)(docs?|evidence|receipts?|reports?|audits?|delivery|handoffs?|devrules|\.devrules|\.codex|\.omx|\.claude|\.build)(\/|$)/i;
const DOC_FILE = /\.(md|mdx|markdown|rst|adoc)$/i;
// Names only mark paperwork on data or text files; `ProgressView.swift` is product code.
const PAPERWORK_DATA = /(receipt|evidence|ledger|readback|handoff|checkpoint|closeout|frontier|acceptance|audit|status|progress)[^/]*\.(json|jsonl|ya?ml|txt|csv|html)$/i;
const TEST_PATH = /(^|\/)(tests?|__tests__|spec|specs|fixtures?|[A-Za-z]*UITests|[A-Za-z]*Tests)(\/|$)|[._-](test|spec)\.[A-Za-z]+$|Tests?\.(swift|kt|java)$/;
const GIT_TIMEOUT_MS = 5000;
const CONTENT_HASH_LIMIT = 2 * 1024 * 1024;

export function goalPathKind(relativePath) {
  const value = String(relativePath || '').replace(/\\/g, '/');
  if (!value) return 'paperwork';
  if (PAPERWORK_DIR.test(value) || DOC_FILE.test(value) || PAPERWORK_DATA.test(value)) return 'paperwork';
  if (TEST_PATH.test(value)) return 'test';
  return 'product';
}

export function isGoalProductPath(relativePath) {
  return goalPathKind(relativePath) === 'product';
}

function defaultExec(command, args, { timeout }) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout, maxBuffer: 256 * 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

function statusPaths(output) {
  const records = output.split('\0');
  const paths = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (record.length < 4) continue;
    paths.push(record.slice(3));
    // A rename or copy stores its original path as the next NUL field.
    if (record[0] === 'R' || record[0] === 'C') index += 1;
  }
  return paths;
}

// Digest of the product files in the working tree: tracked product entries
// plus the current content of changed product files. Paperwork and tests do
// not move it. Returns '' when the directory is not an observable Git work tree.
export async function goalProductStateDigest(root, { exec = defaultExec } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) return '';
  const git = (args) => exec('git', ['-C', root, ...args], { timeout: GIT_TIMEOUT_MS });
  try {
    const listed = await git(['ls-files', '-s', '-z']);
    if (listed.code !== 0) return '';
    const status = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
    if (status.code !== 0) return '';
    const hash = crypto.createHash('sha256');
    for (const entry of listed.stdout.split('\0')) {
      const tab = entry.indexOf('\t');
      if (tab > 0 && isGoalProductPath(entry.slice(tab + 1))) hash.update(`i\0${entry}\0`);
    }
    for (const relativePath of [...new Set(statusPaths(status.stdout))].sort()) {
      if (!isGoalProductPath(relativePath)) continue;
      const absolutePath = path.join(root, relativePath);
      const info = await fs.lstat(absolutePath).catch(() => null);
      if (!info) { hash.update(`d\0${relativePath}\0`); continue; }
      hash.update(`w\0${relativePath}\0${info.size}\0`);
      if (info.isFile() && info.size <= CONTENT_HASH_LIMIT) hash.update(await fs.readFile(absolutePath));
      else hash.update(`${info.mtimeMs}\0`);
    }
    return hash.digest('hex');
  } catch {
    return '';
  }
}
