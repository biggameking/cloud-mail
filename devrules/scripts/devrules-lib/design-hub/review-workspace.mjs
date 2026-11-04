import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import { validateDesignDirectionContract } from './direction-contract.mjs';
import {
  DesignReviewContractError,
  validateDesignReviewContract,
} from './critique-contract.mjs';
import { renderBlindPairwiseReviewBoard } from './blind-review-board.mjs';
import { assertBlindPairwiseBoardEvidence } from './pairwise.mjs';

const ROOT_POLICY = '<device-private>/design-hub/reviews';
const MANAGED_FILES = Object.freeze([
  'candidate-set.json',
  'evidence-bundle.json',
  'evidence-verification.json',
  'critique-bundle.json',
  'pairwise-board.json',
  'pairwise-board.html',
  'README.md',
]);
const MAX_FILE_BYTES = 32 * 1024 * 1024;

function fail(code, contractPath = '$') {
  throw new DesignReviewContractError(code, contractPath);
}
function byteDigest(content) {
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}
function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
function rootDigest(root) {
  return designHubDigest({ root: path.normalize(root) });
}
function assertRootShape(root) {
  if (!path.isAbsolute(root)) fail('review-workspace-root-absolute-required', '$workspaceRoot');
  if (path.basename(root) !== 'reviews' || path.basename(path.dirname(root)) !== 'design-hub') {
    fail('review-workspace-root-policy', '$workspaceRoot');
  }
}
async function noSymlinkChain(target, { allowMissing = false } = {}) {
  const parsed = path.parse(target);
  let current = parsed.root;
  let missing = false;
  for (const segment of target.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    if (missing) continue;
    const state = await fs.lstat(current).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (!state) {
      if (!allowMissing) fail('review-workspace-path-unavailable', '$workspaceRoot');
      missing = true;
      continue;
    }
    if (state.isSymbolicLink()) fail('review-workspace-symlink-forbidden', '$workspaceRoot');
  }
}
function readme(candidateSet, evidenceVerification, critiqueBundle, board) {
  return `# Device-private Design Review Workspace\n\n`
    + `- Candidate set: \`${candidateSet.candidateSetId}\`\n`
    + `- Verified evidence: \`${designHubDigest(evidenceVerification)}\`\n`
    + `- Critique: \`${critiqueBundle.critiqueBundleId}\`\n`
    + `- Blind board: \`${board.boardId}\`\n`
    + '- Preference persistence: forbidden in Phase 4\n'
    + '- Project writes: 0\n'
    + '- Authority promotion: forbidden\n\n'
    + 'This workspace contains byte-verified candidate-level review evidence only. It is not project design authority, production UI, long-term preference memory, or portfolio knowledge.\n';
}
function artifactMap({
  candidateSet,
  evidenceBundle,
  evidenceVerification,
  critiqueBundle,
  board,
}) {
  return new Map([
    ['candidate-set.json', `${JSON.stringify(canonicalDesignHubValue(candidateSet), null, 2)}\n`],
    ['evidence-bundle.json', `${JSON.stringify(canonicalDesignHubValue(evidenceBundle), null, 2)}\n`],
    ['evidence-verification.json', `${JSON.stringify(canonicalDesignHubValue(evidenceVerification), null, 2)}\n`],
    ['critique-bundle.json', `${JSON.stringify(canonicalDesignHubValue(critiqueBundle), null, 2)}\n`],
    ['pairwise-board.json', `${JSON.stringify(canonicalDesignHubValue(board), null, 2)}\n`],
    ['pairwise-board.html', renderBlindPairwiseReviewBoard({ candidateSet, critiqueBundle, board })],
    ['README.md', readme(candidateSet, evidenceVerification, critiqueBundle, board)],
  ]);
}
function fileRecords(artifacts) {
  return [...artifacts.entries()].map(([relativePath, content]) => ({
    path: relativePath,
    digest: byteDigest(content),
    bytes: Buffer.byteLength(content),
  })).sort((left, right) => left.path.localeCompare(right.path));
}
function validateInputs({
  candidateSet,
  evidenceBundle,
  evidenceVerification,
  critiqueBundle,
  board,
}) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  validateDesignReviewContract('candidate-evidence-bundle', evidenceBundle);
  validateDesignReviewContract('candidate-evidence-verification', evidenceVerification);
  validateDesignReviewContract('evidence-bound-critique-bundle', critiqueBundle);
  assertBlindPairwiseBoardEvidence(board, critiqueBundle);
  const candidateSetDigest = designHubDigest(candidateSet);
  const evidenceBundleDigest = designHubDigest(evidenceBundle);
  const evidenceVerificationDigest = designHubDigest(evidenceVerification);
  const critiqueBundleDigest = designHubDigest(critiqueBundle);
  if (evidenceBundle.candidateSetDigest !== candidateSetDigest
    || evidenceVerification.evidenceBundleDigest !== evidenceBundleDigest
    || critiqueBundle.candidateSetDigest !== candidateSetDigest
    || critiqueBundle.evidenceBundleDigest !== evidenceBundleDigest
    || critiqueBundle.evidenceVerificationDigest !== evidenceVerificationDigest
    || board.candidateSetDigest !== candidateSetDigest
    || board.critiqueBundleDigest !== critiqueBundleDigest) {
    fail('review-workspace-input-binding', '$inputs');
  }
}
function receipt({
  workspaceId,
  workspaceRootDigest,
  candidateSet,
  evidenceVerification,
  critiqueBundle,
  board,
  createdAt,
  artifacts,
  writeMode,
  status,
}) {
  const value = {
    schemaVersion: 1,
    workspaceId,
    workspaceRootDigest,
    candidateSetDigest: designHubDigest(candidateSet),
    evidenceVerificationDigest: designHubDigest(evidenceVerification),
    critiqueBundleDigest: designHubDigest(critiqueBundle),
    boardDigest: designHubDigest(board),
    decisionReceiptDigest: '',
    createdAt,
    rootPolicy: ROOT_POLICY,
    files: fileRecords(artifacts),
    writeMode,
    projectWriteCount: 0,
    authorityPromotion: 'forbidden',
    preferencePersistence: 'forbidden-phase-4',
    status,
  };
  validateDesignReviewContract('review-workspace-receipt', value);
  return value;
}
async function ensureRoot(root) {
  await noSymlinkChain(path.dirname(root));
  const state = await fs.lstat(root).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state) await fs.mkdir(root, { mode: 0o700 });
  else if (!state.isDirectory() || state.isSymbolicLink()) {
    fail('review-workspace-root-unsafe', '$workspaceRoot');
  }
  await noSymlinkChain(root);
}
function preserveCleanupError(primary, secondary) {
  if (!primary) return secondary;
  primary.cleanupErrors = [...(primary.cleanupErrors || []), secondary];
  primary.message += `; cleanup failed (${secondary.code || secondary.name})`;
  return primary;
}
async function removeOwnedPath(target, identity, directory = false) {
  if (!identity) return;
  const current = await fs.lstat(target).catch(error => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (!current) return;
  if (current.dev !== identity.dev || current.ino !== identity.ino || current.isSymbolicLink()) {
    fail('review-workspace-owned-path-replaced', '$workspace');
  }
  if (directory) await fs.rmdir(target);
  else await fs.unlink(target);
}
async function acquireLock(root) {
  await ensureRoot(root);
  const lockPath = path.join(root, '.review-workspace.lock');
  let handle, identity;
  async function release() {
    let failure;
    try { await handle?.close(); } catch (error) { failure = error; }
    try { await removeOwnedPath(lockPath, identity); } catch (error) { failure = preserveCleanupError(failure, error); }
    if (failure) throw failure;
  }
  try {
    handle = await fs.open(lockPath, 'wx', 0o600);
    identity = await handle.stat();
    await handle.writeFile(`${process.pid}\n`, 'utf8');
  } catch (error) {
    if (!handle && error?.code === 'EEXIST') fail('review-workspace-lock-busy', '$workspaceRoot');
    try { await release(); } catch (cleanup) { preserveCleanupError(error, cleanup); }
    throw error;
  }
  return { release };
}
async function readReceipt(workspace) {
  const target = path.join(workspace, 'workspace-receipt.json');
  const state = await fs.lstat(target).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state?.isFile() || state.isSymbolicLink() || state.size > MAX_FILE_BYTES) {
    fail('review-workspace-receipt-unsafe', '$workspace');
  }
  let value;
  try {
    value = JSON.parse(await fs.readFile(target, 'utf8'));
  } catch {
    fail('review-workspace-receipt-invalid', '$workspace');
  }
  validateDesignReviewContract('review-workspace-receipt', value);
  return value;
}
async function verifyWorkspace(workspace, expectedReceipt, artifacts) {
  const actual = await readReceipt(workspace);
  for (const key of [
    'workspaceId', 'workspaceRootDigest', 'candidateSetDigest',
    'evidenceVerificationDigest', 'critiqueBundleDigest', 'boardDigest',
  ]) {
    if (actual[key] !== expectedReceipt[key]) {
      fail('review-workspace-content-conflict', '$workspace');
    }
  }
  const expectedFiles = fileRecords(artifacts);
  if (JSON.stringify(canonicalDesignHubValue(actual.files))
    !== JSON.stringify(canonicalDesignHubValue(expectedFiles))) {
    fail('review-workspace-file-receipt-mismatch', '$workspace');
  }
  const entries = await fs.readdir(workspace, { withFileTypes: true });
  const allowed = new Set([...MANAGED_FILES, 'workspace-receipt.json']);
  if (entries.length !== allowed.size
    || entries.some((entry) => (
      !allowed.has(entry.name) || !entry.isFile() || entry.isSymbolicLink()
    ))) {
    fail('review-workspace-extra-content', '$workspace');
  }
  for (const record of expectedFiles) {
    const target = path.join(workspace, record.path);
    const state = await fs.lstat(target).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (!state?.isFile() || state.isSymbolicLink() || state.size !== record.bytes) {
      fail('review-workspace-content-drift', '$workspace');
    }
    if (byteDigest(await fs.readFile(target)) !== record.digest) {
      fail('review-workspace-content-drift', '$workspace');
    }
  }
  return actual;
}

