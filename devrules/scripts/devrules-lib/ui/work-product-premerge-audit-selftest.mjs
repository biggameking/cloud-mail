#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const changeId = '2026-08-31-ui-work-product-surface-boundary';
const finalGateFiles = [
  'work-product-final-gates.mjs',
  'work-product-final-contract.mjs',
  'work-product-final-evidence.mjs',
  'work-product-final-evidence-context.mjs',
  'work-product-final-evidence-artifacts.mjs',
  'work-product-final-evidence-checks.mjs',
  'work-product-final-support.mjs',
];
const deliveryRoot = path.join(root, 'delivery/changes', changeId);
const [
  finalGateSources,
  engineSource,
  readmeSource,
  taskTemplateText,
  evidenceTemplateText,
  deliveryManifestText,
  deliveryValidationText,
  deliveryReport,
  localAcceptanceSource,
  localAgentStartHere,
  researchReferences,
] = await Promise.all([
  Promise.all(finalGateFiles.map((file) => (
    fs.readFile(path.join(root, 'scripts/devrules-lib/ui', file), 'utf8')
  ))),
  fs.readFile(path.join(root, 'scripts/devrules-lib/ui/engine.mjs'), 'utf8'),
  fs.readFile(path.join(root, 'scripts/devrules-lib/ui/README.md'), 'utf8'),
  fs.readFile(path.join(root, 'templates/devrules/ui-task-contract.template.json'), 'utf8'),
  fs.readFile(path.join(root, 'templates/devrules/ui-runtime-evidence.template.json'), 'utf8'),
  fs.readFile(path.join(deliveryRoot, 'manifest.json'), 'utf8'),
  fs.readFile(path.join(deliveryRoot, 'validation.json'), 'utf8'),
  fs.readFile(path.join(deliveryRoot, 'report.md'), 'utf8'),
  fs.readFile(path.join(deliveryRoot, 'local-acceptance.mjs'), 'utf8'),
  fs.readFile(path.join(deliveryRoot, 'START-HERE.md'), 'utf8'),
  fs.readFile(path.join(deliveryRoot, 'REFERENCES.md'), 'utf8'),
]);
const finalGateSource = finalGateSources.join('\n');
const taskTemplate = JSON.parse(taskTemplateText);
const evidenceTemplate = JSON.parse(evidenceTemplateText);
const deliveryManifest = JSON.parse(deliveryManifestText);
const deliveryValidation = JSON.parse(deliveryValidationText);

for (const token of [
  'semantic_runtime_identity_unresolved',
  'ui_prototype_intent_kind_mismatch',
  'ui_semantic_evidence_surface_scope_mixed_wildcard',
  'ui_performance_evidence_reused_across_surfaces',
  'rendered_product_semantics',
  'target_budget_pass',
]) assert(finalGateSource.includes(token), `final UI gate must retain ${token}`);

assert.match(engineSource, /validateUiFinalContractBoundary/);
assert.match(engineSource, /validateUiFinalEvidenceBoundary/);
assert.match(engineSource, /deriveCurrentUiClaimCeiling/);
assert.match(readmeSource, /current completion claim/i);
assert.match(readmeSource, /recomputes the ceiling/i);
assert.match(readmeSource, /referenceEvidence/);
assert.match(readmeSource, /recoveryPathApplicable=false/);
assert.match(readmeSource, /local-acceptance\.mjs/);
assert.match(taskTemplate.completionClaim.rationale, /^replace-with-/);
assert(evidenceTemplate.runtime);
assert(evidenceTemplate.observations.some(({ dimension, method }) => (
  dimension === 'semantic' && method === 'semantic_runtime_review'
)));
assert(evidenceTemplate.observations.some(({ dimension, method }) => (
  dimension === 'performance' && method === 'performance_run'
)));
assert(evidenceTemplate.semanticChecks.some((check) => (
  Object.prototype.hasOwnProperty.call(check, 'recoveryPathApplicable')
)));

