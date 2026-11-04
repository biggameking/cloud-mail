import { execFileSync } from 'node:child_process';
import { clean, readJson, pathClaimCovers, DELIVERY_ROOT, PROHIBITED_CHANGED_PATH_PREFIXES } from './manifest-contract.mjs';

function git(root, args) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE']) delete env[key];
  return execFileSync('git', ['-c', 'core.fsmonitor=false', ...args], {
    cwd: root, env, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
}

export function gitChangedPaths(root, baseRef) {
  const base = gitCommit(root, baseRef);
  if (!base) throw new Error('--base-ref does not resolve to a commit');
  return git(root, ['diff', '--name-only', '--no-renames', '--no-ext-diff', '--no-textconv', '-z', `${base}...HEAD`, '--'])
    .split('\0').filter(Boolean);
}

export function validateChangedPathCoverage(root, baseRef, results) {
  const changed = gitChangedPaths(root, baseRef);
  const governed = changed.filter((item) => !item.startsWith(`${DELIVERY_ROOT}/`));
  const prohibited = governed.filter((item) => item === '.github/workflows' || PROHIBITED_CHANGED_PATH_PREFIXES.some((prefix) => item.startsWith(prefix)));
  if (results.length !== 1) {
    return {
      ok: false,
      baseRef,
      changed,
      governed,
      claims: [],
      missing: governed,
      prohibited,
      error: `changed-path coverage requires exactly one manifest, received ${results.length}; pass --manifest explicitly`,
    };
  }
  const declared = readJson(results[0].path).value?.scope?.changedPaths;
  if (!Array.isArray(declared) || declared.some(claim => typeof claim !== 'string')) {
    return { ok: false, baseRef, changed, governed, claims: [], missing: governed, prohibited,
      error: 'scope.changedPaths must be an array of path claims' };
  }
  const claims = declared;
  const missing = governed.filter((item) => !claims.some((claim) => pathClaimCovers(claim, item, { literalActual: true })));
  return { ok: !missing.length && !prohibited.length, baseRef, changed, governed, claims, missing, prohibited };
}

export function gitValue(root, args) {
  try { return git(root, args).trim(); }
  catch { return ''; }
}

function gitCommit(root, ref) {
  const value = clean(ref);
  return value ? gitValue(root, ['rev-parse', '--verify', '--end-of-options', `${value}^{commit}`]) : '';
}

function gitIsAncestor(root, ancestor, descendant) {
  try {
    git(root, ['merge-base', '--is-ancestor', ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
}

function gitDiffPaths(root, fromCommit, toCommit = 'HEAD') {
  return git(root, ['diff', '--name-only', '--no-renames', '--no-ext-diff', '--no-textconv', '-z', `${fromCommit}..${toCommit}`, '--'])
    .split('\0').filter(Boolean);
}

export function validateSourceIdentity(root, baseRef, result, options = {}) {
  const errors = [];
  const parsed = readJson(result?.path || '');
  const manifest = parsed.value;
  const expectedBase = gitCommit(root, baseRef);
  const recordedBase = gitCommit(root, manifest?.source?.baseCommit);
  const currentHead = gitCommit(root, 'HEAD');
  const requireExactIdentity = options.requireExactIdentity === true;
  const submittedHeadRef = clean(options.headRef);
  const submittedHead = submittedHeadRef ? gitCommit(root, submittedHeadRef) : '';
  const testedHeadRef = clean(manifest?.source?.headCommit);
  const testedHead = testedHeadRef ? gitCommit(root, testedHeadRef) : '';
  const acceptanceOnlyPaths = Array.isArray(manifest?.source?.acceptanceOnlyPaths)
    ? manifest.source.acceptanceOnlyPaths
    : [];
  let changedAfterTest = [];
  let nonAcceptanceChanges = [];

  if (!manifest) errors.push({ field: '$', message: `cannot read manifest for identity validation: ${parsed.error || 'invalid JSON'}` });
  if (!expectedBase) errors.push({ field: 'source.baseCommit', message: `--base-ref does not resolve to a commit: ${baseRef}` });
  if (!recordedBase) errors.push({ field: 'source.baseCommit', message: 'recorded baseCommit does not resolve to a commit' });
  if (expectedBase && recordedBase && expectedBase !== recordedBase) {
    errors.push({ field: 'source.baseCommit', message: `recorded ${recordedBase} does not match --base-ref ${expectedBase}` });
  }
  if (expectedBase && currentHead && !gitIsAncestor(root, expectedBase, currentHead)) {
    errors.push({ field: 'source.baseCommit', message: 'resolved base is not an ancestor of HEAD' });
  }

  if (testedHeadRef && !testedHead) {
    errors.push({ field: 'source.headCommit', message: 'recorded headCommit does not resolve to a commit' });
  }
  if (requireExactIdentity && !testedHeadRef) {
    errors.push({ field: 'source.headCommit', message: '--require-exact-identity requires the exact tested implementation commit' });
  }
  if (testedHead && currentHead) {
    if (!gitIsAncestor(root, testedHead, currentHead)) {
      errors.push({ field: 'source.headCommit', message: 'tested implementation commit is not an ancestor of HEAD' });
    } else {
      changedAfterTest = gitDiffPaths(root, testedHead, currentHead);
      nonAcceptanceChanges = changedAfterTest.filter((changedPath) => (
        !acceptanceOnlyPaths.some((claim) => pathClaimCovers(claim, changedPath, { literalActual: true }))
      ));
      if (nonAcceptanceChanges.length) {
        errors.push({
          field: 'source.acceptanceOnlyPaths',
          message: `non-acceptance path changed after tested head: ${nonAcceptanceChanges.join(', ')}`,
        });
      }
    }
  }

  if (requireExactIdentity && !submittedHeadRef) {
    errors.push({ field: 'source.headRef', message: '--require-exact-identity requires --head-ref <submitted-ref>' });
  }
  if (submittedHeadRef && !submittedHead) {
    errors.push({ field: 'source.headRef', message: `--head-ref does not resolve to a commit: ${submittedHeadRef}` });
  }
  if (submittedHead && currentHead && submittedHead !== currentHead) {
    errors.push({ field: 'source.headRef', message: `submitted ref ${submittedHead} does not match HEAD ${currentHead}` });
  }

  return {
    ok: errors.length === 0,
    baseRef,
    expectedBase,
    recordedBase,
    currentHead,
    submittedHeadRef,
    submittedHead,
    testedHead,
    acceptanceOnlyPaths,
    changedAfterTest,
    nonAcceptanceChanges,
    errors,
  };
}