export function reviewWorkspacePlanDigest(plan, createdAt) {
  return designHubDigest({
    workspaceId: plan.workspaceId,
    workspaceRootDigest: plan.workspaceRootDigest,
    candidateSetDigest: plan.candidateSetDigest,
    evidenceVerificationDigest: plan.evidenceVerificationDigest,
    critiqueBundleDigest: plan.critiqueBundleDigest,
    boardDigest: plan.boardDigest,
    createdAt,
    actions: plan.actions,
  });
}

export async function planDesignReviewWorkspace({
  workspaceRoot,
  workspaceId,
  candidateSet,
  evidenceBundle,
  evidenceVerification,
  critiqueBundle,
  board,
  createdAt,
}) {
  validateInputs({
    candidateSet,
    evidenceBundle,
    evidenceVerification,
    critiqueBundle,
    board,
  });
  if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(workspaceId || '')) {
    fail('review-workspace-id-invalid', '$workspaceId');
  }
  if (typeof createdAt !== 'string'
    || Number.isNaN(Date.parse(createdAt))
    || !createdAt.endsWith('Z')) {
    fail('review-workspace-created-at-invalid', '$createdAt');
  }
  const root = path.resolve(String(workspaceRoot || ''));
  assertRootShape(root);
  await noSymlinkChain(path.dirname(root));
  await noSymlinkChain(root, { allowMissing: true });
  const workspace = path.join(root, workspaceId);
  if (!inside(root, workspace)) fail('review-workspace-path-escape', '$workspace');
  const artifacts = artifactMap({
    candidateSet,
    evidenceBundle,
    evidenceVerification,
    critiqueBundle,
    board,
  });
  const plannedReceipt = receipt({
    workspaceId,
    workspaceRootDigest: rootDigest(root),
    candidateSet,
    evidenceVerification,
    critiqueBundle,
    board,
    createdAt,
    artifacts,
    writeMode: 'dry-run',
    status: 'planned',
  });
  const state = await fs.lstat(workspace).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state) {
    const result = {
      schemaVersion: 1,
      command: 'design-hub review workspace plan',
      status: 'planned',
      workspaceId,
      workspaceRootDigest: plannedReceipt.workspaceRootDigest,
      candidateSetDigest: plannedReceipt.candidateSetDigest,
      evidenceVerificationDigest: plannedReceipt.evidenceVerificationDigest,
      critiqueBundleDigest: plannedReceipt.critiqueBundleDigest,
      boardDigest: plannedReceipt.boardDigest,
      actions: plannedReceipt.files.map((file) => ({ action: 'would-create', ...file })),
      receipt: plannedReceipt,
    };
    result.planDigest = reviewWorkspacePlanDigest(result, createdAt);
    assertDesignHubPublicSafe(result);
    return result;
  }
  if (!state.isDirectory() || state.isSymbolicLink()) {
    fail('review-workspace-target-unsafe', '$workspace');
  }
  const currentReceipt = await verifyWorkspace(workspace, plannedReceipt, artifacts);
  const result = {
    schemaVersion: 1,
    command: 'design-hub review workspace plan',
    status: 'current',
    workspaceId,
    workspaceRootDigest: currentReceipt.workspaceRootDigest,
    candidateSetDigest: currentReceipt.candidateSetDigest,
    evidenceVerificationDigest: currentReceipt.evidenceVerificationDigest,
    critiqueBundleDigest: currentReceipt.critiqueBundleDigest,
    boardDigest: currentReceipt.boardDigest,
    actions: currentReceipt.files.map((file) => ({ action: 'current', ...file })),
    receipt: { ...currentReceipt, status: 'current', writeMode: 'create-only' },
  };
  result.planDigest = reviewWorkspacePlanDigest(result, createdAt);
  assertDesignHubPublicSafe(result);
  return result;
}

