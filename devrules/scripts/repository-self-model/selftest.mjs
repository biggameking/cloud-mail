#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import {
  GOVERNED_TOP_LEVEL_DIRECTORIES,
  REQUIRED_NESTED_ANCHORS,
  REQUIRED_SYSTEM_MAP_SECTIONS,
  auditRepositorySelfModel,
  parseNameStatus,
} from './model.mjs';

const execFileAsync = promisify(execFile);

async function write(root, relativePath, content = '') {
  const target = path.join(root, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

async function buildFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-self-model-'));
  for (const directory of GOVERNED_TOP_LEVEL_DIRECTORIES) {
    await write(root, `${directory}/README.md`, `# ${directory}\n`);
  }
  for (const anchor of REQUIRED_NESTED_ANCHORS) {
    await write(root, anchor, `# ${anchor}\n`);
  }

  const rootFiles = [
    '.gitattributes', '.gitignore', 'AGENTS.md', 'CHANGELOG.md', 'CLAUDE.md',
    'DESIGN.example.md', 'DESIGN.template.md', 'config.json',
    'design-guard.allow.json', 'design-readme.md', 'design.config.json',
    'personal-data.json', 'template.json',
  ];
  for (const file of rootFiles) await write(root, file, `${file}\n`);

  await write(root, 'docs/debug-experience-system/project-package.json', '{}\n');
  await write(root, 'docs/agent-harness-continuity-v2.md', '# Agent harness continuity\n');
  await write(root, 'references/oh-my-pi-comparative-research.md', '# Oh My Pi research\n');
  await write(root, 'docs/archive/pi-plugin-capability-decoupling-plan.md', '# Historical Pi plan\n');
  await write(root, 'docs/archive/deepseek-harness-integration-development-plan.md', '# Historical DeepSeek plan\n');

  const rootEntries = [
    ...GOVERNED_TOP_LEVEL_DIRECTORIES,
    ...rootFiles,
    'README.md',
    'always-readme.md',
    'system-map.md',
  ];
  const references = rootEntries
    .map((entry) => `\`${entry}${GOVERNED_TOP_LEVEL_DIRECTORIES.includes(entry) ? '/' : ''}\``)
    .join('\n');
  await write(root, 'README.md', `# Root\n${references}\n`);
  await write(
    root,
    'system-map.md',
    `${REQUIRED_SYSTEM_MAP_SECTIONS.join('\n')}\n${GOVERNED_TOP_LEVEL_DIRECTORIES.map((item) => `\`${item}/\``).join('\n')}\n`,
  );
  await write(root, 'always-readme.md', 'system-map.md\nscripts/repository-self-model/audit.mjs\n');
  await write(
    root,
    'rules/context-fractal.md',
    '## DevRules Source Repository Dogfood\nsingle canonical system map\n',
  );
  await write(
    root,
    '.github/PULL_REQUEST_TEMPLATE/devrules-feature.md',
    '## Self-model impact\nDocument-role impact\n',
  );
  await write(root, 'docs/README.md', '## Document Roles And Authority\nsystem-map.md\n');
  await write(root, 'docs/archive/README.md', 'document_role: historical_archive\n');
  await write(root, 'docs/debug-experience-system/README.md', 'document_role: initiative_package\n');
  await write(
    root,
    'docs/pi-plugin-capability-decoupling-plan.md',
    'document_role: plan_status_index\n',
  );
  await write(
    root,
    'docs/deepseek-harness-integration-development-plan.md',
    'document_role: plan_status_index\n',
  );
  return root;
}

function hasCode(result, code) {
  return result.issues.some((item) => item.code === code);
}

async function main() {
  const roots = [];
  try {
    const baseline = await buildFixture();
    roots.push(baseline);
    assert.equal((await auditRepositorySelfModel({ root: baseline })).status, 'pass');

    const deadCommand = await buildFixture();
    roots.push(deadCommand);
    await write(deadCommand, 'scripts/present-selftest.mjs', '\n');
    await write(deadCommand, 'workflows/example.md', '```bash\nnode scripts/present-selftest.mjs\nnode devrules/scripts/present-selftest.mjs\n```\n');
    assert.equal((await auditRepositorySelfModel({ root: deadCommand })).status, 'pass');
    await write(deadCommand, 'docs/repository-audit/old.md', 'node scripts/retired-selftest.mjs\n');
    assert.equal((await auditRepositorySelfModel({ root: deadCommand })).status, 'pass', 'archived audit records are history');
    await write(deadCommand, 'workflows/example.md', 'node scripts/missing-selftest.mjs --strict\n');
    assert.ok(hasCode(await auditRepositorySelfModel({ root: deadCommand }), 'dead-script-command'));

    const ignoredRuntime = await buildFixture();
    roots.push(ignoredRuntime);
    await write(ignoredRuntime, '.gitignore', '.runtime-cache/\n');
    await write(ignoredRuntime, '.runtime-cache/state.json', '{}\n');
    await execFileAsync('git', ['-C', ignoredRuntime, 'init', '--quiet']);
    assert.equal((await auditRepositorySelfModel({ root: ignoredRuntime })).status, 'pass');

    const newBoundary = await buildFixture();
    roots.push(newBoundary);
    await write(newBoundary, 'new-domain/catalog.json', '{}\n');
    await fs.appendFile(path.join(newBoundary, 'README.md'), '`new-domain/`\n');
    const unowned = await auditRepositorySelfModel({ root: newBoundary });
    assert.ok(hasCode(unowned, 'missing-directory-readme'));
    assert.ok(hasCode(unowned, 'system-map-missing-subsystem'));
    await write(newBoundary, 'new-domain/README.md', '# Conditional domain owner\n');
    await fs.appendFile(path.join(newBoundary, 'system-map.md'), '`new-domain/`\n');
    assert.equal((await auditRepositorySelfModel({ root: newBoundary })).status, 'pass');

    const missingRoot = await buildFixture();
    roots.push(missingRoot);
    await fs.rm(path.join(missingRoot, 'README.md'));
    assert.ok(hasCode(await auditRepositorySelfModel({ root: missingRoot }), 'missing-root-document'));

    const duplicateMap = await buildFixture();
    roots.push(duplicateMap);
    await write(duplicateMap, 'devrules-map.md', '# duplicate\n');
    const duplicateMapResult = await auditRepositorySelfModel({ root: duplicateMap });
    assert.ok(hasCode(duplicateMapResult, 'parallel-document-owner'));
    assert.ok(hasCode(duplicateMapResult, 'parallel-system-map'));

    const secondRootMap = await buildFixture();
    roots.push(secondRootMap);
    await write(secondRootMap, 'architecture-map.md', '# duplicate\n');
    assert.ok(hasCode(await auditRepositorySelfModel({ root: secondRootMap }), 'parallel-system-map'));

    const missingAreaReadme = await buildFixture();
    roots.push(missingAreaReadme);
    await fs.rm(path.join(missingAreaReadme, 'integrations/README.md'));
    assert.ok(hasCode(await auditRepositorySelfModel({ root: missingAreaReadme }), 'missing-directory-readme'));

    const missingSystemEntry = await buildFixture();
    roots.push(missingSystemEntry);
    const systemMapPath = path.join(missingSystemEntry, 'system-map.md');
    const systemMap = await fs.readFile(systemMapPath, 'utf8');
    await fs.writeFile(systemMapPath, systemMap.replace('`workflows/`', 'workflows'), 'utf8');
    assert.ok(hasCode(await auditRepositorySelfModel({ root: missingSystemEntry }), 'system-map-missing-subsystem'));

    const missingSystemSection = await buildFixture();
    roots.push(missingSystemSection);
    const missingSectionPath = path.join(missingSystemSection, 'system-map.md');
    const missingSection = await fs.readFile(missingSectionPath, 'utf8');
    await fs.writeFile(
      missingSectionPath,
      missingSection.replace('## 10. Authority And Side-Effect Matrix', '## Authority'),
      'utf8',
    );
    assert.ok(hasCode(await auditRepositorySelfModel({ root: missingSystemSection }), 'system-map-missing-section'));

    const genericProgress = await buildFixture();
    roots.push(genericProgress);
    await write(genericProgress, 'docs/development-progress.md', '# generic\n');
    assert.ok(hasCode(await auditRepositorySelfModel({ root: genericProgress }), 'parallel-document-owner'));

    const genericExecutionPlan = await buildFixture();
    roots.push(genericExecutionPlan);
    await write(genericExecutionPlan, 'docs/execution-plan/README.md', '# generic\n');
    assert.ok(hasCode(await auditRepositorySelfModel({ root: genericExecutionPlan }), 'parallel-document-owner'));

    const misplacedResearch = await buildFixture();
    roots.push(misplacedResearch);
    await write(misplacedResearch, 'docs/oh-my-pi-comparative-research.md', '# misplaced\n');
    assert.ok(hasCode(await auditRepositorySelfModel({ root: misplacedResearch }), 'parallel-document-owner'));

    const missingPackage = await buildFixture();
    roots.push(missingPackage);
    await fs.rm(path.join(missingPackage, 'docs/debug-experience-system'), { recursive: true });
    assert.ok(hasCode(await auditRepositorySelfModel({ root: missingPackage }), 'missing-nested-readme'));

    const missingRole = await buildFixture();
    roots.push(missingRole);
    await write(missingRole, 'docs/pi-plugin-capability-decoupling-plan.md', '# stale plan\n');
    assert.ok(hasCode(await auditRepositorySelfModel({ root: missingRole }), 'document-role-missing'));

    const functionalNoMap = await buildFixture();
    roots.push(functionalNoMap);
    const functionalFail = await auditRepositorySelfModel({
      root: functionalNoMap,
      changedEntries: [{ status: 'A', paths: ['rules/example.md'] }],
    });
    assert.ok(hasCode(functionalFail, 'system-map-update-required'), 'a new functional owner changes topology');
    for (const bodyEdit of ['rules/example.md', 'workflows/example.md', 'scripts/devrules-lib/engine.mjs', 'hooks/adapter.mjs', '.github/PULL_REQUEST_TEMPLATE/other.md']) {
      const edited = await auditRepositorySelfModel({ root: functionalNoMap, changedEntries: [{ status: 'M', paths: [bodyEdit] }] });
      assert.ok(!hasCode(edited, 'system-map-update-required'), `editing an existing body does not force a map edit: ${bodyEdit}`);
    }
    for (const testPath of ['scripts/new-feature-selftest.mjs', 'scripts/new-feature-test-support.mjs', 'scripts/fixtures/example/page.mjs']) {
      const addedTest = await auditRepositorySelfModel({ root: functionalNoMap, changedEntries: [{ status: 'A', paths: [testPath] }] });
      assert.ok(!hasCode(addedTest, 'system-map-update-required'), `tests and fixtures never change topology: ${testPath}`);
    }
    for (const registryPath of ['routing/root.json', 'modules/example/module.json', 'hooks/hooks.module.json', 'hooks/gate-registry.json', 'scripts/devrules-lib/cli-command-registry.mjs', 'always-readme.md']) {
      const registryEdit = await auditRepositorySelfModel({ root: functionalNoMap, changedEntries: [{ status: 'M', paths: [registryPath] }] });
      assert.ok(hasCode(registryEdit, 'system-map-update-required'), `topology registry edits require the map: ${registryPath}`);
    }
    const deleted = await auditRepositorySelfModel({ root: functionalNoMap, changedEntries: [{ status: 'D', paths: ['workflows/retired.md'] }] });
    assert.ok(hasCode(deleted, 'system-map-update-required'), 'retiring a functional owner changes topology');

    for (const recordPath of ['memory/decisions.md', 'memory/evolution-suggestions.md', 'memory/archive/decisions-old.md', 'registry/change-effectiveness-ledger.json', 'delivery/changes/example/evidence.json']) {
      const recordOnly = await auditRepositorySelfModel({ root: functionalNoMap, changedEntries: [{ status: 'M', paths: [recordPath] }] });
      assert.ok(!hasCode(recordOnly, 'system-map-update-required'), `data record does not change topology: ${recordPath}`);
    }
    const registryChange = await auditRepositorySelfModel({ root: functionalNoMap, changedEntries: [{ status: 'M', paths: ['registry/capabilities.json'] }] });
    assert.ok(hasCode(registryChange, 'system-map-update-required'), 'executable registries remain functional');

    const functionalWithMap = await buildFixture();
    roots.push(functionalWithMap);
    const functionalPass = await auditRepositorySelfModel({
      root: functionalWithMap,
      changedEntries: [
        { status: 'A', paths: ['rules/example.md'] },
        { status: 'M', paths: ['rules/README.md'] },
        { status: 'M', paths: ['system-map.md'] },
      ],
    });
    assert.equal(functionalPass.status, 'pass', JSON.stringify(functionalPass.issues));

    const deliverySchemaNoMap = await buildFixture();
    roots.push(deliverySchemaNoMap);
    const deliverySchemaFail = await auditRepositorySelfModel({
      root: deliverySchemaNoMap,
      changedEntries: [{ status: 'M', paths: ['delivery/schema/example.schema.json'] }],
    });
    assert.ok(hasCode(deliverySchemaFail, 'system-map-update-required'));

    const governanceNoMap = await buildFixture();
    roots.push(governanceNoMap);
    const governanceFail = await auditRepositorySelfModel({
      root: governanceNoMap,
      changedEntries: [{ status: 'R100', paths: ['rules/context-fractal.md', 'rules/context-layers.md'] }],
    });
    assert.ok(hasCode(governanceFail, 'system-map-update-required'), 'renaming a governance owner changes topology');

    const githubTemplateNoMap = await buildFixture();
    roots.push(githubTemplateNoMap);
    const githubTemplateFail = await auditRepositorySelfModel({
      root: githubTemplateNoMap,
      changedEntries: [{ status: 'A', paths: ['.github/PULL_REQUEST_TEMPLATE/other.md'] }],
    });
    assert.ok(hasCode(githubTemplateFail, 'system-map-update-required'));

    const structuralNoReadme = await buildFixture();
    roots.push(structuralNoReadme);
    await write(structuralNoReadme, 'scripts/new-system/engine.mjs', 'export {};\n');
    const structuralFail = await auditRepositorySelfModel({
      root: structuralNoReadme,
      changedEntries: [
        { status: 'A', paths: ['scripts/new-system/engine.mjs'] },
        { status: 'M', paths: ['system-map.md'] },
      ],
    });
    assert.ok(hasCode(structuralFail, 'readme-update-required'));

    const structuralWithReadme = await buildFixture();
    roots.push(structuralWithReadme);
    await write(structuralWithReadme, 'scripts/new-system/README.md', '# New system\n');
    await write(structuralWithReadme, 'scripts/new-system/engine.mjs', 'export {};\n');
    const structuralPass = await auditRepositorySelfModel({
      root: structuralWithReadme,
      changedEntries: [
        { status: 'A', paths: ['scripts/new-system/README.md'] },
        { status: 'A', paths: ['scripts/new-system/engine.mjs'] },
        { status: 'M', paths: ['system-map.md'] },
      ],
    });
    assert.equal(structuralPass.status, 'pass');

    const docsOnly = await buildFixture();
    roots.push(docsOnly);
    assert.equal((await auditRepositorySelfModel({
      root: docsOnly,
      changedEntries: [{ status: 'M', paths: ['docs/note.md'] }],
    })).status, 'pass');

    const deliveryOnly = await buildFixture();
    roots.push(deliveryOnly);
    assert.equal((await auditRepositorySelfModel({
      root: deliveryOnly,
      changedEntries: [{ status: 'A', paths: ['delivery/changes/example/report.md'] }],
    })).status, 'pass');

    const generatedOnly = await buildFixture();
    roots.push(generatedOnly);
    assert.equal((await auditRepositorySelfModel({
      root: generatedOnly,
      changedEntries: [{ status: 'M', paths: ['hooks/hooks.json'] }],
    })).status, 'pass');

    assert.deepEqual(parseNameStatus('M\trules/a.md\nR100\told.md\tnew.md\n'), [
      { status: 'M', paths: ['rules/a.md'] },
      { status: 'R100', paths: ['old.md', 'new.md'] },
    ]);
    assert.deepEqual(parseNameStatus('M\trules\\windows.md\n'), [
      { status: 'M', paths: ['rules/windows.md'] },
    ]);

    console.log('repository-self-model selftest: pass (including new-root discovery and ignored-runtime isolation)');
  } finally {
    await Promise.all(roots.map((root) => fs.rm(root, { recursive: true, force: true })));
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
