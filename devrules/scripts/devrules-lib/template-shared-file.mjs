import { matchesHistoricalTemplateHash } from './template-seed-merge.mjs';
import { contentMatchesHashIgnoringTextLineEndings } from './template-file-fingerprint.mjs';
import { templateFileOperation } from './template-sync-operation.mjs';

export async function planChangedSharedFile(options) {
  const {
    adoptCurrentBaseline,
    baselineHash,
    destination,
    detail,
    file,
    historicalContentCache,
    recordFile,
    source,
    target,
    templateRoot,
  } = options;
  if (adoptCurrentBaseline) {
    recordFile(target.hash, 'project');
    return {
      actions: [{ ...detail, action: 'adopt-baseline', reason: 'adopt locally changed project file; preserve local edits' }],
      operations: [],
    };
  }
  if (contentMatchesHashIgnoringTextLineEndings(target.content, baselineHash)) {
    recordFile(file.sourceHash);
    const operation = templateFileOperation(file, destination, target,
      'upgrade a shared file whose text differs from the trusted baseline only by line endings');
    return { actions: [operation], operations: [operation] };
  }
  if (await matchesHistoricalTemplateHash(templateRoot, file.relPath, target.hash, historicalContentCache)) {
    recordFile(file.sourceHash);
    const operation = templateFileOperation(file, destination, target,
      'upgrade a shared file that exactly matches trusted template history');
    return { actions: [operation], operations: [operation] };
  }
  return {
    actions: [{ ...detail, action: 'conflict', reason: 'project instance file changed since last template sync' }],
    operations: [],
  };
}
