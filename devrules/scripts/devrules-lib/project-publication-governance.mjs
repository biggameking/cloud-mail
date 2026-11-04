import fs from 'node:fs/promises';
import path from 'node:path';

import { pathExists, readText, writeTextIfChanged } from './fs-actions.mjs';
import { runGit } from './git-repository.mjs';
import { loadRepoConfig } from './repo-config.mjs';

export const LOCAL_ONLY_IGNORE_RULES = ['/devrules/', '.env.local'];
// A private project keeps its own devrules material (memory, Debug cases,
// configuration and local routes) in its own Git history; the projected
// template runtime and device-local records stay ignored. Git cannot re-include
// a child of an excluded directory, so the runtime is excluded as
// `/devrules/*`, never `/devrules/`. Public repositories keep ignoring all of it.
export const PRIVATE_PROJECT_IGNORE_RULES = Object.freeze([
  '/devrules/*',
  '!/devrules/memory/',
  '/devrules/memory/interaction-log.md',
  '/devrules/memory/*.local.*',
  '!/devrules/debug/',
  '!/devrules/config.json',
  '!/devrules/manifest.json',
  '!/devrules/registry/',
  '!/devrules/project-directory-contract.extend.json',
  '!/devrules/hooks/',
  '/devrules/hooks/*',
  '!/devrules/hooks/hooks.local.json',
  '.env.local',
]);
const PROJECT_OWNED_DEVRULES_PATHS = Object.freeze([
  'devrules/memory/',
  'devrules/debug/',
  'devrules/registry/',
  'devrules/config.json',
  'devrules/manifest.json',
  'devrules/project-directory-contract.extend.json',
  'devrules/hooks/hooks.local.json',
]);
// Regenerated per device or task-local: never project history, even when the
// template sync does not list them.
const DEVICE_OR_TASK_LOCAL = Object.freeze([
  /^\.template-sync\.json/,
  /^runtime\//,
  /^reports\//,
  /^project-directory-contract\.(?:json|md)$/,
  /^project-directory-migration-plan\.json$/,
  /^ui-[a-z-]+-input\.json$/,
  /^memory\/interaction-log\.md$/,
  /\.local\./,
  /(?:^|\/)__pycache__\//,
  /\.bak$/,
  /(?:^|\/)\.DS_Store$/,
  // Retired template catalog roots that older syncs left behind.
  /^design-styles\//,
  /^experience-packs\//,
]);
// Probe paths that must stay out of Git versus remain trackable under the
// private policy. They name files, so they need not exist to be evaluated.
const PRIVATE_IGNORED_PROBES = Object.freeze([
  'devrules/.devrules-ignore-probe',
  'devrules/reports/ui/task-contract.json',
  'devrules/memory/interaction-log.md',
  'devrules/memory/device.local.json',
  'devrules/hooks/hooks.json',
  '.env.local',
]);
const PRIVATE_TRACKED_PROBES = Object.freeze([
  'devrules/manifest.json',
  'devrules/registry/developer-account-records/example.json',
  'devrules/memory/lessons.md',
  'devrules/memory/project-truth.md',
  'devrules/debug/index.json',
  'devrules/config.json',
  'devrules/hooks/hooks.local.json',
]);
const GENERATED_IGNORE_HEADER = '# devrules device-local state and credentials';
const GENERATED_RULES = new Set([...LOCAL_ONLY_IGNORE_RULES, ...PRIVATE_PROJECT_IGNORE_RULES]);
export const OPEN_SOURCE_REQUIRED_FILES = [
  'README.md',
  'LICENSE',
  'docs/SECURITY.md',
  'docs/CONTRIBUTING.md',
  'docs/CODE_OF_CONDUCT.md',
  'docs/CHANGELOG.md',
];

