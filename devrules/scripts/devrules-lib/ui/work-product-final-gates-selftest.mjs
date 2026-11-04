#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFinalContractCases } from './work-product-final-contract-cases.mjs';
import { runFinalEvidenceCases } from './work-product-final-evidence-cases.mjs';

runFinalContractCases();
runFinalEvidenceCases();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const files = [
  'work-product-final-gates.mjs',
  'work-product-final-contract.mjs',
  'work-product-final-evidence.mjs',
  'work-product-final-evidence-context.mjs',
  'work-product-final-evidence-artifacts.mjs',
  'work-product-final-evidence-checks.mjs',
  'work-product-final-support.mjs',
];
const source = (await Promise.all(files.map((file) => (
  fs.readFile(path.join(root, file), 'utf8')
)))).join('\n');
for (const token of [
  'semantic_runtime_identity_unresolved',
  'ui_prototype_intent_kind_mismatch',
  'ui_semantic_evidence_surface_scope_mixed_wildcard',
  'ui_performance_evidence_reused_across_surfaces',
  'rendered_product_semantics',
  'target_budget_pass',
]) assert(source.includes(token), `final gate must retain ${token}`);

process.stdout.write('ui final work-product gates selftest: PASS\n');
