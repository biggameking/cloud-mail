import fs from 'node:fs/promises';
import path from 'node:path';

export async function scanHostedAutomation(repo) {
  const root = path.resolve(repo);
  const workflowsRoot = path.join(root, '.github', 'workflows');
  const state = await fs.lstat(workflowsRoot).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!state) return { repo: root, workflowsRoot, files: [] };
  if (state.isSymbolicLink() || !state.isDirectory()) {
    return { repo: root, workflowsRoot, files: ['.github/workflows'] };
  }
  const files = [];
  const pending = [workflowsRoot];
  while (pending.length) {
    const current = pending.pop();
    const entries = await fs.readdir(current, { withFileTypes: true }).catch((error) => {
      if (error?.code === 'ENOENT') return [];
      throw error;
    });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(target);
      else if (entry.isFile() || entry.isSymbolicLink()) {
        files.push(path.relative(root, target).split(path.sep).join('/'));
      }
    }
  }
  return {
    repo: root,
    workflowsRoot,
    files: files.sort(),
  };
}