const CJK_PATTERN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u;
const PRIVATE_PATH_PATTERN = /(?:\/Users\/[^/\s]+|\/home\/[^/\s]+|[A-Za-z]:\\Users\\[^\\\s]+)/;
const SECRET_ASSIGNMENT_PATTERN = /(?:^|[\s"'`])(?:GH|GITHUB|OPENAI|AWS|AZURE|GOOGLE|SUPABASE|CLOUDFLARE)_[A-Z0-9_]*(?:TOKEN|SECRET|KEY|PASSWORD)\s*[:=]\s*['"]?(?!<|your-|example|replace|$)[A-Za-z0-9_./+=-]{12,}/im;

function normalizedLines(content) {
  return String(content || '').split(/\r?\n/).map((line) => line.trim());
}

export function hasIgnoreRule(content, rule) {
  const wanted = rule.replace(/^\.\//, '');
  return normalizedLines(content)
    .filter((line) => line && !line.startsWith('#'))
    .some((line) => line.replace(/^\.\//, '') === wanted);
}

function ignoreProbe(rule) {
  return rule === '/devrules/' ? 'devrules/.devrules-ignore-probe' : rule.replace(/^\//, '');
}

async function isEffectivelyIgnored(repoPath, rule) {
  const result = await runGit(repoPath, [
    'check-ignore',
    '--no-index',
    '--quiet',
    '--',
    ignoreProbe(rule),
  ], { allowFailure: true });
  return result.ok;
}

function isProjectOwnedDevrulesPath(file) {
  return PROJECT_OWNED_DEVRULES_PATHS.some((owned) => (owned.endsWith('/') ? file.startsWith(owned) : file === owned));
}

async function readTemplateSyncState(repoPath) {
  try {
    const state = JSON.parse(await readText(path.join(repoPath, 'devrules', '.template-sync.json'), ''));
    return state && typeof state === 'object' ? state : null;
  } catch {
    return null;
  }
}

function templateManagedPaths(state) {
  return new Set([...Object.keys(state?.files || {}), ...Object.keys(state?.removedFiles || {})]);
}

// A tracked instance means the projected template runtime is in Git. A project
// that tracks only files it owns or authored is not a tracked instance. With a
// sync record, runtime means a template-managed path; without one, anything
// outside the project-owned paths.
async function hasTrackedDevrulesInstance(repoPath) {
  const result = await runGit(repoPath, ['ls-files', '--', 'devrules'], { allowFailure: true });
  if (!result.ok) return false;
  const tracked = String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const state = await readTemplateSyncState(repoPath);
  if (state) {
    const managed = templateManagedPaths(state);
    return tracked.some((file) => managed.has(file.slice('devrules/'.length)));
  }
  return tracked.some((file) => !isProjectOwnedDevrulesPath(file));
}

// Files a project authored inside template folders (its own rules, workflows,
// scripts): not template-managed, not project-owned roots, not device-local.
async function projectAuthoredDevrulesFiles(repoPath) {
  const state = await readTemplateSyncState(repoPath);
  if (!state) return [];
  const managed = templateManagedPaths(state);
  const root = path.join(repoPath, 'devrules');
  const found = [];
  async function walk(directory) {
    let entries = [];
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (!DEVICE_OR_TASK_LOCAL.some((pattern) => pattern.test(`${relative}/`))) await walk(absolute);
        continue;
      }
      if (!entry.isFile() || managed.has(relative)) continue;
      if (isProjectOwnedDevrulesPath(`devrules/${relative}`)) continue;
      if (DEVICE_OR_TASK_LOCAL.some((pattern) => pattern.test(relative))) continue;
      found.push(relative);
    }
  }
  await walk(root);
  return found.sort();
}

// Git cannot re-include a file under an excluded directory, so each authored
// file needs its parent chain re-included and the siblings excluded again.
function authoredExceptionRules(files) {
  const rules = [];
  // Never repeat a base rule: a repeated `/devrules/hooks/*` after the base
  // `!/devrules/hooks/hooks.local.json` would hide that file again.
  const seen = new Set(PRIVATE_PROJECT_IGNORE_RULES);
  const add = (rule) => { if (!seen.has(rule)) { seen.add(rule); rules.push(rule); } };
  for (const file of files) {
    const parts = file.split('/');
    for (let depth = 1; depth < parts.length; depth += 1) {
      const directory = parts.slice(0, depth).join('/');
      add(`!/devrules/${directory}/`);
      add(`/devrules/${directory}/*`);
    }
    add(`!/devrules/${file}`);
  }
  return rules;
}

async function ignoredProbes(repoPath, probes) {
  const results = await Promise.all(probes.map(async (probe) => {
    const result = await runGit(repoPath, ['check-ignore', '--no-index', '--quiet', '--', probe], { allowFailure: true });
    return result.ok;
  }));
  return probes.filter((_, index) => results[index]);
}

async function privateProjectPolicyIssues(repoPath) {
  const ignored = new Set(await ignoredProbes(repoPath, [...PRIVATE_IGNORED_PROBES, ...PRIVATE_TRACKED_PROBES]));
  return {
    exposed: PRIVATE_IGNORED_PROBES.filter((probe) => !ignored.has(probe)),
    hidden: PRIVATE_TRACKED_PROBES.filter((probe) => ignored.has(probe)),
  };
}

// Remove only blocks this module generated: the header followed by lines that
// are all devrules-generated rules. User-authored lines are never rewritten.
function removeGeneratedIgnoreBlocks(content) {
  const lines = String(content || '').split('\n');
  const kept = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() !== GENERATED_IGNORE_HEADER) { kept.push(lines[index]); continue; }
    let end = index + 1;
    while (end < lines.length && (GENERATED_RULES.has(lines[end].trim()) || /^!?\/devrules\/[^\s]+$/.test(lines[end].trim()))) end += 1;
    if (end === index + 1) { kept.push(lines[index]); continue; }
    index = end - 1;
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n');
}

function removeGeneratedDevrulesIgnore(content) {
  const withRuleRemoved = String(content || '').replace(
    `${GENERATED_IGNORE_HEADER}\n/devrules/\n`,
    `${GENERATED_IGNORE_HEADER}\n`,
  );
  return withRuleRemoved
    .replace(`${GENERATED_IGNORE_HEADER}\n\n`, '')
    .replace(/\n{3,}/g, '\n\n');
}

async function ensurePrivateProjectIgnorePolicy(repoPath, ignorePath, current, apply, actions) {
  const authored = authoredExceptionRules(await projectAuthoredDevrulesFiles(repoPath));
  const block = [GENERATED_IGNORE_HEADER, ...PRIVATE_PROJECT_IGNORE_RULES, ...authored, ''].join('\n');
  const alreadyCurrent = current.includes(block);
  let changed = false;
  if (alreadyCurrent) {
    actions.push({ action: 'skip', path: ignorePath, reason: 'private devrules ignore policy is current' });
  } else {
    const withoutGenerated = removeGeneratedIgnoreBlocks(current).replace(/\n+$/, '');
    changed = await writeTextIfChanged(
      ignorePath,
      `${withoutGenerated}${withoutGenerated ? '\n\n' : ''}${block}`,
      apply,
      actions,
      'track project-owned devrules memory, Debug cases and configuration; ignore the template runtime',
    );
  }
  if (!alreadyCurrent && !apply && hasIgnoreRule(removeGeneratedIgnoreBlocks(current), '/devrules/')) {
    actions.push({
      action: 'review',
      path: ignorePath,
      reason: 'a project-authored blanket /devrules/ rule will keep hiding devrules/memory after this write; replace it with the generated /devrules/* block',
    });
  }
  if (alreadyCurrent || apply) {
    const { exposed, hidden } = await privateProjectPolicyIssues(repoPath);
    if (hidden.length || exposed.length) {
      actions.push({
        action: 'review',
        path: ignorePath,
        reason: `a project-authored ignore rule overrides the devrules policy (hidden: ${hidden.join(', ') || 'none'}; exposed: ${exposed.join(', ') || 'none'}); replace a blanket /devrules/ line with the generated /devrules/* block`,
      });
    }
  }
  return changed;
}

export async function ensureProjectLocalIgnorePolicy(repoPath, apply, actions, config = null) {
  const ignorePath = path.join(repoPath, '.gitignore');
  const current = await readText(ignorePath, '');
  const trackedDevrules = await hasTrackedDevrulesInstance(repoPath);
  const effectiveConfig = config || (await loadRepoConfig(repoPath)).config;
  const publicRepository = expectedRepositoryVisibility(effectiveConfig) === 'public';
  if (!publicRepository && !trackedDevrules) {
    return ensurePrivateProjectIgnorePolicy(repoPath, ignorePath, current, apply, actions);
  }
  const ignoreDevrules = publicRepository;
  const normalizedCurrent = trackedDevrules && !publicRepository
    ? removeGeneratedDevrulesIgnore(current)
    : current;
  const requiredRules = ignoreDevrules ? LOCAL_ONLY_IGNORE_RULES : ['.env.local'];
  const ignored = await Promise.all(requiredRules.map((rule) => isEffectivelyIgnored(repoPath, rule)));
  const missing = requiredRules.filter((rule, index) => !ignored[index] && !hasIgnoreRule(normalizedCurrent, rule));
  if (normalizedCurrent !== current && !missing.length) {
    return writeTextIfChanged(
      ignorePath,
      normalizedCurrent,
      apply,
      actions,
      'stop blanket-ignoring an existing tracked devrules instance',
    );
  }
  if (!missing.length) {
    actions.push({ action: 'skip', path: ignorePath, reason: 'project-local devrules and environment files are already ignored' });
    return false;
  }
  const prefix = normalizedCurrent && !normalizedCurrent.endsWith('\n') ? `${normalizedCurrent}\n` : normalizedCurrent;
  const section = [
    GENERATED_IGNORE_HEADER,
    ...missing,
    '',
  ].join('\n');
  return writeTextIfChanged(
    ignorePath,
    `${prefix}${prefix ? '\n' : ''}${section}`,
    apply,
    actions,
    'ignore device-local devrules state and local credentials',
  );
}

async function trackedMarkdownFiles(repoPath) {
  const result = await runGit(repoPath, ['ls-files', '-z', '--', '*.md', '*.mdx'], {
    allowFailure: true,
    trimOutput: false,
  });
  if (!result.ok) return [];
  return String(result.stdout || '').split('\0').filter(Boolean)
    .filter((file) => !file.startsWith('devrules/'));
}

async function auditOpenSourceDocumentation(repoPath) {
  const issues = [];
  for (const relativePath of OPEN_SOURCE_REQUIRED_FILES) {
    if (!(await pathExists(path.join(repoPath, relativePath)))) {
      issues.push({
        severity: 'error',
        message: `Open-source publication requires ${relativePath}.`,
      });
    }
  }
  for (const relativePath of await trackedMarkdownFiles(repoPath)) {
    const content = await readText(path.join(repoPath, relativePath), '');
    if (CJK_PATTERN.test(content)) {
      issues.push({
        severity: 'error',
        message: `Open-source project documentation must use English, but ${relativePath} contains CJK text.`,
      });
    }
    if (PRIVATE_PATH_PATTERN.test(content)) {
      issues.push({
        severity: 'error',
        message: `Open-source documentation contains a device-private absolute path: ${relativePath}.`,
      });
    }
    if (SECRET_ASSIGNMENT_PATTERN.test(content)) {
      issues.push({
        severity: 'error',
        message: `Open-source documentation may contain an assigned secret value: ${relativePath}.`,
      });
    }
  }
  return issues;
}

export async function auditProjectPublication(repoPath, config) {
  const issues = [];
  const ignoreContent = await readText(path.join(repoPath, '.gitignore'), '');
  const trackedDevrules = await hasTrackedDevrulesInstance(repoPath);
  const publicRepository = expectedRepositoryVisibility(config) === 'public';
  if (!publicRepository && !trackedDevrules) {
    const { exposed, hidden } = await privateProjectPolicyIssues(repoPath);
    for (const probe of hidden) {
      issues.push({
        severity: 'error',
        message: `Project-owned devrules path ${probe} is ignored; private projects keep their devrules memory, Debug cases and configuration in Git (replace a blanket /devrules/ rule with /devrules/* plus the generated exceptions).`,
      });
    }
    for (const probe of exposed) {
      issues.push({
        severity: 'error',
        message: `Device-local or template-runtime path ${probe} must be declared in .gitignore.`,
      });
    }
  }
  const requiredRules = publicRepository ? LOCAL_ONLY_IGNORE_RULES : ['.env.local'];
  for (const rule of requiredRules) {
    if (!hasIgnoreRule(ignoreContent, rule) && !(await isEffectivelyIgnored(repoPath, rule))) {
      issues.push({
        severity: 'error',
        message: `Project-local path ${rule} must be declared in .gitignore.`,
      });
    }
  }
  if (publicRepository && trackedDevrules) {
    issues.push({
      severity: 'error',
      message: 'A public repository must not track a project-local devrules instance; migrate it out of the Git index before public publication.',
    });
  } else if (trackedDevrules && await isEffectivelyIgnored(repoPath, '/devrules/')) {
    issues.push({
      severity: 'error',
      message: 'A tracked devrules instance must not blanket-ignore /devrules/ because new managed files would be hidden from Git.',
    });
  }
  if (config.publication.standard === 'open-source') {
    issues.push(...await auditOpenSourceDocumentation(repoPath));
  }
  return issues;
}

export function expectedRepositoryVisibility(config) {
  return config?.publication?.visibility === 'public' ? 'public' : 'private';
}
