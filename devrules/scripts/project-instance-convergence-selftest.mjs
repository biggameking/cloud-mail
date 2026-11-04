#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  collectExistingReadmeAnchors,
  README_ANCHOR_SCHEMA_VERSION,
  readmeAnchorHasPlaceholders,
  readmeAnchorSchemaVersion,
} from './devrules-lib/readme-anchors.mjs';
import { convergeProjectInstance } from './devrules-lib/project-instance-convergence.mjs';

function config(profile = 'minimal') {
  return {
    initialization: { defaultAdoptionProfile: profile },
    detection: {
      semanticModules: {
        include: [],
        promoteCandidates: [],
      },
    },
  };
}

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

async function createManagedProject(root, profile = 'minimal') {
  await fs.mkdir(path.join(root, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(root, 'devrules', 'always-readme.md'), '# devrules\n');
  await writeJson(path.join(root, 'devrules', 'template.json'), {
    schemaVersion: 1,
    templateId: 'fixture/devrules',
    version: '9.9.0',
    revision: 999,
  });
  await writeJson(path.join(root, 'devrules', 'manifest.json'), {
    schemaVersion: 1,
    system: 'devrules',
    devrulesVersion: '1.0.0',
    adoptionProfile: profile,
    installedModules: ['core-orchestration', 'context-fractal'],
    enabledModules: ['core-orchestration'],
    dormantModules: ['context-fractal'],
    sourceRoots: [],
    semanticModules: [],
    anchorCandidates: [],
    templateSyncApplied: false,
  });
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'index.ts'), 'export const fixture = true;\n');
}

