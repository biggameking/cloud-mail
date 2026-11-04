import fs from 'node:fs/promises';
import path from 'node:path';

import { digestObject, portableReferenceIssue, stableJson } from './contract.mjs';
import { validatePrivateCandidateBundle } from './candidate-renderer.mjs';

const AUTHORIZATION_FIELDS = new Set([
  'schemaVersion',
  'state',
  'bundleId',
  'candidateId',
  'destinationClass',
  'evidenceRefs',
]);
const DESTINATION_CLASSES = new Set([
  'device-private-candidate',
  'project-private-candidate',
]);
const FORBIDDEN_DESTINATION = /(?:^|[\\/])(?:\.git|core-skills|jax-skills|templates[\\/]global-skills|\.claude[\\/]skills|\.agents[\\/]skills|\.codex[\\/]skills|\.cursor[\\/]skills)(?:[\\/]|$)/i;
const EVIDENCE_REF = /^(?:receipt|review|test|artifact|user|repo):[A-Za-z0-9._:/#@-]+$/;

function assertAuthorization(value, bundle) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('authorization must be an object');
  }
  for (const key of Object.keys(value)) {
    if (!AUTHORIZATION_FIELDS.has(key)) throw new Error(`authorization.${key} is not allowed`);
  }
  if (value.schemaVersion !== 1 || value.state !== 'authorized') {
    throw new Error('authorization must be an authorized v1 record');
  }
  if (value.bundleId !== bundle.bundleId) throw new Error('authorization.bundleId mismatch');
  if (value.candidateId !== bundle.candidatePackage.candidateId) {
    throw new Error('authorization.candidateId mismatch');
  }
  if (!DESTINATION_CLASSES.has(value.destinationClass)) {
    throw new Error('authorization.destinationClass is invalid');
  }
  if (
    !Array.isArray(value.evidenceRefs)
    || value.evidenceRefs.length < 1
    || value.evidenceRefs.length > 32
    || new Set(value.evidenceRefs).size !== value.evidenceRefs.length
    || value.evidenceRefs.some((entry) => typeof entry !== 'string' || !EVIDENCE_REF.test(entry))
  ) throw new Error('authorization.evidenceRefs is invalid');

  const manifest = JSON.parse(bundle.files.find((file) => file.path === 'manifest.json').content);
  if (
    manifest.targetLane === 'project-specific-candidate'
    && value.destinationClass !== 'project-private-candidate'
  ) {
    throw new Error('project-specific candidates require a project-private destination');
  }
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (
    relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative)
  );
}

async function privateRoot(candidateRoot) {
  if (typeof candidateRoot !== 'string' || !path.isAbsolute(candidateRoot)) {
    throw new Error('candidateRoot must be absolute');
  }
  if (FORBIDDEN_DESTINATION.test(candidateRoot)) {
    throw new Error('candidateRoot selects a live, mirror, repository, or generated Skill destination');
  }
  const before = await fs.lstat(candidateRoot).catch(() => null);
  if (!before?.isDirectory() || before.isSymbolicLink()) {
    throw new Error('candidateRoot must be an existing real directory');
  }
  if (
    typeof process.getuid === 'function'
    && Number.isInteger(before.uid)
    && before.uid !== process.getuid()
  ) throw new Error('candidateRoot must be owned by the current user');
  if (process.platform !== 'win32' && (before.mode & 0o077) !== 0) {
    throw new Error('candidateRoot must not grant group or other permissions');
  }
  return fs.realpath(candidateRoot);
}

function targetName(bundle) {
  return [
    bundle.identity.skillId,
    bundle.candidatePackage.candidateId.slice(7, 23),
    bundle.bundleId.slice(7, 19),
  ].join('--');
}

