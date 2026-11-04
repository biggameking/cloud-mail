#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertDistinctPrivatePilotRepositories,
  snapshotPrivatePilotRepository,
} from './design-hub-critique-private-pilot.mjs';

import {
  Phase4AcceptanceError, MANIFEST_PATH, fail, errorCode, sha256, safePathDigest, commandDigest,
} from './design-hub-phase4-acceptance-contract.mjs';
export { Phase4AcceptanceError } from './design-hub-phase4-acceptance-contract.mjs';
import {
  runProgram,
  gitText,
  loadManifest,
  changedPaths,
  assertRemoteIdentity,
  assertOutputPath,
  writeReceipt,
  safePostSnapshot,
  safeRemoteReadback,
} from './design-hub-phase4-acceptance-runtime.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO = path.resolve(HERE, '..');
const DEFAULT_BRANCH = 'feat/design-intelligence-hub-critic-pairwise-v9';
const REPORT_PATH = 'delivery/changes/2026-08-28-design-intelligence-hub-critic-pairwise/report.md';
const SHA = /^[a-f0-9]{40}$/;

const FOCUSED_COMMANDS = Object.freeze([
  ['phase4-review', 'node', ['scripts/design-hub-review-selftest.mjs']],
  ['phase0-contract', 'node', ['scripts/design-hub-contract-selftest.mjs']],
  ['phase0-cli', 'node', ['scripts/design-hub-cli-selftest.mjs']],
  ['phase0-routing', 'node', ['scripts/design-hub-routing-selftest.mjs']],
  ['phase0-module', 'node', ['scripts/design-hub-module-selftest.mjs']],
  ['phase1-intent-contract', 'node', ['scripts/design-hub-intent-contract-selftest.mjs']],
  ['phase1-intent', 'node', ['scripts/design-hub-intent-selftest.mjs']],
  ['phase1-intent-cli', 'node', ['scripts/design-hub-intent-cli-selftest.mjs']],
  ['phase1-intent-module', 'node', ['scripts/design-hub-intent-module-selftest.mjs']],
  ['phase2-knowledge-contract', 'node', ['scripts/design-hub-knowledge-contract-selftest.mjs']],
  ['phase2-knowledge-retrieval', 'node', ['scripts/design-hub-knowledge-retrieval-selftest.mjs']],
  ['phase2-real-catalog', 'node', ['scripts/design-hub-knowledge-real-catalog-selftest.mjs']],
  ['phase2-source-governance', 'node', ['scripts/design-hub-source-governance-selftest.mjs']],
  ['phase2-clean-room', 'node', ['scripts/design-hub-clean-room-selftest.mjs']],
  ['phase2-knowledge-cli', 'node', ['scripts/design-hub-knowledge-cli-selftest.mjs']],
  ['phase2-knowledge-module', 'node', ['scripts/design-hub-knowledge-module-selftest.mjs']],
  ['phase2-knowledge-routing', 'node', ['scripts/design-hub-knowledge-routing-selftest.mjs']],
  ['phase3-direction', 'node', ['scripts/design-hub-direction-selftest.mjs']],
  ['host-design-hub', 'node', ['scripts/design-hub-host-capability-selftest.mjs']],
  ['host-capability', 'node', ['scripts/host-capability-contract-selftest.mjs']],
  ['routing-architecture', 'node', ['scripts/routing-architecture-selftest.mjs']],
  ['workflow-activation', 'node', ['scripts/workflow-activation-selftest.mjs']],
  ['cli-registry', 'node', ['scripts/cli-command-registry-selftest.mjs']],
  ['global-devrules', 'node', ['scripts/global-devrules-selftest.mjs']],
  ['module-audit', 'node', ['scripts/devrules.mjs', 'module', 'audit', '--json']],
  ['module-compile-dry-run', 'node', ['scripts/devrules.mjs', 'module', 'compile', '--dry-run', '--json']],
  ['strict-audit', 'node', ['scripts/devrules.mjs', 'audit', '--repo', '.', '--strict', '--json']],
]);

