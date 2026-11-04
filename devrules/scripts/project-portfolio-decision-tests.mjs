// Pending-decision lifecycle, corrupt storage and competing-writer fixture checks.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { enqueueProjectPendingDecision, listProjectPendingDecisions, projectPortfolioPromptContext, resolveProjectPendingDecision } from '../hooks/project-portfolio-core.mjs';
import { run } from './project-portfolio-test-support.mjs';

export function verifyPendingDecisionConcurrency(root) {
  const dataRoot = path.join(root, 'concurrent-decisions');
  const readFileSync = fsSync.readFileSync;
  for (const ordering of ['observe-resolve', 'resolve-observe', 'resolve-resolve']) {
    const input = {
      repoPath: root, kind: 'project-registration', subjectKey: ordering,
      question: 'Resolve the concurrency fixture.',
    };
    const options = { dataRoot };
    const first = enqueueProjectPendingDecision(input, options);
    let injected = false;
    let competingResult;
    let competingError;
    try {
      fsSync.readFileSync = (file, ...args) => {
        const bytes = readFileSync(file, ...args);
        if (!injected && String(file) === first.filePath) {
          injected = true;
          try {
            competingResult = ordering === 'resolve-observe'
              ? enqueueProjectPendingDecision(input, options)
              : resolveProjectPendingDecision(first.decision.decisionId, 'declined', { ...options, apply: true });
          } catch (error) { competingError = error; }
        }
        return bytes;
      };
      if (ordering === 'observe-resolve') enqueueProjectPendingDecision(input, options);
      else resolveProjectPendingDecision(first.decision.decisionId, 'completed', { ...options, apply: true });
    } finally {
      fsSync.readFileSync = readFileSync;
    }
    assert.equal(injected, true, 'exercise the read/write interleaving');
    assert.equal(competingResult, undefined, 'a competing writer must not report success from stale state');
    assert.equal(competingError?.code, 'EEXIST', 'contention must fail immediately without stealing the lock');
    resolveProjectPendingDecision(first.decision.decisionId, 'completed', { ...options, apply: true });
    const repeated = enqueueProjectPendingDecision(input, options);
    assert.equal(repeated.applied, false);
    assert.equal(repeated.decision.status, 'resolved');
    assert.equal(repeated.decision.resolution.disposition, 'completed');
    assert.equal(fsSync.existsSync(`${first.filePath}.lock`), false, 'writers release their owned lock');
  }
  const preview = enqueueProjectPendingDecision({
    repoPath: root, kind: 'project-registration', subjectKey: 'preview', question: 'Preview only.',
  }, { dataRoot });
  const bytesBefore = fsSync.readFileSync(preview.filePath, 'utf8');
  const openSync = fsSync.openSync;
  try {
    fsSync.openSync = (file, flags, ...args) => {
      if (String(file).startsWith(`${dataRoot}${path.sep}`) && String(flags).includes('w')) {
        throw Object.assign(new Error('fixture denies writes during preview'), { code: 'EACCES' });
      }
      return openSync(file, flags, ...args);
    };
    const result = resolveProjectPendingDecision(preview.decision.decisionId, 'completed', { dataRoot });
    assert.equal(result.status, 'dry-run');
    assert.equal(listProjectPendingDecisions({ dataRoot }).length, 1);
  } finally { fsSync.openSync = openSync; }
  assert.equal(fsSync.readFileSync(preview.filePath, 'utf8'), bytesBefore, 'preview preserves pending bytes');
}

