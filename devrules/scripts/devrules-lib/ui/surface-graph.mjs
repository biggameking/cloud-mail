import path from 'node:path';
import { describeSurfaceFile } from '../product-surface/identity.mjs';
import {
  collectFiles,
  contentDigest,
  normalizeRelPath,
  readFileRetry,
  resolveRepoPath,
  resolveSafeRepoPath,
  safeStat,
  stableHash,
  stableJson,
  uniqueStrings,
} from './support.mjs';
import { discoverUiProject } from './config.mjs';
import { buildNodes, buildEdges, validateTopology } from './surface-topology.mjs';
import {
  refineSurfaceDescriptor,
} from './surface-inference.mjs';

export async function buildProductSurfaceGraph(repoPath, config) {
  const discovery = await discoverUiProject(repoPath, config);
  if (config.platforms.length) discovery.platforms = config.platforms;
  if (config.frameworks.length) discovery.frameworks = config.frameworks;
  const sourcePatterns = config.sourceGlobs.length
    ? config.sourceGlobs
    : await defaultSourcePatterns(repoPath, config);
  const collected = await collectFiles(repoPath, {
    includePatterns: sourcePatterns,
    excludePatterns: config.excludePatterns,
    extensions: config.sourceExtensions,
    maxFiles: config.maxFiles,
    limitLabel: 'ui.maxFiles',
  });
  const issues = collected.issues.map((issue) => ({
    ...issue,
    level: scanIssueLevel(issue.code),
    protectedClaim: 'complete product-surface scan',
  }));
  const files = [];
  for (const relPath of collected.files) {
    const absolutePath = resolveRepoPath(repoPath, relPath, 'ui source path');
    const stat = await safeStat(absolutePath);
    if (!stat) {
      issues.push({
        code: 'source_file_disappeared',
        level: 'blocker',
        path: relPath,
        message: 'UI source file disappeared during the scan.',
        protectedClaim: 'complete product-surface scan',
      });
      continue;
    }
    if (stat.size > config.maxFileBytes) {
      issues.push({
        code: 'source_file_too_large',
        level: 'blocker',
        path: relPath,
        bytes: stat.size,
        limit: config.maxFileBytes,
        message: 'UI source file was not scanned because it exceeds ui.maxFileBytes.',
        protectedClaim: 'complete product-surface scan',
      });
      continue;
    }
    const text = await readFileRetry(absolutePath);
    const descriptor = refineSurfaceDescriptor(relPath, text, describeSurfaceFile(relPath));
    files.push({
      path: relPath,
      bytes: stat.size,
      digest: `sha256:${stableHash(text)}`,
      text,
      ...descriptor,
    });
  }

  const authority = await readAuthority(repoPath, config.authority, issues);
  const surfaceFiles = files.filter(isProductSurfaceFile);
  const nodes = buildNodes(surfaceFiles, config, discovery);
  const edges = buildEdges(nodes, surfaceFiles);
  const topologyIssues = validateTopology(nodes);
  issues.push(...topologyIssues);
  const publicFiles = files.map(({ text, ...file }) => file);
  const publicNodes = nodes.map(publicNode);
  const graphPayload = {
    sourceDigest: contentDigest(publicFiles.map((file) => ({ path: file.path, digest: file.digest }))),
    authorityDigest: authority.digest,
    nodes: publicNodes,
    edges,
  };
  const graph = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    repoName: path.basename(repoPath),
    platforms: discovery.platforms,
    frameworks: discovery.frameworks,
    sourcePatterns,
    authority: {
      mode: config.authority.mode,
      activationStatus: config.authority.status,
      scope: config.authority.scope,
      paths: authority.paths,
      digest: authority.digest,
      approvedAssets: config.authority.approvedAssets,
      tokenPaths: config.authority.tokenPaths,
      componentPaths: config.authority.componentPaths,
      archivePaths: config.authority.archivePaths,
      precedence: config.authority.precedence,
      status: config.authority.status === 'active'
        ? config.authority.mode === 'project_native' ? 'project_native_active' : 'devrules_floor_active'
        : 'unresolved',
    },
    sourceDigest: graphPayload.sourceDigest,
    surfaceDigest: `sha256:${stableHash(stableJson({
      nodes: publicNodes.map(digestNode),
      edges,
    }))}`,
    files: publicFiles,
    nodes: publicNodes,
    edges,
    issues: sortGraphIssues(issues),
    summary: summarize(publicNodes, edges, issues),
  };
  return { graph, sourceFiles: files, discovery };
}