function expectedPlanIdentity(bundle, root, authorization) {
  const target = path.join(root, targetName(bundle));
  const staging = path.join(root, `.tmp-${targetName(bundle)}`);
  const files = bundle.files.map(({ path: filePath, contentDigest, bytes }) => ({
    path: filePath,
    contentDigest,
    bytes,
  }));
  const planId = digestObject({
    bundleId: bundle.bundleId,
    candidateId: bundle.candidatePackage.candidateId,
    destinationClass: authorization.destinationClass,
    targetName: path.basename(target),
    files,
  });
  return { target, staging, files, planId };
}

function planAuthority() {
  return {
    writePrivateCandidate: true,
    overwrite: false,
    install: false,
    updateExistingSkill: false,
    mutateCatalog: false,
    promote: false,
    project: false,
    publish: false,
    network: false,
    credentials: false,
    globalMutation: false,
    productionWrite: false,
  };
}

export async function planPrivateCandidateMaterialization({
  bundle,
  candidateRoot,
  authorization,
} = {}) {
  const issues = validatePrivateCandidateBundle(bundle);
  if (issues.length) throw new Error(`invalid candidate bundle:\n- ${issues.join('\n- ')}`);
  assertAuthorization(authorization, bundle);
  const root = await privateRoot(candidateRoot);
  const identity = expectedPlanIdentity(bundle, root, authorization);
  if (!inside(root, identity.target) || path.dirname(identity.target) !== root) {
    throw new Error('candidate target escapes candidateRoot');
  }
  if (!inside(root, identity.staging) || path.dirname(identity.staging) !== root) {
    throw new Error('candidate staging escapes candidateRoot');
  }
  if (await fs.lstat(identity.target).catch(() => null)) {
    throw new Error('candidate target already exists; overwrite is forbidden');
  }
  if (await fs.lstat(identity.staging).catch(() => null)) {
    throw new Error('candidate staging already exists; recover it explicitly');
  }
  return Object.freeze({
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-materialization-plan',
    planId: identity.planId,
    bundleId: bundle.bundleId,
    candidateId: bundle.candidatePackage.candidateId,
    candidateRoot: root,
    target: identity.target,
    staging: identity.staging,
    destinationClass: authorization.destinationClass,
    evidenceRefs: [...authorization.evidenceRefs].sort(),
    files: identity.files,
    authority: planAuthority(),
  });
}

function assertMaterializationPlan(plan, bundle) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new Error('materialization plan must be an object');
  }
  if (plan.schemaVersion !== 1 || plan.recordType !== 'devrules-private-candidate-materialization-plan') {
    throw new Error('materialization plan type is invalid');
  }
  if (plan.bundleId !== bundle.bundleId || plan.candidateId !== bundle.candidatePackage.candidateId) {
    throw new Error('materialization plan does not match the bundle');
  }
  if (!DESTINATION_CLASSES.has(plan.destinationClass)) {
    throw new Error('materialization plan destinationClass is invalid');
  }
  const authorization = {
    destinationClass: plan.destinationClass,
  };
  const expected = expectedPlanIdentity(bundle, plan.candidateRoot, authorization);
  if (plan.target !== expected.target || plan.staging !== expected.staging) {
    throw new Error('materialization plan destination identity is stale');
  }
  if (plan.planId !== expected.planId) throw new Error('materialization plan id is stale');
  if (stableJson(plan.files) !== stableJson(expected.files)) {
    throw new Error('materialization plan file set is stale');
  }
  const expectedAuthority = planAuthority();
  if (stableJson(plan.authority) !== stableJson(expectedAuthority)) {
    throw new Error('materialization plan authority is invalid');
  }
}

async function verifyWrittenFile(root, expected) {
  const issue = portableReferenceIssue(expected.path);
  if (issue) throw new Error(`written candidate path is invalid: ${expected.path}`);
  const target = path.join(root, ...expected.path.split('/'));
  const before = await fs.lstat(target);
  if (!before.isFile() || before.isSymbolicLink()) {
    throw new Error(`written candidate file is unsafe: ${expected.path}`);
  }
  const real = await fs.realpath(target);
  if (!inside(root, real)) throw new Error(`written candidate file escapes root: ${expected.path}`);
  const content = await fs.readFile(real, 'utf8');
  const actualDigest = digestObject({ encoding: 'utf-8', content });
  if (actualDigest !== expected.contentDigest) {
    throw new Error(`written candidate digest mismatch: ${expected.path}`);
  }
  if (Buffer.byteLength(content, 'utf8') !== expected.bytes) {
    throw new Error(`written candidate byte count mismatch: ${expected.path}`);
  }
}

