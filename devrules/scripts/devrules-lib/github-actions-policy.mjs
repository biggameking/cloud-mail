import fs from 'node:fs/promises';
import path from 'node:path';

const WORKFLOW_EXTENSIONS = new Set(['.yml', '.yaml']);

async function listWorkflowFiles(directory, root = directory) {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }

  const files = [];
  for (const entry of entries) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listWorkflowFiles(filePath, root));
    } else if (entry.isFile() && WORKFLOW_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(path.relative(root, filePath).split(path.sep).join('/'));
    }
  }
  return files.sort((left, right) => left.localeCompare(right));
}

export async function auditGitHubActionsPolicy(repoPath, options = {}) {
  const workflowRoot = path.join(repoPath, '.github', 'workflows');
  const workflowFiles = await listWorkflowFiles(workflowRoot);
  const policy = options.githubActionsPolicy || 'deny';
  if (!workflowFiles.length || policy !== 'deny') return [];

  return workflowFiles.map((relativePath) => ({
    severity: 'error',
    message: `GitHub Actions is denied by the universal devrules automation policy, but .github/workflows/${relativePath} exists. Remove the workflow; hosted workflows are not an allowed project dependency or execution lane.`,
  }));
}
