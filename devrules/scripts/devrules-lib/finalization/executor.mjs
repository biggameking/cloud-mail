import { spawn } from 'node:child_process';
import path from 'node:path';

import { runGit } from '../git-repository.mjs';
import { redactRetrospectiveText } from '../retrospective-privacy.mjs';
import { finalizationDigest } from './contract.mjs';
import { inspectFinalizationGitState, selectedHunkPatch } from './git-state.mjs';
import { planFinalization } from './planner.mjs';
import {
  readFinalizationRecord,
  withFinalizationLock,
  writeFinalizationRecord,
} from './store.mjs';

const DEVRULES_ADAPTER_CHECK_TIMEOUT_MS = 10 * 60_000;
const DEVRULES_ADAPTER_PREPUBLICATION_TIMEOUT_MS = 30 * 60_000;
const DEVRULES_ADAPTER_CONVERGENCE_TIMEOUT_MS = 75 * 60_000;

export function devrulesAdapterCommandTimeoutMs(args) {
  if (args[0] === 'template' && args[1] === 'release-audit' && args.includes('--pre-publication')) {
    return DEVRULES_ADAPTER_PREPUBLICATION_TIMEOUT_MS;
  }
  return args[0] === 'template' && args[1] === 'auto-update' && args[2] === 'run'
    ? DEVRULES_ADAPTER_CONVERGENCE_TIMEOUT_MS
    : DEVRULES_ADAPTER_CHECK_TIMEOUT_MS;
}

function runWithInput(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env || process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    const timer = setTimeout(() => child.kill('SIGTERM'), options.timeoutMs || 180_000);
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.once('error', reject);
    child.once('close', (code) => {
      clearTimeout(timer);
      const result = {
        code,
        stdout: Buffer.concat(stdout).toString('utf8').trim(),
        stderr: Buffer.concat(stderr).toString('utf8').trim(),
      };
      if (code !== 0) reject(new Error(`${command} ${args.join(' ')} failed: ${result.stderr || result.stdout}`));
      else resolve(result);
    });
    child.stdin.end(options.input || '');
  });
}

function privacySafeAdapterMetadata(value) {
  if (typeof value === 'string') {
    return redactRetrospectiveText(value, { maxChars: Math.max(80, value.length + 1) }).text;
  }
  if (Array.isArray(value)) return value.map(privacySafeAdapterMetadata);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, privacySafeAdapterMetadata(item)]));
  }
  return value;
}

function featureRecord(planFeature) {
  return {
    status: planFeature.status === 'committed' ? 'committed' : 'pending',
    commit: planFeature.existingCommit || '',
    units: planFeature.units,
    commitMessage: planFeature.commitMessage,
  };
}

function assertExecutionOptions(release, options) {
  if (options.push && release.mode === 'none') {
    throw new Error('release.mode none is local-only; use checkpoint or auto for --push');
  }
  if (options.converge && !(release.mode === 'auto' && release.adapter === 'devrules-shared-template')) {
    throw new Error('--converge is valid only for a devrules shared-template auto release');
  }
}

function initialRecord(planState, now) {
  const { plan, manifest } = planState;
  return {
    schemaVersion: 1,
    recordType: 'devrules-finalization-transaction',
    transactionId: plan.transactionId,
    status: 'active',
    planDigest: plan.planDigest,
    manifest,
    originalHead: plan.repository.head,
    originalRemoteHead: plan.repository.upstreamHead,
    currentHead: plan.repository.head,
    branch: plan.repository.branch,
    upstream: plan.repository.upstream,
    workspaceFingerprint: plan.workspaceFingerprint,
    featureOrder: plan.featureOrder,
    features: Object.fromEntries(plan.features.map((feature) => [feature.id, featureRecord(feature)])),
    excluded: plan.excluded,
    release: plan.release,
    publication: {
      pushRequested: false,
      branch: { status: plan.release.mode === 'none' ? 'not-applicable' : 'pending', remote: '', commit: '' },
      tag: { status: plan.release.mode === 'auto' ? 'pending' : 'not-applicable', name: plan.release.tag || '', object: '', commit: '' },
      adapter: {
        status: plan.release.mode === 'auto' && plan.release.adapter === 'devrules-shared-template'
          ? 'pending'
          : 'not-applicable',
        receipts: [],
      },
    },
    startedAt: now,
    updatedAt: now,
    completedAt: '',
    lastError: '',
    integrityDigest: '',
  };
}

