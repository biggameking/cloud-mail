export function templateFileOperation(file, destination, target, reason) {
  return {
    action: 'copy',
    path: destination,
    relPath: file.relPath,
    moduleId: file.moduleId,
    sourceOwnership: file.sourceOwnership,
    reason,
    beforeHash: target.exists ? target.hash : '',
    afterHash: file.sourceHash,
    content: file.content,
    mode: file.mode,
    sourcePath: file.sourcePath,
    sourceKind: file.sourceKind,
  };
}

export function removedUncustomizedSeedOperation(detail, target) {
  return {
    ...detail,
    action: 'delete',
    reason: 'template removed an uncustomized seed file',
    beforeHash: target.hash,
    afterHash: '',
    content: null,
    mode: target.mode,
  };
}
