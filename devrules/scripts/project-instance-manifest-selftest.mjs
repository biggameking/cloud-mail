#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { auditRepo, initializeRepo, scanRepo } from './devrules-lib/repo-init-audit.mjs';
import { convergeProjectInstance } from './devrules-lib/project-instance-convergence.mjs';
import { ensureManifest } from './devrules-lib/instance-bootstrap.mjs';
import { ensureProjectTruth } from './devrules-lib/project-truth.mjs';
import { ensureReadmeAnchor, pruneGeneratedReadmeAnchors } from './devrules-lib/readme-anchors.mjs';
import {
  PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION,
  normalizeProjectRelativePath,
  readProjectInstanceManifest,
  validateProjectInstanceManifest,
} from './devrules-lib/project-instance-manifest.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-instance-manifest-'));

async function writeManifest(repo, content) {
  const manifestPath = path.join(repo, 'devrules', 'manifest.json');
  await fs.mkdir(path.dirname(manifestPath), { recursive: true });
  await fs.writeFile(manifestPath, content);
  return manifestPath;
}

async function assertInvalidManifest(manifestPath, expectedIssue) {
  await assert.rejects(
    readProjectInstanceManifest(manifestPath),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID'
      && error.issues.includes(expectedIssue),
  );
}

function minimalConfig() {
  return {
    initialization: { defaultAdoptionProfile: 'minimal' },
    detection: { semanticModules: { include: [], promoteCandidates: [] } },
  };
}