function currentUnit(state, unit) {
  const file = state.files.find(({ path: filePath }) => filePath === unit.path);
  if (!file) return null;
  if (unit.type === 'path') {
    const digest = file.diffDigest || file.contentDigest;
    return digest === unit.digest ? unit : null;
  }
  const hunk = file.hunks.find(({ id }) => id === unit.id);
  return hunk?.digest === unit.digest ? unit : null;
}

function describedUnit(unit) {
  return unit.id || unit.path;
}

async function assertTransactionStillCurrent(repo, record, feature = null) {
  const [head, branch] = await Promise.all([
    runGit(repo, ['rev-parse', 'HEAD']),
    runGit(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFailure: true }),
  ]);
  if (!branch.ok || branch.stdout !== record.branch) {
    throw new Error(`transaction branch changed: expected ${record.branch}, observed ${branch.stdout || 'DETACHED'}`);
  }
  if (head.stdout !== record.currentHead) {
    throw new Error(`transaction HEAD changed: expected ${record.currentHead}, observed ${head.stdout}`);
  }
  const state = await inspectFinalizationGitState(repo);
  if (state.stagedPaths.length) throw new Error(`transaction index changed: ${state.stagedPaths.join(', ')}`);
  const expected = [
    ...record.featureOrder.flatMap((featureId) => (
      record.features[featureId].status === 'committed' ? [] : record.features[featureId].units
    )),
    ...record.excluded,
  ];
  const missing = expected.filter((unit) => !currentUnit(state, unit));
  if (missing.length) {
    throw new Error(`transaction delta changed or disappeared: ${missing.map(describedUnit).join(', ')}`);
  }
  const fullPaths = new Set(expected.filter(({ type }) => type === 'path').map(({ path: filePath }) => filePath));
  const hunkDigests = new Map(expected.filter(({ type }) => type === 'hunk').map((unit) => [unit.id, unit.digest]));
  const unexpected = [];
  for (const file of state.files) {
    if (fullPaths.has(file.path)) continue;
    if (!file.hunks.length) {
      unexpected.push(file.path);
      continue;
    }
    for (const hunk of file.hunks) {
      if (hunkDigests.get(hunk.id) !== hunk.digest) unexpected.push(hunk.id);
    }
  }
  if (unexpected.length) throw new Error(`transaction has unplanned delta: ${unexpected.join(', ')}`);
  if (feature) {
    const featureMissing = feature.units.filter((unit) => !currentUnit(state, unit));
    if (featureMissing.length) {
      throw new Error(`feature delta changed before commit: ${featureMissing.map(describedUnit).join(', ')}`);
    }
  }
  return state;
}

async function stageFeature(repo, feature, state) {
  const paths = [...new Set(feature.units.filter(({ type }) => type === 'path').map(({ path: filePath }) => filePath))];
  if (paths.length) await runGit(repo, ['add', '--', ...paths]);
  const hunks = feature.units.filter(({ type }) => type === 'hunk').map(({ id }) => id);
  if (hunks.length) {
    const patch = selectedHunkPatch(state, hunks);
    await runWithInput('git', ['-C', repo, 'apply', '--cached', '--recount', '--whitespace=nowarn', '-'], {
      input: patch,
    });
  }
  const staged = await runGit(repo, ['diff', '--cached', '--name-only', '-z'], { trimOutput: false });
  const stagedPaths = staged.stdout.split('\0').filter(Boolean).sort();
  const expectedPaths = [...new Set(feature.units.map(({ path: filePath }) => filePath))].sort();
  if (JSON.stringify(stagedPaths) !== JSON.stringify(expectedPaths)) {
    throw new Error(`staged paths do not match feature ownership: expected ${expectedPaths.join(', ')}, observed ${stagedPaths.join(', ')}`);
  }
  if (!stagedPaths.length) throw new Error('feature staging produced an empty commit');
}

