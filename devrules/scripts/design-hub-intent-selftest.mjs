import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  compileDesignIntent,
  designHubDigest,
  discoverDesignIntentAuthorities,
  inspectDesignHubBrief,
} from './devrules-lib/design-hub/index.mjs';

async function write(root, relativePath, content) {
  const target = path.join(root, ...relativePath.split('/'));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

async function writeNoiseFiles(root, count) {
  for (let start = 0; start < count; start += 50) {
    const end = Math.min(count, start + 50);
    await Promise.all(Array.from({ length: end - start }, (_, offset) => {
      const index = start + offset;
      return write(
        root,
        `src/noise/file-${String(index).padStart(4, '0')}.txt`,
        `irrelevant-${index}\n`,
      );
    }));
  }
}

async function createGitIdentity(root, remote = 'git@github.com:example/design-intent-fixture.git') {
  execFileSync('git', ['init', '--quiet', root]);
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', remote]);
}

async function createMatureProject(prefix, remote) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await createGitIdentity(root, remote);
  await write(root, 'PRD.md', '# Product\n\nA bounded product authority.\n');
  await write(root, 'docs/design-materials/README.md', '# Design authority\n');
  await write(root, 'docs/design-materials/03-ui-system.md', '# UI system\n');
  await write(root, 'src/components/PrimaryView.tsx', 'export const PrimaryView = () => null;\n');
  await write(root, 'src/theme.ts', 'export const spacing = 8;\n');
  await write(root, 'package.json', '{"name":"intent-fixture","private":true}\n');
  return root;
}

function briefFromDiscovery(discovery, {
  briefId = 'brief-intent-test',
  mode = 'established',
  openQuestions = [],
} = {}) {
  return {
    schemaVersion: 1,
    briefId,
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    mode,
    risk: 'high',
    surfaceIds: ['surface-home'],
    states: ['default', 'empty', 'error'],
    viewports: ['390x844', '1440x900'],
    platforms: ['ios', 'web'],
    primaryTask: 'Complete the authentic primary task without inventing product behavior.',
    contentHierarchy: [
      { priority: 'P1', id: 'primary-task', summary: 'The real primary task and its consequence.' },
      { priority: 'P2', id: 'supporting-state', summary: 'The state and evidence needed to act safely.' },
    ],
    authenticContentFixtures: [
      { id: 'fixture-default', state: 'default', description: 'A bounded authentic default-state fixture.' },
      { id: 'fixture-empty', state: 'empty', description: 'An authentic empty state with a recovery action.' },
      { id: 'fixture-error', state: 'error', description: 'An authentic error state with actionable diagnostics.' },
    ],
    constraints: ['Preserve the current project authority and project-native stack.'],
    protectedBehavior: ['Do not change product navigation or persistence semantics.'],
    currentOwners: ['project-native-design-authority'],
    openQuestions,
    successEvidence: ['fresh-runtime-evidence'],
  };
}

