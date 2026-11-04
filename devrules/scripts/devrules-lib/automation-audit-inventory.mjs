import fs from 'node:fs/promises';
import path from 'node:path';

import { pathExists, readText } from './fs-actions.mjs';

export const PROFILE_TASKS = ['Install', 'Dev', 'Test', 'Build', 'Lint'];
export const VERIFICATION_TASKS = new Set(['test', 'build', 'lint', 'typecheck', 'check', 'verify']);

const TASK_FILE_CANDIDATES = [
  'Makefile',
  'makefile',
  'justfile',
  'Justfile',
  'Taskfile.yml',
  'Taskfile.yaml',
  'mise.toml',
  '.mise.toml',
  '.pre-commit-config.yaml',
  'lefthook.yml',
  'project.yml',
  'Package.swift',
  'Cargo.toml',
  'pyproject.toml',
  'go.mod',
];
const SCRIPT_SOURCE_LIMIT = 256 * 1024;
const COMMAND_CANDIDATE_LIMIT = 8;
const UNPROVEN_SCRIPT_LIMIT = 25;
const SCRIPT_DIRECTORY_CANDIDATES = ['scripts', 'script'];
const EXECUTABLE_SCRIPT_PATTERN = /\.(?:mjs|cjs|js|ts|mts|cts|sh|py|rb|ps1)$/i;
const TEST_SCRIPT_PATTERN = /(?:^|[._-])(?:test|tests|spec|selftest)(?:[._-]|$)/i;
const OPERATION_SCRIPT_PATTERN = /(?:^|[._-])(?:apply|backfill|bootstrap|cleanup|configure|deploy|import|init|install|issue|migrate|publish|put|reconcile|release|restore|seed|setup|sync|upload)(?:[._-]|$)/i;
const EVIDENCE_SCRIPT_PATTERN = /(?:^|[._-])(?:audit|check|gate|preflight|readiness|report|validate|verify)(?:[._-]|$)/i;
const MUTATING_SCRIPT_NAME_PATTERN = /(?:^|[._-])(?:apply|backfill|bootstrap|configure|deploy|install|migrate|publish|put|restore|seed|setup|sync|upload)(?:[._-]|$)/i;
const PLACEHOLDER_PATTERN = /^(?:todo|tbd|unknown|unset|fill(?:\s+me)?|-)$/i;
const NOT_APPLICABLE_PATTERN = /^(?:n\/?a|not applicable|none|无|不适用)$/i;

function normalizeCell(value) {
  return String(value || '')
    .trim()
    .replace(/^`+|`+$/g, '')
    .trim();
}

export function normalizedTaskName(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
}

