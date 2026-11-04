#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { evaluateUiReconstructionCase } from './design-ui-reconstruction-evaluation.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const caseRoot = path.resolve(here, '..', 'design-hub/evaluation', 'ui-reconstruction-cases', 'field-notes-from-pixels');
const caseFile = path.join(caseRoot, 'case.json');

const accepted = evaluateUiReconstructionCase(caseRoot);
assert(accepted.status === 'accepted', `canonical UI reconstruction was rejected: ${failedGates(accepted)}`);
assert(accepted.summary.failed === 0 && accepted.gates.length === 8, 'canonical UI reconstruction did not exercise the complete gate set');
assert(!Object.hasOwn(accepted, 'score'), 'evaluator emitted a prohibited aggregate score');

const corruptHash = loadCase();
corruptHash.rendered.screenshots[0].sha256 = '0'.repeat(64);
const corruptHashResult = evaluateUiReconstructionCase(caseRoot, { document: corruptHash });
assertRejectedAt(corruptHashResult, 'rendered-assets-and-browser-evidence', 'corrupt rendered hash');

const inflatedSimilarity = loadCase();
inflatedSimilarity.visualComparison.thresholds.narrow.globalSsim.minimum = 0.99;
const inflatedSimilarityResult = evaluateUiReconstructionCase(caseRoot, { document: inflatedSimilarity });
assertRejectedAt(inflatedSimilarityResult, 'recomputed-multi-axis-pixel-comparison', 'inflated pixel similarity');

const impossibleGeometry = loadCase();
impossibleGeometry.browserAssertions[0].minimum = 1441;
impossibleGeometry.browserAssertions[0].maximum = 1441;
const impossibleGeometryResult = evaluateUiReconstructionCase(caseRoot, { document: impossibleGeometry });
assertRejectedAt(impossibleGeometryResult, 'rendered-assets-and-browser-evidence', 'impossible browser geometry');

const networkLeak = loadCase();
networkLeak.implementation.networkRequestsAllowed = true;
const networkLeakResult = evaluateUiReconstructionCase(caseRoot, { document: networkLeak });
assertRejectedAt(networkLeakResult, 'isolated-code-native-implementation', 'network-enabled implementation');

const inflatedReview = loadCase();
inflatedReview.review.axes.macroInterpretation.verdict = 'partial';
const inflatedReviewResult = evaluateUiReconstructionCase(caseRoot, { document: inflatedReview });
assertRejectedAt(inflatedReviewResult, 'macro-and-pixel-structured-review', 'partial accepted review');

const pathEscape = loadCase();
pathEscape.references[0].path = '../catalog.json';
const pathEscapeResult = evaluateUiReconstructionCase(caseRoot, { document: pathEscape });
assertRejectedAt(pathEscapeResult, 'reference-assets-and-pixel-only-analysis', 'reference path escape');

const rightsLeak = loadCase();
rightsLeak.rights.thirdPartyBytesIncluded = true;
const rightsLeakResult = evaluateUiReconstructionCase(caseRoot, { document: rightsLeak });
assertRejectedAt(rightsLeakResult, 'case-rights-and-acceptance-contract', 'third-party byte inclusion');

process.stdout.write(`[design-ui-reconstruction-evaluation-selftest] OK — ${accepted.gates.length} named gates, screenshot-only macro analysis, isolated code reconstruction, real wide/narrow browser evidence, five recomputed pixel axes per viewport, interaction/accessibility, hash tamper, similarity inflation, geometry inflation, source isolation, path containment, and rights checks passed\n`);

function loadCase() {
  return JSON.parse(fs.readFileSync(caseFile, 'utf8'));
}

function assertRejectedAt(result, gateId, label) {
  assert(result.status === 'rejected', `${label} was not rejected`);
  assert(result.gates.some((entry) => entry.id === gateId && entry.status === 'fail'), `${label} did not fail ${gateId}`);
}

function failedGates(result) {
  return result.gates.filter((entry) => entry.status === 'fail').map((entry) => `${entry.id}: ${entry.error}`).join('; ');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