async function unstageOwnedFeature(repo, feature) {
  if (!feature) return '';
  const observed = await runGit(repo, ['diff', '--cached', '--name-only', '-z'], { trimOutput: false, allowFailure: true });
  if (!observed.ok) return 'staged state could not be inspected after failure';
  const staged = observed.stdout.split('\0').filter(Boolean).sort();
  if (!staged.length) return '';
  const owned = new Set(feature.units.map(({ path: filePath }) => filePath));
  const foreign = staged.filter((filePath) => !owned.has(filePath));
  if (foreign.length) return `staged recovery refused because foreign paths appeared: ${foreign.join(', ')}`;
  await runGit(repo, ['restore', '--staged', '--', ...staged]);
  const remaining = await runGit(repo, ['diff', '--cached', '--name-only']);
  return remaining.stdout ? `staged recovery left paths: ${remaining.stdout}` : '';
}

async function remoteBinding(repo, branch) {
  const remote = await runGit(repo, ['config', `branch.${branch}.remote`], { allowFailure: true });
  const merge = await runGit(repo, ['config', `branch.${branch}.merge`], { allowFailure: true });
  if (!remote.ok || !remote.stdout || !merge.ok || !merge.stdout.startsWith('refs/heads/')) {
    throw new Error('current branch has no publishable upstream binding');
  }
  return { remote: remote.stdout, branch: merge.stdout.slice('refs/heads/'.length) };
}

async function remoteRef(repo, remote, ...refs) {
  const result = await runGit(repo, ['ls-remote', remote, ...refs], { allowFailure: true });
  if (!result.ok) throw new Error(`remote readback failed: ${result.stderr || result.stdout}`);
  return result.stdout.split(/\r?\n/).filter(Boolean).map((line) => line.split(/\s+/));
}

async function publishBranch(repo, record) {
  const binding = await remoteBinding(repo, record.branch);
  const currentHead = (await runGit(repo, ['rev-parse', 'HEAD'])).stdout;
  const before = await remoteRef(repo, binding.remote, `refs/heads/${binding.branch}`);
  const remoteHead = before[0]?.[0] || '';
  if (!remoteHead) throw new Error(`remote branch ${binding.branch} is missing`);
  if (remoteHead !== record.originalRemoteHead && remoteHead !== currentHead) {
    throw new Error(`remote branch changed from planned commit ${record.originalRemoteHead} to ${remoteHead}`);
  }
  await runGit(repo, ['push', binding.remote, `HEAD:refs/heads/${binding.branch}`]);
  const after = await remoteRef(repo, binding.remote, `refs/heads/${binding.branch}`);
  if (after[0]?.[0] !== currentHead) throw new Error('remote branch readback does not match current HEAD');
  return { status: 'verified', remote: binding.remote, branch: binding.branch, commit: currentHead };
}

async function assertPublicationTagAvailable(repo, record) {
  const tag = record.release.tag;
  if (!tag) throw new Error('automatic release has no tag');
  const head = (await runGit(repo, ['rev-parse', 'HEAD'])).stdout;
  const binding = await remoteBinding(repo, record.branch);
  const local = await runGit(repo, ['rev-parse', '--verify', `refs/tags/${tag}`], { allowFailure: true });
  if (local.ok) {
    const [type, commit] = await Promise.all([
      runGit(repo, ['cat-file', '-t', `refs/tags/${tag}`], { allowFailure: true }),
      runGit(repo, ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], { allowFailure: true }),
    ]);
    if (type.stdout !== 'tag' || commit.stdout !== head) {
      throw new Error(`local annotated tag ${tag} already exists at another target`);
    }
  }
  const remoteExisting = await remoteRef(
    repo,
    binding.remote,
    `refs/tags/${tag}`,
    `refs/tags/${tag}^{}`,
  );
  if (remoteExisting.length) {
    const object = remoteExisting.find(([, ref]) => ref === `refs/tags/${tag}`)?.[0] || '';
    const commit = remoteExisting.find(([, ref]) => ref === `refs/tags/${tag}^{}`)?.[0] || '';
    if (!object || commit !== head) throw new Error(`remote annotated tag ${tag} already exists at another target`);
  }
}

