#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BOOK_TO_SKILL_COMMIT,
  BOOK_TO_SKILL_CRITICAL_PATHS,
  BOOK_TO_SKILL_REPOSITORY,
  BOOK_TO_SKILL_TREE_SHA,
  BOOK_TO_SKILL_VERSION,
} from './constants.mjs';
import {
  cleanupBookToSkillWorkdir,
  planBookToSkillInvocation,
  runBookToSkillExtraction,
  validateBookToSkillProvider,
  verifyBookToSkillCheckout,
} from './adapter.mjs';
import { sha256, sha256File } from './primitives.mjs';
import { assertExtractionRecord } from '../../scripts/devrules-lib/knowledge-compiler/contract.mjs';

const integrationRoot = path.dirname(fileURLToPath(import.meta.url));
const provider = JSON.parse(await fs.readFile(path.join(integrationRoot, 'provider.json'), 'utf8'));
const lock = JSON.parse(await fs.readFile(path.join(integrationRoot, 'lock.json'), 'utf8'));

function checkoutReceipt() {
  return {
    schemaVersion: 1,
    state: 'pass',
    repository: BOOK_TO_SKILL_REPOSITORY,
    commit: BOOK_TO_SKILL_COMMIT,
    treeSha: BOOK_TO_SKILL_TREE_SHA,
    version: BOOK_TO_SKILL_VERSION,
    verifiedAt: '2026-09-01T00:00:00Z',
    evidenceRefs: ['repo:virgiliojr94/book-to-skill@9c207f870adebe20ade4f7d2f11bc3d759c2fd88'],
  };
}

function isolationReceipt() {
  return {
    schemaVersion: 1,
    state: 'pass',
    network: 'denied',
    dependencyInstallation: 'denied',
    generatedContentExecution: 'denied',
    filesystemScope: 'private-run-root-only',
    evidenceRefs: ['test:synthetic-isolation-receipt'],
  };
}

function limits() {
  return {
    timeoutMs: 10_000,
    maxSourceBytes: 1024 * 1024,
    maxTotalSourceBytes: 2 * 1024 * 1024,
    maxMetadataBytes: 256 * 1024,
    maxOutputTextBytes: 2 * 1024 * 1024,
    maxStdoutBytes: 64 * 1024,
    maxStderrBytes: 64 * 1024,
  };
}

async function reject(promise, pattern) {
  await assert.rejects(promise, pattern);
}

function marker(source) {
  const rule = '='.repeat(80);
  return `${rule}\nSOURCE: ${source.filename} (Path: ${source.path})\n${rule}\n\n`;
}

function metadataSource(source, text, overrides = {}) {
  return {
    source_file: source.path,
    filename: source.filename,
    format: source.extension.slice(1),
    extraction_method: 'synthetic-offline-fixture',
    file_size_mb: 0,
    pages: 0,
    pages_label: 'sections',
    chars: text.length,
    words: text.split(/\s+/u).filter(Boolean).length,
    estimated_tokens: 8,
    images_dropped: 0,
    chapters_detected: 1,
    chapters_method: 'numeric',
    has_toc: true,
    ...overrides,
  };
}

async function writeProviderOutputs(plan, selected = plan.sources, options = {}) {
  const texts = new Map(selected.map((source, index) => [
    source.sourceId,
    options.texts?.[source.sourceId] || `Chapter ${index + 1}\nSynthetic evidence for ${source.sourceId}.`,
  ]));
  const fullText = selected.map((source) => `${marker(source)}${texts.get(source.sourceId)}`).join('\n\n');
  await fs.writeFile(path.join(plan.workdir, 'full_text.txt'), fullText, 'utf8');
  const metadata = {
    total_sources: selected.length,
    workdir: plan.workdir,
    output_text: path.join(plan.workdir, 'full_text.txt'),
    sources: selected.map((source) => metadataSource(source, texts.get(source.sourceId), options.metadataOverrides?.[source.sourceId])),
  };
  await fs.writeFile(path.join(plan.workdir, 'metadata.json'), JSON.stringify(metadata), 'utf8');
}

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-book-to-skill-'));
  const checkoutRoot = path.join(root, 'checkout');
  const inputRoot = path.join(root, 'input');
  const outsideRoot = path.join(root, 'outside');
  const privateRunRoot = path.join(root, 'runs');
  await Promise.all([
    fs.mkdir(path.join(checkoutRoot, 'scripts'), { recursive: true }),
    fs.mkdir(inputRoot),
    fs.mkdir(outsideRoot),
    fs.mkdir(privateRunRoot, { mode: 0o700 }),
  ]);
  if (process.platform !== 'win32') await fs.chmod(privateRunRoot, 0o700);
  await fs.writeFile(path.join(checkoutRoot, 'scripts/extract.py'), '# synthetic entrypoint\n');
  const firstPath = path.join(inputRoot, 'first.md');
  const secondPath = path.join(inputRoot, 'second.txt');
  const outsidePath = path.join(outsideRoot, 'outside.md');
  await fs.writeFile(firstPath, '# First\nSynthetic first source.\n');
  await fs.writeFile(secondPath, 'Second synthetic source.\n');
  await fs.writeFile(outsidePath, 'Outside.\n');
  const sources = [
    { sourceId: 'source:first', path: firstPath, contentDigest: await sha256File(firstPath) },
    { sourceId: 'source:second', path: secondPath, contentDigest: await sha256File(secondPath) },
  ];
  const request = {
    schemaVersion: 1,
    requestId: 'request:synthetic-p3',
    checkoutRoot,
    checkoutReceipt: checkoutReceipt(),
    pythonExecutable: process.execPath,
    mode: 'text',
    sources,
    allowedInputRoots: [inputRoot],
    privateRunRoot,
    isolationReceipt: isolationReceipt(),
    limits: limits(),
  };
  return { root, checkoutRoot, inputRoot, outsidePath, privateRunRoot, sources, request };
}