const PROHIBITED_PATHS = Object.freeze([
  /^\.github\/workflows(?:\/|$)/,
  /^(?:package\.json|package-lock\.json|pnpm-lock\.ya?ml|yarn\.lock|bun\.lockb?|deno\.lock)$/,
  /^(?:pyproject\.toml|poetry\.lock|Pipfile(?:\.lock)?|requirements(?:-[^/]+)?\.txt)$/,
  /^(?:Cargo\.toml|Cargo\.lock|Package\.swift|Podfile(?:\.lock)?|pubspec\.ya?ml)$/,
  /^(?:build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|pom\.xml)$/,
]);

export function isPhase4AcceptancePathProhibited(relativePath) {
  const value = String(relativePath || '').replaceAll('\\', '/');
  return PROHIBITED_PATHS.some((pattern) => pattern.test(value));
}

export function comparePhase4PacketPaths(actualPaths, manifestPaths) {
  const actual = [...new Set(actualPaths)].sort();
  const expected = [...new Set([
    ...manifestPaths,
    MANIFEST_PATH,
    REPORT_PATH,
  ])].sort();
  return {
    exact: JSON.stringify(actual) === JSON.stringify(expected),
    actualDigest: sha256(JSON.stringify(actual)),
    expectedDigest: sha256(JSON.stringify(expected)),
    actualCount: actual.length,
    expectedCount: expected.length,
    missing: expected.filter((entry) => !actual.includes(entry)),
    extra: actual.filter((entry) => !expected.includes(entry)),
  };
}

export function parsePhase4AcceptanceArgs(argv) {
  const values = [...argv];
  let action = 'plan';
  if (values[0] && !values[0].startsWith('--')) action = values.shift();
  const options = {
    action,
    repo: DEFAULT_REPO,
    branch: DEFAULT_BRANCH,
    expectedHead: '',
    expectedMain: '',
    mobileRepo: '',
    toolRepo: '',
    output: '',
    json: false,
  };
  while (values.length) {
    const token = values.shift();
    if (token === '--repo') options.repo = values.shift() || '';
    else if (token === '--branch') options.branch = values.shift() || '';
    else if (token === '--expected-head') options.expectedHead = values.shift() || '';
    else if (token === '--expected-main') options.expectedMain = values.shift() || '';
    else if (token === '--mobile-repo') options.mobileRepo = values.shift() || '';
    else if (token === '--tool-repo') options.toolRepo = values.shift() || '';
    else if (token === '--output') options.output = values.shift() || '';
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else fail('unknown-option');
  }
  if (!['plan', 'execute', 'help'].includes(options.action)) fail('unknown-action');
  if (options.action === 'help') return options;
  if (!options.repo || !options.branch || !options.mobileRepo || !options.toolRepo) {
    fail('required-paths-missing');
  }
  if (options.branch !== DEFAULT_BRANCH) fail('feature-branch-locked');
  if (!SHA.test(options.expectedHead) || !SHA.test(options.expectedMain)) {
    fail('expected-commit-invalid');
  }
  if (options.action === 'execute' && !options.output) fail('output-required');
  return options;
}

function helpText() {
  return `design-hub-phase4-acceptance\n\nUsage:\n  node scripts/design-hub-phase4-acceptance.mjs plan \\\n    --repo <devrules-checkout> \\\n    --branch ${DEFAULT_BRANCH} \\\n    --expected-main <40-char-sha> \\\n    --expected-head <40-char-sha> \\\n    --mobile-repo <private-mobile-checkout> \\\n    --tool-repo <private-dense-tool-checkout> [--json]\n\n  node scripts/design-hub-phase4-acceptance.mjs execute <same arguments> \\\n    --output <absolute-device-private-json-path> [--json]\n\nPlan is the default and performs no command execution or file write. Execute is explicit. It locks the canonical Phase 4 branch; binds delivery and diff checks to the supplied immutable commit SHAs; verifies local and remote main/head identities before and after execution; hashes tracked/non-ignored non-credential source bytes and compares ignored/credential file metadata without reading credential contents; runs the complete acceptance matrix and two distinct-origin private Pilots; and writes one create-only content-free receipt outside every repository. It never changes a repository, PR, release, tag, dependency, GitHub Action, project authority, production UI, or persistent preference.\n`;
}