const remote = 'git@github.com:example/stable-design-intent.git';
const first = await createMatureProject('design-intent-a-', remote);
const second = await createMatureProject('design-intent-b-', 'https://github.com/example/stable-design-intent.git');
try {
  const firstDiscovery = await discoverDesignIntentAuthorities(first);
  const secondDiscovery = await discoverDesignIntentAuthorities(second);
  assert.equal(firstDiscovery.status, 'ready');
  assert.equal(secondDiscovery.status, 'ready');
  assert.equal(firstDiscovery.projectRef, secondDiscovery.projectRef);
  assert.deepEqual(firstDiscovery.authority, secondDiscovery.authority);

  const brief = briefFromDiscovery(firstDiscovery);
  const inspection = await inspectDesignHubBrief({ repoPath: first, brief });
  assert.equal(inspection.status, 'ready');
  assert.equal(inspection.writeMode, 'none');

  const firstCompile = await compileDesignIntent({ repoPath: first, brief });
  const repeatedCompile = await compileDesignIntent({ repoPath: first, brief });
  assert.equal(firstCompile.status, 'ready');
  assert.equal(firstCompile.intentDigest, repeatedCompile.intentDigest);
  assert.deepEqual(firstCompile.intent, repeatedCompile.intent);
  assert.equal(firstCompile.markdown, repeatedCompile.markdown);
  assert.equal(firstCompile.intent.directionPolicy.candidateGeneration, 'not-required');
  assert.equal(firstCompile.intent.outputPolicy.writes, 'none');
  assert.equal(firstCompile.intent.outputPolicy.projectAuthorityPromotion, 'forbidden');
  assert.equal(firstCompile.intent.outputPolicy.candidateGeneration, 'forbidden');
  assert.ok(firstCompile.intent.evidenceBindings.some(({ kind }) => kind === 'product-authority'));
  assert.ok(firstCompile.intent.evidenceBindings.some(({ kind }) => kind === 'design-authority'));
  assert.equal(await fs.access(path.join(first, 'devrules')).then(() => true, () => false), false);

  const exact = briefFromDiscovery(firstDiscovery, {
    briefId: 'brief-exact-test',
    mode: 'exact-reproduction',
  });
  const exactCompile = await compileDesignIntent({ repoPath: first, brief: exact });
  assert.equal(exactCompile.intent.directionPolicy.candidateGeneration, 'forbidden');
  assert.equal(exactCompile.intent.directionPolicy.executionOwner, 'ui-fidelity-engineering');

  const open = briefFromDiscovery(firstDiscovery, {
    briefId: 'brief-open-test',
    mode: 'open',
    openQuestions: ['Which approved product state owns the primary recovery path?'],
  });
  const openCompile = await compileDesignIntent({ repoPath: first, brief: open });
  assert.equal(openCompile.status, 'blocked');
  assert.equal(openCompile.intent.unresolvedDecisions.status, 'blocked');
  assert.equal(openCompile.intent.unresolvedDecisions.decisions[0].question, open.openQuestions[0]);
  assert.equal(openCompile.intent.directionPolicy.candidateGeneration, 'deferred');

  await fs.appendFile(path.join(first, 'PRD.md'), '\nAuthority changed.\n');
  await assert.rejects(
    () => compileDesignIntent({ repoPath: first, brief }),
    /authority binding is stale/,
  );
} finally {
  await fs.rm(first, { recursive: true, force: true });
  await fs.rm(second, { recursive: true, force: true });
}

const prefixed = await fs.mkdtemp(path.join(os.tmpdir(), 'design-intent-prefixed-'));
try {
  await createGitIdentity(prefixed, 'https://github.com/example/prefixed-prd.git');
  await write(prefixed, 'docs/Example-PRD.md', '# Current product authority\n');
  await write(prefixed, 'Architecture-Requirements.md', '# Technical requirements only\n');
  await write(prefixed, 'docs/design-materials/README.md', '# Design authority\n');
  const discovery = await discoverDesignIntentAuthorities(prefixed);
  assert.equal(discovery.status, 'ready');
  assert.equal(discovery.productAuthorities.length, 1);
  assert.equal(discovery.productAuthorities[0].path, 'docs/Example-PRD.md');
  assert.ok(!discovery.productAuthorities.some(({ path: value }) => value === 'Architecture-Requirements.md'));
} finally {
  await fs.rm(prefixed, { recursive: true, force: true });
}

const pinned = await fs.mkdtemp(path.join(os.tmpdir(), 'design-intent-pinned-'));
try {
  await createGitIdentity(pinned, 'https://github.com/example/pinned-authority.git');
  await write(pinned, 'docs/FixtureLegacyProduct-PRD.md', '# Historical reference only\n');
  await write(pinned, 'docs/product-authority/README.md', '# Current authority index\n');
  await write(pinned, 'docs/product-authority/snapshot-manifest.json', '{"schemaVersion":1}\n');
  await write(pinned, 'docs/product-authority/snapshot/FixturePinnedProduct-PRD.md', '# Pinned product authority\n');
  await write(pinned, 'docs/product-authority/snapshot/design-materials-alignment.md', '# Current design alignment\n');
  await write(pinned, 'components/Runner.tsx', 'export const Runner = () => null;\n');
  const discovery = await discoverDesignIntentAuthorities(pinned);
  assert.equal(discovery.productAuthorities.length, 1);
  assert.equal(discovery.productAuthorities[0].path, 'docs/product-authority');
  assert.equal(discovery.productAuthorities[0].kind, 'authority-index');
  assert.ok(discovery.designAuthorities.length >= 1);
  assert.ok(!discovery.productAuthorities.some(({ path: value }) => value === 'docs/FixtureLegacyProduct-PRD.md'));
  assert.match(designHubDigest(discovery), /^sha256:[a-f0-9]{64}$/);
} finally {
  await fs.rm(pinned, { recursive: true, force: true });
}