async function defaultSourcePatterns(repoPath, config) {
  const roots = [];
  for (const candidate of config.sourceRoots) {
    const stat = await safeStat(path.join(repoPath, candidate));
    if (stat) roots.push(normalizeRelPath(candidate).replace(/\/+$/, ''));
  }
  const extensionPattern = `{${config.sourceExtensions.map((item) => item.replace(/^\./, '')).join(',')}}`;
  if (!roots.length) return [`**/*.${extensionPattern}`];
  return roots.map((root) => path.posix.extname(root) ? root : `${root}/**/*.${extensionPattern}`);
}

function isProductSurfaceFile(file) {
  if (file.surfaceKind === 'support') return false;
  if (file.surfaceKind !== 'module') return true;
  if (/\.(?:css|scss|sass|less)$/i.test(file.path)) return false;
  return (
    /(?:<\w+|View\b|body\s*:|@Composable\b|Widget\s+build\b)/.test(file.text)
    && /\b(?:Button|Text|Label|Image|Form|List|Navigation|View|Scaffold|Column|Row|Widget)\b|<[a-z]/.test(file.text)
  );
}

async function readAuthority(repoPath, authorityBinding, issues) {
  const entries = [];
  for (const relPath of authorityBinding.paths) {
    const absolutePath = await resolveSafeRepoPath(repoPath, relPath, 'ui authority path');
    const stat = await safeStat(absolutePath);
    if (!stat) {
      issues.push({
        code: 'missing_authority_path',
        level: 'blocker',
        path: relPath,
        message: 'Configured project-native design authority does not exist.',
      });
      continue;
    }
    if (stat.isFile()) {
      entries.push({ path: relPath, digest: `sha256:${stableHash(await readFileRetry(absolutePath))}` });
      continue;
    }
    if (stat.isDirectory()) {
      const nested = await collectFiles(repoPath, {
        includePatterns: [`${relPath.replace(/\/+$/, '')}/**/*`],
        excludePatterns: [],
        maxFiles: 5000,
        limitLabel: 'ui authority file limit',
      });
      for (const issue of nested.issues) {
        issues.push({ ...issue, level: scanIssueLevel(issue.code), protectedClaim: 'current design authority digest' });
      }
      for (const file of nested.files) {
        const nestedAbsolute = await resolveSafeRepoPath(repoPath, file, 'ui authority file');
        entries.push({ path: file, digest: `sha256:${stableHash(await readFileRetry(nestedAbsolute))}` });
      }
    }
  }
  entries.sort((left, right) => left.path.localeCompare(right.path));
  return {
    paths: entries.map((entry) => entry.path),
    digest: contentDigest({
      mode: authorityBinding.mode,
      status: authorityBinding.status,
      scope: authorityBinding.scope,
      entries,
      approvedAssets: authorityBinding.approvedAssets,
      tokenPaths: authorityBinding.tokenPaths,
      componentPaths: authorityBinding.componentPaths,
      archivePaths: authorityBinding.archivePaths,
      precedence: authorityBinding.precedence,
    }),
  };
}

function scanIssueLevel(code) {
  return ['unreadable_directory', 'scan_file_limit_exceeded'].includes(code) ? 'blocker' : 'review';
}

function publicNode(node) {
  const copy = { ...node };
  delete copy.text;
  return copy;
}

function digestNode(node) {
  return {
    id: node.id,
    kind: node.kind,
    route: node.route,
    parentId: node.parentId,
    parentBasis: node.parentBasis,
    sourcePaths: node.sourcePaths,
    states: node.states,
    primaryTask: node.primaryTask,
    primaryActions: node.primaryActions,
    regions: node.regions,
    componentIds: node.componentIds,
    platforms: node.platforms,
  };
}

function summarize(nodes, edges, issues) {
  return {
    surfaces: nodes.filter((node) => node.id !== 'product.root').length,
    routes: nodes.filter((node) => ['route', 'screen'].includes(node.kind)).length,
    components: nodes.filter((node) => node.kind === 'component').length,
    states: uniqueStrings(nodes.flatMap((node) => node.states)).length,
    edges: edges.length,
    blockers: issues.filter((issue) => issue.level === 'blocker').length,
    reviews: issues.filter((issue) => issue.level === 'review').length,
  };
}

function sortGraphIssues(issues) {
  return issues.sort((left, right) => (
    String(left.level).localeCompare(String(right.level))
    || String(left.code).localeCompare(String(right.code))
    || String(left.path || '').localeCompare(String(right.path || ''))
    || String(left.surfaceId || '').localeCompare(String(right.surfaceId || ''))
  ));
}
