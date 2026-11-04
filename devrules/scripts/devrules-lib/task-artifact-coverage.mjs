import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_FILES = 5000;
const TEMPORARY_ROOT_PATTERN = String.raw`(?:\/(?:private\/)?tmp\/|\/var\/tmp\/|[A-Za-z]:\\(?:Windows\\)?Temp\\|%TEMP%|%TMP%|\$env:(?:TMPDIR|TEMP|TMP)\b|\$(?:TMPDIR|TEMP|TMP)\b|\$\{(?:TMPDIR|TEMP|TMP)\b)`;
const TEMPORARY_DIRECTORY_SIGNAL = new RegExp(
  String.raw`\bmktemp\s+(?:-[^\s]+\s+)*-d\b`
    + String.raw`|\bmkdir\b[^\n]*${TEMPORARY_ROOT_PATTERN}`
    + String.raw`|\bNew-Item\b(?=[^\n]*(?:-ItemType|-Type)\s+["']?Directory\b["']?)(?=[^\n]*${TEMPORARY_ROOT_PATTERN})[^\n]*`,
  'i',
);

const MATERIAL_SIGNALS = Object.freeze([
  ['xcode-derived-data', /(?:^|\s)-derivedDataPath(?:\s|=)|\bderivedDataPath\b/],
  ['cargo-target', /\bCARGO_TARGET_DIR\b|--target-dir\b/],
  ['gradle-cache', /\bGRADLE_USER_HOME\b|--project-cache-dir\b/],
  ['custom-build-dir', /--build-dir\b|\bCONFIGURATION_BUILD_DIR\b|\bSYMROOT\b|\bOBJROOT\b/],
  ['temporary-directory', TEMPORARY_DIRECTORY_SIGNAL],
]);

const MANAGED_SIGNALS = Object.freeze([
  ['artifact-run', /\b(?:devrules\s+idle\s+|idle-resource-maintenance(?:\.mjs)?\s+)artifact-run\b/],
  ['claim-release', /\bartifact-claim\b[\s\S]*\bartifact-release\b|\bartifact-release\b[\s\S]*\bartifact-claim\b/],
]);

const SOURCE_NAMES = new Set([
  'Makefile',
  'makefile',
  'Justfile',
  'justfile',
  'Package.swift',
  'Cargo.toml',
  'package.json',
]);
const SOURCE_EXTENSIONS = new Set([
  '.bat', '.bash', '.cmd', '.fish', '.gradle', '.kts', '.ps1',
  '.sh', '.toml', '.xcconfig', '.xcscheme', '.yaml', '.yml', '.zsh',
]);

function supportedSource(relativePath) {
  const normalized = relativePath.split(path.sep).join('/');
  if (normalized === 'devrules' || normalized.startsWith('devrules/')) return false;
  if (normalized.includes('/node_modules/') || normalized.includes('/Pods/')) return false;
  if (normalized.endsWith('.lock') || normalized.endsWith('.log') || normalized.endsWith('.jsonl')) return false;
  return SOURCE_NAMES.has(path.basename(relativePath)) || SOURCE_EXTENSIONS.has(path.extname(relativePath));
}

async function trackedFiles(root) {
  const { stdout } = await execFileAsync('git', ['-C', root, 'ls-files', '-z'], {
    encoding: 'buffer',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout.toString('utf8').split('\0').filter(Boolean);
}

export function analyzeArtifactCoverageSource(relativePath, content) {
  const materialSignals = MATERIAL_SIGNALS.filter(([, pattern]) => pattern.test(content)).map(([id]) => id);
  if (materialSignals.length === 0) return null;
  const managedSignals = MANAGED_SIGNALS.filter(([, pattern]) => pattern.test(content)).map(([id]) => id);
  return {
    path: relativePath.split(path.sep).join('/'),
    materialSignals,
    managedSignals,
    managed: managedSignals.length > 0,
  };
}

export async function auditTaskArtifactCoverage({
  roots = [],
  registry = { artifacts: [] },
  maxFiles = DEFAULT_MAX_FILES,
  listFiles = trackedFiles,
  readFile = fs.readFile,
  stat = fs.stat,
} = {}) {
  if (!Array.isArray(roots) || roots.length === 0) throw new Error('artifact coverage requires at least one explicit --root');
  if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > 50_000) {
    throw new Error('artifact coverage max files must be an integer between 1 and 50000');
  }
  const projects = [];
  for (const requestedRoot of [...new Set(roots.map((item) => path.resolve(item)))]) {
    const findings = [];
    let files;
    try {
      files = (await listFiles(requestedRoot)).filter(supportedSource);
    } catch (error) {
      projects.push({
        root: requestedRoot,
        available: false,
        status: 'unknown',
        reason: `tracked project file inventory unavailable: ${error.message || String(error)}`,
        scannedFiles: 0,
        findings: [],
      });
      continue;
    }
    const truncated = files.length > maxFiles;
    for (const relativePath of files.slice(0, maxFiles)) {
      const absolutePath = path.join(requestedRoot, relativePath);
      try {
        const fileStat = await stat(absolutePath);
        if (!fileStat.isFile() || fileStat.size > MAX_FILE_BYTES) continue;
        const finding = analyzeArtifactCoverageSource(relativePath, await readFile(absolutePath, 'utf8'));
        if (finding) findings.push(finding);
      } catch {
        // A file changed during the read-only audit. Coverage remains conservative.
      }
    }
    const unmanaged = findings.filter((item) => !item.managed);
    const projectId = path.basename(requestedRoot);
    const registryRecords = (registry.artifacts || []).filter((record) => record.projectId === projectId);
    projects.push({
      root: requestedRoot,
      projectId,
      available: true,
      status: truncated || unmanaged.length > 0 ? 'gap' : 'report',
      reason: truncated
        ? 'tracked source inventory exceeded the bounded file limit'
        : (unmanaged.length > 0
          ? 'material artifact path signals exist without a lifecycle wrapper in the same tracked command file'
          : 'no uncovered material artifact path signal was found in the bounded tracked command inventory'),
      scannedFiles: Math.min(files.length, maxFiles),
      eligibleFiles: files.length,
      truncated,
      materialPathFiles: findings.length,
      managedLifecycleFiles: findings.length - unmanaged.length,
      unmanagedFiles: unmanaged.length,
      registryRecords: registryRecords.length,
      findings,
    });
  }
  const availableProjects = projects.filter((item) => item.available);
  const unavailableProjects = projects.length - availableProjects.length;
  const materialPathFiles = availableProjects.reduce((sum, item) => sum + item.materialPathFiles, 0);
  const managedLifecycleFiles = availableProjects.reduce((sum, item) => sum + item.managedLifecycleFiles, 0);
  const unmanagedFiles = availableProjects.reduce((sum, item) => sum + item.unmanagedFiles, 0);
  return {
    command: 'artifact-coverage',
    status: unavailableProjects > 0 || unmanagedFiles > 0 ? 'gap' : 'report',
    applied: false,
    roots: projects.map((item) => item.root),
    projects,
    summary: {
      projects: projects.length,
      unavailableProjects,
      materialPathFiles,
      managedLifecycleFiles,
      unmanagedFiles,
      registryRecords: (registry.artifacts || []).length,
    },
    reason: 'coverage is a bounded read-only diagnostic; artifact-run and exact registry state remain the lifecycle authority',
  };
}

export { DEFAULT_MAX_FILES };