const large = await createMatureProject(
  'design-intent-large-',
  'https://github.com/example/large-authority-repository.git',
);
try {
  await writeNoiseFiles(large, 850);
  const discovery = await discoverDesignIntentAuthorities(large);
  assert.equal(discovery.status, 'ready');
  assert.ok(discovery.limits.maxFiles >= 20_000);
  assert.ok(discovery.limits.observedFiles > 800);
  assert.equal(discovery.limits.truncated, false);
  assert.equal(discovery.productAuthorities.length, 1);
  assert.equal(discovery.designAuthorities.length, 1);

  await write(large, 'PRODUCT.md', '# Product register\n\nA concise product and brand overview.\n');
  const withRegister = await discoverDesignIntentAuthorities(large);
  assert.equal(withRegister.status, 'ready');
  assert.equal(withRegister.productAuthorities.length, 1);
  assert.notEqual(withRegister.productAuthorities[0].path, 'PRODUCT.md');

  // Ignored agent/build state is not current product authority and must not
  // consume discovery depth or record budgets. Tracked and untracked source stays.
  await write(large, '.gitignore', 'private-cache/\n');
  await write(large, `private-cache/${'nested/'.repeat(18)}PRD.md`, 'Ignored cached authority.\n');
  const ignored = await discoverDesignIntentAuthorities(large);
  assert.equal(ignored.limits.truncated, false);
  assert.equal(ignored.productAuthorities.length, 1);

  await write(large, 'apps/AppleApp/ContentView.swift', 'struct ContentView: View { var body: some View { Text("Product") } }\n');
  await write(large, 'public/onboarding.png', Buffer.alloc(1024 * 1024 + 1, 1));
  for (let index = 0; index < 132; index += 1) {
    await write(large, `src/components/Observed${index}.tsx`, 'export const Component = () => null;\n');
  }
  await write(large, 'public/private-key.pem', Buffer.alloc(4 * 1024 * 1024 + 1));
  const native = await discoverDesignIntentAuthorities(large);
  assert.equal(native.limits.truncated, false);
  assert.ok(native.componentOwners.some(entry => entry.path === 'apps/AppleApp/ContentView.swift'));
  assert.ok(native.componentOwners.length > 132);
  assert.ok(native.assetSources.some(entry => entry.path === 'public/onboarding.png'));
  assert.ok(!native.assetSources.some(entry => entry.path === 'public/private-key.pem'));

  await write(large, 'public/oversized.png', Buffer.alloc(4 * 1024 * 1024 + 1));
  assert.equal((await discoverDesignIntentAuthorities(large)).limits.truncated, true);
  await fs.unlink(path.join(large, 'public/oversized.png'));
  await write(large, 'PRD.md', 'x'.repeat(1024 * 1024 + 1));
  assert.equal((await discoverDesignIntentAuthorities(large)).limits.truncated, true);
  await fs.unlink(path.join(large, 'PRD.md'));

  let deep = path.join(large, 'deep');
  for (let index = 0; index < 18; index += 1) deep = path.join(deep, `level-${index}`);
  await fs.mkdir(deep, { recursive: true });
  await fs.writeFile(path.join(deep, 'ignored.txt'), 'deep traversal boundary\n');
  const truncated = await discoverDesignIntentAuthorities(large);
  assert.equal(truncated.limits.truncated, true);
  const blockedBrief = briefFromDiscovery(truncated, { briefId: 'brief-truncated-scan' });
  const inspection = await inspectDesignHubBrief({ repoPath: large, brief: blockedBrief });
  assert.equal(inspection.status, 'blocked');
  assert.ok(inspection.sufficiency.checks.some(({ id, status }) => (
    id === 'bounded-scan' && status === 'truncated'
  )));
} finally {
  await fs.rm(large, { recursive: true, force: true });
}

process.stdout.write('design-hub intent selftest: PASS\n');