const validated = validateBookToSkillProvider(provider, lock);
assert.match(validated.providerDigest, /^sha256:[a-f0-9]{64}$/);
assert.equal(provider.source.treeSha, 'e237e963e43292f1fed6b6e00bc4b0ff4f39f8e3');
assert.deepEqual(lock.criticalBlobs.map((entry) => entry.path), BOOK_TO_SKILL_CRITICAL_PATHS);

const tamperedProvider = structuredClone(provider);
tamperedProvider.source.treeSha = '4da566c1202326536a2e91a578aeaefb75188ba4';
assert.throws(() => validateBookToSkillProvider(tamperedProvider, lock), /treeSha mismatch/);
const incompleteLock = structuredClone(lock);
incompleteLock.criticalBlobs.pop();
assert.throws(() => validateBookToSkillProvider(provider, incompleteLock), /complete execution closure/);
const modifiedLock = structuredClone(lock);
modifiedLock.criticalBlobs[0].gitBlobSha = '0'.repeat(40);
assert.throws(() => validateBookToSkillProvider(provider, modifiedLock), /wrong digest/);

const f = await fixture();
try {
  await reject(verifyBookToSkillCheckout(f.checkoutRoot, lock), /Git worktree/);

  const plan = await planBookToSkillInvocation(f.request, {
    provider,
    lock,
    // The focused fixture validates planning and output normalization without
    // vendoring the upstream checkout. Local acceptance separately runs the
    // default verifier against the exact pinned checkout.
    verifyCheckout: async (value) => fs.realpath(value),
  });
  assert.equal(plan.invocation.shell, false);
  assert.equal(plan.invocation.network, 'deny');
  assert.deepEqual(plan.invocation.args.slice(-4), ['--mode', 'text', '--install-missing', 'no']);
  assert.equal(plan.invocation.environment.set.BOOK_SKILL_INSTALL_MISSING, 'no');
  assert.equal(plan.invocation.environment.set.BOOK_SKILL_WORKDIR, plan.workdir);
  assert.equal(plan.invocation.environment.unset.includes('HTTPS_PROXY'), true);
  assert.equal(plan.providerExecutionAuthorized, true);
  assert.equal(plan.candidateRenderingAuthorized, false);
  assert.equal(plan.promotionAuthorized, false);
  assert.equal(plan.projectionAuthorized, false);
  assert.equal(plan.publicationAuthorized, false);

  const success = await runBookToSkillExtraction({
    plan,
    execute: async () => {
      await writeProviderOutputs(plan);
      return {
        exitCode: 0,
        signal: null,
        timedOut: false,
        stdout: 'synthetic success',
        stderr: '',
        networkUsed: false,
        dependenciesInstalled: false,
        generatedContentExecuted: false,
        isolationState: 'pass',
        evidenceRefs: ['test:synthetic-executor-success'],
      };
    },
    assertExtractionRecord,
  });
  assert.equal(success.status, 'complete');
  assert.equal(success.extractionRecord.units.length, 2);
  assert.notEqual(success.extractionRecord.units[0].contentDigest, f.sources[0].contentDigest);
  assert.equal(JSON.stringify(success.extractionRecord).includes(f.root), false);
  assert.equal(success.privateArtifacts.workdir, plan.workdir);
  await cleanupBookToSkillWorkdir(plan);
  await assert.rejects(fs.access(plan.workdir));

  const partialRequest = structuredClone(f.request);
  partialRequest.requestId = 'request:synthetic-p3-partial';
  const partialPlan = await planBookToSkillInvocation(partialRequest, {
    provider,
    lock,
    verifyCheckout: async (value) => fs.realpath(value),
  });
  const partial = await runBookToSkillExtraction({
    plan: partialPlan,
    execute: async () => {
      await writeProviderOutputs(partialPlan, [partialPlan.sources[0]]);
      return {
        exitCode: 0, signal: null, timedOut: false, stdout: '', stderr: '',
        networkUsed: false, dependenciesInstalled: false,
        generatedContentExecuted: false, isolationState: 'pass',
        evidenceRefs: ['test:synthetic-executor-partial'],
      };
    },
    assertExtractionRecord,
  });
  assert.equal(partial.status, 'partial');
  assert.deepEqual(partial.extractionRecord.processedSourceIds, ['source:first']);
  assert.deepEqual(partial.extractionRecord.failedSources.map((entry) => entry.sourceId), ['source:second']);
  await cleanupBookToSkillWorkdir(partialPlan);

  const failedRequest = structuredClone(f.request);
  failedRequest.requestId = 'request:synthetic-p3-failed';
  const failedPlan = await planBookToSkillInvocation(failedRequest, {
    provider, lock, verifyCheckout: async (value) => fs.realpath(value),
  });
  const failed = await runBookToSkillExtraction({
    plan: failedPlan,
    execute: async () => ({
      exitCode: 2, signal: null, timedOut: false, stdout: '', stderr: 'synthetic failure',
      networkUsed: false, dependenciesInstalled: false,
      generatedContentExecuted: false, isolationState: 'pass',
      evidenceRefs: ['test:synthetic-executor-failure'],
    }),
    assertExtractionRecord,
  });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.privateArtifacts, null);
  await assert.rejects(fs.access(failedPlan.workdir));

  const blockedRequest = structuredClone(f.request);
  blockedRequest.requestId = 'request:synthetic-p3-blocked';
  const blockedPlan = await planBookToSkillInvocation(blockedRequest, {
    provider, lock, verifyCheckout: async (value) => fs.realpath(value),
  });
  const blocked = await runBookToSkillExtraction({
    plan: blockedPlan,
    execute: async () => {
      await fs.writeFile(path.join(blockedPlan.workdir, 'full_text.txt'), 'not a provider payload');
      await fs.writeFile(path.join(blockedPlan.workdir, 'metadata.json'), '{bad json');
      return {
        exitCode: 0, signal: null, timedOut: false, stdout: '', stderr: '',
        networkUsed: false, dependenciesInstalled: false,
        generatedContentExecuted: false, isolationState: 'pass',
        evidenceRefs: ['test:synthetic-executor-blocked'],
      };
    },
    assertExtractionRecord,
  });
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.privateArtifacts, null);
  await assert.rejects(fs.access(blockedPlan.workdir));

  const unsafeRequest = structuredClone(f.request);
  unsafeRequest.requestId = 'request:synthetic-p3-network';
  const unsafePlan = await planBookToSkillInvocation(unsafeRequest, {
    provider, lock, verifyCheckout: async (value) => fs.realpath(value),
  });
  await reject(runBookToSkillExtraction({
    plan: unsafePlan,
    execute: async () => ({
      exitCode: 0, signal: null, timedOut: false, stdout: '', stderr: '',
      networkUsed: true, dependenciesInstalled: false,
      generatedContentExecuted: false, isolationState: 'pass',
      evidenceRefs: ['test:synthetic-network-violation'],
    }),
    assertExtractionRecord,
  }), /network access/);
  await assert.rejects(fs.access(unsafePlan.workdir));

  const outside = structuredClone(f.request);
  outside.requestId = 'request:outside-source';
  outside.sources = [{
    sourceId: 'source:outside',
    path: f.outsidePath,
    contentDigest: await sha256File(f.outsidePath),
  }];
  await reject(planBookToSkillInvocation(outside, {
    provider, lock, verifyCheckout: async (value) => fs.realpath(value),
  }), /outside request.allowedInputRoots/);

  const badDigest = structuredClone(f.request);
  badDigest.requestId = 'request:bad-digest';
  badDigest.sources[0].contentDigest = sha256('different bytes');
  await reject(planBookToSkillInvocation(badDigest, {
    provider, lock, verifyCheckout: async (value) => fs.realpath(value),
  }), /content digest mismatch/);

  const leadingPath = path.join(f.inputRoot, '-option.md');
  await fs.writeFile(leadingPath, 'option injection fixture');
  const leading = structuredClone(f.request);
  leading.requestId = 'request:leading-option';
  leading.sources = [{
    sourceId: 'source:leading',
    path: leadingPath,
    contentDigest: await sha256File(leadingPath),
  }];
  await reject(planBookToSkillInvocation(leading, {
    provider, lock, verifyCheckout: async (value) => fs.realpath(value),
  }), /may not begin with '-'/);

  if (process.platform !== 'win32') {
    const symlinkPath = path.join(f.inputRoot, 'linked.md');
    await fs.symlink(f.sources[0].path, symlinkPath);
    const linked = structuredClone(f.request);
    linked.requestId = 'request:symlink-source';
    linked.sources = [{
      sourceId: 'source:linked',
      path: symlinkPath,
      contentDigest: f.sources[0].contentDigest,
    }];
    await reject(planBookToSkillInvocation(linked, {
      provider, lock, verifyCheckout: async (value) => fs.realpath(value),
    }), /regular file/);
  }
} finally {
  await fs.rm(f.root, { recursive: true, force: true });
}

process.stdout.write('book-to-skill adapter selftest: PASS\n');
