import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const FIXED_TIME = '2026-08-29T12:00:00.000Z';
export const FIXED_COMMIT = 'a'.repeat(40);

async function write(root, relativePath, content) {
  const target = path.join(root, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

function moduleManifest({ id, owner, summary, capabilities, requiresModules = [], discoveryTerms = [] }) {
  return {
    schemaVersion: 1,
    id,
    revision: 1,
    archetypes: ['capability'],
    owner,
    summary,
    provides: { capabilities },
    requires: { modules: requiresModules, capabilities: [], optionalCapabilities: [] },
    resources: [{ id: `${id}-runtime`, kind: 'runtime-support', mode: 'file', source: owner }],
    projections: {},
    activation: { mode: 'on-demand', routes: [], commands: [], capabilities },
    policy: { effects: ['local-read'], credentials: 'none', credentialRefs: [], dataEgress: 'none', globalMutation: 'forbidden', background: 'forbidden' },
    conformance: { minimumEvidenceLevel: 'E1', fixtures: ['test:scripts/intelligence-kernel-assessment-selftest.mjs'] },
    interfaces: {},
    compatibility: { aliases: [], conflicts: [], supersedes: [] },
    origin: { kind: 'devrules-native', source: `devrules:${id}`, sourceRevision: 'revision:1', reviewedAt: '2026-08-29', evidenceRefs: ['test:scripts/intelligence-kernel-assessment-selftest.mjs'] },
    ...(discoveryTerms.length ? { discovery: { terms: discoveryTerms } } : {}),
  };
}

export async function createIntelligenceFixture(options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-intelligence-'));
  const routing = moduleManifest({
    id: 'routing-runtime',
    owner: 'scripts/routing-owner.mjs',
    summary: 'Inject bounded project context into prompts and preserve hierarchical routing authority.',
    capabilities: ['routing.context-injection@1', 'routing.prompt@1'],
    discoveryTerms: ['上下文路由'],
  });
  await write(root, 'modules/routing-runtime/module.json', `${JSON.stringify(routing, null, 2)}\n`);
  await write(root, 'scripts/routing-owner.mjs', "export const owner = 'routing-runtime';\n");
  const memory = moduleManifest({
    id: 'project-memory',
    owner: 'scripts/memory-owner.mjs',
    summary: 'Load canonical project memory and preserve candidate-only promotion.',
    capabilities: ['memory.project@1'],
  });
  await write(root, 'modules/project-memory/module.json', `${JSON.stringify(memory, null, 2)}\n`);
  await write(root, 'scripts/memory-owner.mjs', "export const owner = 'project-memory';\n");
  if (options.duplicateCapability) {
    const duplicate = moduleManifest({
      id: 'duplicate-routing',
      owner: 'scripts/duplicate-owner.mjs',
      summary: 'Accidental second owner for bounded route context.',
      capabilities: ['routing.context-injection@1'],
    });
    await write(root, 'modules/duplicate-routing/module.json', `${JSON.stringify(duplicate, null, 2)}\n`);
    await write(root, 'scripts/duplicate-owner.mjs', "export const owner = 'duplicate-routing';\n");
  }
  await write(root, 'rules/architecture-governance.md', '---\ndescription: Preserve one protocol owner.\n---\n# Architecture Governance\n');
  await write(root, 'rules/memory-governance.md', '---\ndescription: Govern canonical memory.\n---\n# Memory Governance\n');
  await write(root, 'workflows/code-change.md', '---\ndescription: Make one focused code change.\n---\n# Code Change\n');
  await write(root, 'workflows/architecture-change-review.md', '---\ndescription: Review systemic architecture changes.\n---\n# Architecture Change Review\n');
  await write(root, 'system-map.md', '# System Map\n\nModules are canonical capability owners.\n');
  await write(root, 'always-readme.md', '# DevRules\n\nRead only the selected owner.\n');
  await write(root, '.gitignore', '/.devrules/intelligence-kernel/growth/\n/tmp/\n');
  if (options.git === true) {
    const git = (args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], {
      cwd: root, encoding: 'utf8', timeout: 10000, stdio: ['ignore','pipe','pipe'],
      env: { ...process.env, GIT_AUTHOR_NAME:'Intelligence Fixture', GIT_AUTHOR_EMAIL:'fixture@example.invalid', GIT_COMMITTER_NAME:'Intelligence Fixture', GIT_COMMITTER_EMAIL:'fixture@example.invalid' },
    });
    git(['init','-q']); git(['add','.']); git(['commit','-qm','fixture authority']);
  }
  return root;
}

export function intelligenceFixtureCommit(root) {
  return execFileSync('git', ['-C', root, 'rev-parse', '--verify', 'HEAD^{commit}'], { encoding:'utf8', timeout:5000 }).trim();
}

export async function removeIntelligenceFixture(root) {
  await fs.rm(root, { recursive: true, force: true });
}

export async function writeFixtureJson(root, relativePath, value) {
  await write(root, relativePath, `${JSON.stringify(value, null, 2)}\n`);
  return path.join(root, relativePath);
}
