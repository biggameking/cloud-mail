#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relativePath => fs.readFile(path.join(root, relativePath), 'utf8');
const readJson = async relativePath => JSON.parse(await read(relativePath));

const CORE_CAPABILITIES = [
  'control-plane-scope',
  'identity-access-entitlement',
  'resource-operations-workbench',
  'service-queue-operations',
  'analytics-observability',
  'risk-safety-compliance',
  'configuration-change-release',
  'data-lifecycle-resilience',
];
const OPTIONAL_PACKS = [
  'ai-model-prompt',
  'content-community',
  'commerce-revenue',
  'workflow-integrations',
  'growth-marketing',
  'marketplace-supply',
];

const documentPaths = [
  'workflows/web-application-development.md',
  'templates/web/operations-control-plane-brief.md',
  'templates/web/web-application-reference-brief.md',
  'templates/auth/admin-permission.md',
  'templates/auth/elevated-operations-audit.md',
  'templates/ui/admin-product-ui.md',
  'templates/ops/observability-diagnostics.md',
  'templates/analytics/product-analytics.md',
  'templates/ops/backup-export-restore.md',
  'templates/architecture/contract-governance.md',
];
const documents = Object.fromEntries(await Promise.all(
  documentPaths.map(async relativePath => [relativePath, await read(relativePath)]),
));
for (const [relativePath, body] of Object.entries(documents)) {
  assert.match(body, /^---\n/, `${relativePath} must have governance frontmatter`);
  assert.match(body, /ownership:/, `${relativePath} must declare ownership`);
  assert.match(body, /decision_owner:/, `${relativePath} must declare decision owner`);
}

const workflow = documents['workflows/web-application-development.md'];
const brief = documents['templates/web/operations-control-plane-brief.md'];
for (const phrase of [
  'Mode Selection',
  '`Delivery`',
  '`Reference`',
  'Starting a Web product does not by itself select `Reference`',
  'do not create a manifest solely for this\\s+workflow',
]) {
  assert.match(workflow, new RegExp(phrase), `workflow must preserve lightweight mode boundary: ${phrase}`);
}
for (const phrase of [
  'product control plane',
  'domain kernel',
  'product projection',
  'operator projection',
  'resource/action/scope',
]) {
  assert.match(workflow, new RegExp(phrase, 'i'), `workflow must define ${phrase}`);
  assert.match(brief, new RegExp(phrase, 'i'), `brief must define ${phrase}`);
}
for (const capability of CORE_CAPABILITIES) {
  assert.match(workflow, new RegExp(`\`${capability}\``), `workflow missing ${capability}`);
  assert.match(brief, new RegExp(`\`${capability}\``), `brief missing ${capability}`);
}
for (const pack of OPTIONAL_PACKS) {
  assert.match(workflow, new RegExp(`\`${pack}\``), `workflow missing optional ${pack}`);
  assert.match(brief, new RegExp(`\`${pack}\``), `brief missing optional ${pack}`);
}
assert.doesNotMatch(
  brief.match(/## Universal Capability Selection[\s\S]*?## Optional Capability Packs/)?.[0] ?? '',
  /learning-knowledge|Agent learning|knowledge-base operations/i,
  'learning operations must not enter the universal capability section',
);

const schema = await readJson('templates/web/operations-control-plane.schema.json');
const template = await readJson('templates/web/operations-control-plane.template.json');
assert.equal(schema.properties.architecture.properties.principle.const, 'control-plane-defines-architecture');
assert.equal(template.architecture.principle, 'control-plane-defines-architecture');
assert.deepEqual(template.coreCapabilities.map(({ id }) => id), CORE_CAPABILITIES);
assert.deepEqual(template.optionalCapabilityPacks.map(({ id }) => id), OPTIONAL_PACKS);
assert.equal(new Set(template.coreCapabilities.map(({ id }) => id)).size, 8);
assert(!JSON.stringify(template.coreCapabilities).includes('learning-knowledge'));
for (const capability of template.coreCapabilities) {
  assert(['self-built', 'integrated', 'N/A'].includes(capability.decision));
  assert.equal(typeof capability.owner, 'string');
  assert.equal(typeof capability.evidence, 'string');
}
for (const key of ['focusedContracts', 'fullPreflight', 'denialPaths', 'recoveryEvidence']) {
  assert(key in template.acceptance, `template acceptance missing ${key}`);
}

const routing = await readJson('routing/domains/core-engineering.json');
const route = routing.nodes.find(({ id }) => id === 'web-application-development');
assert(route, 'web-application-development route must exist');
assert(
  route.pathPatterns.includes('devrules/templates/web/operations-control-plane-brief.md'),
  'control-plane brief must be owned by the Web route',
);
const conditionalBrief = route.read.find(
  ({ target }) => target === 'devrules/templates/web/operations-control-plane-brief.md',
);
assert.equal(conditionalBrief?.activation, 'conditional');
assert.equal(
  conditionalBrief?.condition?.fact,
  'route.web-application-development.operations-control-plane',
);
const referenceBrief = route.read.find(
  ({ target }) => target === 'devrules/templates/web/web-application-reference-brief.md',
);
assert.equal(referenceBrief?.activation, 'conditional');
assert.equal(
  referenceBrief?.condition?.fact,
  'route.web-application-development.reference-mode',
);

const routeCases = [
  {
    prompt: 'standardize a modular and extensible operations admin control plane for a high-scale SaaS.',
    include: 'web-application-development',
  },
  {
    prompt: '把运营后台和产品接口统一成高度模块化、可扩展的控制面技术架构。',
    include: 'web-application-development',
  },
];
for (const fixture of routeCases) {
  const ids = routeFractalContext(root, {
    prompt: fixture.prompt,
    maxRoutes: 5,
  }).routes.map(({ id }) => id);
  assert(ids.includes(fixture.include), `${fixture.prompt} must include ${fixture.include}; got ${ids}`);
}
const negativeIds = routeFractalContext(root, {
  prompt: 'Fix the disabled submit button in the existing admin user dialog.',
  maxRoutes: 5,
}).routes.map(({ id }) => id);
assert(!negativeIds.includes('web-application-development'));

console.log('web operations control plane selftest: PASS');
