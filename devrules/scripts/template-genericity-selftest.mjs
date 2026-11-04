#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';

import {
  collectRegisteredProjectIdentifiers,
  inspectManagedTemplatePayloadGenericity,
} from './devrules-lib/template-genericity.mjs';

const managedFiles = [
  {
    relPath: 'workflows/example.md',
    content: Buffer.from('ProjectAlpha and project-alpha are concrete identifiers.\nProject alpha is ordinary prose.\n'),
  },
  {
    relPath: 'scripts/example.mjs',
    content: Buffer.from("const ignoredToolDirectory = '.project-alpha';\nconst project = 'projectBeta';\n"),
  },
  {
    relPath: 'templates/asset.bin',
    content: Buffer.from([0, 1, 2, 3]),
  },
];

const failed = inspectManagedTemplatePayloadGenericity(
  managedFiles,
  ['project-alpha', 'ProjectBeta', 'shared-template'],
  { excludedIdentifiers: ['shared-template'] },
);
assert.equal(failed.status, 'fail');
assert.equal(failed.candidateCount, 2);
assert.equal(failed.scannedFileCount, 2);
assert.equal(failed.binaryFileCount, 1);
assert.deepEqual(
  failed.matches.map(({ projectIdentifier, relPath, line }) => ({ projectIdentifier, relPath, line })),
  [
    { projectIdentifier: 'ProjectBeta', relPath: 'scripts/example.mjs', line: 2 },
    { projectIdentifier: 'project-alpha', relPath: 'workflows/example.md', line: 1 },
    { projectIdentifier: 'project-alpha', relPath: 'workflows/example.md', line: 1 },
  ],
);
assert.equal(
  failed.matches.some(({ relPath, line }) => relPath === 'workflows/example.md' && line === 2),
  false,
  'ordinary spaced prose must not be treated as a concrete identifier alias',
);
assert.equal(
  failed.matches.some(({ relPath, line }) => relPath === 'scripts/example.mjs' && line === 1),
  false,
  'dot-prefixed generic tool directories must not be treated as project references',
);

const scoped = inspectManagedTemplatePayloadGenericity(
  managedFiles,
  ['project-alpha'],
  {
    scopedIdentifierExemptions: [{
      identifier: 'project-alpha',
      reason: 'Test-only global integration boundary.',
      paths: ['workflows/example.md'],
    }],
  },
);
assert.equal(scoped.status, 'pass');
assert.equal(scoped.scopedExemptionCount, 1);
assert.equal(scoped.exemptedMatchCount, 2);
assert.deepEqual(scoped.matches, []);

const scopedLeak = inspectManagedTemplatePayloadGenericity(
  [
    { relPath: 'integrations/project-alpha/config.json', content: Buffer.from('project-alpha\n') },
    { relPath: 'scripts/leak.mjs', content: Buffer.from('project-alpha\n') },
  ],
  ['project-alpha'],
  {
    scopedIdentifierExemptions: [{
      identifier: 'project-alpha',
      reason: 'Test-only global integration boundary.',
      pathPrefixes: ['integrations/project-alpha/'],
    }],
  },
);
assert.equal(scopedLeak.status, 'fail');
assert.equal(scopedLeak.exemptedMatchCount, 1);
assert.deepEqual(
  scopedLeak.matches.map(({ relPath }) => relPath),
  ['scripts/leak.mjs'],
  'a scoped exemption must not hide the same identifier outside its declared boundary',
);
assert.throws(
  () => inspectManagedTemplatePayloadGenericity(managedFiles, ['project-alpha'], {
    scopedIdentifierExemptions: [{
      identifier: 'project-alpha',
      reason: 'Invalid escape attempt.',
      pathPrefixes: ['../outside/'],
    }],
  }),
  /unsafe pathPrefix/,
);

const discovered = await collectRegisteredProjectIdentifiers({
  templateRoot: '/workspace/shared-template',
  sourceRoot: '/workspace/shared-template',
  workspaceRoots: ['/workspace'],
  registryLoader: async () => ({
    projects: {
      projects: [
        { name: 'ProjectAlpha', path: '/workspace/project-alpha' },
        { name: 'SharedTemplate', path: '/workspace/shared-template' },
      ],
    },
  }),
  discoverRepositories: async () => [
    '/workspace/project-beta',
    '/workspace/shared-template',
  ],
});
assert.deepEqual(discovered.identifiers, ['project-alpha', 'project-beta', 'ProjectAlpha']);
assert.deepEqual(discovered.unavailableWorkspaceRoots, []);

const incomplete = await collectRegisteredProjectIdentifiers({
  templateRoot: '/workspace/shared-template',
  sourceRoot: '/workspace/shared-template',
  workspaceRoots: ['/workspace/unavailable'],
  registryLoader: async () => ({ projects: { projects: [] } }),
  discoverRepositories: async () => {
    throw Object.assign(new Error('unavailable'), { code: 'EACCES' });
  },
});
assert.deepEqual(incomplete.identifiers, []);
assert.deepEqual(incomplete.unavailableWorkspaceRoots, [
  { workspaceRoot: path.resolve('/workspace/unavailable'), reason: 'EACCES' },
]);

const clean = inspectManagedTemplatePayloadGenericity(
  [{ relPath: 'rules/generic.md', content: Buffer.from('Reusable project-neutral guidance.\n') }],
  discovered.identifiers,
);
assert.equal(clean.status, 'pass');
assert.deepEqual(clean.matches, []);

console.log('template genericity selftest: PASS');