const projectTruthWrapper = await fs.readFile(new URL('./devrules-lib/project-truth.mjs', import.meta.url), 'utf8');
assert.match(projectTruthWrapper, /convergeProjectInstance/);
assert.match(projectTruthWrapper, /project-truth-core\.mjs/);

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-instance-convergence-'));
try {
  const project = path.join(temp, 'project');
  await createManagedProject(project);

  const dryActions = [];
  const dry = await convergeProjectInstance(project, false, dryActions, {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  assert.equal(dry.apply, false);
  assert.equal(dry.readmeAnchorSchemaVersion, README_ANCHOR_SCHEMA_VERSION);
  await assert.rejects(fs.access(path.join(project, 'src', 'README.md')));
  assert(dryActions.some((action) => String(action.path || '').replaceAll('\\', '/').endsWith('src/README.md')));
  assert(dryActions.some((action) => String(action.path || '').replaceAll('\\', '/').endsWith('devrules/manifest.json')));

  const applyActions = [];
  const applied = await convergeProjectInstance(project, true, applyActions, {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  assert.equal(applied.profile, 'minimal');
  assert.deepEqual(applied.sourceRoots, ['src']);
  assert.deepEqual(applied.semanticModules, []);
  const readmePath = path.join(project, 'src', 'README.md');
  const readme = await fs.readFile(readmePath, 'utf8');
  assert.equal(readmeAnchorSchemaVersion(readme), 2);
  assert.match(readme, /Default read depth: shallow/);
  assert.match(readme, /Project Context/);
  assert.equal(await readmeAnchorHasPlaceholders(project, 'src'), false);
  const manifest = JSON.parse(await fs.readFile(path.join(project, 'devrules', 'manifest.json'), 'utf8'));
  assert.equal(manifest.devrulesVersion, '9.9.0');
  assert.equal(manifest.devrulesRevision, 999);
  assert.equal(manifest.templateSyncApplied, true);
  assert.equal(manifest.contextFractalProjection.readmeAnchorSchemaVersion, 2);
  assert(manifest.enabledModules.includes('context-fractal'));
  assert(!manifest.dormantModules.includes('context-fractal'));
  assert.deepEqual(manifest.contextFractalProjection.sourceRoots, ['src']);

  const authoritativeProject = path.join(temp, 'authoritative-project');
  await createManagedProject(authoritativeProject);
  const runtimeAuthority = path.join(temp, 'runtime-authority');
  await writeJson(path.join(runtimeAuthority, 'template.json'), {
    schemaVersion: 1,
    templateId: 'fixture/devrules',
    version: '10.0.0',
    revision: 1000,
  });
  const authoritative = await convergeProjectInstance(authoritativeProject, true, [], {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
    templateRoot: runtimeAuthority,
  });
  const authoritativeManifest = JSON.parse(await fs.readFile(
    path.join(authoritativeProject, 'devrules', 'manifest.json'),
    'utf8',
  ));
  assert.equal(authoritative.status, 'applied');
  assert.equal(authoritativeManifest.devrulesVersion, '10.0.0');
  assert.equal(authoritativeManifest.devrulesRevision, 1000);
  assert.notEqual(authoritativeManifest.devrulesVersion, '9.9.0',
    'an active runtime must not inherit the stale project template metadata');

  const caseAliasProject = path.join(temp, 'case-alias-project');
  await createManagedProject(caseAliasProject);
  const caseAliasActions = [];
  const caseAlias = await convergeProjectInstance(caseAliasProject, true, caseAliasActions, {
    config: config('minimal'),
    sourceRoots: ['src', 'SRC'],
    semanticModules: ['src', 'SRC'],
  });
  assert.equal(caseAlias.sourceRoots.length, 1,
    'physical aliases must converge to one source-root path');
  assert.equal(caseAlias.semanticModules.length, 0,
    'a source root must not also become a semantic-module alias');
  assert.equal(caseAliasActions.filter((action) => action.action === 'write'
    && String(action.path || '').replaceAll('\\', '/').endsWith('src/README.md')).length, 1,
    'one physical README target must be written at most once per apply');

  const idempotentActions = [];
  const idempotent = await convergeProjectInstance(project, true, idempotentActions, {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  assert.equal(idempotent.manifest.changed, false);
  assert(!idempotentActions.some((action) => ['write', 'copy'].includes(action.action)));

  const legacy = `# src\n\nHuman introduction stays.\n\n<!-- DEVRULES:README-ANCHOR-START -->\n## devrules Context Anchor\n\n- Path: \`src\`\n- Anchor type: source-root\n- Last reviewed: 2026-07-01\n\n### Responsibility\n\nOwns the public application shell.\n\n### Key Files\n\n| Path | Purpose | Public surface / side effects |\n| --- | --- | --- |\n| \`index.ts\` | public entry | exports application bootstrap |\n\n### Child Areas\n\n| Path | Responsibility |\n| --- | --- |\n| \`features/\` | product features |\n\n### Workflows And Checks\n\n- Relevant workflows: \`before-edit-route\`.\n- Required checks: \`npm test\`.\n\n### Update Rules\n\nUpdate this anchor when responsibilities change.\n<!-- DEVRULES:README-ANCHOR-END -->\n`;
  await fs.writeFile(readmePath, legacy);
  await convergeProjectInstance(project, true, [], {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  const upgraded = await fs.readFile(readmePath, 'utf8');
  assert.match(upgraded, /Human introduction stays\./);
  assert.match(upgraded, /Owns the public application shell\./);
  assert.match(upgraded, /exports application bootstrap/);
  assert.match(upgraded, /before-edit-route/);
  assert.equal(readmeAnchorSchemaVersion(upgraded), 2);
  assert.equal(await readmeAnchorHasPlaceholders(project, 'src'), false);

  await fs.mkdir(path.join(project, 'src', 'features', 'checkout'), { recursive: true });
  await fs.writeFile(path.join(project, 'src', 'features', 'checkout', 'index.ts'), 'export {};\n');
  const manifestFull = JSON.parse(await fs.readFile(path.join(project, 'devrules', 'manifest.json'), 'utf8'));
  manifestFull.adoptionProfile = 'full';
  await writeJson(path.join(project, 'devrules', 'manifest.json'), manifestFull);
  const full = await convergeProjectInstance(project, true, [], {
    config: config('full'),
    sourceRoots: ['src'],
    semanticModules: ['src/features/checkout'],
    anchorCandidates: [],
  });
  assert.deepEqual(full.semanticModules, ['src/features', 'src/features/checkout']);
  assert.equal(readmeAnchorSchemaVersion(await fs.readFile(
    path.join(project, 'src', 'features', 'checkout', 'README.md'),
    'utf8',
  )), 2);

  const discovered = await collectExistingReadmeAnchors(project);
  assert(discovered.some((anchor) => anchor.path === 'src'));
  assert(discovered.some((anchor) => anchor.path === 'src/features/checkout'));
  assert(discovered.every((anchor) => anchor.schemaVersion === 2));

  const baselineProject = path.join(temp, 'baseline-project');
  await createManagedProject(baselineProject, 'minimal');
  await fs.mkdir(path.join(baselineProject, 'src', 'services', 'payment'), { recursive: true });
  await fs.writeFile(path.join(baselineProject, 'src', 'services', 'payment', 'index.ts'), 'export {};\n');
  const baseline = await convergeProjectInstance(baselineProject, true, [], {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  assert.deepEqual(baseline.semanticModules, ['src/services', 'src/services/payment']);
  assert.equal(readmeAnchorSchemaVersion(await fs.readFile(
    path.join(baselineProject, 'src', 'services', 'README.md'),
    'utf8',
  )), 2);
  assert.equal(readmeAnchorSchemaVersion(await fs.readFile(
    path.join(baselineProject, 'src', 'services', 'payment', 'README.md'),
    'utf8',
  )), 2);

  const firstInit = path.join(temp, 'first-init');
  await fs.mkdir(path.join(firstInit, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(firstInit, 'devrules', 'always-readme.md'), '# devrules\n');
  await writeJson(path.join(firstInit, 'devrules', 'template.json'), {
    schemaVersion: 1,
    templateId: 'fixture/devrules',
    version: '9.9.0',
    revision: 999,
  });
  await fs.mkdir(path.join(firstInit, 'src'), { recursive: true });
  await fs.writeFile(path.join(firstInit, 'src', 'index.ts'), 'export {};\n');
  const initialized = await convergeProjectInstance(firstInit, true, [], {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  assert.equal(initialized.manifest.created, true);
  const provisionalManifest = JSON.parse(await fs.readFile(
    path.join(firstInit, 'devrules', 'manifest.json'),
    'utf8',
  ));
  assert.equal(provisionalManifest.devrulesVersion, '9.9.0');
  assert.equal(provisionalManifest.devrulesRevision, 999);
  assert.equal(provisionalManifest.contextFractalProjection.readmeAnchorSchemaVersion, 2);
  assert(provisionalManifest.enabledModules.includes('context-fractal'));
  assert.deepEqual(provisionalManifest.sourceRoots, ['src']);

  const plannedInit = path.join(temp, 'planned-init');
  await fs.mkdir(path.join(plannedInit, 'src'), { recursive: true });
  await fs.writeFile(path.join(plannedInit, 'src', 'index.ts'), 'export {};\n');
  const plannedActions = [];
  const planned = await convergeProjectInstance(plannedInit, false, plannedActions, {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
    allowPlannedInstance: true,
    templateRoot: path.join(firstInit, 'devrules'),
  });
  assert.equal(planned.plannedInstance, true);
  assert.equal(planned.manifest.created, true);
  assert(plannedActions.some((action) => String(action.path || '').replaceAll('\\', '/').endsWith('src/README.md')));
  assert(plannedActions.some((action) => String(action.path || '').replaceAll('\\', '/').endsWith('devrules/manifest.json')));
  await assert.rejects(fs.access(path.join(plannedInit, 'src', 'README.md')));
  await assert.rejects(fs.access(path.join(plannedInit, 'devrules', 'manifest.json')));

  const unmanaged = path.join(temp, 'unmanaged');
  await fs.mkdir(path.join(unmanaged, 'src'), { recursive: true });
  const skipped = await convergeProjectInstance(unmanaged, true, [], {
    config: config('minimal'),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.reason, 'no-project-local-devrules-instance');
  await assert.rejects(fs.access(path.join(unmanaged, 'src', 'README.md')));

  process.stdout.write('project instance convergence selftest: PASS\n');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
