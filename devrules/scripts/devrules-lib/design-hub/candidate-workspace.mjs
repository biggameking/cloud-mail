import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import {
  DesignDirectionContractError,
  validateDesignDirectionContract,
} from './direction-contract.mjs';
import { renderDirectionReviewBoard } from './review-board.mjs';

const ROOT_POLICY = '<device-private>/design-hub/candidates';
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MANAGED_FILES = Object.freeze(['candidate-set.json', 'review-board.html', 'README.md']);

function fail(code, contractPath = '$') {
  throw new DesignDirectionContractError(code, contractPath);
}

function byteDigest(content) {
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function assertWorkspaceRootShape(root) {
  if (!path.isAbsolute(root)) fail('workspace-root-absolute-required', '$workspaceRoot');
  if (path.basename(root) !== 'candidates' || path.basename(path.dirname(root)) !== 'design-hub') {
    fail('workspace-root-policy', '$workspaceRoot');
  }
}

async function ensureNoSymlinkChain(target, { allowMissing = false } = {}) {
  const parsed = path.parse(target);
  let current = parsed.root;
  const segments = target.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let missing = false;
  for (const segment of segments) {
    current = path.join(current, segment);
    if (missing) continue;
    const state = await fs.lstat(current).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (!state) {
      if (!allowMissing) fail('workspace-path-unavailable', '$workspaceRoot');
      missing = true;
      continue;
    }
    if (state.isSymbolicLink()) fail('workspace-symlink-forbidden', '$workspaceRoot');
  }
}

function workspaceRootDigest(root) {
  return designHubDigest({ root: path.normalize(root) });
}

function readme(candidateSet) {
  return `# Device-private Design Direction Workspace\n\n`
    + `- Candidate set: \`${candidateSet.candidateSetId}\`\n`
    + `- Status: unselected\n`
    + `- Project writes: forbidden\n`
    + `- Authority promotion: forbidden\n\n`
    + 'This workspace contains candidate-only design coordination artifacts. It is not project design authority, runtime evidence, approval, preference memory, or production implementation.\n';
}

function artifactMap(candidateSet) {
  return new Map([
    ['candidate-set.json', `${JSON.stringify(canonicalDesignHubValue(candidateSet), null, 2)}\n`],
    ['review-board.html', renderDirectionReviewBoard(candidateSet)],
    ['README.md', readme(candidateSet)],
  ]);
}

function fileRecords(artifacts) {
  return [...artifacts.entries()].map(([relativePath, content]) => ({
    path: relativePath,
    digest: byteDigest(content),
    bytes: Buffer.byteLength(content),
  })).sort((left, right) => left.path.localeCompare(right.path));
}

function receiptFor(rootDigest, candidateSet, candidateSetDigest, createdAt, artifacts, status, writeMode) {
  return {
    schemaVersion: 1,
    workspaceId: candidateSet.candidateSetId,
    workspaceRootDigest: rootDigest,
    candidateSetId: candidateSet.candidateSetId,
    candidateSetDigest,
    createdAt,
    rootPolicy: ROOT_POLICY,
    files: fileRecords(artifacts),
    writeMode,
    projectWriteCount: 0,
    authorityPromotion: 'forbidden',
    status,
  };
}

function publicPlan(rootDigest, candidateSet, candidateSetDigest, createdAt, artifacts) {
  const receipt = receiptFor(
    rootDigest,
    candidateSet,
    candidateSetDigest,
    createdAt,
    artifacts,
    'planned',
    'dry-run',
  );
  validateDesignDirectionContract('candidate-workspace-receipt', receipt);
  const result = {
    schemaVersion: 1,
    command: 'design-hub directions workspace plan',
    status: 'planned',
    workspaceId: candidateSet.candidateSetId,
    workspaceRootDigest: rootDigest,
    candidateSetDigest,
    actions: receipt.files.map((file) => ({ action: 'would-create', ...file })),
    receipt,
    receiptDigest: designHubDigest(receipt),
  };
  assertDesignHubPublicSafe(result);
  return result;
}

async function readReceipt(workspace) {
  const receiptPath = path.join(workspace, 'workspace-receipt.json');
  const state = await fs.lstat(receiptPath).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state?.isFile() || state.isSymbolicLink() || state.size > MAX_FILE_BYTES) {
    fail('workspace-receipt-unsafe', '$workspace');
  }
  try {
    const receipt = JSON.parse(await fs.readFile(receiptPath, 'utf8'));
    validateDesignDirectionContract('candidate-workspace-receipt', receipt);
    return receipt;
  } catch (error) {
    if (error instanceof DesignDirectionContractError) throw error;
    fail('workspace-receipt-invalid', '$workspace');
  }
}

