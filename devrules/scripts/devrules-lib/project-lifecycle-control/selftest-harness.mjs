import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runProjectLifecycleCommand } from './command.mjs';
import { stableFingerprint } from './format.mjs';

export async function createSelftestHarness() {
  const scriptRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-lifecycle-'));
  const templateRoot = path.join(root, 'template');
  const project = path.join(root, 'project');
  let assertions = 0;

  function check(value, message) {
    assert.ok(value, message);
    assertions += 1;
  }

  function equal(actual, expected, message) {
    assert.equal(actual, expected, message);
    assertions += 1;
  }

  async function rejects(promise, pattern) {
    await assert.rejects(promise, pattern);
    assertions += 1;
  }

  function git(args) {
    return execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' }).trim();
  }

  async function command(action, options = {}) {
    return runProjectLifecycleCommand(action, {
      repo: project,
      templateRoot,
      ...options,
    });
  }

  async function commit(message) {
    git(['add', '-A']);
    git(['commit', '-m', message]);
    return git(['rev-parse', 'HEAD']);
  }

  async function writeArtifact(name, value, message = `test: add ${name}`) {
    const relative = `docs/audit/lifecycle/${name}.json`;
    const target = path.join(project, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await commit(message);
    return relative;
  }

  function genericReceipt(capabilityId, sourceFingerprint, extra = {}) {
    return {
      schemaVersion: 1,
      recordType: 'project-lifecycle-capability-receipt',
      id: stableFingerprint({ capabilityId, sourceFingerprint, extra }),
      capabilityId,
      receiptType: `fixture:${capabilityId}`,
      status: 'passed',
      producer: { owner: 'fixture', workflow: 'fixture' },
      binding: {
        sourceFingerprint,
        lastReconciledSourceFingerprint: sourceFingerprint,
      },
      recordedAt: '2026-09-04T00:00:00.000Z',
      stale: false,
      ...extra,
    };
  }

  async function setup() {
    await fs.mkdir(path.join(templateRoot, 'registry/project-lifecycle'), { recursive: true });
    await fs.mkdir(path.join(templateRoot, 'workflows'), { recursive: true });
    await fs.copyFile(
      path.join(scriptRoot, 'registry/project-lifecycle/capabilities.json'),
      path.join(templateRoot, 'registry/project-lifecycle/capabilities.json'),
    );
    await fs.copyFile(
      path.join(scriptRoot, 'registry/project-lifecycle/targets.json'),
      path.join(templateRoot, 'registry/project-lifecycle/targets.json'),
    );
    const capabilityDocument = JSON.parse(await fs.readFile(path.join(templateRoot, 'registry/project-lifecycle/capabilities.json'), 'utf8'));
    for (const capability of capabilityDocument.capabilities) {
      const target = path.join(templateRoot, capability.workflow);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, `# ${capability.owner}\n`, { encoding: 'utf8', flag: 'a' });
    }

    await fs.mkdir(path.join(project, 'src'), { recursive: true });
    await fs.mkdir(path.join(project, 'docs'), { recursive: true });
    await fs.mkdir(path.join(project, 'tests'), { recursive: true });
    await fs.writeFile(path.join(project, 'src/app.js'), 'export const ready = false;\n');
    await fs.writeFile(path.join(project, 'docs/PRD.md'), '# Fixture product\n');
    await fs.writeFile(path.join(project, 'tests/app.test.js'), 'export const test = true;\n');
    await fs.writeFile(path.join(project, '.gitignore'), '.devrules/\n');
    execFileSync('git', ['init', project], { stdio: 'ignore' });
    git(['config', 'user.email', 'fixture@example.com']);
    git(['config', 'user.name', 'Fixture']);
    return commit('init: fixture project');
  }

  return {
    root,
    templateRoot,
    project,
    check,
    equal,
    rejects,
    git,
    command,
    commit,
    writeArtifact,
    genericReceipt,
    setup,
    assertionCount: () => assertions,
    cleanup: () => fs.rm(root, { recursive: true, force: true }),
  };
}
