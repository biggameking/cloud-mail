import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readGitBlobs, runGit } from './git-repository.mjs';
import { contentMatchesHashIgnoringTextLineEndings, hash } from './template-file-fingerprint.mjs';
import { normalizeRel } from './template-path-safety.mjs';

export async function historicalTemplateContent(templateRoot, entry, relPath, cache) {
  const key = `${entry.sourceCommit}\0${relPath}`;
  if (cache.has(key)) return cache.get(key);
  const tree = await runGit(templateRoot, ['ls-tree', '-z', entry.sourceCommit, '--', relPath], {
    allowFailure: true,
    trimOutput: false,
  });
  const record = String(tree.stdout || '').split('\0').find(Boolean) || '';
  const match = /^([0-7]{6}) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(record);
  if (!tree.ok || !match || normalizeRel(match[3]) !== relPath || match[1] === '120000') {
    cache.set(key, null);
    return null;
  }
  const blobs = await readGitBlobs(templateRoot, [match[2]]);
  const content = blobs.get(match[2]) || null;
  const verified = content && hash(content) === entry.sourceHash ? content : null;
  cache.set(key, verified);
  return verified;
}

async function historicalTemplateHashes(templateRoot, relPath, cache) {
  const key = `historical-hashes\0${relPath}`;
  if (cache.has(key)) return cache.get(key);
  const history = await runGit(templateRoot, ['log', '--format=%H', '--all', '--', relPath], {
    allowFailure: true,
  });
  if (!history.ok) {
    const empty = new Set();
    cache.set(key, empty);
    return empty;
  }
  const objectIds = new Set();
  for (const commit of String(history.stdout || '').split(/\r?\n/).filter(Boolean)) {
    const tree = await runGit(templateRoot, ['ls-tree', '-z', commit, '--', relPath], {
      allowFailure: true,
      trimOutput: false,
    });
    const record = String(tree.stdout || '').split('\0').find(Boolean) || '';
    const match = /^([0-7]{6}) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(record);
    if (tree.ok && match && match[1] !== '120000' && normalizeRel(match[3]) === relPath) {
      objectIds.add(match[2]);
    }
  }
  const blobs = await readGitBlobs(templateRoot, [...objectIds]);
  const hashes = new Set([...blobs.values()].map((content) => hash(content)));
  cache.set(key, hashes);
  return hashes;
}

export async function matchesHistoricalTemplateHash(templateRoot, relPath, targetHash, cache) {
  const hashes = await historicalTemplateHashes(templateRoot, relPath, cache);
  return hashes.has(targetHash);
}