async function publishTag(repo, record) {
  const tag = record.release.tag;
  if (!tag) throw new Error('automatic release has no tag');
  const head = (await runGit(repo, ['rev-parse', 'HEAD'])).stdout;
  const binding = await remoteBinding(repo, record.branch);
  const remoteExisting = await remoteRef(
    repo,
    binding.remote,
    `refs/tags/${tag}`,
    `refs/tags/${tag}^{}`,
  );
  if (remoteExisting.length) {
    const peeled = remoteExisting.find(([, ref]) => ref === `refs/tags/${tag}^{}`)?.[0] || '';
    if (peeled !== head) throw new Error(`remote tag ${tag} already exists at another commit`);
  } else {
    const local = await runGit(repo, ['rev-parse', '--verify', `refs/tags/${tag}`], { allowFailure: true });
    if (!local.ok) {
      await runGit(repo, ['tag', '-a', tag, '-m', record.manifest.release.tagMessage || `Release ${tag}`]);
    }
    await runGit(repo, ['push', binding.remote, `refs/tags/${tag}:refs/tags/${tag}`]);
  }
  const readback = await remoteRef(
    repo,
    binding.remote,
    `refs/tags/${tag}`,
    `refs/tags/${tag}^{}`,
  );
  const object = readback.find(([, ref]) => ref === `refs/tags/${tag}`)?.[0] || '';
  const commit = readback.find(([, ref]) => ref === `refs/tags/${tag}^{}`)?.[0] || '';
  if (!object || commit !== head) throw new Error(`remote annotated tag ${tag} readback mismatch`);
  return { status: 'verified', name: tag, object, commit };
}

async function defaultDevrulesAdapter(repo, converge) {
  const cli = path.join(repo, 'scripts', 'devrules.mjs');
  const runJson = async (args) => {
    const result = await runWithInput(process.execPath, [cli, ...args, '--json'], {
      cwd: repo,
      timeoutMs: devrulesAdapterCommandTimeoutMs(args),
    });
    return JSON.parse(result.stdout);
  };
  const receipts = [await runJson(['template', 'release-audit', '--source-root', repo])];
  if (receipts[0].status !== 'pass') throw new Error('devrules release audit did not pass');
  if (converge) {
    receipts.push(await runJson(['template', 'status', '--fetch']));
    receipts.push(await runJson(['template', 'auto-update', 'run', '--apply', '--reconcile-ownership']));
    receipts.push(await runJson(['location', 'show']));
    const consistency = await runJson(['skills', 'consistency', '--fetch']);
    receipts.push(consistency);
    if (!['pass', 'warn', 'degraded'].includes(consistency.status) || consistency.issues?.length) {
      throw new Error('publishing-device Skill consistency was not verified after convergence');
    }
  }
  return { status: converge ? 'verified' : 'pending-convergence', receipts };
}

async function defaultDevrulesPreflight(repo) {
  const args = ['template', 'release-audit', '--source-root', repo, '--pre-publication', '--json'];
  const result = await runWithInput(process.execPath, [path.join(repo, 'scripts', 'devrules.mjs'), ...args], {
    cwd: repo,
    timeoutMs: devrulesAdapterCommandTimeoutMs(args),
  });
  return JSON.parse(result.stdout);
}

async function persist(repo, record, now) {
  record.updatedAt = now();
  return writeFinalizationRecord(repo, record);
}