assert(['local-validation-required', 'locally-accepted'].includes(deliveryManifest.status));
if (deliveryManifest.status === 'local-validation-required') {
  assert.equal(deliveryManifest.localAcceptance.status, 'pending');
  assert.equal(deliveryValidation.status, 'pending');
  assert(deliveryManifest.validation.deferred.some(({ id, blocking }) => (
    id === 'VAL-LOCAL-FULL' && blocking === true
  )));
  assert(deliveryManifest.validation.executed.some(({ id, result }) => (
    id === 'VAL-CLOUD-RUNNER-CONTROL' && result === 'pass'
  )));
} else {
  assert.equal(deliveryManifest.localAcceptance.status, 'pass');
  assert.equal(deliveryValidation.status, 'pass');
  assert.equal(deliveryManifest.validation.deferred.length, 0);
  assert(deliveryManifest.validation.executed.some(({ id, result }) => (
    id === 'VAL-LOCAL-FULL' && result === 'pass'
  )));
  assert(deliveryManifest.acceptanceCriteria.every(({ status }) => status === 'verified'));
}
assert(deliveryManifest.localAcceptance.commands.includes(
  `node delivery/changes/${changeId}/local-acceptance.mjs`,
));
assert(deliveryManifest.localAcceptance.mergeProcedure.some((step) => (
  step.includes('--require-exact-identity')
)));

for (const heading of [
  '## Objective',
  '## Scope',
  '## Implementation Details',
  '## Acceptance Criteria',
  '## Validation Executed',
  '## Validation Deferred',
  '## Local Acceptance Procedure',
  '## Risks and Limitations',
  '## Rollback',
  '## Merge and Post-merge',
]) assert(deliveryReport.includes(heading), `delivery report must contain ${heading}`);
for (const commandFragment of [
  'git restore --',
  'git add --',
  `delivery/changes/${changeId}/manifest.json`,
  'git push origin HEAD:refs/heads/feat/ui-work-product-surface-boundary',
  '--require-exact-identity',
  'gh pr ready 55 --repo biggameking/devrules',
]) assert(deliveryReport.includes(commandFragment), `delivery report must contain ${commandFragment}`);

for (const token of [
  '`validation.json` — the latest machine-readable acceptance result',
  '`manifest.json` — current delivery and acceptance state',
  '`report.md` — the full design, scope, risks, commands, rollback, and merge procedure',
  `node delivery/changes/${changeId}/local-acceptance.mjs`,
  '--require-exact-identity',
  'do not merge PR #55 without separate explicit authorization',
]) assert(localAgentStartHere.includes(token), `local Agent start-here must contain ${token}`);

for (const token of [
  '10.1016/B978-044481862-1.50082-0',
  '10.1145/1375761.1375762',
  'arxiv.org/abs/2405.15793',
  'github.github.com/spec-kit',
  'github.com/ServiceNow/BrowserGym',
  'github.com/web-arena-x/visualwebarena',
  'arxiv.org/abs/2403.03163',
  'arxiv.org/abs/2506.13832',
  'w3.org/WAI/standards-guidelines/aria',
  'playwright.dev/docs/aria-snapshots',
  'storybook.js.org/docs/writing-tests',
  'github.com/dequelabs/axe-core',
  'Deliberately not mandated',
]) assert(researchReferences.includes(token), `research reference map must contain ${token}`);

for (const token of [
  'assertPendingBundle',
  'ensureCleanStart',
  'refreshPendingManifest',
  'allowedPaths: [manifestRelative]',
  "refreshRemoteIdentity(repository, '-FINAL')",
  'DELIVERY-PREFLIGHT-FINAL-BASE',
  "'--head-ref', 'HEAD'",
  "'--require-exact-identity'",
  'GIT-STATUS-AFTER-TESTS',
  'GIT-STATUS-FINAL',
  'verifyFinalArtifacts',
  'git restore --',
]) assert(localAcceptanceSource.includes(token), `local acceptance must retain ${token}`);
assert.match(localAcceptanceSource, /run-selftests\.mjs/);
assert.match(localAcceptanceSource, /--suite', 'full'/);
assert.match(localAcceptanceSource, /repository-self-model\/audit\.mjs/);
assert.match(localAcceptanceSource, /code-health\.mjs/);
assert.match(localAcceptanceSource, /origin\/main/);

process.stdout.write('ui work-product premerge audit selftest: PASS\n');