export async function applyDesignReviewWorkspace({
  workspaceRoot,
  workspaceId,
  candidateSet,
  evidenceBundle,
  evidenceVerification,
  critiqueBundle,
  board,
  createdAt,
  expectedPlanDigest,
}) {
  const plan = await planDesignReviewWorkspace({
    workspaceRoot,
    workspaceId,
    candidateSet,
    evidenceBundle,
    evidenceVerification,
    critiqueBundle,
    board,
    createdAt,
  });
  if (plan.status === 'current') {
    return { ...plan, command: 'design-hub review workspace apply' };
  }
  if (plan.planDigest !== expectedPlanDigest) {
    fail('review-workspace-plan-digest-mismatch', '$expectedPlanDigest');
  }
  const root = path.resolve(workspaceRoot);
  const workspace = path.join(root, workspaceId);
  const artifacts = artifactMap({
    candidateSet,
    evidenceBundle,
    evidenceVerification,
    critiqueBundle,
    board,
  });
  const lock = await acquireLock(root);
  const created = [];
  let directoryIdentity, failure;
  try {
    const state = await fs.lstat(workspace).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (state) fail('review-workspace-content-conflict', '$workspace');
    await fs.mkdir(workspace, { mode: 0o700 });
    directoryIdentity = await fs.lstat(workspace);
    for (const [relativePath, content] of artifacts) {
      const target = path.join(workspace, relativePath);
      const handle = await fs.open(target, 'wx', 0o600);
      try {
        created.push({ target, identity: await handle.stat() });
        await handle.writeFile(content, 'utf8');
      } finally {
        await handle.close();
      }
      if (await fs.readFile(target, 'utf8') !== content) {
        fail('review-workspace-write-readback', '$workspace');
      }
    }
    const appliedReceipt = receipt({
      workspaceId,
      workspaceRootDigest: rootDigest(root),
      candidateSet,
      evidenceVerification,
      critiqueBundle,
      board,
      createdAt,
      artifacts,
      writeMode: 'create-only',
      status: 'applied',
    });
    const receiptContent = `${JSON.stringify(canonicalDesignHubValue(appliedReceipt), null, 2)}\n`;
    const receiptPath = path.join(workspace, 'workspace-receipt.json');
    const handle = await fs.open(receiptPath, 'wx', 0o600);
    try {
      created.push({ target: receiptPath, identity: await handle.stat() });
      await handle.writeFile(receiptContent, 'utf8');
    } finally {
      await handle.close();
    }
    const result = {
      schemaVersion: 1,
      command: 'design-hub review workspace apply',
      status: 'applied',
      workspaceId,
      workspaceRootDigest: appliedReceipt.workspaceRootDigest,
      candidateSetDigest: appliedReceipt.candidateSetDigest,
      evidenceVerificationDigest: appliedReceipt.evidenceVerificationDigest,
      critiqueBundleDigest: appliedReceipt.critiqueBundleDigest,
      boardDigest: appliedReceipt.boardDigest,
      actions: [
        ...appliedReceipt.files,
        {
          path: 'workspace-receipt.json',
          digest: byteDigest(receiptContent),
          bytes: Buffer.byteLength(receiptContent),
        },
      ].map((file) => ({ action: 'created', ...file })),
      receipt: appliedReceipt,
      receiptDigest: designHubDigest(appliedReceipt),
      projectWriteCount: 0,
      preferenceWriteCount: 0,
    };
    assertDesignHubPublicSafe(result);
    return result;
  } catch (error) {
    failure = error;
    for (const {target, identity} of created.reverse()) {
      try { await removeOwnedPath(target, identity); } catch (cleanup) { preserveCleanupError(failure, cleanup); }
    }
    try { await removeOwnedPath(workspace, directoryIdentity, true); } catch (cleanup) { preserveCleanupError(failure, cleanup); }
    throw failure;
  } finally {
    try { await lock.release(); } catch (cleanup) {
      if (failure) preserveCleanupError(failure, cleanup);
      else throw cleanup;
    }
  }
}