async function verifyWorkspace(
  workspace,
  rootDigest,
  candidateSetDigest,
  artifacts,
  contentError = 'workspace-content-conflict',
) {
  const receipt = await readReceipt(workspace);
  if (receipt.workspaceRootDigest !== rootDigest || receipt.candidateSetDigest !== candidateSetDigest) {
    fail('workspace-content-conflict', '$workspace');
  }
  const expected = fileRecords(artifacts);
  if (JSON.stringify(canonicalDesignHubValue(receipt.files))
    !== JSON.stringify(canonicalDesignHubValue(expected))) {
    fail('workspace-receipt-file-mismatch', '$workspace');
  }
  const names = (await fs.readdir(workspace, { withFileTypes: true })).map((entry) => ({
    name: entry.name,
    isFile: entry.isFile(),
    isSymbolicLink: entry.isSymbolicLink(),
  }));
  const expectedNames = new Set([...MANAGED_FILES, 'workspace-receipt.json']);
  if (names.length !== expectedNames.size
    || names.some(({ name, isFile, isSymbolicLink }) => (
      !expectedNames.has(name) || !isFile || isSymbolicLink
    ))) {
    fail('workspace-extra-content', '$workspace');
  }
  for (const record of expected) {
    const target = path.join(workspace, record.path);
    const state = await fs.lstat(target).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (!state?.isFile() || state.isSymbolicLink() || state.size !== record.bytes) {
      fail(contentError, '$workspace');
    }
    if (byteDigest(await fs.readFile(target)) !== record.digest) {
      fail(contentError, '$workspace');
    }
  }
  return receipt;
}

export async function planDirectionCandidateWorkspace({ workspaceRoot, candidateSet, createdAt }) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt)) || !createdAt.endsWith('Z')) {
    fail('created-at-invalid', '$createdAt');
  }
  const root = path.resolve(String(workspaceRoot || ''));
  assertWorkspaceRootShape(root);
  await ensureNoSymlinkChain(path.dirname(root));
  await ensureNoSymlinkChain(root, { allowMissing: true });
  const rootDigest = workspaceRootDigest(root);
  const candidateSetDigest = designHubDigest(candidateSet);
  const artifacts = artifactMap(candidateSet);
  const workspace = path.join(root, candidateSet.candidateSetId);
  if (!inside(root, workspace)) fail('workspace-path-escape', '$workspace');
  const state = await fs.lstat(workspace).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (state?.isSymbolicLink() || (state && !state.isDirectory())) {
    fail('workspace-target-unsafe', '$workspace');
  }
  if (!state) return publicPlan(rootDigest, candidateSet, candidateSetDigest, createdAt, artifacts);
  const existing = await verifyWorkspace(workspace, rootDigest, candidateSetDigest, artifacts);
  const receipt = { ...existing, status: 'current', writeMode: 'create-only' };
  validateDesignDirectionContract('candidate-workspace-receipt', receipt);
  const result = {
    schemaVersion: 1,
    command: 'design-hub directions workspace plan',
    status: 'current',
    workspaceId: candidateSet.candidateSetId,
    workspaceRootDigest: rootDigest,
    candidateSetDigest,
    actions: receipt.files.map((file) => ({ action: 'current', ...file })),
    receipt,
    receiptDigest: designHubDigest(receipt),
  };
  assertDesignHubPublicSafe(result);
  return result;
}

async function ensureRootForLock(root) {
  await ensureNoSymlinkChain(path.dirname(root));
  const state = await fs.lstat(root).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state) {
    await fs.mkdir(root, { mode: 0o700 });
  } else if (!state.isDirectory() || state.isSymbolicLink()) {
    fail('workspace-root-unsafe', '$workspaceRoot');
  }
  await ensureNoSymlinkChain(root);
}

async function acquireLock(root) {
  await ensureRootForLock(root);
  const lockPath = path.join(root, '.direction-workspace.lock');
  let handle;
  try {
    handle = await fs.open(lockPath, 'wx', 0o600);
    await handle.writeFile(`${process.pid}\n`, 'utf8');
  } catch (error) {
    if (error?.code === 'EEXIST') fail('workspace-lock-busy', '$workspaceRoot');
    throw error;
  }
  return {
    async release() {
      await handle.close().catch(() => {});
      await fs.unlink(lockPath).catch(() => {});
    },
  };
}