async function continueTransaction(repo, inputRecord, options, dependencies) {
  const now = dependencies.now || (() => new Date().toISOString());
  let record = structuredClone(inputRecord);
  let activeFeature = null;
  try {
    for (const featureId of record.featureOrder) {
      const feature = record.features[featureId];
      if (feature.status === 'committed') continue;
      activeFeature = feature;
      const state = await assertTransactionStillCurrent(repo, record, feature);
      await stageFeature(repo, feature, state);
      await runGit(repo, ['commit', '-m', feature.commitMessage]);
      feature.commit = (await runGit(repo, ['rev-parse', 'HEAD'])).stdout;
      feature.status = 'committed';
      record.currentHead = feature.commit;
      record.status = 'active';
      record.lastError = '';
      record = await persist(repo, record, now);
      await dependencies.afterFeatureCommit?.({ featureId, record: structuredClone(record) });
      activeFeature = null;
    }
    await assertTransactionStillCurrent(repo, record);
    record.status = 'committed';
    record = await persist(repo, record, now);
    if (options.push) {
      if (record.release.mode === 'auto') await assertPublicationTagAvailable(repo, record);
      if (record.release.mode === 'auto' && record.release.adapter === 'devrules-shared-template') {
        const preflight = await (dependencies.runDevrulesPreflight || defaultDevrulesPreflight)(repo);
        if (preflight?.status !== 'pass' || preflight.phase !== 'pre-publication'
          || preflight.releaseVerified !== false || preflight.source?.commit !== record.currentHead) {
          throw new Error('devrules pre-publication audit did not verify the current committed candidate');
        }
        await assertTransactionStillCurrent(repo, record);
        record.publication.preflight = privacySafeAdapterMetadata(preflight);
        record = await persist(repo, record, now);
      }
      record.publication.pushRequested = true;
      record.publication.branch = await publishBranch(repo, record);
      record.status = 'pushed';
      record = await persist(repo, record, now);
    }
    if (record.release.mode === 'auto') {
      if (!options.push) return record;
      record.publication.tag = await publishTag(repo, record);
      record.status = 'tagged';
      record = await persist(repo, record, now);
      if (record.release.adapter === 'devrules-shared-template') {
        const runAdapter = dependencies.runDevrulesAdapter || defaultDevrulesAdapter;
        record.publication.adapter = privacySafeAdapterMetadata(
          await runAdapter(repo, options.converge === true),
        );
        record.status = record.publication.adapter.status === 'verified' ? 'complete' : 'published-awaiting-convergence';
      } else {
        record.status = 'complete';
      }
    } else if (record.release.mode === 'checkpoint') {
      if (options.push) record.status = 'complete';
    } else {
      record.status = 'complete';
    }
    if (record.status === 'complete') record.completedAt = now();
    return persist(repo, record, now);
  } catch (error) {
    record.status = 'interrupted';
    const cleanup = await unstageOwnedFeature(repo, activeFeature).catch((cleanupError) => (
      `staged recovery failed: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`
    ));
    const message = `${error instanceof Error ? error.message : String(error)}${cleanup ? `; ${cleanup}` : ''}`;
    record.lastError = redactRetrospectiveText(
      message,
      { maxChars: 1000 },
    ).text;
    await persist(repo, record, now);
    throw error;
  }
}

export async function executeFinalization(repoPath, rawManifest, options = {}, dependencies = {}) {
  const planState = await planFinalization(repoPath, rawManifest, dependencies);
  if (!options.apply) return { ...planState.plan, applied: false };
  if (planState.plan.status !== 'ready') throw new Error(`finalization plan is blocked: ${planState.plan.blockers.join('; ')}`);
  if (!options.expectedPlanDigest || options.expectedPlanDigest !== planState.plan.planDigest) {
    throw new Error('finalization apply requires the exact current --expected-plan-digest');
  }
  assertExecutionOptions(planState.plan.release, options);
  return withFinalizationLock(planState.state.repo, async () => {
    const existing = await readFinalizationRecord(planState.state.repo, planState.plan.transactionId);
    if (existing) {
      if (existing.planDigest !== planState.plan.planDigest) throw new Error('existing transaction has another plan digest');
      if (existing.status === 'complete') return existing;
      return continueTransaction(planState.state.repo, existing, options, dependencies);
    }
    const now = dependencies.now || (() => new Date().toISOString());
    const record = await writeFinalizationRecord(planState.state.repo, initialRecord(planState, now()));
    return continueTransaction(planState.state.repo, record, options, dependencies);
  });
}

export async function resumeFinalization(repoPath, transactionId, options = {}, dependencies = {}) {
  const repo = path.resolve(repoPath);
  if (!options.apply) {
    const record = await readFinalizationRecord(repo, transactionId);
    if (!record) throw new Error(`finalization transaction not found: ${transactionId}`);
    return { ...record, applied: false };
  }
  return withFinalizationLock(repo, async () => {
    const record = await readFinalizationRecord(repo, transactionId);
    if (!record) throw new Error(`finalization transaction not found: ${transactionId}`);
    if (record.status === 'complete') return record;
    assertExecutionOptions(record.release, options);
    return continueTransaction(repo, record, options, dependencies);
  });
}

export function publicFinalizationRecord(record) {
  const value = structuredClone(record);
  delete value.integrityDigest;
  value.receiptDigest = finalizationDigest(value);
  return value;
}