export async function mergeSeedContent(repoPath, baseContent, projectContent, templateContent) {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-seed-merge-'));
  const projectPath = path.join(temporaryRoot, 'project');
  const basePath = path.join(temporaryRoot, 'base');
  const templatePath = path.join(temporaryRoot, 'template');
  try {
    await Promise.all([
      fs.writeFile(projectPath, projectContent),
      fs.writeFile(basePath, baseContent),
      fs.writeFile(templatePath, templateContent),
    ]);
    const result = await runGit(repoPath, [
      'merge-file',
      '-p',
      '--diff3',
      '-L', 'project customization',
      '-L', 'previous template seed',
      '-L', 'new template seed',
      projectPath,
      basePath,
      templatePath,
    ], { allowFailure: true, trimOutput: false });
    if (result.ok) return { status: 'merged', content: Buffer.from(result.stdout, 'utf8') };
    if (result.code >= 1) {
      // git merge-file exits with the conflict count, not a constant 1: a
      // multi-hunk conflict used to be misclassified as a command error.
      return { status: 'conflict', content: null, conflictCount: result.code };
    }
    return { status: 'error', content: null, reason: result.stderr || 'git merge-file failed' };
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

export async function planSeedFile(options) {
  const {
    repoPath,
    templateRoot,
    file,
    target,
    previous,
    retired,
    detail,
    adoptCurrentBaseline,
    reconcileOwnership,
    historicalContentCache,
    recordCurrentFile,
    recordCurrentAbsent,
    createTemplateOperation,
  } = options;
  const actions = [];
  const operations = [];
  const addOperation = (reason) => {
    const operation = createTemplateOperation(reason);
    operations.push(operation);
    actions.push(operation);
  };

  if (!previous && !retired && !target.exists) {
    recordCurrentFile(file.sourceHash);
    addOperation('install project-owned seed file');
    return { actions, operations };
  }
  if (!previous && !retired) {
    if (adoptCurrentBaseline || reconcileOwnership) {
      recordCurrentFile(target.hash);
      actions.push({
        ...detail,
        action: 'adopt-baseline',
        reason: reconcileOwnership
          ? 'reconcile an existing project file as the inherited seed baseline'
          : 'explicitly adopt an existing project file as the resolved seed merge',
      });
    } else {
      actions.push({ ...detail, action: 'conflict', reason: 'new template seed collides with an existing project file and has no common baseline' });
    }
    return { actions, operations };
  }
  if (!target.exists && retired?.ownership === 'template') {
    recordCurrentFile(file.sourceHash);
    addOperation('reinstall seed file reintroduced by the template');
    return { actions, operations };
  }
  if (!target.exists) {
    recordCurrentAbsent();
    actions.push({ ...detail, action: 'skip', reason: 'preserve project-owned seed deletion while advancing the template baseline' });
    return { actions, operations };
  }
  if (adoptCurrentBaseline) {
    recordCurrentFile(target.hash);
    actions.push({ ...detail, action: 'adopt-baseline', reason: 'explicitly accept the current project seed as the resolved three-way merge' });
    return { actions, operations };
  }
  const baselineEntry = previous || retired;
  if (baselineEntry.sourceHash === file.sourceHash) {
    recordCurrentFile(target.hash);
    actions.push({ ...detail, action: 'skip', reason: 'template seed is unchanged; preserve the current project customization' });
    return { actions, operations };
  }

  if (contentMatchesHashIgnoringTextLineEndings(target.content, baselineEntry.sourceHash)) {
    recordCurrentFile(file.sourceHash);
    addOperation('upgrade an uncustomized seed whose text differs from the trusted baseline only by line endings');
    return { actions, operations };
  }

  const matchesHistory = await matchesHistoricalTemplateHash(
    templateRoot,
    file.relPath,
    target.hash,
    historicalContentCache,
  );
  if (matchesHistory) {
    recordCurrentFile(file.sourceHash);
    addOperation('upgrade an uncustomized seed that exactly matches trusted template history');
    return { actions, operations };
  }

  const baseContent = await historicalTemplateContent(
    templateRoot,
    baselineEntry,
    file.relPath,
    historicalContentCache,
  );
  if (!baseContent) {
    actions.push({ ...detail, action: 'conflict', reason: 'previous template seed content is unavailable for a provenance-verified three-way merge' });
    return { actions, operations };
  }
  const merged = await mergeSeedContent(repoPath, baseContent, target.content, file.content);
  if (merged.status !== 'merged') {
    actions.push({
      ...detail,
      action: 'conflict',
      reason: merged.status === 'conflict'
        ? 'template and project changed the same seed region; perform a semantic merge and rerun with --adopt-current-baseline'
        : `seed three-way merge failed: ${merged.reason}`,
    });
    return { actions, operations };
  }

  const mergedHash = hash(merged.content);
  recordCurrentFile(mergedHash);
  if (mergedHash === target.hash) {
    actions.push({ ...detail, action: 'skip', reason: 'template seed changes are already represented in the project customization' });
    return { actions, operations };
  }
  const operation = {
    ...createTemplateOperation('three-way merge template seed changes with project customization'),
    afterHash: mergedHash,
    content: merged.content,
    sourcePath: '',
    sourceKind: 'generated-merge',
  };
  operations.push(operation);
  actions.push(operation);
  return { actions, operations };
}