export function phase4AcceptanceCommandPlan(options) {
  const commands = FOCUSED_COMMANDS.map(([id, program, args]) => ({
    id,
    category: id.startsWith('phase') ? id.split('-')[0] : 'repository',
    program,
    args,
  }));
  commands.push({
    id: 'private-project-pilots',
    category: 'private-pilot',
    program: 'node',
    args: [
      'scripts/design-hub-critique-private-pilot.mjs',
      '--mobile-repo', options.mobileRepo,
      '--tool-repo', options.toolRepo,
      '--json',
    ],
  });
  commands.push({
    id: 'delivery-packet',
    category: 'delivery',
    program: 'node',
    args: [
      'scripts/self-iteration-delivery.mjs', 'validate',
      '--manifest', MANIFEST_PATH,
      '--base-ref', options.expectedMain,
    ],
  });
  commands.push({
    id: 'diff-check',
    category: 'delivery',
    program: 'git',
    args: ['diff', '--check', `${options.expectedMain}...${options.expectedHead}`],
  });
  return commands;
}

export function buildPhase4AcceptancePlan(options) {
  const commands = phase4AcceptanceCommandPlan(options);
  return {
    schemaVersion: 1,
    command: 'design-hub Phase 4 acceptance plan',
    status: 'planned',
    mode: 'read-only-explicit-execution',
    branch: options.branch,
    expectedMain: options.expectedMain,
    expectedHead: options.expectedHead,
    repositoryRef: safePathDigest(options.repo),
    privatePilotRefs: [safePathDigest(options.mobileRepo), safePathDigest(options.toolRepo)].sort(),
    outputRef: options.output ? safePathDigest(options.output) : '',
    commandCount: commands.length,
    commands: commands.map(({ id, category, program, args }) => ({
      id,
      category,
      commandDigest: commandDigest({ program, args }),
    })),
    exactRefPolicy: {
      canonicalBranchLocked: true,
      deliveryBaseRef: options.expectedMain,
      diffRange: `${options.expectedMain}...${options.expectedHead}`,
      localIdentityReadback: 'before-and-after',
      remoteIdentityReadback: 'before-and-after',
    },
    repositoryIntegrityPolicy: {
      distinctRoots: true,
      distinctGitCommonDirectories: true,
      distinctOriginRepositories: true,
      nonCredentialSourceBytesAndIgnoredCredentialMetadata: 'before-and-after',
      gitInternalMetadataBytes: 'excluded',
    },
    gates: [
      'clean-exact-devrules-head',
      'canonical-feature-branch-locked',
      'current-main-is-ancestor',
      'exact-delivery-packet-path-coverage',
      'no-prohibited-path-change',
      'all-phase-0-through-4-tests',
      'two-distinct-origin-private-project-zero-write-pilots',
      'module-audit-and-compile-current',
      'strict-audit-and-delivery-validation',
      'exact-local-and-remote-main-and-feature-head-before-and-after',
      'source-bytes-and-protected-file-metadata-unchanged-after-execution',
    ],
    writes: {
      repositories: 0,
      projectAuthority: 0,
      productionUi: 0,
      preferences: 0,
      outputReceipt: options.action === 'execute' ? 1 : 0,
    },
  };
}

export function commandReceipt(command, result) {
  let semanticStatus = 'not-applicable';
  if (['module-audit','module-compile-dry-run','strict-audit','private-project-pilots'].includes(command.id)) {
    semanticStatus = 'fail';
    try {
      const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(result.stdout));
      if (data && !Array.isArray(data) && typeof data==='object') {
        const valid=command.id==='module-compile-dry-run' ? data.status==='current' && Array.isArray(data.actions) && data.actions.length===0
          : command.id==='module-audit' ? data.status==='pass' && data.summary?.failed===0
          : command.id==='strict-audit' ? Array.isArray(data.issues) && data.issues.length===0
          : data.status==='pass';
        if(valid)semanticStatus='pass';
      }
    } catch { /* Malformed semantic output is an explicit failed check. */ }
  }
  return {
    id: command.id,
    category: command.category,
    status: result.ok && semanticStatus !== 'fail' ? 'pass' : 'fail',
    semanticStatus,
    exitCode: result.exitCode,
    commandDigest: commandDigest(command),
    stdoutDigest: sha256(result.stdout),
    stderrDigest: sha256(result.stderr),
    stdoutBytes: result.stdout.length,
    stderrBytes: result.stderr.length,
  };
}

