#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { writeJson } from './devrules-lib/selftest-utils.mjs';
import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';
import { renderCursorRoutingCard } from './devrules-lib/cursor-routing-card.mjs';
import { routingCardCandidatePaths } from './devrules-lib/routing-card-core.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

async function run(args) {
  const { stdout } = await execFileAsync(process.execPath, [CLI, ...args], {
    cwd: SCRIPT_DIR,
    maxBuffer: 4 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-cursor-entry-'));
  const repo = path.join(tempRoot, 'product');
  const cursorRule = path.join(repo, '.cursor', 'rules', 'devrules.mdc');
  try {
    await fs.mkdir(repo, { recursive: true });
    await execFileAsync('git', ['init', '-b', 'main', repo]);
    registerGitHubFixtureRepository(repo);
    await fs.mkdir(path.join(repo, 'src'), { recursive: true });
    await fs.mkdir(path.join(repo, 'devrules', 'memory'), { recursive: true });
    assert.deepEqual(routingCardCandidatePaths(path.join(repo, 'devrules')), [
      path.join(repo, 'devrules', '.cursor', 'rules', 'devrules.mdc'),
      path.join(repo, '.cursor', 'rules', 'devrules.mdc'),
    ]);
    await fs.writeFile(path.join(repo, 'src', 'index.js'), 'export {};\n', 'utf8');
    await fs.writeFile(path.join(repo, 'devrules', 'always-readme.md'), '# fixture\n', 'utf8');
    await fs.writeFile(path.join(repo, 'CLAUDE.md'), '# Claude Guidance\n\nHuman-maintained Claude note.\n', 'utf8');
    await fs.writeFile(path.join(repo, 'devrules', 'memory', 'project-truth.md'), `# Project Truth

## Active Snapshot

- Current phase: Phase 2 - implementation
- Current outcome: Ship the focused workflow
- Highest-priority gaps: Regression coverage
- Last reconciled: 2026-08-01
`, 'utf8');
    await writeJson(path.join(repo, 'devrules', 'config.json'), {
      entryFiles: { create: ['AGENTS.md', '.cursor/rules/devrules.mdc'], bindIfPresent: ['CLAUDE.md'] },
      sourceRoots: ['src'],
    });
    await writeJson(path.join(repo, 'devrules', 'hooks', 'hooks.json'), {
      schemaVersion: 1,
      hooks: [{ id: 'route-one', when: 'first route', workflows: ['first.md'], scope: 'universal' }],
    });

    const dryRun = await run(['repo', 'refresh-entries', '--repo', repo, '--json']);
    assert.equal(dryRun.apply, false);
    await assert.rejects(fs.access(cursorRule));
    await assert.rejects(fs.access(path.join(repo, 'AGENTS.md')));
    assert.doesNotMatch(await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8'), /DEVRULES:ENTRY-START/);

    await run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']);
    let content = await fs.readFile(cursorRule, 'utf8');
    assert.match(content, /alwaysApply:\s*true/);
    assert.match(content, /route-one/);
    assert.equal((content.match(/DEVRULES:ROUTING-START/g) || []).length, 1);
    let agentsContent = await fs.readFile(path.join(repo, 'AGENTS.md'), 'utf8');
    assert.match(agentsContent, /route-one/);
    assert.doesNotMatch(agentsContent, /Phase 2 - implementation|Regression coverage/,
      'high-level Agent entries route context instead of copying volatile project state');
    assert.equal((agentsContent.match(/DEVRULES:ROUTING-START/g) || []).length, 1);
    let claudeContent = await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8');
    assert.match(claudeContent, /Human-maintained Claude note/);
    assert.doesNotMatch(claudeContent, /Phase 2 - implementation|Regression coverage/);

    const entryBytesBeforePhaseChange = new Map(await Promise.all(
      [cursorRule, path.join(repo, 'AGENTS.md'), path.join(repo, 'CLAUDE.md')]
        .map(async (entryPath) => [entryPath, await fs.readFile(entryPath, 'utf8')]),
    ));
    await fs.writeFile(path.join(repo, 'devrules', 'memory', 'project-truth.md'), `# Project Truth

## Active Snapshot

- Current phase: Phase 3 - acceptance
- Current outcome: Prove the focused workflow
- Highest-priority gaps: Runtime evidence
- Last reconciled: 2026-08-02
`, 'utf8');
    const phaseOnlyRefresh = await run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']);
    assert(phaseOnlyRefresh.actions.every((action) => action.action === 'skip'),
      'phase-state changes alone must not rewrite high-level Agent entries');
    for (const [entryPath, before] of entryBytesBeforePhaseChange) {
      assert.equal(await fs.readFile(entryPath, 'utf8'), before);
    }

    content = content.replace('alwaysApply: true', 'alwaysApply: true\ncustomKey: preserved') + '\nHuman-maintained note.\n';
    await fs.writeFile(cursorRule, content, 'utf8');
    agentsContent += '\nHuman-maintained Agent note.\n';
    await fs.writeFile(path.join(repo, 'AGENTS.md'), agentsContent, 'utf8');
    await writeJson(path.join(repo, 'devrules', 'hooks', 'hooks.json'), {
      schemaVersion: 1,
      hooks: [{ id: 'route-two', when: 'second route', workflows: ['second.md'], scope: 'universal' }],
    });
    const staleAudit = await run(['audit', '--repo', repo, '--json']);
    assert(
      ['blocked', 'conflict'].includes(staleAudit.templateContent?.status),
      'partial fixtures must expose template comparison without suppressing adoption checks',
    );
    assert(staleAudit.issues.some((issue) => issue.message.includes('routing card is stale')));

    await run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']);
    const refreshed = await fs.readFile(cursorRule, 'utf8');
    assert.match(refreshed, /customKey: preserved/);
    assert.match(refreshed, /Human-maintained note/);
    assert.match(refreshed, /route-two/);
    assert.doesNotMatch(refreshed, /route-one/);
    assert.match(refreshed, /devrules is the authoritative shared engineering context/);
    assert.doesNotMatch(refreshed, /ensure-agent --apply --json/, 'project entry adapters must not duplicate devrules bootstrap rules');
    assert.doesNotMatch(refreshed, /Development must follow first principles/, 'project entry adapters must not duplicate devrules rule bodies');
    const refreshedAgents = await fs.readFile(path.join(repo, 'AGENTS.md'), 'utf8');
    assert.match(refreshedAgents, /Human-maintained Agent note/);
    assert.match(refreshedAgents, /route-two/);
    assert.doesNotMatch(refreshedAgents, /route-one/);
    assert.equal((refreshedAgents.match(/DEVRULES:ROUTING-START/g) || []).length, 1);
    assert.equal((refreshedAgents.match(/DEVRULES:ROUTING-END/g) || []).length, 1);
    assert.doesNotMatch(refreshedAgents, /Phase 3 - acceptance|Runtime evidence|Phase 2 - implementation/);
    claudeContent = await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8');
    assert.match(claudeContent, /Human-maintained Claude note/);
    assert.doesNotMatch(claudeContent, /Phase 3 - acceptance|Runtime evidence|Phase 2 - implementation/);
    const idempotent = await run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']);
    assert(idempotent.actions.every((action) => action.action === 'skip'));

    await writeJson(path.join(repo, 'devrules', 'routing', 'root.json'), {
      schemaVersion: 1,
      domains: [{
        id: 'product-design',
        description: 'Product and design work.',
        manifest: 'routing/domains/product-design.json',
        signals: { promptPatterns: ['design'] },
      }],
    });
    await writeJson(path.join(repo, 'devrules', 'hooks', 'hooks.local.json'), {
      schemaVersion: 1,
      hooks: [{
        id: 'project-special',
        when: 'project-only work',
        workflows: ['project-special.md'],
        scope: 'project',
      }],
    });
    await run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']);
    for (const entryPath of [cursorRule, path.join(repo, 'AGENTS.md')]) {
      const hierarchical = await fs.readFile(entryPath, 'utf8');
      assert.match(hierarchical, /product-design -> devrules\/routing\/domains\/product-design\.json/);
      assert.match(hierarchical, /local:project-special -> devrules\/workflows\/project-special\.md/);
      assert.doesNotMatch(hierarchical, /route-two/);
      assert.match(hierarchical, /routing\/root\.json/);
    }
    await fs.writeFile(path.join(repo, 'devrules', 'routing', 'root.json'), '{invalid\n', 'utf8');
    const invalidCatalog = await renderCursorRoutingCard(repo);
    assert.equal(invalidCatalog.status, 'skip');
    assert.equal(invalidCatalog.reason, 'invalid routing catalog');
    assert.match(
      await fs.readFile(cursorRule, 'utf8'),
      /product-design -> devrules\/routing\/domains\/product-design\.json/,
      'an invalid catalog must not replace the last valid card with flat fallback',
    );
    await writeJson(path.join(repo, 'devrules', 'routing', 'root.json'), {
      schemaVersion: 1,
      domains: [{
        id: 'product-design',
        description: 'Product and design work.',
        manifest: 'routing/domains/product-design.json',
        signals: { promptPatterns: ['design'] },
      }],
    });

    const safeConfig = {
      entryFiles: { create: ['AGENTS.md', '.cursor/rules/devrules.mdc'], bindIfPresent: ['CLAUDE.md'] },
      sourceRoots: ['src'],
    };
    const agentsPath = path.join(repo, 'AGENTS.md');
    const agentsBeforeUnsafeChecks = await fs.readFile(agentsPath, 'utf8');
    const outsideCanary = path.join(tempRoot, 'outside-canary.md');
    await fs.writeFile(outsideCanary, 'outside canary\n');
    await writeJson(path.join(repo, 'devrules', 'config.json'), {
      entryFiles: { create: ['AGENTS.md', '../outside-canary.md'], bindIfPresent: [] },
    });
    await assert.rejects(run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']));
    assert.equal(await fs.readFile(outsideCanary, 'utf8'), 'outside canary\n');
    assert.equal(await fs.readFile(agentsPath, 'utf8'), agentsBeforeUnsafeChecks,
      'the complete entry set is validated before the first otherwise-valid entry is written');

    const gitCanary = path.join(repo, '.git', 'config');
    const gitCanaryBefore = await fs.readFile(gitCanary, 'utf8');
    await writeJson(path.join(repo, 'devrules', 'config.json'), {
      entryFiles: { create: ['.git/config'], bindIfPresent: [] },
    });
    await assert.rejects(run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']));
    assert.equal(await fs.readFile(gitCanary, 'utf8'), gitCanaryBefore);

    const alwaysPath = path.join(repo, 'devrules', 'always-readme.md');
    const alwaysBefore = await fs.readFile(alwaysPath, 'utf8');
    await writeJson(path.join(repo, 'devrules', 'config.json'), {
      entryFiles: { create: ['devrules/always-readme.md'], bindIfPresent: [] },
    });
    await assert.rejects(run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']));
    assert.equal(await fs.readFile(alwaysPath, 'utf8'), alwaysBefore);

    const outsideParent = path.join(tempRoot, 'outside-parent');
    await fs.mkdir(outsideParent);
    await fs.writeFile(path.join(outsideParent, 'canary.txt'), 'parent canary\n');
    await fs.symlink(outsideParent, path.join(repo, 'docs'));
    await writeJson(path.join(repo, 'devrules', 'config.json'), {
      entryFiles: { create: ['docs/AGENTS.md'], bindIfPresent: [] },
    });
    await assert.rejects(run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']));
    await assert.rejects(fs.access(path.join(outsideParent, 'AGENTS.md')));
    assert.equal(await fs.readFile(path.join(outsideParent, 'canary.txt'), 'utf8'), 'parent canary\n');

    const outsideSecret = path.join(tempRoot, 'outside-secret.txt');
    const linkedEntry = path.join(repo, 'LINKED-AGENT.md');
    await fs.writeFile(outsideSecret, 'external secret must remain outside\n');
    await fs.symlink(outsideSecret, linkedEntry);
    await writeJson(path.join(repo, 'devrules', 'config.json'), {
      entryFiles: { create: ['LINKED-AGENT.md'], bindIfPresent: [] },
    });
    await assert.rejects(run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']));
    assert.equal((await fs.lstat(linkedEntry)).isSymbolicLink(), true);
    assert.equal(await fs.readFile(outsideSecret, 'utf8'), 'external secret must remain outside\n');

    await writeJson(path.join(repo, 'devrules', 'config.json'), safeConfig);

    await fs.rm(cursorRule);
    const missingAudit = await run(['audit', '--repo', repo, '--json']);
    assert(missingAudit.issues.some((issue) => issue.severity === 'error' && issue.message.includes('is required but missing')));
    console.log('cursor entry selftest: PASS');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