export async function verifyPortfolioPendingDecisions({ root, sourceRoot, unknownRepo, decisionDirectory }) {
  const ordinaryUnregisteredContext = projectPortfolioPromptContext(unknownRepo, '继续 NovelCraft 产品规划', {
    registryRoot: sourceRoot,
    runtimeDeviceId: 'runtime-a',
    sessionId: 'ordinary-product-task',
    decisionDataRoot: decisionDirectory,
  });
  assert.equal(ordinaryUnregisteredContext, '',
    'an unregistered project must not inject inline confirmation into an ordinary task');
  assert.doesNotMatch(ordinaryUnregisteredContext, /询问用户|ask the user|projects add/i);
  const firstPending = listProjectPendingDecisions({
    repoPath: unknownRepo, dataRoot: decisionDirectory,
  });
  assert.equal(firstPending.length, 1, 'the cross-cutting registration decision must enter one recoverable queue');
  assert.equal(firstPending[0].kind, 'project-registration');

  projectPortfolioPromptContext(unknownRepo, '继续 NovelCraft 产品规划', {
    registryRoot: sourceRoot,
    runtimeDeviceId: 'runtime-a',
    sessionId: 'another-ordinary-task',
    decisionDataRoot: decisionDirectory,
  });
  const deduplicatedPending = listProjectPendingDecisions({
    repoPath: unknownRepo, dataRoot: decisionDirectory,
  });
  assert.equal(deduplicatedPending.length, 1, 'repeated pending decisions must deduplicate across tasks');
  assert.equal(deduplicatedPending[0].occurrenceCount, 2);

  const operatorContext = projectPortfolioPromptContext(unknownRepo,
    'Use the operator proxy project-maintenance task to process pending decisions.', {
      registryRoot: sourceRoot,
      runtimeDeviceId: 'runtime-a',
      sessionId: 'dedicated-operator-task',
      decisionDataRoot: decisionDirectory,
    });
  assert.match(operatorContext, /devrules-pending-decisions/,
    'a dedicated operator task must discover the queued decision');
  assert.match(operatorContext, new RegExp(deduplicatedPending[0].decisionId));
  const chineseOperatorContext = projectPortfolioPromptContext(unknownRepo,
    '让操作者代理代我判断这些待办。', {
      registryRoot: sourceRoot, runtimeDeviceId: 'runtime-a', decisionDataRoot: decisionDirectory,
    });
  assert.match(chineseOperatorContext, new RegExp(deduplicatedPending[0].decisionId),
    'the Chinese operator-proxy role must discover the same pending decision');
  assert.doesNotMatch(operatorContext, /ask the user|询问用户/i,
    'queue consumption must not fall back to inline confirmation');
  const queuedFromCli = await run(sourceRoot, [
    'pending-decision', 'list', '--repo', unknownRepo, '--decision-root', decisionDirectory,
  ]);
  assert.equal(queuedFromCli.result.count, 1, 'the maintenance CLI must process the same unified queue');
  const resolvedDecision = await run(sourceRoot, [
    'pending-decision', 'resolve', '--id', deduplicatedPending[0].decisionId,
    '--disposition', 'declined', '--decision-root', decisionDirectory, '--apply',
  ]);
  assert.equal(resolvedDecision.result.decision.status, 'resolved');
  assert.equal(projectPortfolioPromptContext(unknownRepo, '继续 NovelCraft 产品规划', {
    registryRoot: sourceRoot,
    runtimeDeviceId: 'runtime-a',
    sessionId: 'original-product-task-resumed',
    decisionDataRoot: decisionDirectory,
  }), '', 'resolving maintenance state must not interrupt the original business task');
  assert.equal(listProjectPendingDecisions({
    repoPath: unknownRepo, dataRoot: decisionDirectory,
  }).length, 0, 'a resolved decision must not be re-opened by the unchanged observation');

  const queuedFile = path.join(decisionDirectory, `${deduplicatedPending[0].decisionId}.json`);
  const queuedBytes = await fs.readFile(queuedFile);
  await fs.writeFile(queuedFile, '{invalid queue fixture');
  const diagnosticOptions = {
    registryRoot: sourceRoot, runtimeDeviceId: 'runtime-a', decisionDataRoot: decisionDirectory,
  };
  assert.equal(projectPortfolioPromptContext(unknownRepo, '继续产品开发', diagnosticOptions), '',
    'queue corruption must not interrupt the business task');
  assert.match(projectPortfolioPromptContext(unknownRepo, 'project-maintenance pending decisions', diagnosticOptions),
    /status="unavailable"/, 'the maintenance owner must see unreadable queue state, not an empty result');
  assert.equal(await fs.readFile(queuedFile, 'utf8'), '{invalid queue fixture',
    'diagnosis must preserve corrupt queue bytes for recovery');
  assert.equal(fsSync.existsSync(`${queuedFile}.lock`), false, 'corrupt-record failure releases its own lock');
  await fs.writeFile(queuedFile, queuedBytes);

  const deniedRoot = path.join(root, 'denied-decision-writes');
  const writeFileSync = fsSync.writeFileSync;
  try {
    fsSync.writeFileSync = (file, ...args) => {
      if (String(file).startsWith(`${deniedRoot}${path.sep}`)) {
        throw Object.assign(new Error('fixture denied queue write'), { code: 'EACCES' });
      }
      return writeFileSync(file, ...args);
    };
    const deniedOptions = { ...diagnosticOptions, decisionDataRoot: deniedRoot };
    assert.equal(projectPortfolioPromptContext(unknownRepo, '继续产品开发', deniedOptions), '');
    assert.match(projectPortfolioPromptContext(unknownRepo, 'project-maintenance pending decisions', deniedOptions),
      /status="unavailable"/, 'a failed queue write must remain visible to the maintenance owner');
  } finally {
    fsSync.writeFileSync = writeFileSync;
  }
  assert.ok((await fs.readdir(deniedRoot)).every((name) => !name.endsWith('.lock')),
    'failed writes release their own locks');
}