function receiptPromotion(failedCount, repositoriesUnchanged) {
  return failedCount === 0 && repositoriesUnchanged
    ? 'eligible-for-acceptance-only-packet-update'
    : 'blocked';
}

export async function executePhase4Acceptance(options) {
  if (options.branch !== DEFAULT_BRANCH) fail('feature-branch-locked');

  const devrulesBefore = await snapshotPrivatePilotRepository(options.repo, {
    expectedBranch: options.branch,
  });
  const mobileBefore = await snapshotPrivatePilotRepository(options.mobileRepo, { requireClean: false });
  const toolBefore = await snapshotPrivatePilotRepository(options.toolRepo, { requireClean: false });
  const before = [devrulesBefore, mobileBefore, toolBefore];
  assertDistinctPrivatePilotRepositories(before);

  if (devrulesBefore.head !== options.expectedHead) fail('expected-head-mismatch');
  const originMainBefore = await gitText(devrulesBefore.root, [
    'rev-parse', 'refs/remotes/origin/main',
  ]);
  if (originMainBefore !== options.expectedMain) fail('expected-main-mismatch');
  const ancestor = await runProgram('git', [
    'merge-base', '--is-ancestor', options.expectedMain, options.expectedHead,
  ], devrulesBefore.root);
  if (!ancestor.ok) fail('current-main-not-ancestor');

  const manifest = await loadManifest(devrulesBefore.root, options.branch);
  if (manifest.source.baseCommit !== options.expectedMain) fail('manifest-base-mismatch');
  const paths = await changedPaths(
    devrulesBefore.root,
    options.expectedMain,
    options.expectedHead,
  );
  const packet = comparePhase4PacketPaths(paths, manifest.scope.changedPaths);
  if (!packet.exact) fail('delivery-path-coverage-mismatch');
  if (paths.some(isPhase4AcceptancePathProhibited)) fail('prohibited-path-change');

  await assertRemoteIdentity(
    devrulesBefore.root,
    options.branch,
    options.expectedMain,
    options.expectedHead,
  );
  const roots = before.map(({ root }) => root);
  const output = await assertOutputPath(options, roots);

  const commands = phase4AcceptanceCommandPlan(options);
  const commandResults = [];
  for (const command of commands) {
    const result = await runProgram(command.program, command.args, devrulesBefore.root);
    commandResults.push(commandReceipt(command, result));
  }

  const integrityFailures = [];
  const devrulesPost = await safePostSnapshot(devrulesBefore, options.branch);
  const mobilePost = await safePostSnapshot(mobileBefore);
  const toolPost = await safePostSnapshot(toolBefore);
  for (const [id, post] of [
    ['devrules-repository-unchanged', devrulesPost],
    ['mobile-repository-unchanged', mobilePost],
    ['tool-repository-unchanged', toolPost],
  ]) {
    if (!post.ok) integrityFailures.push(post.error || id);
  }
  const repositoriesUnchanged = integrityFailures.length === 0;

  let localIdentityAfter = false;
  try {
    const originMainAfter = await gitText(devrulesBefore.root, [
      'rev-parse', 'refs/remotes/origin/main',
    ]);
    const headAfter = await gitText(devrulesBefore.root, ['rev-parse', 'HEAD']);
    const branchAfter = await gitText(devrulesBefore.root, ['branch', '--show-current']);
    localIdentityAfter = originMainAfter === options.expectedMain
      && headAfter === options.expectedHead
      && branchAfter === options.branch;
    if (!localIdentityAfter) integrityFailures.push('local-identity-mismatch-after-execution');
  } catch (error) {
    integrityFailures.push(errorCode(error, 'local-identity-readback-failed'));
  }

  const remoteAfter = await safeRemoteReadback(
    devrulesBefore.root,
    options.branch,
    options.expectedMain,
    options.expectedHead,
  );
  if (!remoteAfter.ok) integrityFailures.push(remoteAfter.error);

  const failedCommands = commandResults.filter(({ status }) => status !== 'pass');
  const failedCount = failedCommands.length + integrityFailures.length;
  const finalRepositoriesUnchanged = repositoriesUnchanged && localIdentityAfter;
  const receipt = {
    schemaVersion: 1,
    command: 'design-hub Phase 4 acceptance',
    status: failedCount === 0 ? 'pass' : 'fail',
    branch: options.branch,
    baseCommit: options.expectedMain,
    headCommit: options.expectedHead,
    repositoryGate: {
      canonicalBranchLocked: true,
      currentMainAncestor: true,
      packetPathCoverage: 'exact',
      changedPathCount: packet.actualCount,
      changedPathsDigest: packet.actualDigest,
      prohibitedPathCount: 0,
      localIdentityBefore: 'verified',
      localIdentityAfter: localIdentityAfter ? 'verified' : 'failed',
      remoteIdentityBefore: 'verified',
      remoteIdentityAfter: remoteAfter.ok ? 'verified' : 'failed',
      distinctRepositoryRoots: true,
      distinctGitCommonDirectories: true,
      distinctOriginRepositories: true,
      nonCredentialSourceBytesAndIgnoredCredentialMetadataCompared: true,
      gitInternalMetadataBytesExcluded: true,
      repositoriesUnchanged: finalRepositoriesUnchanged,
    },
    commands: commandResults,
    integrityFailures: [...new Set(integrityFailures)].sort(),
    summary: {
      total: commandResults.length,
      passed: commandResults.length - failedCommands.length,
      failed: failedCommands.length,
      integrityFailed: integrityFailures.length,
    },
    writes: {
      repositories: 0,
      projectAuthority: 0,
      productionUi: 0,
      preferences: 0,
      outputReceipt: 1,
    },
    promotion: receiptPromotion(failedCount, finalRepositoriesUnchanged),
    limitations: [
      'content-free-command-output-digests-only',
      'git-internal-metadata-excluded-non-credential-source-bytes-and-ignored-credential-metadata-verified',
      'ignored-and-credential-contents-not-read-size-mode-inode-mtime-ctime-compared-extended-attributes-excluded',
      'visual-quality-remains-bound-to-supplied-runtime-evidence',
      'passing-receipt-does-not-itself-mutate-pr-or-merge',
    ],
  };

  await assertOutputPath(options, roots);
  await writeReceipt(output, receipt);
  return receipt;
}

