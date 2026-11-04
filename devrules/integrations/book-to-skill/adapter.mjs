import fs from 'node:fs/promises';
import path from 'node:path';

import { extractionObservations, readBookToSkillOutputs } from './outputs.mjs';
import { inside, redactAbsolutePaths, sha256 } from './primitives.mjs';
import { validateBookToSkillExecutionResult } from './receipts.mjs';
export { planBookToSkillInvocation, verifyBookToSkillCheckout } from './plan.mjs';
export { validateBookToSkillProvider } from './provider-contract.mjs';

function safeReason(error, fallback) {
  const raw = error instanceof Error ? error.message : String(error || fallback);
  const redacted = redactAbsolutePaths(raw).replace(/[\r\n]+/g, ' ').trim();
  return (redacted || fallback).slice(0, 900);
}

function sealExtractionRecord(value, assertExtractionRecord) {
  const record = {
    ...value,
    extractionId: sha256(value),
  };
  assertExtractionRecord(record);
  return Object.freeze(record);
}

function terminalRecord(plan, status, reason, stderr, assertExtractionRecord) {
  const failedSources = plan.sources.map((source) => Object.freeze({
    sourceId: source.sourceId,
    reason,
  }));
  return sealExtractionRecord({
    schemaVersion: 1,
    providerId: plan.providerId,
    providerDigest: plan.providerDigest,
    requestedSourceIds: plan.sources.map((source) => source.sourceId),
    processedSourceIds: [],
    failedSources,
    status,
    networkUsed: false,
    dependenciesInstalled: false,
    generatedContentExecuted: false,
    units: [],
    observations: {
      sanitizationFindings: String(stderr || '').includes('[security]')
        ? ['provider reported invisible Unicode removal before the run terminated']
        : [],
      mediaLoss: [],
      structureWarnings: [
        status === 'blocked'
          ? 'provider output could not be accepted by the normalized extraction boundary'
          : 'provider extraction terminated before normalized output was available',
      ],
    },
  }, assertExtractionRecord);
}

export async function cleanupBookToSkillWorkdir(plan) {
  const privateRoot = await fs.realpath(plan.privateRunRoot);
  const target = path.resolve(plan.workdir);
  if (!inside(privateRoot, target) || path.dirname(target) !== privateRoot) {
    throw new Error('refusing cleanup outside the exact private run root');
  }
  const current = await fs.lstat(target).catch(() => null);
  if (!current) return;
  if (current.isSymbolicLink()) {
    await fs.unlink(target);
    return;
  }
  if (!current.isDirectory()) throw new Error('refusing cleanup of a non-directory workdir');
  const real = await fs.realpath(target);
  if (!inside(privateRoot, real) || path.dirname(real) !== privateRoot) {
    throw new Error('refusing cleanup of a relocated workdir');
  }
  await fs.rm(real, { recursive: true, force: true });
}

function privateEvidence(plan, result, extraRefs = []) {
  return Object.freeze({
    stdoutDigest: sha256(result.stdout),
    stderrDigest: sha256(result.stderr),
    evidenceRefs: Object.freeze([
      ...new Set([...plan.evidenceRefs, ...result.evidenceRefs, ...extraRefs]),
    ]),
  });
}

export async function runBookToSkillExtraction({
  plan,
  execute,
  assertExtractionRecord,
}) {
  if (!plan?.providerExecutionAuthorized || plan.extractionOnly !== true) {
    throw new Error('a valid extraction-only provider plan is required');
  }
  if (typeof execute !== 'function') throw new Error('an injected governed executor is required');
  if (typeof assertExtractionRecord !== 'function') {
    throw new Error('the accepted P2 extraction-record validator is required');
  }

  await fs.mkdir(plan.workdir, { recursive: false, mode: 0o700 });
  const created = await fs.lstat(plan.workdir);
  if (!created.isDirectory() || created.isSymbolicLink()) {
    await cleanupBookToSkillWorkdir(plan).catch(() => {});
    throw new Error('private workdir creation did not produce a real directory');
  }

  let result;
  try {
    result = await execute(plan.invocation);
    validateBookToSkillExecutionResult(result, plan);
  } catch (error) {
    await cleanupBookToSkillWorkdir(plan).catch(() => {});
    throw error;
  }

  const evidence = privateEvidence(plan, result);
  if (result.exitCode !== 0) {
    const extractionRecord = terminalRecord(
      plan,
      'failed',
      `provider exited with code ${result.exitCode}`,
      result.stderr,
      assertExtractionRecord,
    );
    await cleanupBookToSkillWorkdir(plan);
    return Object.freeze({
      schemaVersion: 1,
      status: 'failed',
      extractionRecord,
      privateArtifacts: null,
      evidence,
      candidateRenderingAuthorized: false,
      promotionAuthorized: false,
      projectionAuthorized: false,
      publicationAuthorized: false,
    });
  }

  let outputs;
  try {
    outputs = await readBookToSkillOutputs(plan);
  } catch (error) {
    const extractionRecord = terminalRecord(
      plan,
      'blocked',
      safeReason(error, 'provider output failed normalization'),
      result.stderr,
      assertExtractionRecord,
    );
    await cleanupBookToSkillWorkdir(plan);
    return Object.freeze({
      schemaVersion: 1,
      status: 'blocked',
      extractionRecord,
      privateArtifacts: null,
      evidence,
      candidateRenderingAuthorized: false,
      promotionAuthorized: false,
      projectionAuthorized: false,
      publicationAuthorized: false,
    });
  }

  const processedSourceIds = outputs.processed.map((source) => source.sourceId);
  const processedSet = new Set(processedSourceIds);
  const failedSourceIds = plan.sources
    .map((source) => source.sourceId)
    .filter((sourceId) => !processedSet.has(sourceId));
  const status = failedSourceIds.length ? 'partial' : 'complete';

  const extractionRecord = sealExtractionRecord({
    schemaVersion: 1,
    providerId: plan.providerId,
    providerDigest: plan.providerDigest,
    requestedSourceIds: plan.sources.map((source) => source.sourceId),
    processedSourceIds,
    failedSources: failedSourceIds.map((sourceId) => ({
      sourceId,
      reason: 'provider did not report this requested source as processed; inspect private run evidence',
    })),
    status,
    networkUsed: false,
    dependenciesInstalled: false,
    generatedContentExecuted: false,
    units: outputs.processed.map((source, ordinal) => ({
      unitId: `${source.sourceId}:document`,
      sourceId: source.sourceId,
      kind: 'document',
      ordinal,
      contentDigest: source.extractedTextDigest,
      textRef: `provider-output/full_text.txt#source=${encodeURIComponent(source.sourceId)}`,
      title: source.filename,
    })),
    observations: extractionObservations(outputs.processed, result.stderr, failedSourceIds),
  }, assertExtractionRecord);

  return Object.freeze({
    schemaVersion: 1,
    status,
    extractionRecord,
    privateArtifacts: Object.freeze({
      workdir: plan.workdir,
      fullTextPath: path.join(plan.workdir, 'full_text.txt'),
      metadataPath: path.join(plan.workdir, 'metadata.json'),
      textDigest: outputs.textDigest,
      metadataDigest: outputs.metadataDigest,
      textBytes: outputs.textBytes,
      metadataBytes: outputs.metadataBytes,
    }),
    evidence,
    candidateRenderingAuthorized: false,
    promotionAuthorized: false,
    projectionAuthorized: false,
    publicationAuthorized: false,
  });
}