async function removeCreatedCandidateDirectory(root, target, label) {
  const current = await fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!current) return;
  if (!current.isDirectory() || current.isSymbolicLink()) {
    throw new Error(`${label} rollback target is not the created real directory`);
  }
  const real = await fs.realpath(target);
  if (!inside(root, real) || path.dirname(real) !== root) {
    throw new Error(`${label} rollback target escaped candidateRoot`);
  }
  await fs.rm(real, { recursive: true, force: false });
}

export async function materializePrivateCandidate({ bundle, plan, apply = false } = {}) {
  const issues = validatePrivateCandidateBundle(bundle);
  if (issues.length) throw new Error(`invalid candidate bundle:\n- ${issues.join('\n- ')}`);
  assertMaterializationPlan(plan, bundle);

  if (!apply) {
    return Object.freeze({
      schemaVersion: 1,
      recordType: 'devrules-private-candidate-materialization-receipt',
      status: 'dry-run',
      planId: plan.planId,
      bundleId: bundle.bundleId,
      candidateId: bundle.candidatePackage.candidateId,
      target: plan.target,
      written: false,
      fileDigests: plan.files.map((entry) => ({
        path: entry.path,
        contentDigest: entry.contentDigest,
      })),
      authority: { ...plan.authority, writePrivateCandidate: false },
    });
  }

  const root = await privateRoot(plan.candidateRoot);
  if (root !== plan.candidateRoot) throw new Error('candidateRoot identity changed after planning');
  assertMaterializationPlan(plan, bundle);
  if (await fs.lstat(plan.target).catch(() => null)) {
    throw new Error('candidate target appeared after planning');
  }
  if (await fs.lstat(plan.staging).catch(() => null)) {
    throw new Error('candidate staging appeared after planning');
  }

  await fs.mkdir(plan.staging, { mode: 0o700 });
  let renamed = false;
  try {
    for (const file of bundle.files) {
      const issue = portableReferenceIssue(file.path);
      if (issue) throw new Error(`candidate file ${file.path}: ${issue}`);
      const target = path.join(plan.staging, ...file.path.split('/'));
      if (!inside(plan.staging, target)) {
        throw new Error(`candidate file escapes staging: ${file.path}`);
      }
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await fs.writeFile(target, file.content, {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      });
    }
    for (const expected of plan.files) await verifyWrittenFile(plan.staging, expected);
    await fs.rename(plan.staging, plan.target);
    renamed = true;
    const targetStat = await fs.lstat(plan.target);
    if (!targetStat.isDirectory() || targetStat.isSymbolicLink()) {
      throw new Error('materialized candidate target is unsafe');
    }
    for (const expected of plan.files) await verifyWrittenFile(plan.target, expected);
  } catch (error) {
    try {
      await removeCreatedCandidateDirectory(
        root,
        renamed ? plan.target : plan.staging,
        renamed ? 'candidate target' : 'candidate staging',
      );
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        'private candidate materialization failed and exact rollback also failed',
      );
    }
    throw error;
  }

  return Object.freeze({
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-materialization-receipt',
    status: 'applied',
    planId: plan.planId,
    bundleId: bundle.bundleId,
    candidateId: bundle.candidatePackage.candidateId,
    target: plan.target,
    written: true,
    fileDigests: plan.files.map((entry) => ({
      path: entry.path,
      contentDigest: entry.contentDigest,
    })),
    authority: {
      ...plan.authority,
      writePrivateCandidate: false,
    },
  });
}