export async function runPhase4AcceptanceCli(argv, io = {}) {
  const stdout = (value) => io.stdout?.(value);
  const stderr = (value) => io.stderr?.(value);
  try {
    const options = parsePhase4AcceptanceArgs(argv);
    if (options.action === 'help') {
      stdout(helpText());
      return { exitCode: 0 };
    }
    if (options.action === 'plan') {
      const plan = buildPhase4AcceptancePlan(options);
      stdout(options.json
        ? `${JSON.stringify(plan, null, 2)}\n`
        : `Design Hub Phase 4 acceptance: planned; ${plan.commandCount} read-only command(s); repository writes 0\n`);
      return { exitCode: 0, result: plan };
    }
    const result = await executePhase4Acceptance(options);
    stdout(options.json
      ? `${JSON.stringify(result, null, 2)}\n`
      : `Design Hub Phase 4 acceptance: ${result.status}; ${result.summary.passed}/${result.summary.total} commands passed; ${result.promotion}\n`);
    return { exitCode: result.status === 'pass' ? 0 : 1, result };
  } catch (error) {
    const code = error instanceof Phase4AcceptanceError
      ? error.code
      : errorCode(error, 'unexpected-error');
    stderr(`design-hub Phase 4 acceptance error: ${code}\n`);
    return { exitCode: 1 };
  }
}

if (path.resolve(process.argv[1] || '') === path.resolve(fileURLToPath(import.meta.url))) {
  const result = await runPhase4AcceptanceCli(process.argv.slice(2), {
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
  });
  process.exitCode = result.exitCode;
}
