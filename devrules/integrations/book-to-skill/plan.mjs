import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';

import {
  BOOK_TO_SKILL_COMMIT,
  BOOK_TO_SKILL_ENTRYPOINT,
  BOOK_TO_SKILL_INHERITED_ENVIRONMENT,
  BOOK_TO_SKILL_PROVIDER_ID,
  BOOK_TO_SKILL_SUPPORTED_EXTENSIONS,
  BOOK_TO_SKILL_TREE_SHA,
  BOOK_TO_SKILL_UNSET_ENVIRONMENT,
} from './constants.mjs';
import {
  digest,
  exactKeys,
  gitBlobShaFile,
  inside,
  integer,
  line,
  normalizeAbsolute,
  safeRepositoryRelative,
  sha256,
  sha256File,
  stableId,
} from './primitives.mjs';
import { validateBookToSkillProvider } from './provider-contract.mjs';
import {
  validateBookToSkillCheckoutReceipt,
  validateBookToSkillIsolationReceipt,
} from './receipts.mjs';

const REQUEST_FIELDS = new Set([
  'schemaVersion',
  'requestId',
  'checkoutRoot',
  'checkoutReceipt',
  'pythonExecutable',
  'mode',
  'sources',
  'allowedInputRoots',
  'privateRunRoot',
  'isolationReceipt',
  'limits',
]);
const SOURCE_FIELDS = new Set(['sourceId', 'path', 'contentDigest']);
const LIMIT_FIELDS = new Set([
  'timeoutMs',
  'maxSourceBytes',
  'maxTotalSourceBytes',
  'maxMetadataBytes',
  'maxOutputTextBytes',
  'maxStdoutBytes',
  'maxStderrBytes',
]);
const execFile = promisify(execFileCallback);

async function realDirectory(value, label, { privateDirectory = false } = {}) {
  const absolute = normalizeAbsolute(value, label);
  const before = await fs.lstat(absolute).catch(() => null);
  if (!before?.isDirectory() || before.isSymbolicLink()) {
    throw new Error(`${label} must be an existing real directory`);
  }
  if (privateDirectory) {
    if (typeof process.getuid === 'function' && Number.isInteger(before.uid) && before.uid !== process.getuid()) {
      throw new Error(`${label} must be owned by the current user`);
    }
    if (process.platform !== 'win32' && (before.mode & 0o077) !== 0) {
      throw new Error(`${label} must not grant group or other permissions`);
    }
  }
  return fs.realpath(absolute);
}

async function realRegularFile(value, label, { allowSymlink = false } = {}) {
  const absolute = normalizeAbsolute(value, label);
  const before = await fs.lstat(absolute).catch(() => null);
  if (!before || (!allowSymlink && before.isSymbolicLink())) {
    throw new Error(`${label} must be an existing regular file`);
  }
  const real = await fs.realpath(absolute).catch(() => null);
  const after = real ? await fs.stat(real).catch(() => null) : null;
  if (!real || !after?.isFile()) throw new Error(`${label} must resolve to a regular file`);
  return { path: real, stat: after };
}

export function validateBookToSkillLimits(value) {
  exactKeys(value, LIMIT_FIELDS, 'limits');
  const limits = {
    timeoutMs: integer(value.timeoutMs, 'limits.timeoutMs', { min: 1000, max: 30 * 60 * 1000 }),
    maxSourceBytes: integer(value.maxSourceBytes, 'limits.maxSourceBytes', { min: 1, max: 1024 ** 3 }),
    maxTotalSourceBytes: integer(value.maxTotalSourceBytes, 'limits.maxTotalSourceBytes', { min: 1, max: 2 * 1024 ** 3 }),
    maxMetadataBytes: integer(value.maxMetadataBytes, 'limits.maxMetadataBytes', { min: 1024, max: 16 * 1024 ** 2 }),
    maxOutputTextBytes: integer(value.maxOutputTextBytes, 'limits.maxOutputTextBytes', { min: 1024, max: 2 * 1024 ** 3 }),
    maxStdoutBytes: integer(value.maxStdoutBytes, 'limits.maxStdoutBytes', { min: 1024, max: 16 * 1024 ** 2 }),
    maxStderrBytes: integer(value.maxStderrBytes, 'limits.maxStderrBytes', { min: 1024, max: 16 * 1024 ** 2 }),
  };
  if (limits.maxTotalSourceBytes < limits.maxSourceBytes) {
    throw new Error('limits.maxTotalSourceBytes must be at least limits.maxSourceBytes');
  }
  return Object.freeze(limits);
}