try {
  assert.equal(validateProjectInstanceManifest({ schemaVersion: PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION }).valid, true);
  assert.equal(validateProjectInstanceManifest({
    schemaVersion: 1,
    legacyImports: [{ source: 'rules/legacy.md', target: 'devrules/rules/legacy.md', mode: 'imported' }],
  }).valid, true);
  assert.equal(validateProjectInstanceManifest({
    schemaVersion: 1,
    directoryContractProjection: {
      schemaVersion: 1,
      catalogVersion: '2026.08.1',
      profile: 'swift-package',
      runtimeRoot: 'devrules/runtime',
      contractPath: 'devrules/project-directory-contract.json',
      extensionPath: 'devrules/project-directory-contract.extend.json',
      appliedAt: '2026-08-28T00:00:00.000Z',
    },
  }).valid, true);
  assert.equal(normalizeProjectRelativePath('./src/./nested'), 'src/nested');
  assert.equal(normalizeProjectRelativePath('src/../../outside'), null);
  for (const invalid of [
    { sourceRoots: ['src/../../outside'] },
    { semanticModules: ['/outside'] },
    { contextFractalProjection: { sourceRoots: ['../outside'] } },
    { contextFractalProjection: { semanticModules: ['.'] } },
    { anchorCandidates: [{ path: 'src/../../outside' }] },
    { legacyImports: [{ source: '../outside', target: 'devrules/rules/x.md', mode: 'imported' }] },
    { legacyImports: [{ source: 'rules/x.md', target: '/outside', mode: 'imported' }] },
    { directoryContractProjection: { schemaVersion: 1, runtimeRoot: '../outside' } },
  ]) {
    assert.equal(validateProjectInstanceManifest({ schemaVersion: 1, ...invalid }).valid, false);
  }
  assert.equal(validateProjectInstanceManifest({ schemaVersion: 2 }).valid, false);
  assert.equal(validateProjectInstanceManifest({ schemaVersion: 1, sourceRoots: 'src' }).valid, false);

  const unknownRepo = path.join(tempRoot, 'unknown-field');
  const unknownPath = await writeManifest(unknownRepo, '{"schemaVersion":1,"unknownPath":"../../outside"}\n');
  await assertInvalidManifest(unknownPath, 'manifest has unknown field: unknownPath');

  const convergenceRepo = path.join(tempRoot, 'convergence');
  await fs.mkdir(path.join(convergenceRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(convergenceRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  await fs.mkdir(path.join(convergenceRepo, 'src'), { recursive: true });
  await fs.writeFile(path.join(convergenceRepo, 'src', 'index.ts'), 'export {};\n');
  const malformedPath = await writeManifest(convergenceRepo, '{"schemaVersion":1\n');
  const malformedBefore = await fs.readFile(malformedPath, 'utf8');
  await assertInvalidManifest(malformedPath, 'JSON is malformed');
  await assert.rejects(
    convergeProjectInstance(convergenceRepo, true, [], {
      config: minimalConfig(),
      sourceRoots: ['src'],
      semanticModules: [],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID',
  );
  assert.equal(await fs.readFile(malformedPath, 'utf8'), malformedBefore);
  await assert.rejects(fs.access(path.join(convergenceRepo, 'src', 'README.md')), /ENOENT/);

  const invalidSchemaRepo = path.join(tempRoot, 'invalid-schema');
  await fs.mkdir(path.join(invalidSchemaRepo, 'devrules'), { recursive: true });
  const invalidSchemaPath = await writeManifest(invalidSchemaRepo, '{"schemaVersion":2,"system":"devrules"}\n');
  const invalidSchemaBefore = await fs.readFile(invalidSchemaPath, 'utf8');
  await assertInvalidManifest(invalidSchemaPath, 'schemaVersion must be 1');
  await assert.rejects(
    ensureManifest(
      invalidSchemaRepo,
      { schemaVersion: 1, hooks: { enabled: true } },
      path.join(invalidSchemaRepo, 'devrules', 'config.json'),
      [],
      [],
      [],
      [],
      [],
      'minimal',
      1,
      [],
      true,
      true,
      [],
      '9.9.0',
    ),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID',
  );
  assert.equal(await fs.readFile(invalidSchemaPath, 'utf8'), invalidSchemaBefore);

  const bootstrapRepo = path.join(tempRoot, 'bootstrap');
  const bootstrapManifestPath = await writeManifest(bootstrapRepo, '{"schemaVersion":1,"sourceRoots":"src"}\n');
  const bootstrapBefore = await fs.readFile(bootstrapManifestPath, 'utf8');
  await assert.rejects(
    ensureProjectTruth(bootstrapRepo, true, [], {
      instanceConvergence: { config: minimalConfig(), sourceRoots: [], semanticModules: [] },
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID',
  );
  assert.equal(await fs.readFile(bootstrapManifestPath, 'utf8'), bootstrapBefore);
  await assert.rejects(
    fs.access(path.join(bootstrapRepo, 'devrules', 'memory', 'project-truth.md')),
    /ENOENT/,
  );

  const initializeRepoRoot = path.join(tempRoot, 'initialize');
  const initializeManifestPath = await writeManifest(initializeRepoRoot, '{"schemaVersion":0}\n');
  const initializeBefore = await fs.readFile(initializeManifestPath, 'utf8');
  await assert.rejects(
    initializeRepo(initializeRepoRoot, { apply: true }, {
      templateRoot: tempRoot,
      version: '9.9.0',
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID',
  );
  assert.equal(await fs.readFile(initializeManifestPath, 'utf8'), initializeBefore);
  await assert.rejects(fs.access(path.join(initializeRepoRoot, 'devrules', 'config.json')), /ENOENT/);

  const traversalRepo = path.join(tempRoot, 'traversal');
  await fs.mkdir(path.join(traversalRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(traversalRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  await fs.mkdir(path.join(tempRoot, 'outside'), { recursive: true });
  await fs.writeFile(path.join(tempRoot, 'outside', 'index.ts'), 'export {};\n');
  const traversalManifestPath = await writeManifest(traversalRepo, `${JSON.stringify({
    schemaVersion: 1,
    system: 'devrules',
    sourceRoots: ['src/../../outside'],
  })}\n`);
  const traversalBefore = await fs.readFile(traversalManifestPath, 'utf8');
  await assert.rejects(
    convergeProjectInstance(traversalRepo, true, [], {
      config: minimalConfig(),
      sourceRoots: [],
      semanticModules: [],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID'
      && error.issues.some((issue) => issue.includes('sourceRoots')),
  );
  assert.equal(await fs.readFile(traversalManifestPath, 'utf8'), traversalBefore);
  await assert.rejects(fs.access(path.join(tempRoot, 'outside', 'README.md')), /ENOENT/);
  const traversalScan = await scanRepo(traversalRepo);
  assert.equal(traversalScan.manifestValidationError.code, 'PROJECT_INSTANCE_MANIFEST_INVALID');
  const traversalAudit = await auditRepo(traversalRepo, traversalScan);
  assert(traversalAudit.issues.some((issue) => /project manifest is invalid/.test(issue.message)));

  const optionTraversalRepo = path.join(tempRoot, 'option-traversal');
  await fs.mkdir(path.join(optionTraversalRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(optionTraversalRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  const optionManifestPath = await writeManifest(optionTraversalRepo, '{"schemaVersion":1}\n');
  await assert.rejects(
    convergeProjectInstance(optionTraversalRepo, true, [], {
      config: minimalConfig(),
      sourceRoots: ['src/../../outside'],
      semanticModules: [],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_PATH_INVALID',
  );
  await assert.rejects(fs.access(path.join(tempRoot, 'outside', 'README.md')), /ENOENT/);
  assert.equal(await fs.readFile(optionManifestPath, 'utf8'), '{"schemaVersion":1}\n');

  const configTraversalRepo = path.join(tempRoot, 'config-traversal');
  await fs.mkdir(path.join(configTraversalRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(configTraversalRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  const configManifestPath = await writeManifest(configTraversalRepo, '{"schemaVersion":1}\n');
  await assert.rejects(
    convergeProjectInstance(configTraversalRepo, true, [], {
      config: {
        ...minimalConfig(),
        detection: {
          ...minimalConfig().detection,
          sourceRoots: { include: ['src/../../outside'], exclude: [] },
        },
      },
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_PATH_INVALID',
  );
  assert.equal(await fs.readFile(configManifestPath, 'utf8'), '{"schemaVersion":1}\n');
  await assert.rejects(fs.access(path.join(tempRoot, 'outside', 'README.md')), /ENOENT/);

  const detectorTraversalRepo = path.join(tempRoot, 'detector-traversal');
  await fs.mkdir(path.join(detectorTraversalRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(detectorTraversalRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  const detectorManifestPath = await writeManifest(detectorTraversalRepo, '{"schemaVersion":1}\n');
  await assert.rejects(
    convergeProjectInstance(detectorTraversalRepo, true, [], {
      config: minimalConfig(),
      detectSourceRoots: async () => ['src/../../outside'],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_PATH_INVALID',
  );
  assert.equal(await fs.readFile(detectorManifestPath, 'utf8'), '{"schemaVersion":1}\n');
  await assert.rejects(fs.access(path.join(tempRoot, 'outside', 'README.md')), /ENOENT/);

  const symlinkRepo = path.join(tempRoot, 'symlink');
  const symlinkTarget = path.join(tempRoot, 'symlink-target-manifest.json');
  await fs.mkdir(path.join(symlinkRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(symlinkRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  const symlinkTargetContent = '{"schemaVersion":1,"sourceRoots":["../../outside"],"unknown":"must-not-be-read"}\n';
  await fs.writeFile(symlinkTarget, symlinkTargetContent);
  await fs.symlink(symlinkTarget, path.join(symlinkRepo, 'devrules', 'manifest.json'));
  await assert.rejects(
    convergeProjectInstance(symlinkRepo, true, [], {
      config: minimalConfig(),
      sourceRoots: [],
      semanticModules: [],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID'
      && error.issues.includes('manifest must be a regular file'),
  );
  assert.equal(await fs.readFile(symlinkTarget, 'utf8'), symlinkTargetContent);
  await assert.rejects(fs.access(path.join(symlinkRepo, 'src', 'README.md')), /ENOENT/);
  const symlinkScan = await scanRepo(symlinkRepo);
  assert.equal(symlinkScan.manifestValidationError.code, 'PROJECT_INSTANCE_MANIFEST_INVALID');
  const symlinkAudit = await auditRepo(symlinkRepo, symlinkScan);
  assert(symlinkAudit.issues.some((issue) => /manifest must be a regular file/.test(issue.message)));

  const devrulesSymlinkRepo = path.join(tempRoot, 'devrules-symlink');
  const devrulesSymlinkTarget = path.join(tempRoot, 'devrules-symlink-target');
  await fs.mkdir(devrulesSymlinkTarget, { recursive: true });
  await fs.writeFile(path.join(devrulesSymlinkTarget, 'manifest.json'), '{"schemaVersion":1,"unknown":"must-not-be-read"}\n');
  await fs.mkdir(devrulesSymlinkRepo, { recursive: true });
  await fs.symlink(devrulesSymlinkTarget, path.join(devrulesSymlinkRepo, 'devrules'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(
    convergeProjectInstance(devrulesSymlinkRepo, true, [], {
      config: minimalConfig(),
      sourceRoots: [],
      semanticModules: [],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID'
      && error.issues.includes('manifest parent must be a regular directory'),
  );
  const devrulesSymlinkScan = await scanRepo(devrulesSymlinkRepo);
  assert.equal(devrulesSymlinkScan.devrulesRootValidationError.code, 'PROJECT_INSTANCE_MANIFEST_INVALID');
  const devrulesSymlinkAudit = await auditRepo(devrulesSymlinkRepo, devrulesSymlinkScan);
  assert(devrulesSymlinkAudit.issues.some((issue) => /manifest parent must be a regular directory/.test(issue.message)));
  assert.equal(await fs.readFile(path.join(devrulesSymlinkTarget, 'manifest.json'), 'utf8'), '{"schemaVersion":1,"unknown":"must-not-be-read"}\n');

  const sourceSymlinkRepo = path.join(tempRoot, 'source-symlink');
  const sourceSymlinkTarget = path.join(tempRoot, 'source-symlink-target');
  await fs.mkdir(path.join(sourceSymlinkRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(sourceSymlinkRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  await fs.mkdir(sourceSymlinkTarget, { recursive: true });
  await fs.writeFile(path.join(sourceSymlinkTarget, 'index.ts'), 'export {};\n');
  await fs.symlink(sourceSymlinkTarget, path.join(sourceSymlinkRepo, 'src'), process.platform === 'win32' ? 'junction' : 'dir');
  const sourceSymlinkManifestPath = await writeManifest(sourceSymlinkRepo, '{"schemaVersion":1,"system":"devrules"}\n');
  await assert.rejects(
    convergeProjectInstance(sourceSymlinkRepo, true, [], {
      config: minimalConfig(),
      sourceRoots: ['src'],
      semanticModules: [],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_PATH_INVALID',
  );
  assert.equal(await fs.readFile(sourceSymlinkManifestPath, 'utf8'), '{"schemaVersion":1,"system":"devrules"}\n');
  assert.equal(await fs.readFile(path.join(sourceSymlinkTarget, 'index.ts'), 'utf8'), 'export {};\n');
  await assert.rejects(fs.access(path.join(sourceSymlinkTarget, 'README.md')), /ENOENT/);

  const semanticSymlinkRepo = path.join(tempRoot, 'semantic-symlink');
  const semanticSymlinkTarget = path.join(tempRoot, 'semantic-symlink-target');
  await fs.mkdir(path.join(semanticSymlinkRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(semanticSymlinkRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  await fs.mkdir(path.join(semanticSymlinkRepo, 'src'), { recursive: true });
  await fs.mkdir(semanticSymlinkTarget, { recursive: true });
  await fs.writeFile(path.join(semanticSymlinkTarget, 'index.ts'), 'export {};\n');
  await fs.symlink(semanticSymlinkTarget, path.join(semanticSymlinkRepo, 'src', 'feature'), process.platform === 'win32' ? 'junction' : 'dir');
  const semanticSymlinkManifestPath = await writeManifest(semanticSymlinkRepo, `${JSON.stringify({
    schemaVersion: 1,
    system: 'devrules',
    sourceRoots: ['src'],
    semanticModules: ['src/feature'],
  })}\n`);
  await assert.rejects(
    convergeProjectInstance(semanticSymlinkRepo, false, [], {
      config: minimalConfig(),
      sourceRoots: ['src'],
      semanticModules: ['src/feature'],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_PATH_INVALID',
  );
  assert.equal(await fs.readFile(semanticSymlinkManifestPath, 'utf8'), `${JSON.stringify({
    schemaVersion: 1,
    system: 'devrules',
    sourceRoots: ['src'],
    semanticModules: ['src/feature'],
  })}\n`);
  assert.equal(await fs.readFile(path.join(semanticSymlinkTarget, 'index.ts'), 'utf8'), 'export {};\n');
  await assert.rejects(fs.access(path.join(semanticSymlinkTarget, 'README.md')), /ENOENT/);

  const readmeSymlinkRepo = path.join(tempRoot, 'readme-symlink');
  const readmeSymlinkTarget = path.join(tempRoot, 'readme-symlink-target');
  await fs.mkdir(path.join(readmeSymlinkRepo, 'devrules', 'src'), { recursive: true });
  await fs.writeFile(path.join(readmeSymlinkRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  await fs.mkdir(path.join(readmeSymlinkRepo, 'src'), { recursive: true });
  await fs.writeFile(path.join(readmeSymlinkRepo, 'devrules', 'manifest.json'), '{"schemaVersion":1,"system":"devrules"}\n');
  await fs.writeFile(readmeSymlinkTarget, 'README target must remain unchanged\n');
  await fs.symlink(readmeSymlinkTarget, path.join(readmeSymlinkRepo, 'src', 'README.md'));
  await assert.rejects(
    convergeProjectInstance(readmeSymlinkRepo, true, [], {
      config: minimalConfig(),
      sourceRoots: ['src'],
      semanticModules: [],
    }),
    (error) => error?.code === 'PROJECT_INSTANCE_PATH_INVALID',
  );
  assert.equal(await fs.readFile(readmeSymlinkTarget, 'utf8'), 'README target must remain unchanged\n');

  const nonRegularRepo = path.join(tempRoot, 'non-regular');
  await fs.mkdir(path.join(nonRegularRepo, 'devrules', 'manifest.json'), { recursive: true });
  await assert.rejects(
    readProjectInstanceManifest(path.join(nonRegularRepo, 'devrules', 'manifest.json')),
    (error) => error?.code === 'PROJECT_INSTANCE_MANIFEST_INVALID'
      && error.issues.includes('manifest must be a regular file'),
  );

  const nestedRepo = path.join(tempRoot, 'nested');
  await fs.mkdir(path.join(nestedRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(nestedRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  await fs.mkdir(path.join(nestedRepo, 'src', 'app', 'features'), { recursive: true });
  await fs.writeFile(path.join(nestedRepo, 'src', 'app', 'index.ts'), 'export {};\n');
  const nestedManifestPath = await writeManifest(nestedRepo, `${JSON.stringify({
    schemaVersion: 1,
    system: 'devrules',
    sourceRoots: ['./src/app'],
    semanticModules: ['src/app/features'],
    contextFractalProjection: {
      schemaVersion: 1,
      sourceRoots: ['./src/app'],
      semanticModules: ['src/app/features'],
    },
    anchorCandidates: [{ path: './src/app/features', reason: 'nested boundary' }],
    legacyImports: [{ source: './rules/legacy.md', target: './devrules/rules/legacy.md', mode: 'imported' }],
  }, null, 2)}\n`);
  const nestedResult = await convergeProjectInstance(nestedRepo, true, [], {
    config: minimalConfig(),
    sourceRoots: ['src/app'],
    semanticModules: ['src/app/features'],
  });
  assert.equal(nestedResult.status, 'applied');
  await fs.access(path.join(nestedRepo, 'src', 'app', 'README.md'));
  const nestedManifest = JSON.parse(await fs.readFile(nestedManifestPath, 'utf8'));
  assert.deepEqual(nestedManifest.sourceRoots, ['src/app']);
  assert.deepEqual(nestedManifest.semanticModules, ['src/app/features']);
  assert.deepEqual(nestedManifest.anchorCandidates, [{ path: 'src/app/features', reason: 'nested boundary' }]);
  assert.deepEqual(nestedManifest.legacyImports, [{ source: 'rules/legacy.md', target: 'devrules/rules/legacy.md', mode: 'imported' }]);

  const nestedBoundaryRepo = path.join(tempRoot, 'nested-boundary');
  await fs.mkdir(path.join(nestedBoundaryRepo, 'devrules'), { recursive: true });
  await fs.writeFile(path.join(nestedBoundaryRepo, 'devrules', 'always-readme.md'), '# devrules\n');
  await writeManifest(nestedBoundaryRepo, '{"schemaVersion":1,"system":"devrules","sourceRoots":["src"]}\n');
  await fs.mkdir(path.join(nestedBoundaryRepo, 'src', 'managed'), { recursive: true });
  await fs.writeFile(path.join(nestedBoundaryRepo, 'src', 'managed', 'index.ts'), 'export {};\n');
  await fs.mkdir(path.join(nestedBoundaryRepo, 'src', 'subrepo', '.git'), { recursive: true });
  await fs.writeFile(path.join(nestedBoundaryRepo, 'src', 'subrepo', 'index.ts'), 'export {};\n');
  const nestedAnchorActions = [];
  await ensureReadmeAnchor(nestedBoundaryRepo, 'src/managed', 'semantic-module', true, nestedAnchorActions);
  const nestedAnchor = await fs.readFile(path.join(nestedBoundaryRepo, 'src', 'managed', 'README.md'), 'utf8');
  const crlfAnchor = nestedAnchor.replaceAll('\n', '\r\n');
  await fs.writeFile(path.join(nestedBoundaryRepo, 'src', 'managed', 'README.md'), crlfAnchor);
  const crlfAnchorActions = [];
  await ensureReadmeAnchor(nestedBoundaryRepo, 'src/managed', 'semantic-module', false, crlfAnchorActions);
  assert(!crlfAnchorActions.some((action) => action.action === 'write'));
  await ensureReadmeAnchor(nestedBoundaryRepo, 'src/managed', 'semantic-module', true, []);
  assert.equal(await fs.readFile(path.join(nestedBoundaryRepo, 'src', 'managed', 'README.md'), 'utf8'), crlfAnchor);
  await fs.writeFile(path.join(nestedBoundaryRepo, 'src', 'subrepo', 'README.md'), nestedAnchor);
  const dryBoundaryActions = [];
  await convergeProjectInstance(nestedBoundaryRepo, false, dryBoundaryActions, {
    config: minimalConfig(),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  assert(!dryBoundaryActions.some((action) => String(action.path || '').includes('src/subrepo')));
  const applyBoundaryActions = [];
  await convergeProjectInstance(nestedBoundaryRepo, true, applyBoundaryActions, {
    config: minimalConfig(),
    sourceRoots: ['src'],
    semanticModules: [],
  });
  assert(!applyBoundaryActions.some((action) => String(action.path || '').includes('src/subrepo')));
  const nestedReadmeBeforePrune = await fs.readFile(path.join(nestedBoundaryRepo, 'src', 'subrepo', 'README.md'), 'utf8');
  const pruneActions = [];
  await pruneGeneratedReadmeAnchors(nestedBoundaryRepo, ['src'], true, pruneActions);
  assert.equal(await fs.readFile(path.join(nestedBoundaryRepo, 'src', 'subrepo', 'README.md'), 'utf8'), nestedReadmeBeforePrune);
  assert(!pruneActions.some((action) => String(action.path || '').includes('src/subrepo')));
  const boundaryScan = await scanRepo(nestedBoundaryRepo);
  assert(!boundaryScan.anchorTargets.includes('src/subrepo'));
  const boundaryAudit = await auditRepo(nestedBoundaryRepo, boundaryScan);
  assert(!boundaryAudit.issues.some((issue) => String(issue.message || '').includes('src/subrepo')));

  process.stdout.write('project instance manifest selftest: PASS\n');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