export async function applyDirectionCandidateWorkspace({
  workspaceRoot,
  candidateSet,
  createdAt,
  expectedPlanDigest,
}) {
  const plan = await planDirectionCandidateWorkspace({ workspaceRoot, candidateSet, createdAt });
  const expected = directionWorkspacePlanDigest(plan, createdAt);
  if (plan.status === 'current') {
    return { ...plan, command: 'design-hub directions workspace apply' };
  }
  if (typeof expectedPlanDigest !== 'string' || expectedPlanDigest !== expected) {
    fail('workspace-plan-digest-mismatch', '$expectedPlanDigest');
  }
  const root = path.resolve(workspaceRoot);
  const rootDigest = workspaceRootDigest(root);
  const workspace = path.join(root, candidateSet.candidateSetId);
  const lock = await acquireLock(root);
  const artifacts = artifactMap(candidateSet);
  const created = [];
  try {
    const state = await fs.lstat(workspace).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (state) fail('workspace-content-conflict', '$workspace');
    await fs.mkdir(workspace, { mode: 0o700 });
    for (const [relativePath, content] of artifacts) {
      const target = path.join(workspace, relativePath);
      const handle = await fs.open(target, 'wx', 0o600);
      try {
        await handle.writeFile(content, 'utf8');
      } finally {
        await handle.close();
      }
      created.push(target);
      if (await fs.readFile(target, 'utf8') !== content) {
        fail('workspace-write-readback', '$workspace');
      }
    }
    const candidateSetDigest = designHubDigest(candidateSet);
    const receipt = receiptFor(
      rootDigest,
      candidateSet,
      candidateSetDigest,
      createdAt,
      artifacts,
      'applied',
      'create-only',
    );
    validateDesignDirectionContract('candidate-workspace-receipt', receipt);
    const receiptContent = `${JSON.stringify(canonicalDesignHubValue(receipt), null, 2)}\n`;
    const receiptPath = path.join(workspace, 'workspace-receipt.json');
    const handle = await fs.open(receiptPath, 'wx', 0o600);
    try {
      await handle.writeFile(receiptContent, 'utf8');
    } finally {
      await handle.close();
    }
    created.push(receiptPath);
    const result = {
      schemaVersion: 1,
      command: 'design-hub directions workspace apply',
      status: 'applied',
      workspaceId: candidateSet.candidateSetId,
      workspaceRootDigest: rootDigest,
      candidateSetDigest,
      actions: [
        ...fileRecords(artifacts),
        {
          path: 'workspace-receipt.json',
          digest: byteDigest(receiptContent),
          bytes: Buffer.byteLength(receiptContent),
        },
      ].map((file) => ({ action: 'created', ...file })),
      receipt,
      receiptDigest: designHubDigest(receipt),
      projectWriteCount: 0,
    };
    assertDesignHubPublicSafe(result);
    return result;
  } catch (error) {
    for (const target of created.reverse()) await fs.unlink(target).catch(() => {});
    await fs.rmdir(workspace).catch(() => {});
    throw error;
  } finally {
    await lock.release();
  }
}

export function directionWorkspacePlanDigest(plan, createdAt) {
  return designHubDigest({
    workspaceId: plan.workspaceId,
    workspaceRootDigest: plan.workspaceRootDigest,
    candidateSetDigest: plan.candidateSetDigest,
    createdAt,
    actions: plan.actions,
  });
}

export async function cleanDirectionCandidateWorkspace({
  workspaceRoot,
  workspaceId,
  expectedCandidateSetDigest,
}) {
  const root = path.resolve(String(workspaceRoot || ''));
  assertWorkspaceRootShape(root);
  if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(workspaceId || '')) {
    fail('workspace-id-invalid', '$workspaceId');
  }
  if (!/^sha256:[a-f0-9]{64}$/.test(expectedCandidateSetDigest || '')) {
    fail('candidate-set-digest-invalid', '$expectedCandidateSetDigest');
  }
  await ensureNoSymlinkChain(root);
  const workspace = path.join(root, workspaceId);
  if (!inside(root, workspace)) fail('workspace-path-escape', '$workspace');
  const state = await fs.lstat(workspace).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state) {
    return {
      schemaVersion: 1,
      command: 'design-hub directions workspace clean',
      status: 'absent',
      workspaceId,
    };
  }
  if (!state.isDirectory() || state.isSymbolicLink()) {
    fail('workspace-target-unsafe', '$workspace');
  }
  const lock = await acquireLock(root);
  try {
    const receipt = await readReceipt(workspace);
    if (receipt.workspaceRootDigest !== workspaceRootDigest(root)) {
      fail('workspace-clean-root-mismatch', '$workspaceRoot');
    }
    if (receipt.candidateSetDigest !== expectedCandidateSetDigest) {
      fail('workspace-clean-digest-mismatch', '$expectedCandidateSetDigest');
    }
    const candidateSet = JSON.parse(
      await fs.readFile(path.join(workspace, 'candidate-set.json'), 'utf8'),
    );
    validateDesignDirectionContract('direction-candidate-set', candidateSet);
    if (designHubDigest(candidateSet) !== expectedCandidateSetDigest) {
      fail('workspace-clean-content-drift', '$workspace.candidate-set.json');
    }
    await verifyWorkspace(
      workspace,
      receipt.workspaceRootDigest,
      expectedCandidateSetDigest,
      artifactMap(candidateSet),
      'workspace-clean-content-drift',
    );
    await fs.rm(workspace, { recursive: true, force: false });
  } finally {
    await lock.release();
  }
  return {
    schemaVersion: 1,
    command: 'design-hub directions workspace clean',
    status: 'cleaned',
    workspaceId,
    candidateSetDigest: expectedCandidateSetDigest,
    projectWriteCount: 0,
  };
}