export async function verifyBookToSkillCheckout(checkoutRoot, lock) {
  const root = await realDirectory(checkoutRoot, 'checkoutRoot');
  let gitIdentity;
  try {
    const [{ stdout: commit }, { stdout: tree }, { stdout: status }] = await Promise.all([
      execFile('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }),
      execFile('git', ['-C', root, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }),
      execFile('git', ['-C', root, 'status', '--porcelain=v1', '--untracked-files=all'], {
        encoding: 'utf8',
      }),
    ]);
    gitIdentity = {
      commit: commit.trim(),
      tree: tree.trim(),
      status: status.trim(),
    };
  } catch {
    throw new Error('provider checkout must be an inspectable Git worktree');
  }
  if (gitIdentity.commit !== BOOK_TO_SKILL_COMMIT) {
    throw new Error('provider checkout Git commit mismatch');
  }
  if (gitIdentity.tree !== BOOK_TO_SKILL_TREE_SHA) {
    throw new Error('provider checkout Git tree mismatch');
  }
  if (gitIdentity.status) {
    throw new Error('provider checkout must not contain tracked or untracked changes');
  }
  for (const entry of lock.criticalBlobs) {
    const relativePath = safeRepositoryRelative(entry.path, 'lock critical path');
    const target = path.join(root, ...relativePath.split('/'));
    const file = await realRegularFile(target, `provider file ${relativePath}`);
    if (!inside(root, file.path)) throw new Error(`provider file escapes checkout: ${relativePath}`);
    const actual = await gitBlobShaFile(file.path);
    if (actual !== entry.gitBlobSha) throw new Error(`provider file digest mismatch: ${relativePath}`);
  }
  return root;
}

async function resolvePythonExecutable(value) {
  const resolved = await realRegularFile(value, 'pythonExecutable', { allowSymlink: true });
  if (process.platform !== 'win32') {
    await fs.access(resolved.path, fsConstants.X_OK).catch(() => {
      throw new Error('pythonExecutable must be executable');
    });
  }
  return resolved.path;
}

function validateSourceBasename(value, label) {
  line(value, label, { max: 255 });
  if (value.startsWith('-')) throw new Error(`${label} may not begin with '-'`);
  if (/[\p{Cc}]/u.test(value)) throw new Error(`${label} may not contain control characters`);
}

export async function planBookToSkillInvocation(
  request,
  {
    provider,
    lock,
    verifyCheckout = verifyBookToSkillCheckout,
  } = {},
) {
  exactKeys(request, REQUEST_FIELDS, 'request');
  if (request.schemaVersion !== 1) throw new Error('request.schemaVersion must equal 1');
  stableId(request.requestId, 'request.requestId');
  const { providerDigest } = validateBookToSkillProvider(provider, lock);
  validateBookToSkillCheckoutReceipt(request.checkoutReceipt);
  validateBookToSkillIsolationReceipt(request.isolationReceipt);

  const checkoutRoot = await verifyCheckout(request.checkoutRoot, lock);
  const privateRunRoot = await realDirectory(
    request.privateRunRoot,
    'privateRunRoot',
    { privateDirectory: true },
  );
  const pythonExecutable = await resolvePythonExecutable(request.pythonExecutable);
  if (!['text', 'technical'].includes(request.mode)) throw new Error('request.mode must be text or technical');
  const limits = validateBookToSkillLimits(request.limits);

  if (!Array.isArray(request.allowedInputRoots) || request.allowedInputRoots.length < 1 || request.allowedInputRoots.length > 64) {
    throw new Error('request.allowedInputRoots must contain between 1 and 64 directories');
  }
  const allowedInputRoots = [];
  for (const [index, value] of request.allowedInputRoots.entries()) {
    allowedInputRoots.push(await realDirectory(value, `request.allowedInputRoots[${index}]`));
  }
  if (new Set(allowedInputRoots).size !== allowedInputRoots.length) {
    throw new Error('request.allowedInputRoots must not contain duplicates');
  }

  if (!Array.isArray(request.sources) || request.sources.length < 1 || request.sources.length > 128) {
    throw new Error('request.sources must contain between 1 and 128 files');
  }
  const sourceIds = new Set();
  const sourcePaths = new Set();
  const sources = [];
  let totalSourceBytes = 0;

  for (const [index, source] of request.sources.entries()) {
    exactKeys(source, SOURCE_FIELDS, `request.sources[${index}]`);
    stableId(source.sourceId, `request.sources[${index}].sourceId`);
    digest(source.contentDigest, `request.sources[${index}].contentDigest`);
    if (sourceIds.has(source.sourceId)) throw new Error(`duplicate sourceId: ${source.sourceId}`);
    sourceIds.add(source.sourceId);

    const file = await realRegularFile(source.path, `request.sources[${index}].path`);
    const basename = path.basename(file.path);
    validateSourceBasename(basename, `request.sources[${index}] basename`);
    if (!allowedInputRoots.some((root) => inside(root, file.path))) {
      throw new Error(`source is outside request.allowedInputRoots: ${source.sourceId}`);
    }
    if (sourcePaths.has(file.path)) throw new Error(`duplicate source file: ${file.path}`);
    sourcePaths.add(file.path);

    const extension = path.extname(file.path).toLowerCase();
    if (!BOOK_TO_SKILL_SUPPORTED_EXTENSIONS.has(extension)) {
      throw new Error(`unsupported source extension for ${source.sourceId}: ${extension || '<none>'}`);
    }
    if (file.stat.size > limits.maxSourceBytes) {
      throw new Error(`source exceeds limits.maxSourceBytes: ${source.sourceId}`);
    }
    totalSourceBytes += file.stat.size;
    if (totalSourceBytes > limits.maxTotalSourceBytes) {
      throw new Error('sources exceed limits.maxTotalSourceBytes');
    }
    if (await sha256File(file.path) !== source.contentDigest) {
      throw new Error(`source content digest mismatch: ${source.sourceId}`);
    }
    sources.push(Object.freeze({
      sourceId: source.sourceId,
      path: file.path,
      filename: basename,
      extension,
      contentDigest: source.contentDigest,
      sizeBytes: file.stat.size,
    }));
  }

  const runId = sha256({
    requestId: request.requestId,
    providerDigest,
    providerCommit: BOOK_TO_SKILL_COMMIT,
    mode: request.mode,
    sources: sources.map(({ sourceId, contentDigest, sizeBytes }) => ({
      sourceId,
      contentDigest,
      sizeBytes,
    })),
    limits,
  });
  const workdir = path.join(privateRunRoot, `book-to-skill-${runId.slice(7, 31)}`);
  if (!inside(privateRunRoot, workdir) || path.dirname(workdir) !== privateRunRoot) {
    throw new Error('computed workdir escapes privateRunRoot');
  }
  if (await fs.lstat(workdir).catch(() => null)) {
    throw new Error('computed workdir already exists; clean or resume it through its owner');
  }

  const entrypoint = path.join(checkoutRoot, ...BOOK_TO_SKILL_ENTRYPOINT.split('/'));
  const invocation = Object.freeze({
    file: pythonExecutable,
    args: Object.freeze([
      entrypoint,
      ...sources.map((source) => source.path),
      '--mode',
      request.mode,
      '--install-missing',
      'no',
    ]),
    cwd: checkoutRoot,
    environment: Object.freeze({
      inherit: BOOK_TO_SKILL_INHERITED_ENVIRONMENT,
      set: Object.freeze({
        BOOK_SKILL_WORKDIR: workdir,
        BOOK_SKILL_INSTALL_MISSING: 'no',
        PYTHONUTF8: '1',
        PYTHONNOUSERSITE: '1',
        PYTHONDONTWRITEBYTECODE: '1',
      }),
      unset: BOOK_TO_SKILL_UNSET_ENVIRONMENT,
    }),
    shell: false,
    network: 'deny',
    timeoutMs: limits.timeoutMs,
    maxStdoutBytes: limits.maxStdoutBytes,
    maxStderrBytes: limits.maxStderrBytes,
  });

  return Object.freeze({
    schemaVersion: 1,
    runId,
    providerId: BOOK_TO_SKILL_PROVIDER_ID,
    providerDigest,
    checkoutRoot,
    privateRunRoot,
    workdir,
    sources: Object.freeze(sources),
    limits,
    invocation,
    evidenceRefs: Object.freeze([
      ...new Set([
        ...request.checkoutReceipt.evidenceRefs,
        ...request.isolationReceipt.evidenceRefs,
      ]),
    ]),
    providerExecutionAuthorized: true,
    extractionOnly: true,
    candidateRenderingAuthorized: false,
    promotionAuthorized: false,
    projectionAuthorized: false,
    publicationAuthorized: false,
  });
}