export function taskCapability(value) {
  const raw = String(value || '').trim().toLowerCase();
  const normalized = normalizedTaskName(raw);
  const tokens = raw
    .replace(/\.[a-z0-9]+$/i, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  for (const capability of VERIFICATION_TASKS) {
    if (
      normalized === capability
      || tokens.includes(capability)
      || new RegExp(`^${capability}(?:[:_-]|$)`).test(raw)
    ) {
      return capability;
    }
  }
  if (tokens.some((token) => /^(unit|integration|e2e|uitest|selftests?|tests)$/.test(token))) return 'test';
  if (tokens.some((token) => /^(compile|archive)$/.test(token))) return 'build';
  return '';
}

function profileTask(value) {
  const normalized = normalizedTaskName(value);
  if (normalized === 'install' || normalized === 'bootstrap' || normalized === 'setup') return 'install';
  if (['dev', 'develop', 'serve', 'start', 'preview'].includes(normalized)) return 'dev';
  return taskCapability(value);
}

export async function projectLayout(repoPath) {
  const sharedTemplate = (await pathExists(path.join(repoPath, 'always-readme.md')))
    && (await pathExists(path.join(repoPath, 'rules', 'workflow-management.md')))
    && (await pathExists(path.join(repoPath, 'scripts', 'devrules.mjs')))
    && !(await pathExists(path.join(repoPath, 'devrules', 'always-readme.md')));
  const devrulesRoot = sharedTemplate ? repoPath : path.join(repoPath, 'devrules');
  const memoryRoot = path.join(devrulesRoot, 'memory');
  // The shared-template source keeps its own profile in tracked private
  // records; its legacy memory/project-profile.md path is ignored per device.
  const profilePath = sharedTemplate
    ? path.join(repoPath, 'personal-records', 'source-project-profile.md')
    : path.join(memoryRoot, 'project-profile.md');
  const hasAlways = await pathExists(path.join(devrulesRoot, 'always-readme.md'));
  const hasManifest = sharedTemplate || await pathExists(path.join(devrulesRoot, 'manifest.json'));
  return {
    repoPath,
    sharedTemplate,
    devrulesRoot,
    memoryRoot,
    profilePath,
    adopted: hasAlways && hasManifest,
    incomplete: hasAlways !== hasManifest,
  };
}

export function parseProfileCommands(content) {
  const recorded = {};
  const declared = [];
  const notApplicable = [];
  for (const line of String(content || '').split(/\r?\n/)) {
    const match = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|/);
    if (!match) continue;
    const task = PROFILE_TASKS.find((item) => item.toLowerCase() === match[1].trim().toLowerCase());
    if (!task) continue;
    const key = task.toLowerCase();
    const command = normalizeCell(match[2]);
    if (!command || PLACEHOLDER_PATTERN.test(command)) continue;
    declared.push(key);
    if (NOT_APPLICABLE_PATTERN.test(command)) {
      notApplicable.push(key);
    } else {
      recorded[key] = command;
    }
  }
  const missing = PROFILE_TASKS
    .map((item) => item.toLowerCase())
    .filter((task) => !declared.includes(task));
  return {
    recorded,
    declared: [...new Set(declared)].sort(),
    notApplicable: [...new Set(notApplicable)].sort(),
    missing,
  };
}

async function readPackageAutomation(repoPath) {
  const packagePath = path.join(repoPath, 'package.json');
  if (!(await pathExists(packagePath))) {
    return { present: false, valid: true, scripts: {}, path: '', manager: '' };
  }
  let manager = 'npm';
  if (await pathExists(path.join(repoPath, 'pnpm-lock.yaml'))) manager = 'pnpm';
  else if (await pathExists(path.join(repoPath, 'yarn.lock'))) manager = 'yarn';
  else if (
    await pathExists(path.join(repoPath, 'bun.lock'))
    || await pathExists(path.join(repoPath, 'bun.lockb'))
  ) manager = 'bun';
  try {
    const parsed = JSON.parse(await fs.readFile(packagePath, 'utf8'));
    const scripts = parsed?.scripts && typeof parsed.scripts === 'object'
      ? Object.fromEntries(Object.entries(parsed.scripts)
        .filter(([, value]) => typeof value === 'string' && value.trim())
        .map(([key, value]) => [String(key), String(value)]))
      : {};
    return { present: true, valid: true, scripts, path: packagePath, manager };
  } catch {
    return { present: true, valid: false, scripts: {}, path: packagePath, manager };
  }
}

async function readBoundedSource(filePath) {
  let handle;
  try {
    handle = await fs.open(filePath, 'r');
    const stat = await handle.stat();
    const bytes = Math.min(stat.size, SCRIPT_SOURCE_LIMIT);
    const buffer = Buffer.alloc(bytes);
    await handle.read(buffer, 0, bytes, 0);
    return {
      text: buffer.toString('utf8'),
      truncated: stat.size > SCRIPT_SOURCE_LIMIT,
    };
  } catch {
    return { text: '', truncated: false };
  } finally {
    await handle?.close();
  }
}

function scriptCommand(name, directory = 'scripts') {
  const relative = `${directory}/${name}`;
  if (/\.(?:mjs|cjs|js)$/i.test(name)) return `node ${relative}`;
  if (/\.sh$/i.test(name)) return `bash ${relative}`;
  if (/\.py$/i.test(name)) return `python3 ${relative}`;
  if (/\.rb$/i.test(name)) return `ruby ${relative}`;
  return relative;
}

