#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsRoot = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptsRoot, '..');

async function source(rel) {
  return fs.readFile(path.join(root, rel), 'utf8');
}

await fs.access(path.join(root, 'scripts/devrules-lib/project-truth-core.mjs'));
await fs.access(path.join(root, 'scripts/devrules-lib/project-instance-convergence.mjs'));
await fs.access(path.join(root, 'scripts/devrules-lib/repo-init-audit-core.mjs'));
await fs.access(path.join(root, 'scripts/devrules-lib/instance-bootstrap-core.mjs'));

const projectTruth = await source('scripts/devrules-lib/project-truth.mjs');
assert.match(projectTruth, /ensureProjectTruth as ensureProjectTruthCore/);
assert.match(projectTruth, /convergeProjectInstance/);
assert.match(projectTruth, /await convergeProjectInstance\([\s\S]*?await ensureProjectTruthCore/);
assert.match(projectTruth, /instanceConvergenceOptions/);
assert.match(projectTruth, /templateRoot: options\.templateRoot/);

const initializationAdapter = await source('scripts/devrules-lib/repo-init-audit.mjs');
assert.match(initializationAdapter, /initializeRepo as initializeRepoCore/);
assert.match(initializationAdapter, /await initializeRepoCore\([\s\S]*?await convergeProjectInstance/);

const initialization = await source('scripts/devrules-lib/instance-bootstrap.mjs');
assert.match(initialization, /export \* from '\.\/instance-bootstrap-core\.mjs'/);
assert.match(initialization, /'context-fractal'/);
const initializationCore = await source('scripts/devrules-lib/instance-bootstrap-core.mjs');
assert.match(initializationCore, /ensureProjectTruth/);
assert.match(initializationCore, /await ensureProjectTruth\(/);
assert.match(initializationCore, /readProjectInstanceManifest/);
assert.doesNotMatch(initializationCore, /catch\s*\{\s*existing\s*=\s*\{\}\s*;\s*\}/,
  'bootstrap must not replace an unreadable project manifest with a fresh object');

const manifest = await source('scripts/devrules-lib/project-instance-manifest.mjs');
assert.match(manifest, /PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION/);
assert.match(manifest, /PROJECT_INSTANCE_MANIFEST_INVALID/);
assert.match(manifest, /JSON is malformed/);
assert.match(manifest, /fs\.lstat\(manifestPath\)/);
assert.match(manifest, /manifest must be a regular file/);
assert.match(manifest, /normalizeProjectRelativePath/);

const batch = await source('scripts/devrules-lib/batch-workspace.mjs');
assert.match(batch, /import \{[^}]*\bsyncTemplateRepo\b[^}]*\} from '\.\/repo-template-sync\.mjs'/);
assert.match(batch, /await syncTemplateRepo\(repo, apply, options, context\)/);
assert.match(batch, /if \(!status\.hasDevRulesInstance\) reasons\.push\('no devrules instance'\)/);

const templateSync = await source('scripts/devrules-lib/repo-template-sync.mjs');
assert.match(templateSync, /ensureProjectTruth/);
assert.match(templateSync, /await ensureProjectTruth\(/);
assert.match(templateSync, /templateRoot: context\.templateRoot/);

const automatic = await source('scripts/devrules-lib/template-auto-update-projects.mjs');
assert.match(automatic, /ensureProjectTruth/);
assert.match(automatic, /await ensureProjectTruth\(/);
assert.match(automatic, /initializeRepo\(repo, \{ apply: true, profile: 'minimal', 'sync-template': true \}/);
assert.match(automatic, /templateRoot: options\.templateRoot/);

const convergence = await source('scripts/devrules-lib/project-instance-convergence.mjs');
assert.match(convergence, /no-project-local-devrules-instance/);
assert.match(convergence, /ensureReadmeAnchors/);
assert.match(convergence, /devrulesVersion/);
assert.match(convergence, /templateSyncApplied/);
assert.match(convergence, /readProjectInstanceManifest/);
assert.match(convergence, /options\.templateRoot/);
assert.match(convergence, /seenRealpaths/);

const readmeAnchorsSource = await source('scripts/devrules-lib/readme-anchors.mjs');
assert.match(readmeAnchorsSource, /canonicalExistingAnchorPath/);
assert.match(readmeAnchorsSource, /identities/);

const auditFacade = await source('scripts/devrules-lib/repo-init-audit-core.mjs');
assert.match(auditFacade, /export \{ initializeRepo \} from '\.\/repo-initialize\.mjs'/);
assert.match(auditFacade, /export \{ scanRepo \} from '\.\/repo-scan\.mjs'/);
const auditCore = await source('scripts/devrules-lib/repo-initialize.mjs');
const scanCore = await source('scripts/devrules-lib/repo-scan.mjs');
assert.match(auditCore, /import \{ syncTemplateRepo \} from '\.\/repo-template-sync\.mjs'/);
assert.match(scanCore, /readProjectInstanceManifest/);
assert.doesNotMatch(scanCore, /JSON\.parse\(await readText\(manifestPath\)\)/,
  'scan and audit must share manifest validation instead of reading a second schema');
assert.match(auditCore, /templateRoot: context\.templateRoot/);

const readmeAnchors = await source('scripts/devrules-lib/readme-anchors.mjs');
assert.match(readmeAnchors, /Schema version: \$\{README_ANCHOR_SCHEMA_VERSION\}/);
assert.match(readmeAnchors, /Default read depth: shallow/);
assert.match(readmeAnchors, /project-owned and preserved by devrules upgrades/);
assert.match(readmeAnchors, /extractLegacyProjectContext/);

const tree = await fs.readdir(path.join(root, '.github'), { recursive: true }).catch(() => []);
assert(!tree.some((entry) => /^workflows(?:\/|$)/.test(String(entry).replace(/\\/g, '/'))));

process.stdout.write('apply propagation contract selftest: PASS\n');
