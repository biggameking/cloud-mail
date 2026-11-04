import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const SHA = /^[a-f0-9]{40}$/;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const MAX_FILES = 3000; // GitHub REST pull request files endpoint limit.

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 30000,
    maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function tree(root, sha) {
  return new Map(git(root, ['ls-tree', '-r', '-z', sha]).split('\0').filter(Boolean).map(line => {
    const separator = line.indexOf('\t');
    const [mode, type, object] = line.slice(0, separator).split(' ');
    return [line.slice(separator + 1), { mode, type, sha: object }];
  }));
}

export function collectGithubDeliverySnapshot(root, base, head) {
  requireValue(SHA.test(base) && SHA.test(head), 'readback requires exact base and submitted head SHAs');
  requireValue(git(root, ['rev-parse', 'HEAD']).trim() === head, 'local HEAD changed before readback');
  requireValue(!git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=normal']),
    'remote readback requires a clean committed worktree; uncommitted bytes are not PR delivery');
  const paths = git(root, ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`])
    .split('\0').filter(Boolean);
  requireValue(paths.length > 0, 'readback requires a nonempty submitted change');
  return { base, head, paths, before: tree(root, base), after: tree(root, head) };
}

/** Read-only, exact-host adapter. gh owns credentials; no credential values are read here. */
export async function githubReadJson(endpoint, { run = execute } = {}) {
  requireValue(/^repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\//.test(endpoint), 'invalid GitHub endpoint');
  let stdout;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      ({ stdout } = await run('gh', ['api', '--hostname', 'github.com', '--method', 'GET',
        '-H', 'Accept: application/vnd.github+json', endpoint], {
        encoding: 'utf8', timeout: 30000, maxBuffer: 20 * 1024 * 1024,
      }));
      break;
    } catch (error) {
      // Fresh live probes reproduced transient EOF. Retry only known transport
      // disconnects, never arbitrary CLI/auth/HTTP errors or any write operation.
      const disconnected = /\b(?:EOF|ECONNRESET|ETIMEDOUT)\b/.test(String(error.stderr || ''));
      if (!disconnected || attempt === 2) {
        throw new Error(`GitHub read failed for ${endpoint.split('?')[0]} (exit ${Number.isInteger(error.code) ? error.code : 'unavailable'}); no remote delivery proof`);
      }
      await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
  try { return JSON.parse(stdout); }
  catch { throw new Error('GitHub returned invalid JSON; no remote delivery proof'); }
}

function identity(pr, expected) {
  requireValue(pr?.number === expected.number, 'PR number mismatch');
  requireValue(pr.html_url === `https://github.com/${expected.repository}/pull/${expected.number}`, 'canonical PR URL mismatch');
  requireValue(pr.base?.repo?.full_name === expected.repository, 'PR base repository mismatch');
  requireValue(pr.head?.repo?.full_name === expected.headRepository, 'PR head repository mismatch');
  requireValue(pr.base?.ref === expected.baseRef && pr.head?.ref === expected.headRef, 'PR branch mismatch');
  requireValue(pr.base.sha === expected.base && pr.head.sha === expected.head, 'PR base/head SHA mismatch; reconcile and revalidate');
  requireValue(pr.state === 'open' && pr.merged === false && typeof pr.draft === 'boolean', 'PR must be an observed open, unmerged pull request');
  requireValue(Number.isSafeInteger(pr.changed_files) && pr.changed_files > 0 && pr.changed_files <= MAX_FILES,
    'PR changed-files count is unavailable, empty or exceeds the 3000-file REST limit');
  return { number: pr.number, url: pr.html_url, repository: pr.base.repo.full_name,
    headRepository: pr.head.repo.full_name, baseRef: pr.base.ref, headRef: pr.head.ref,
    base: pr.base.sha, head: pr.head.sha, state: pr.state, draft: pr.draft,
    merged: pr.merged, changedFiles: pr.changed_files };
}

function remoteTreeReader(request, repository, rootTree) {
  const cache = new Map();
  async function entries(sha) {
    if (!cache.has(sha)) cache.set(sha, (async () => {
      const response = await request(`repos/${repository}/git/trees/${sha}`);
      requireValue(response?.sha === sha && response.truncated === false && Array.isArray(response.tree),
        'GitHub tree identity is missing or truncated');
      const values = new Map();
      for (const entry of response.tree) {
        requireValue(typeof entry.path === 'string' && entry.path && !entry.path.includes('/')
          && !['.', '..'].includes(entry.path) && !values.has(entry.path) && SHA.test(entry.sha), 'invalid or duplicate GitHub tree entry');
        values.set(entry.path, entry);
      }
      return values;
    })());
    return cache.get(sha);
  }
  return async file => {
    let sha = rootTree;
    const parts = file.split('/');
    for (let index = 0; index < parts.length; index += 1) {
      const entry = (await entries(sha)).get(parts[index]);
      if (!entry) return null;
      if (index === parts.length - 1) return entry;
      if (entry.type !== 'tree') return null;
      sha = entry.sha;
    }
    return null;
  };
}

function hasModeOnlyNullBlob(file, snapshot) {
  const before = snapshot.before.get(file.filename);
  const after = snapshot.after.get(file.filename);
  // Actual GitHub mode-only responses omit the blob value. The exact remote
  // tree below must still prove both the unchanged blob and the new mode.
  return file.sha === null && file.status === 'modified'
    && (file.patch === null || file.patch === undefined)
    && file.additions === 0 && file.deletions === 0 && file.changes === 0
    && before?.type === 'blob' && after?.type === 'blob' && before.sha === after.sha
    && before.mode !== after.mode
    && ['100644', '100755'].includes(before.mode)
    && ['100644', '100755'].includes(after.mode);
}

/** Verify physical coverage and Git object identity, not semantic acceptance. */
export async function verifyGithubPullRequest(snapshot, options) {
  const request = options.request || githubReadJson;
  const expected = { ...options, base: snapshot.base, head: snapshot.head,
    headRepository: options.headRepository || options.repository };
  requireValue(REPOSITORY.test(expected.repository) && REPOSITORY.test(expected.headRepository), 'repository must be an exact owner/name');
  requireValue(Number.isSafeInteger(expected.number) && expected.number > 0, 'PR must be an actual positive numeric identifier');
  requireValue(typeof expected.baseRef === 'string' && expected.baseRef && typeof expected.headRef === 'string' && expected.headRef, 'exact branch identities are required');
  const endpoint = `repos/${expected.repository}/pulls/${expected.number}`;
  const first = identity(await request(endpoint), expected);
  const files = [];
  for (let page = 1; page <= Math.ceil(first.changedFiles / 100); page += 1) {
    const batch = await request(`${endpoint}/files?per_page=100&page=${page}`);
    requireValue(Array.isArray(batch) && batch.length === Math.min(100, first.changedFiles - files.length),
      'PR changed-files pagination is incomplete or inconsistent');
    files.push(...batch);
  }
  const changed = new Set();
  const filenames = new Set();
  for (const file of files) {
    requireValue(typeof file.filename === 'string' && !filenames.has(file.filename), 'duplicate or invalid changed filename');
    filenames.add(file.filename);
    requireValue(['added', 'removed', 'modified', 'renamed', 'changed'].includes(file.status), 'unsupported PR change status');
    changed.add(file.filename);
    if (file.status === 'renamed') {
      requireValue(typeof file.previous_filename === 'string' && snapshot.before.has(file.previous_filename), 'rename source is missing');
      changed.add(file.previous_filename);
    }
    if (file.status === 'removed') requireValue(snapshot.before.has(file.filename) && !snapshot.after.has(file.filename), 'removed-file identity mismatch');
    else requireValue(snapshot.after.get(file.filename)?.sha === file.sha || hasModeOnlyNullBlob(file, snapshot),
      `PR file blob mismatch: ${file.filename}`);
  }
  requireValue(changed.size === snapshot.paths.length && snapshot.paths.every(file => changed.has(file)),
    'PR changed-file coverage differs from the submitted Git change, including deletions/renames');
  const commit = await request(`repos/${expected.headRepository}/git/commits/${expected.head}`);
  requireValue(commit?.sha === expected.head && SHA.test(commit.tree?.sha), 'remote commit/tree identity mismatch');
  const readEntry = remoteTreeReader(request, expected.headRepository, commit.tree.sha);
  const verified = [];
  for (const file of snapshot.paths) {
    const actual = await readEntry(file);
    const wanted = snapshot.after.get(file);
    requireValue(wanted ? actual?.sha === wanted.sha && actual.mode === wanted.mode && actual.type === wanted.type : actual === null,
      `remote content, mode or deletion mismatch: ${file}`);
    verified.push({ path: file, ...(wanted || { deleted: true }) });
  }
  const last = identity(await request(endpoint), expected);
  requireValue(JSON.stringify(first) === JSON.stringify(last), 'PR changed during verification; discard this readback');
  return { schemaVersion: 1, ok: true, evidenceClass: 'github-remote-readback', observedAt: new Date().toISOString(),
    pr: last, verified, limitations: ['Remote observation is point-in-time; re-read before a later protected action.',
      'Content identity does not prove requirements or behavior; retain Delivery Packet AC/VAL evidence.'] };
}