function hasExternalEffectSignal(text) {
  const source = String(text || '');
  return [
    /\bfetch\s*\(/i,
    /\b(?:axios|got|request|requests)\s*\.\s*(?:get|post|put|patch|delete|request)\s*\(/i,
    /\b(?:https?|ftp)\s*\.\s*request\s*\(/i,
    /\b(?:exec|execFile|execFileSync|spawn|spawnSync|system|popen|Popen)\s*\(/i,
    /\b(?:upload|deploy|publish)\s*\(/i,
    /^\s*(?:curl|wget|scp|rsync|ssh|gh|wrangler|vercel|netlify|firebase|gcloud|aws|xcrun|altool|notarytool)\b/im,
    /\b(?:exec|execFile|execFileSync|spawn|spawnSync|system)\s*\([^\n)]*['"](?:curl|wget|scp|rsync|ssh|gh|wrangler|vercel|netlify|firebase|gcloud|aws|xcrun|altool|notarytool)['"]/i,
    /^\s*git\s+(?:push|tag)\b/im,
  ].some((pattern) => pattern.test(source));
}

function hasUnboundedExternalEffectSignal(text) {
  const source = String(text || '');
  return [
    /\bfetch\s*\(/i,
    /\b(?:axios|got|request|requests)\s*\.\s*(?:get|post|put|patch|delete|request)\s*\(/i,
    /\b(?:https?|ftp)\s*\.\s*request\s*\(/i,
    /\b(?:upload|deploy|publish)\s*\(/i,
    /^\s*(?:curl|wget|scp|rsync|ssh|gh|wrangler|vercel|netlify|firebase|gcloud|aws|xcrun|altool|notarytool)\b/im,
    /\b(?:exec|execFile|execFileSync|spawn|spawnSync|system)\s*\([^\n)]*['"](?:curl|wget|scp|rsync|ssh|gh|wrangler|vercel|netlify|firebase|gcloud|aws|xcrun|altool|notarytool)['"]/i,
    /^\s*git\s+(?:push|tag)\b/im,
  ].some((pattern) => pattern.test(source));
}

function hasLocalWriteSignal(text) {
  const source = String(text || '');
  return [
    /writeFile|appendFile|copyFile|rename\(|unlink\(|\brm\(|writeText\(|mkdir\(/i,
    /^\s*(?:mkdir|touch|cp|mv|rm|install|chmod)\s+/im,
    /^\s*(?:cat|printf|echo)\b[^\n]*>\s*/im,
    /^\s*>\s*(?:["'$A-Za-z0-9_./$({])/m,
    /^\s*tee\s+/im,
  ].some((pattern) => pattern.test(source));
}

function hasMachineReadableContract(text, name = '') {
  const source = String(text || '');
  if (/\bautomation_json_reexec\b|release_automation_contract\.sh/i.test(source)) return true;
  if (/--json\b|JSON\.stringify|recordType|schemaVersion/i.test(source)) return true;
  const jsonOutput = /\b(?:output|report|result)(?:_?(?:dir|path|file|json_path))?\b[^\n]*\.json\b/i.test(source)
    || /--(?:output|report|result)(?:-path|-file)?\s+[^\n]*\.json\b/i.test(source);
  return jsonOutput && EVIDENCE_SCRIPT_PATTERN.test(String(name || ''));
}

function hasEvidenceReportSignal(name, text) {
  const source = String(text || '');
  const reportOutput = /\b(?:REPORT|LOG|OUTPUT|RESULT)(?:_?(?:DIR|PATH|FILE|JSON_PATH))?\b|reports?[\\/]/i.test(source);
  return EVIDENCE_SCRIPT_PATTERN.test(String(name || ''))
    && reportOutput
    && !MUTATING_SCRIPT_NAME_PATTERN.test(String(name || ''))
    && !hasUnboundedExternalEffectSignal(source);
}

function isLibraryModule(source) {
  const text = String(source?.text || '');
  const exportsSymbols = /(^|\n)\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|type|interface)\b/m.test(text)
    || /(^|\n)\s*export\s*\{/m.test(text)
    || /\bmodule\.exports\s*=/.test(text)
    || /\bexports\.[A-Za-z_$][\w$]*\s*=/.test(text);
  const executableBoundary = /^#!.*\n/m.test(text)
    || /(^|\n)(?:const|let|var)\s+[^=\n]+\s*=\s*process\.argv\b/m.test(text)
    || /(^|\n)process\.argv\b/m.test(text)
    || /\bprocess\.exitCode\b/.test(text)
    || /\bimport\.meta\.main\b/.test(text)
    || /\bif\s*\(\s*require\.main\s*===\s*module\s*\)/.test(text)
    || /(^|\n)\s*(?:await\s+)?main\s*\(\s*\)\s*;?\s*$/m.test(text);
  return exportsSymbols && !executableBoundary;
}

function scriptContract(name, source, directory = 'scripts') {
  const text = source.text;
  const libraryModule = isLibraryModule(source);
  const signals = {
    explicitApplyGate: /--apply\b|options(?:\.|\[['"])apply|apply\s*===\s*true/i.test(text),
    dryRun: /--dry-run\b|dryRun|dry-run|apply\s*===\s*false/i.test(text),
    idempotency: /idempoten|already current|skip(?:ped)? existing|existing.*skip|dedup|fingerprint|expectedAfter/i.test(text),
    recovery: /checkpoint|resume|reconcil|rollback|atomic|transaction|quarantin/i.test(text),
    cleanup: /\bfinally\b|cleanup|rollback|remove.*partial|orphan/i.test(text),
    machineReadable: hasMachineReadableContract(text, name),
    libraryModule,
    localWrite: hasLocalWriteSignal(text),
    externalEffect: hasExternalEffectSignal(text),
    unboundedExternalEffect: hasUnboundedExternalEffectSignal(text),
    containedWorkspace: /\bmkdtemp(?:Sync)?\s*\(|\bmktemp\b/i.test(text)
      && /\b(?:finally|rmSync|rm\s+-rf|cleanup)\b/i.test(text),
    evidenceReport: hasEvidenceReportSignal(name, text),
  };
  const effectful = signals.localWrite || signals.externalEffect;
  return {
    name,
    command: scriptCommand(name, directory),
    truncated: source.truncated,
    capabilities: [...new Set([profileTask(name)].filter(Boolean))],
    effect: signals.externalEffect ? 'external-possible' : signals.localWrite ? 'local-write' : 'none-observed',
    operationalCandidate: !libraryModule && !TEST_SCRIPT_PATTERN.test(name) && OPERATION_SCRIPT_PATTERN.test(name),
    signals,
    recoveryObserved: !effectful || (
      signals.explicitApplyGate
      && (signals.idempotency || signals.recovery)
    ) || (
      signals.containedWorkspace
      && !signals.unboundedExternalEffect
    ) || (
      signals.evidenceReport
      && !signals.unboundedExternalEffect
    ),
    observabilityObserved: !effectful || signals.machineReadable,
  };
}

async function topLevelScripts(repoPath) {
  const scripts = [];
  for (const directory of SCRIPT_DIRECTORY_CANDIDATES) {
    let entries = [];
    try {
      entries = await fs.readdir(path.join(repoPath, directory), { withFileTypes: true });
    } catch {
      continue;
    }
    const files = entries
      .filter((entry) => (
        entry.isFile()
        && !entry.isSymbolicLink()
        && EXECUTABLE_SCRIPT_PATTERN.test(entry.name)
      ))
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
    scripts.push(...await Promise.all(files.map(async (name) => scriptContract(
      name,
      await readBoundedSource(path.join(repoPath, directory, name)),
      directory,
    ))));
  }
  return scripts;
}

function taskTargets(relativePath, content) {
  if (/^(?:Makefile|makefile)$/.test(relativePath)) {
    return [...content.matchAll(/^([A-Za-z0-9_.-]+)\s*:(?![=])/gm)].map((match) => match[1]);
  }
  if (/^(?:justfile|Justfile)$/.test(relativePath)) {
    return [...content.matchAll(/^([A-Za-z0-9_.-]+)\s*:(?:\s|$)/gm)].map((match) => match[1]);
  }
  if (/^Taskfile\.ya?ml$/.test(relativePath)) {
    const tasksBlock = content.split(/\n(?=\S)/).find((block) => /^tasks:\s*$/m.test(block)) || '';
    return [...tasksBlock.matchAll(/^\s{2}([A-Za-z0-9_.-]+):\s*$/gm)].map((match) => match[1]);
  }
  return [];
}

async function taskFiles(repoPath) {
  const present = [];
  for (const relativePath of TASK_FILE_CANDIDATES) {
    const filePath = path.join(repoPath, relativePath);
    if (!(await pathExists(filePath))) continue;
    const content = await readText(filePath);
    present.push({ path: relativePath, targets: taskTargets(relativePath, content) });
  }
  if (await pathExists(path.join(repoPath, 'fastlane', 'Fastfile'))) {
    present.push({ path: 'fastlane/Fastfile', targets: [] });
  }
  return present;
}

function packageCommand(manager, task) {
  if (manager === 'yarn') return `yarn ${task}`;
  return `${manager} run ${task}`;
}

function addCandidate(target, task, command, source, confidence = 'candidate') {
  if (!task || !target[task] || !command) return;
  const row = { command, source, confidence };
  if (!target[task].some((item) => item.command === command)) target[task].push(row);
}

function commandCandidates(profile, packageAutomation, taskEntries, scripts) {
  const result = Object.fromEntries(PROFILE_TASKS.map((task) => [task.toLowerCase(), []]));
  for (const [task, command] of Object.entries(profile.recorded)) {
    addCandidate(result, task, command, 'project-profile', 'declared');
  }
  if (packageAutomation.present && packageAutomation.valid) {
    addCandidate(result, 'install', `${packageAutomation.manager} install`, 'package.json', 'inferred');
    for (const task of Object.keys(packageAutomation.scripts)) {
      addCandidate(
        result,
        profileTask(task),
        packageCommand(packageAutomation.manager, task),
        `package.json#scripts.${task}`,
        'inferred',
      );
    }
  }
  for (const entry of taskEntries) {
    const prefix = /^(?:Makefile|makefile)$/.test(entry.path)
      ? 'make'
      : /^(?:justfile|Justfile)$/.test(entry.path)
        ? 'just'
        : /^Taskfile\.ya?ml$/.test(entry.path)
          ? 'task'
          : '';
    for (const target of entry.targets) {
      addCandidate(result, profileTask(target), `${prefix} ${target}`.trim(), `${entry.path}#${target}`, 'inferred');
    }
    if (entry.path === 'Package.swift') {
      addCandidate(result, 'build', 'swift build', entry.path, 'inferred');
      addCandidate(result, 'test', 'swift test', entry.path, 'inferred');
    } else if (entry.path === 'Cargo.toml') {
      addCandidate(result, 'build', 'cargo build', entry.path, 'inferred');
      addCandidate(result, 'test', 'cargo test', entry.path, 'inferred');
      addCandidate(result, 'lint', 'cargo clippy', entry.path, 'inferred');
    } else if (entry.path === 'go.mod') {
      addCandidate(result, 'build', 'go build ./...', entry.path, 'inferred');
      addCandidate(result, 'test', 'go test ./...', entry.path, 'inferred');
    }
  }
  for (const script of scripts) {
    for (const task of script.capabilities) {
      addCandidate(result, task, script.command, script.name, 'inferred');
    }
  }
  return result;
}

function verificationCapabilities(profile, packageAutomation, scripts, taskEntries) {
  const capabilities = new Set();
  for (const task of Object.keys(profile.recorded)) {
    const capability = taskCapability(task);
    if (capability) capabilities.add(capability);
  }
  for (const task of Object.keys(packageAutomation.scripts)) {
    const capability = taskCapability(task);
    if (capability) capabilities.add(capability);
  }
  for (const script of scripts) {
    for (const capability of script.capabilities) {
      if (VERIFICATION_TASKS.has(capability)) capabilities.add(capability);
    }
  }
  for (const entry of taskEntries) {
    for (const target of entry.targets) {
      const capability = taskCapability(target);
      if (capability) capabilities.add(capability);
    }
    if (entry.path === 'Package.swift' || entry.path === 'Cargo.toml' || entry.path === 'go.mod') {
      capabilities.add('build');
      capabilities.add('test');
    }
  }
  return [...capabilities].sort();
}

export async function inspectAutomationInventory(repoPath, layout) {
  const profilePath = layout.profilePath || path.join(layout.memoryRoot, 'project-profile.md');
  const profileContent = await readText(profilePath);
  const profile = parseProfileCommands(profileContent);
  const [packageAutomation, taskEntries, scripts] = await Promise.all([
    readPackageAutomation(repoPath),
    taskFiles(repoPath),
    topLevelScripts(repoPath),
  ]);
  const entrypoints = [
    ...taskEntries.map((entry) => entry.path),
    ...(packageAutomation.present ? ['package.json#scripts'] : []),
    ...(scripts.length > 0 ? [`scripts/ (${scripts.length} top-level files)`] : []),
  ];
  const effectfulScripts = scripts.filter((script) => (
    script.effect !== 'none-observed' && script.operationalCandidate
  ));
  const allCommandCandidates = commandCandidates(profile, packageAutomation, taskEntries, scripts);
  const commandCandidateCounts = Object.fromEntries(
    Object.entries(allCommandCandidates).map(([task, candidates]) => [task, candidates.length]),
  );
  const boundedCommandCandidates = Object.fromEntries(
    Object.entries(allCommandCandidates).map(([task, candidates]) => [
      task,
      candidates.slice(0, COMMAND_CANDIDATE_LIMIT),
    ]),
  );
  const recoveryUnproven = effectfulScripts.filter((script) => !script.recoveryObserved);
  const observabilityUnproven = effectfulScripts.filter((script) => !script.observabilityObserved);
  return {
    profilePath,
    profilePresent: Boolean(profileContent),
    profile,
    packageAutomation: {
      present: packageAutomation.present,
      valid: packageAutomation.valid,
      manager: packageAutomation.manager,
      scripts: packageAutomation.scripts,
    },
    taskFiles: taskEntries,
    scripts,
    entrypoints,
    commandCandidates: boundedCommandCandidates,
    commandCandidateCounts,
    commandCandidatesTruncated: Object.values(commandCandidateCounts)
      .some((count) => count > COMMAND_CANDIDATE_LIMIT),
    verificationCapabilities: verificationCapabilities(profile, packageAutomation, scripts, taskEntries),
    recovery: {
      inspectedScriptCount: scripts.length,
      effectfulScriptCount: effectfulScripts.length,
      observedCount: effectfulScripts.filter((script) => script.recoveryObserved).length,
      unprovenCount: recoveryUnproven.length,
      unproven: recoveryUnproven.slice(0, UNPROVEN_SCRIPT_LIMIT).map((script) => script.name),
      unprovenTruncated: recoveryUnproven.length > UNPROVEN_SCRIPT_LIMIT,
      opaqueEntrypointCount: taskEntries.length + (packageAutomation.present ? 1 : 0),
    },
    observability: {
      inspectedScriptCount: scripts.length,
      effectfulScriptCount: effectfulScripts.length,
      observedCount: effectfulScripts.filter((script) => script.observabilityObserved).length,
      unprovenCount: observabilityUnproven.length,
      unproven: observabilityUnproven.slice(0, UNPROVEN_SCRIPT_LIMIT).map((script) => script.name),
      unprovenTruncated: observabilityUnproven.length > UNPROVEN_SCRIPT_LIMIT,
    },
  };
}
