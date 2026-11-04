import fs from 'node:fs/promises';
import path from 'node:path';

import {
  canonicalJson,
  resolveRepoPath,
  sha256,
} from './apple-app-store-launch.mjs';
import { selectLaunchAssuranceFingerprintInput } from './apple-app-store-launch-assurance.mjs';
import { atomicWriteFile } from './safe-files.mjs';

const GENERATED_STATE = '.devrules-generated.json';
const GENERATOR_CONTRACT_VERSION = 5;

async function pathKind(filePath) {
  const stat = await fs.lstat(filePath).catch(() => null);
  if (!stat) return 'missing';
  if (stat.isSymbolicLink()) return 'symlink';
  if (stat.isFile()) return 'file';
  if (stat.isDirectory()) return 'directory';
  return 'other';
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

function generatedPrefix(candidateId) {
  return `docs/app-store/releases/${candidateId}/generated`;
}

export function expectedLaunchRenderFiles(plan) {
  return [
    'fact-map.md',
    'parallel-preparation.md',
    'positioning-and-aso.md',
    'claim-evidence-matrix.md',
    'screenshots/storyboard.md',
    'screenshots/asset-manifest.json',
    'review-notes.md',
    'privacy-compliance.md',
    'release-candidate.md',
    'submission-dry-run.json',
    'submission-readiness-receipt.json',
    'submission-review.zh-CN.md',
    'readiness-report.json',
    'readiness-report.md',
    'metadata/app-level.json',
    'project-facts.json',
    ...(plan.listing?.localizations || []).map((item) => `metadata/${item.locale}.json`),
  ];
}

function generatedStateHash(entry) {
  if (typeof entry === 'string') return entry;
  return typeof entry?.sha256 === 'string' ? entry.sha256 : '';
}

export function launchInputFingerprint(planHash, projectFacts, controlPlane, asOfDate, reviewRisk = null, assurance = null) {
  const stableProjectFacts = structuredClone(projectFacts || null);
  if (stableProjectFacts?.source) {
    delete stableProjectFacts.source.head;
    delete stableProjectFacts.source.sourceCommitMatches;
  }
  return sha256(canonicalJson({
    generatorContractVersion: GENERATOR_CONTRACT_VERSION,
    asOfDate,
    planSha256: planHash,
    projectFacts: stableProjectFacts,
    controlPlane: {
      template: controlPlane?.template || null,
      projectConverged: controlPlane?.projectConverged === true,
      conflicts: controlPlane?.conflicts || [],
      pendingActions: controlPlane?.pendingActions || [],
      sourceIssues: controlPlane?.sourceIssues || [],
    },
    reviewRisk: reviewRisk
      ? {
        status: reviewRisk.status,
        receipt: reviewRisk.receipt || null,
        issues: reviewRisk.issues || [],
      }
      : null,
    assurance: selectLaunchAssuranceFingerprintInput(assurance),
  }));
}

export async function inspectGeneratedPackage(
  repo,
  candidateId,
  inputFingerprint,
  asOfDate,
  expectedFiles = [],
) {
  const baseRelative = generatedPrefix(candidateId);
  const base = (await resolveRepoPath(repo, baseRelative, { label: 'generated directory' })).target;
  const statePath = path.join(base, GENERATED_STATE);
  const kind = await pathKind(statePath);
  if (kind === 'missing') return { required: true, status: 'missing', base: baseRelative, issues: [] };
  if (kind !== 'file') {
    return {
      required: true,
      status: 'invalid',
      base: baseRelative,
      issues: [`${GENERATED_STATE} is ${kind}`],
    };
  }
  const state = await readJson(statePath).catch(() => null);
  if (
    !state
    || state.schemaVersion !== 3
    || state.recordType !== 'apple-app-store-launch-generated-state'
    || state.generatorContractVersion !== GENERATOR_CONTRACT_VERSION
    || state.candidateId !== candidateId
    || state.artifactSet !== 'render'
    || state.asOfDate !== asOfDate
  ) {
    return {
      required: true,
      status: 'invalid',
      base: baseRelative,
      issues: ['generated provenance state is not a complete render for this contract and candidate'],
    };
  }
  if (state.inputFingerprint !== inputFingerprint) {
    return {
      required: true,
      status: 'stale',
      base: baseRelative,
      issues: ['generated provenance input fingerprint does not match current launch inputs'],
    };
  }
  const issues = [];
  const recordedFiles = state.files && typeof state.files === 'object' ? state.files : {};
  for (const relative of expectedFiles) {
    if (!Object.hasOwn(recordedFiles, relative)) issues.push(`${relative} is missing from render provenance`);
  }
  for (const [relative, entry] of Object.entries(recordedFiles)) {
    let resolved;
    try {
      resolved = await resolveRepoPath(repo, `${baseRelative}/${relative}`, {
        label: 'generated artifact',
        mustExist: true,
        file: true,
      });
    } catch (error) {
      issues.push(error.message);
      continue;
    }
    const actual = sha256(await fs.readFile(resolved.target));
    if (actual !== generatedStateHash(entry)) issues.push(`${relative} changed after generation`);
    if (entry?.inputFingerprint !== inputFingerprint) issues.push(`${relative} has stale input provenance`);
  }
  return {
    required: true,
    status: issues.length ? 'stale' : 'fresh',
    base: baseRelative,
    issues,
  };
}

async function preflightGeneratedTargets(repo, baseRelative, files, state, prune) {
  const conflicts = [];
  const previousFiles = state?.files && typeof state.files === 'object' ? state.files : {};
  const relatives = new Set([
    ...files.keys(),
    ...(prune ? Object.keys(previousFiles) : []),
  ]);
  for (const relative of relatives) {
    if (relative === GENERATED_STATE) {
      conflicts.push({ path: `${baseRelative}/${relative}`, reason: 'artifact name collides with generated state' });
      continue;
    }
    const target = (await resolveRepoPath(repo, `${baseRelative}/${relative}`, {
      label: 'generated artifact',
    })).target;
    const kind = await pathKind(target);
    if (kind === 'missing') continue;
    if (kind !== 'file') {
      conflicts.push({ path: `${baseRelative}/${relative}`, reason: `target is ${kind}` });
      continue;
    }
    const expectedHash = generatedStateHash(previousFiles[relative]);
    if (!expectedHash) {
      conflicts.push({ path: `${baseRelative}/${relative}`, reason: 'existing file has no launch-kit provenance' });
      continue;
    }
    const actualHash = sha256(await fs.readFile(target));
    if (actualHash !== expectedHash) {
      conflicts.push({ path: `${baseRelative}/${relative}`, reason: 'generated file was edited after the last render' });
    }
  }
  return conflicts;
}

export async function writeGeneratedArtifacts(repo, candidateId, planHash, files, apply, options = {}) {
  const baseRelative = generatedPrefix(candidateId);
  const base = (await resolveRepoPath(repo, baseRelative, { label: 'generated directory' })).target;
  const statePath = path.join(base, GENERATED_STATE);
  const stateKind = await pathKind(statePath);
  if (!['missing', 'file'].includes(stateKind)) {
    throw new Error(`generated state must be a regular file: ${baseRelative}/${GENERATED_STATE}`);
  }
  const previousState = stateKind === 'file' ? await readJson(statePath).catch(() => null) : null;
  if (stateKind === 'file' && !previousState) throw new Error('generated provenance state is invalid JSON');
  if (previousState && previousState.candidateId !== candidateId) {
    throw new Error(`generated provenance belongs to another candidate: ${previousState.candidateId}`);
  }

  const inputFingerprint = options.inputFingerprint || '';
  if (!inputFingerprint) throw new Error('generated launch artifacts require an input fingerprint');
  const sameInput = previousState?.inputFingerprint === inputFingerprint;
  const prune = options.prune === true || (
    options.pruneOnInputChange === true
    && Boolean(previousState)
    && !sameInput
  );
  const requestedArtifactSet = options.artifactSet === 'render' ? 'render' : 'scan';
  const artifactSet = requestedArtifactSet === 'render' || (!prune && sameInput && previousState?.artifactSet === 'render')
    ? 'render'
    : 'scan';
  const command = options.command || 'unknown';
  const conflicts = await preflightGeneratedTargets(repo, baseRelative, files, previousState, prune);
  if (conflicts.length) {
    return {
      apply,
      status: 'conflict',
      base: baseRelative,
      conflicts,
      actions: [],
    };
  }

  const actions = [];
  const previousFiles = previousState?.files && typeof previousState.files === 'object' ? previousState.files : {};
  const nextFiles = prune ? {} : { ...previousFiles };
  for (const [relative, content] of [...files.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const target = (await resolveRepoPath(repo, `${baseRelative}/${relative}`, {
      label: 'generated artifact',
    })).target;
    const contentHash = sha256(content);
    nextFiles[relative] = {
      sha256: contentHash,
      planSha256: planHash,
      inputFingerprint,
      asOfDate: options.asOfDate || '',
      command,
    };
    const current = await fs.readFile(target).catch(() => null);
    if (current && sha256(current) === contentHash) {
      actions.push({ action: 'skip', path: `${baseRelative}/${relative}`, reason: 'unchanged' });
      continue;
    }
    actions.push({ action: apply ? 'write' : 'plan-write', path: `${baseRelative}/${relative}` });
  }
  const obsolete = prune
    ? Object.keys(previousFiles).filter((relative) => !files.has(relative)).sort()
    : [];
  for (const relative of obsolete) {
    const target = (await resolveRepoPath(repo, `${baseRelative}/${relative}`, {
      label: 'obsolete generated artifact',
    })).target;
    if (await pathKind(target) === 'file') {
      actions.push({ action: apply ? 'delete' : 'plan-delete', path: `${baseRelative}/${relative}` });
    }
  }
  const nextState = canonicalJson({
    schemaVersion: 3,
    recordType: 'apple-app-store-launch-generated-state',
    generatorContractVersion: GENERATOR_CONTRACT_VERSION,
    candidateId,
    artifactSet,
    asOfDate: options.asOfDate || '',
    planSha256: planHash,
    inputFingerprint,
    lastCommand: command,
    files: nextFiles,
  });
  const previousStateText = await fs.readFile(statePath, 'utf8').catch(() => '');
  if (previousStateText !== nextState) {
    actions.push({ action: apply ? 'write' : 'plan-write', path: `${baseRelative}/${GENERATED_STATE}` });
  } else {
    actions.push({ action: 'skip', path: `${baseRelative}/${GENERATED_STATE}`, reason: 'unchanged' });
  }

  if (apply) {
    for (const [relative, content] of [...files.entries()].sort(([left], [right]) => left.localeCompare(right))) {
      const target = (await resolveRepoPath(repo, `${baseRelative}/${relative}`, {
        label: 'generated artifact',
      })).target;
      const current = await fs.readFile(target).catch(() => null);
      if (!current || sha256(current) !== sha256(content)) await atomicWriteFile(target, content);
    }
    for (const relative of obsolete) {
      const target = (await resolveRepoPath(repo, `${baseRelative}/${relative}`, {
        label: 'obsolete generated artifact',
      })).target;
      if (await pathKind(target) === 'file') await fs.unlink(target);
    }
    if (previousStateText !== nextState) await atomicWriteFile(statePath, nextState);
  }

  return {
    apply,
    status: apply ? 'applied' : 'dry-run',
    base: baseRelative,
    conflicts: [],
    actions,
  };
}
