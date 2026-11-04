import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { withFileLock } from '../safe-files.mjs';
import { discoverDesignHubAuthorities } from './authority-discovery.mjs';
import {
  DESIGN_HUB_IMPLEMENTED_CAPABILITIES,
  DESIGN_HUB_PLANNED_CAPABILITIES,
  assertDesignHubPublicSafe,
  assertDesignHubRelativePath,
  designHubDigest,
  designHubJson,
  validateDesignHubContract,
} from './contract.mjs';

const SESSION_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/;

function byteDigest(content) {
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function readJson(filePath, label) {
  const content = await fs.readFile(filePath, 'utf8').catch((error) => {
    if (error?.code === 'ENOENT') throw new Error(`${label} is unavailable`);
    throw error;
  });
  try {
    return JSON.parse(content);
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

export async function loadDesignHubStoragePolicy(templateRoot) {
  const root = path.resolve(String(templateRoot || ''));
  const policy = await readJson(path.join(root, 'design-hub', 'storage-policy.json'), 'Design Hub storage policy');
  validateDesignHubContract('storage-policy', policy);
  return policy;
}

function assertAuthorityBinding(brief, discovery) {
  if (discovery.status === 'conflict') throw new Error('Design Hub project authority is conflicting');
  if (brief.projectRef !== discovery.projectRef
    || brief.authority.projectAuthorityDigest !== discovery.authority.projectAuthorityDigest
    || brief.authority.productAuthorityDigest !== discovery.authority.productAuthorityDigest
    || brief.authority.designAuthorityDigest !== discovery.authority.designAuthorityDigest) {
    throw new Error('Design Hub Brief authority binding is stale');
  }
}

function sessionRelativeRoot(policy, sessionId) {
  if (!SESSION_ID.test(sessionId)) throw new Error('Design Hub Session id is invalid');
  return `${policy.projectReports.root}/${sessionId}`;
}

function targetRecord(relativePath, value) {
  const content = designHubJson(value);
  return {
    path: assertDesignHubRelativePath(relativePath, '$target'),
    content,
    digest: byteDigest(content),
  };
}

function sessionValues(brief, sessionId, createdAt, discovery) {
  const briefDigest = designHubDigest(brief);
  const designSession = {
    schemaVersion: 1,
    sessionId,
    briefDigest,
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    mode: brief.mode,
    risk: brief.risk,
    surfaceIds: [...brief.surfaceIds],
    states: [...brief.states],
    viewports: [...brief.viewports],
    createdAt,
    status: 'contract-ready',
    implementedCapabilities: [...DESIGN_HUB_IMPLEMENTED_CAPABILITIES],
    plannedCapabilities: [...DESIGN_HUB_PLANNED_CAPABILITIES],
  };
  const candidatePlan = {
    schemaVersion: 1,
    sessionId,
    briefDigest,
    status: 'not-generated',
    reason: 'phase-0-contract-only',
    candidateCount: 0,
    candidates: [],
    blockedCapabilities: [...DESIGN_HUB_PLANNED_CAPABILITIES],
  };
  validateDesignHubContract('design-session', designSession);
  validateDesignHubContract('candidate-plan', candidatePlan);
  return { briefDigest, designSession, candidatePlan };
}

export async function planDesignHubSession({
  templateRoot,
  repoPath,
  brief,
  sessionId,
  createdAt = new Date().toISOString(),
}) {
  validateDesignHubContract('design-brief', brief);
  const policy = await loadDesignHubStoragePolicy(templateRoot);
  const discovery = await discoverDesignHubAuthorities(repoPath);
  assertAuthorityBinding(brief, discovery);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(createdAt)
    || Number.isNaN(Date.parse(createdAt))) {
    throw new Error('Design Hub createdAt is invalid');
  }
  const relativeRoot = sessionRelativeRoot(policy, sessionId);
  const values = sessionValues(brief, sessionId, createdAt, discovery);
  const initial = [
    targetRecord(`${relativeRoot}/design-brief.json`, brief),
    targetRecord(`${relativeRoot}/design-session.json`, values.designSession),
    targetRecord(`${relativeRoot}/candidate-plan.json`, values.candidatePlan),
  ];
  const planDigest = designHubDigest({
    schemaVersion: 1,
    sessionId,
    projectRef: discovery.projectRef,
    authority: discovery.authority,
    createdAt,
    files: initial.map(({ path: targetPath, digest }) => ({ path: targetPath, digest })),
  });
  const receipt = {
    schemaVersion: 1,
    sessionId,
    projectRef: discovery.projectRef,
    planDigest,
    authority: { ...discovery.authority },
    files: Object.fromEntries(initial.map(({ path: targetPath, digest }) => [path.posix.basename(targetPath), digest])),
    createdAt,
    status: 'contract-ready',
  };
  validateDesignHubContract('session-bundle-receipt', receipt);
  const targets = [
    ...initial,
    targetRecord(`${relativeRoot}/session-bundle-receipt.json`, receipt),
  ];
  const plan = {
    schemaVersion: 1,
    status: 'dry-run',
    sessionId,
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    createdAt,
    planDigest,
    reportRoot: relativeRoot,
    targets,
    discovery,
    brief,
  };
  assertDesignHubPublicSafe({
    schemaVersion: plan.schemaVersion,
    status: plan.status,
    sessionId: plan.sessionId,
    projectRef: plan.projectRef,
    authority: plan.authority,
    createdAt: plan.createdAt,
    planDigest: plan.planDigest,
    reportRoot: plan.reportRoot,
    targets: targets.map(({ path: targetPath, digest }) => ({ path: targetPath, digest })),
  });
  return plan;
}

export function publicDesignHubSessionPlan(plan, status = plan.status) {
  const result = {
    schemaVersion: 1,
    command: 'design-hub session init',
    status,
    sessionId: plan.sessionId,
    projectRef: plan.projectRef,
    authority: { ...plan.authority },
    createdAt: plan.createdAt,
    planDigest: plan.planDigest,
    reportRoot: plan.reportRoot,
    actions: plan.targets.map(({ path: targetPath, digest }) => ({
      action: status === 'dry-run' ? 'would-create' : status === 'current' ? 'current' : 'create',
      path: targetPath,
      digest,
    })),
    limitations: [
      'phase-0-contract-only',
      'no-direction-generation',
      'no-critic-execution',
      'no-preference-learning',
      'no-project-authority-promotion',
    ],
  };
  assertDesignHubPublicSafe(result);
  return result;
}

async function ensureSafeDirectory(root, relativeDirectory) {
  const safe = assertDesignHubRelativePath(relativeDirectory, '$directory');
  let current = root;
  for (const segment of safe.split('/')) {
    current = path.join(current, segment);
    const state = await fs.lstat(current).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
    if (!state) {
      await fs.mkdir(current, { mode: 0o700 });
    }
    const verified = await fs.lstat(current);
    if (!verified.isDirectory() || verified.isSymbolicLink()) {
      throw new Error('Design Hub report directory is unsafe');
    }
    const resolved = await fs.realpath(current);
    if (!inside(root, resolved)) throw new Error('Design Hub report directory escapes the repository');
  }
  return current;
}

async function assertSafeTarget(root, relativePath) {
  const safe = assertDesignHubRelativePath(relativePath, '$target');
  const parent = path.posix.dirname(safe);
  const parentPath = await ensureSafeDirectory(root, parent);
  const target = path.join(root, ...safe.split('/'));
  const state = await fs.lstat(target).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (state?.isSymbolicLink() || state && !state.isFile()) throw new Error('Design Hub report target is unsafe');
  const resolvedParent = await fs.realpath(parentPath);
  if (!inside(root, resolvedParent) || path.dirname(target) !== parentPath) {
    throw new Error('Design Hub report target escapes the repository');
  }
  return { target, state };
}

async function writeCreateOnly(target, content) {
  const temporary = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`,
  );
  try {
    await fs.writeFile(temporary, content, { flag: 'wx', mode: 0o600 });
    await fs.chmod(temporary, 0o600);
    await fs.link(temporary, target);
    await fs.chmod(target, 0o600);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}

async function targetState(root, target) {
  const safe = await assertSafeTarget(root, target.path);
  if (!safe.state) return { ...safe, disposition: 'create' };
  const current = await fs.readFile(safe.target, 'utf8');
  if (current !== target.content) throw new Error('Design Hub create-only target already contains different content');
  return { ...safe, disposition: 'current' };
}

export async function applyDesignHubSession({
  templateRoot,
  repoPath,
  brief,
  sessionId,
  createdAt,
  expectedPlanDigest,
}) {
  if (!createdAt || !expectedPlanDigest) {
    throw new Error('Design Hub apply requires the reviewed createdAt and plan digest');
  }
  const initial = await planDesignHubSession({ templateRoot, repoPath, brief, sessionId, createdAt });
  if (initial.planDigest !== expectedPlanDigest) throw new Error('Design Hub reviewed plan digest mismatch');
  const nominal = path.resolve(String(repoPath || ''));
  const rootState = await fs.lstat(nominal).catch(() => null);
  if (!rootState?.isDirectory() || rootState.isSymbolicLink()) throw new Error('Design Hub repository root is unsafe');
  const root = await fs.realpath(nominal);
  const policy = await loadDesignHubStoragePolicy(templateRoot);
  await ensureSafeDirectory(root, path.posix.dirname(policy.writes.lockFile));
  const lockPath = path.join(root, ...policy.writes.lockFile.split('/'));

  return withFileLock(lockPath, async () => {
    const plan = await planDesignHubSession({ templateRoot, repoPath: root, brief, sessionId, createdAt });
    if (plan.planDigest !== expectedPlanDigest) throw new Error('Design Hub plan changed before apply');
    const states = [];
    for (const target of plan.targets) states.push(await targetState(root, target));
    const created = [];
    try {
      for (let index = 0; index < plan.targets.length; index += 1) {
        const target = plan.targets[index];
        const state = states[index];
        if (state.disposition === 'current') continue;
        await writeCreateOnly(state.target, target.content);
        const readback = await fs.readFile(state.target, 'utf8');
        if (readback !== target.content) throw new Error('Design Hub report readback mismatch');
        const mode = (await fs.stat(state.target)).mode & 0o777;
        if (process.platform !== 'win32' && mode !== 0o600) throw new Error('Design Hub report file mode mismatch');
        created.push({ target: state.target, content: target.content });
      }
    } catch (error) {
      for (const item of created.reverse()) {
        const current = await fs.readFile(item.target, 'utf8').catch(() => null);
        if (current === item.content) await fs.rm(item.target, { force: true }).catch(() => {});
      }
      throw error;
    }
    const status = states.every(({ disposition }) => disposition === 'current') ? 'current' : 'applied';
    return publicDesignHubSessionPlan(plan, status);
  });
}
