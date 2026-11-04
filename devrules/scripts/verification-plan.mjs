#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { browserExtensionVerification } from './devrules-lib/browser-extension-verification.mjs';
import { mobileAppVerification } from './devrules-lib/mobile-app-verification.mjs';
import { multiPlatformVerification } from './devrules-lib/multi-platform-verification.mjs';
import { wechatMiniProgramVerification } from './devrules-lib/wechat-mini-program-verification.mjs';
import { inferAppleVerification } from './devrules-lib/apple-verification-stage.mjs';
import { normalizeRelPath } from './devrules-lib/i18n/support.mjs';
import { classify, webVerification } from './devrules-lib/verification-path-policy.mjs';
import { i18nVerification, uiVerification } from './devrules-lib/verification-project-gates.mjs';
const MIRROR_ONLY_RE = /^core-skills\/library\//i;
function parseArgs(argv) {
  const options = {
    repo: process.cwd(),
    base: null,
    files: [],
    json: false,
    webProfile: false,
    browserExtensionProfile: false,
    mobileAppProfile: false,
    multiPlatformProfile: false,
    wechatMiniProgramProfile: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--repo') options.repo = path.resolve(argv[++index]);
    else if (token === '--base') options.base = argv[++index];
    else if (token === '--file') options.files.push(argv[++index]);
    else if (token === '--web-profile') options.webProfile = true;
    else if (token === '--browser-extension-profile') options.browserExtensionProfile = true;
    else if (token === '--mobile-app-profile') options.mobileAppProfile = true;
    else if (token === '--multi-platform-profile') options.multiPlatformProfile = true;
    else if (token === '--wechat-mini-program-profile') options.wechatMiniProgramProfile = true;
    else if (token === '--apple-context') {
      options.appleContext = argv[++index];
      if (!options.appleContext || options.appleContext.startsWith('--')) throw new Error('--apple-context requires a file');
    }
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}
function gitOutput(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });
}
function gitPaths(repo, args) {
  return gitOutput(repo, args).split('\0').filter(Boolean);
}
function changedFiles(repo, base = null) {
  if (!base) {
    // Status works before the first commit. Disable rename collapsing so both
    // the removed and added paths retain their verification boundaries.
    return [...new Set(gitPaths(repo, [
      'status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames',
    ]).map((record) => record.slice(3)))].sort();
  }
  const revision = gitOutput(repo, ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`]).trim();
  return [...new Set([
    ...gitPaths(repo, ['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', revision, '--']),
    ...gitPaths(repo, ['ls-files', '-z', '--others', '--exclude-standard']),
  ])].sort();
}
function trackedFiles(repo) {
  return gitPaths(repo, ['ls-files', '-z']);
}

function printHuman(plan) {
  if (plan.apple?.enabled) {
    console.log(`Apple verification: ${plan.apple.environment}; reason=${plan.apple.reason}; maturity=${plan.apple.maturity}`);
    for (const check of plan.apple.deferredChecks) console.log(`Apple deferred evidence: ${check}`);
  }
  console.log(`Verification tier: ${plan.tier}`);
  console.log(`Changed files: ${plan.files.length}`);
  for (const reason of plan.reasons) console.log(`Reason: ${reason}`);
  for (const signal of plan.reviewSignals) console.log(`Review signal: ${signal}`);
  for (const candidate of plan.feedbackCandidates) console.log(`Feedback candidate: ${candidate}`);
  for (const gate of plan.gates) console.log(`Gate: ${gate}`);
  for (const reason of plan.i18n?.reasons || []) console.log(`i18n reason: ${reason}`);
  for (const command of plan.i18n?.commands || []) console.log(`i18n gate: ${command.command} ${command.args.join(' ')}`);
  for (const reason of plan.ui?.reasons || []) console.log(`UI reason: ${reason}`);
  for (const command of plan.ui?.commands || []) console.log(`UI guidance: ${command.command} ${command.args.join(' ')}`);
  for (const command of plan.ui?.gateCommands || []) console.log(`UI gate: ${command.command} ${command.args.join(' ')}`);
  for (const boundary of plan.web?.boundaries || []) {
    console.log(`Web boundary: ${boundary.id}`);
    for (const signal of boundary.signals) console.log(`Web signal: ${signal}`);
    for (const check of boundary.checks) console.log(`Web evidence: ${check}`);
  }
  for (const toolchain of plan.browserExtension?.toolchains || []) console.log(`Browser extension toolchain: ${toolchain}`);
  for (const lane of plan.browserExtension?.feedbackLanes || []) console.log(`Browser extension feedback: ${lane.id}: ${lane.behavior}`);
  for (const boundary of plan.browserExtension?.boundaries || []) {
    console.log(`Browser extension boundary: ${boundary.id}`);
    for (const signal of boundary.signals) console.log(`Browser extension signal: ${signal}`);
    for (const check of boundary.checks) console.log(`Browser extension evidence: ${check}`);
  }
  for (const toolchain of plan.mobileApp?.toolchains || []) console.log(`Mobile app toolchain: ${toolchain}`);
  for (const target of plan.mobileApp?.targets || []) console.log(`Mobile app target: ${target}`);
  for (const lane of plan.mobileApp?.feedbackLanes || []) console.log(`Mobile app feedback: ${lane.id}: ${lane.behavior}`);
  for (const boundary of plan.mobileApp?.boundaries || []) {
    console.log(`Mobile app boundary: ${boundary.id}`);
    for (const signal of boundary.signals) console.log(`Mobile app signal: ${signal}`);
    for (const check of boundary.checks) console.log(`Mobile app evidence: ${check}`);
  }
  if (plan.multiPlatform) {
    console.log(`Multi-platform profile: ${plan.multiPlatform.enabled ? 'applicable' : 'not-applicable'}; evidence status: ${plan.multiPlatform.evidenceStatus}`);
    for (const layer of plan.multiPlatform.layers || []) {
      console.log(`Multi-platform layer: ${layer.id}: ${layer.status}`);
      for (const suggestion of layer.suggestions || []) console.log(`Multi-platform suggestion: ${suggestion}`);
    }
  }
  for (const toolchain of plan.wechatMiniProgram?.toolchains || []) console.log(`WeChat Mini Program toolchain: ${toolchain}`);
  for (const root of plan.wechatMiniProgram?.miniprogramRoots || []) console.log(`WeChat Mini Program root: ${root}`);
  for (const lane of plan.wechatMiniProgram?.feedbackLanes || []) console.log(`WeChat Mini Program feedback: ${lane.id}: ${lane.behavior}`);
  for (const boundary of plan.wechatMiniProgram?.boundaries || []) {
    console.log(`WeChat Mini Program boundary: ${boundary.id}`);
    for (const signal of boundary.signals) console.log(`WeChat Mini Program signal: ${signal}`);
    for (const check of boundary.checks) console.log(`WeChat Mini Program evidence: ${check}`);
  }
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log('Usage: node verification-plan.mjs [--repo <dir>] [--base <git-ref>] [--file <path> ...] [--apple-context <json>] [--web-profile] [--browser-extension-profile] [--mobile-app-profile] [--multi-platform-profile] [--wechat-mini-program-profile] [--json]');
} else {
  const changed = options.files.length > 0 ? [...new Set(options.files)].sort() : changedFiles(options.repo, options.base);
  const ignoredMirrorFiles = changed.filter((file) => MIRROR_ONLY_RE.test(normalizeRelPath(file)));
  const files = changed.filter((file) => !MIRROR_ONLY_RE.test(normalizeRelPath(file)));
  const apple = inferAppleVerification(files, options.appleContext
    ? JSON.parse(readFileSync(path.resolve(options.repo, options.appleContext), 'utf8')) : undefined);
  const classification = classify(files);
  const i18n = i18nVerification(options.repo, files);
  const ui = uiVerification(options.repo, files);
  const webProfileFiles = options.webProfile
    ? [...new Set([...trackedFiles(options.repo), ...files])].filter((file) => !MIRROR_ONLY_RE.test(normalizeRelPath(file))).sort()
    : files;
  const web = {
    ...webVerification(webProfileFiles),
    scope: options.webProfile ? 'tracked-repository-signals' : 'changed-paths',
    advisory: true,
  };
  const browserExtensionProfileFiles = options.browserExtensionProfile
    ? [...new Set([...trackedFiles(options.repo), ...files])].filter((file) => !MIRROR_ONLY_RE.test(normalizeRelPath(file))).sort()
    : files;
  const browserExtension = {
    ...browserExtensionVerification(options.repo, browserExtensionProfileFiles),
    scope: options.browserExtensionProfile ? 'tracked-repository-signals' : 'changed-paths',
    advisory: true,
  };
  const mobileAppProfileFiles = options.mobileAppProfile
    ? [...new Set([...trackedFiles(options.repo), ...files])].filter((file) => !MIRROR_ONLY_RE.test(normalizeRelPath(file))).sort()
    : files;
  const mobileApp = {
    ...mobileAppVerification(options.repo, mobileAppProfileFiles),
    scope: options.mobileAppProfile ? 'tracked-repository-signals' : 'changed-paths',
    advisory: true,
  };
  const wechatMiniProgramProfileFiles = options.wechatMiniProgramProfile
    ? [...new Set([...trackedFiles(options.repo), ...files])].filter((file) => !MIRROR_ONLY_RE.test(normalizeRelPath(file))).sort()
    : files;
  const wechatMiniProgram = {
    ...wechatMiniProgramVerification(options.repo, wechatMiniProgramProfileFiles),
    scope: options.wechatMiniProgramProfile ? 'tracked-repository-signals' : 'changed-paths',
    advisory: true,
  };
  const multiPlatform = options.multiPlatformProfile ? multiPlatformVerification(options.repo, files, { changedFiles: files }) : null;
  if (i18n.required) classification.gates.push('i18n content diff and strict validation');
  if (ui.required) classification.reviewSignals.push('review UI execution guidance for the affected product surface');
  if (ui.blocking) classification.gates.push('project-selected UI blocking rules');
  if (browserExtension.enabled) classification.gates.push('affected browser-extension entrypoint and installed-extension health evidence');
  if (browserExtension.boundaries.some(({ id }) => id === 'manifest-permissions')) {
    classification.gates.push('production extension manifest, permission, CSP, and development-only diff');
  }
  if (mobileApp.enabled) classification.gates.push('affected mobile platform host and target-matrix evidence');
  if (mobileApp.targets.includes('android') && mobileApp.targets.some((target) => ['ios', 'macos'].includes(target))) {
    classification.gates.push('independent Android and Apple platform evidence for shared changes');
  }
  if (wechatMiniProgram.enabled) classification.gates.push('affected WeChat DevTools simulator route and explicit device/account boundary evidence');
  if (wechatMiniProgram.boundaries.some(({ id }) => id === 'app-lifecycle-config' || id === 'toolchain-package')) {
    classification.gates.push('full Mini Program compile plus production config and package/subpackage audit');
  }
  if (multiPlatform?.enabled) Object.assign(classification, { gates: [...classification.gates, ...multiPlatform.gates], reviewSignals: [...classification.reviewSignals, ...multiPlatform.reviewSignals] });
  const plan = {
    repo: options.repo,
    base: options.base,
    files,
    ignoredMirrorFiles,
    ...classification,
    i18n,
    ui,
    web,
    browserExtension,
    mobileApp,
    apple,
    wechatMiniProgram,
    ...(multiPlatform ? { multiPlatform } : {}),
  };
  if (options.json) console.log(JSON.stringify(plan, null, 2));
  else printHuman(plan);
}