export async function cleanDesignReviewWorkspace({
  workspaceRoot,
  workspaceId,
  expectedCandidateSetDigest,
  expectedCritiqueBundleDigest,
}) {
  const root = path.resolve(String(workspaceRoot || ''));
  assertRootShape(root);
  if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(workspaceId || '')) {
    fail('review-workspace-id-invalid', '$workspaceId');
  }
  for (const [value, label] of [
    [expectedCandidateSetDigest, '$expectedCandidateSetDigest'],
    [expectedCritiqueBundleDigest, '$expectedCritiqueBundleDigest'],
  ]) {
    if (!/^sha256:[a-f0-9]{64}$/.test(value || '')) {
      fail('review-workspace-digest-invalid', label);
    }
  }
  const rootState = await fs.lstat(root).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!rootState) {
    return {
      schemaVersion: 1,
      command: 'design-hub review workspace clean',
      status: 'absent',
      workspaceId,
      projectWriteCount: 0,
      preferenceWriteCount: 0,
    };
  }
  if (!rootState.isDirectory() || rootState.isSymbolicLink()) {
    fail('review-workspace-root-unsafe', '$workspaceRoot');
  }
  await noSymlinkChain(root);
  const workspace = path.join(root, workspaceId);
  if (!inside(root, workspace)) fail('review-workspace-path-escape', '$workspace');
  const state = await fs.lstat(workspace).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state) {
    return {
      schemaVersion: 1,
      command: 'design-hub review workspace clean',
      status: 'absent',
      workspaceId,
      projectWriteCount: 0,
      preferenceWriteCount: 0,
    };
  }
  if (!state.isDirectory() || state.isSymbolicLink()) {
    fail('review-workspace-target-unsafe', '$workspace');
  }
  const lock = await acquireLock(root);
  try {
    const actual = await readReceipt(workspace);
    if (actual.workspaceId !== workspaceId
      || actual.workspaceRootDigest !== rootDigest(root)
      || actual.candidateSetDigest !== expectedCandidateSetDigest
      || actual.critiqueBundleDigest !== expectedCritiqueBundleDigest) {
      fail('review-workspace-clean-binding', '$workspace');
    }
    const candidateSet = JSON.parse(
      await fs.readFile(path.join(workspace, 'candidate-set.json'), 'utf8'),
    );
    const evidenceBundle = JSON.parse(
      await fs.readFile(path.join(workspace, 'evidence-bundle.json'), 'utf8'),
    );
    const evidenceVerification = JSON.parse(
      await fs.readFile(path.join(workspace, 'evidence-verification.json'), 'utf8'),
    );
    const critiqueBundle = JSON.parse(
      await fs.readFile(path.join(workspace, 'critique-bundle.json'), 'utf8'),
    );
    const board = JSON.parse(
      await fs.readFile(path.join(workspace, 'pairwise-board.json'), 'utf8'),
    );
    validateInputs({
      candidateSet,
      evidenceBundle,
      evidenceVerification,
      critiqueBundle,
      board,
    });
    await verifyWorkspace(
      workspace,
      actual,
      artifactMap({
        candidateSet,
        evidenceBundle,
        evidenceVerification,
        critiqueBundle,
        board,
      }),
    );
    for (const name of [...MANAGED_FILES, 'workspace-receipt.json']) {
      await fs.unlink(path.join(workspace, name));
    }
    await fs.rmdir(workspace);
    return {
      schemaVersion: 1,
      command: 'design-hub review workspace clean',
      status: 'cleaned',
      workspaceId,
      projectWriteCount: 0,
      preferenceWriteCount: 0,
    };
  } finally {
    await lock.release();
  }
}
