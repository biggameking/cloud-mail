#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { evaluateCase } from './design-image-style-evaluation.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const caseRoot = path.join(repoRoot, 'design-hub/evaluation', 'image-style-cases', 'paper-cut-atlas');
const caseFile = path.join(caseRoot, 'case.json');

const accepted = evaluateCase(caseRoot);
assert(accepted.status === 'accepted', `canonical case was rejected: ${failedGates(accepted)}`);
assert(accepted.summary.failed === 0 && accepted.gates.length >= 14, 'canonical case did not exercise the complete gate set');
assert(!Object.hasOwn(accepted, 'score'), 'evaluator emitted a prohibited aggregate score');

const corruptHash = JSON.parse(fs.readFileSync(caseFile, 'utf8'));
corruptHash.imageRoundTrip.iterations[1].sha256 = '0'.repeat(64);
const hashResult = evaluateCase(caseRoot, { document: corruptHash });
assert(hashResult.status === 'rejected', 'corrupt accepted-image hash was not rejected');
assert(hashResult.gates.some((entry) => entry.id === 'image-round-trip-assets' && entry.status === 'fail'), 'corrupt accepted-image hash did not fail the asset gate');

const leakedBoundary = JSON.parse(fs.readFileSync(caseFile, 'utf8'));
leakedBoundary.promptAudit.forbiddenBoundaryTerms.push('copy-ready prompt');
const leakageResult = evaluateCase(caseRoot, { document: leakedBoundary });
assert(leakageResult.status === 'rejected', 'prompt boundary leak was not rejected');
assert(leakageResult.gates.some((entry) => entry.id === 'prompt-boundary-and-triple-compilation' && entry.status === 'fail'), 'prompt boundary leak did not fail the prompt gate');

const inflatedReview = JSON.parse(fs.readFileSync(caseFile, 'utf8'));
inflatedReview.imageRoundTrip.iterations[1].review.axes.color.verdict = 'partial';
const reviewResult = evaluateCase(caseRoot, { document: inflatedReview });
assert(reviewResult.status === 'rejected', 'accepted iteration with a partial axis was not rejected');
assert(reviewResult.gates.some((entry) => entry.id === 'image-round-trip-review' && entry.status === 'fail'), 'partial accepted review did not fail the review gate');

const inflatedGameReview = JSON.parse(fs.readFileSync(caseFile, 'utf8'));
inflatedGameReview.gameRoundTrip.iterations[3].review.axes.gameplayReadability.verdict = 'partial';
const gameReviewResult = evaluateCase(caseRoot, { document: inflatedGameReview });
assert(gameReviewResult.status === 'rejected', 'accepted game iteration with a partial production axis was not rejected');
assert(gameReviewResult.gates.some((entry) => entry.id === 'game-round-trip-review-and-production-readiness' && entry.status === 'fail'), 'partial accepted game review did not fail the production-readiness gate');

const missingGameAxis = JSON.parse(fs.readFileSync(caseFile, 'utf8'));
missingGameAxis.gameRoundTrip.requiredAxes = missingGameAxis.gameRoundTrip.requiredAxes.filter((axis) => axis !== 'assetProduction');
const missingGameAxisResult = evaluateCase(caseRoot, { document: missingGameAxis });
assert(missingGameAxisResult.status === 'rejected', 'game review without asset-production evidence was not rejected');
assert(missingGameAxisResult.gates.some((entry) => entry.id === 'game-round-trip-review-and-production-readiness' && entry.status === 'fail'), 'missing game production axis did not fail the production-readiness gate');

const pathEscape = JSON.parse(fs.readFileSync(caseFile, 'utf8'));
pathEscape.references[0].path = '../case.json';
const escapeResult = evaluateCase(caseRoot, { document: pathEscape });
assert(escapeResult.status === 'rejected', 'case-root path escape was not rejected');
assert(escapeResult.gates.some((entry) => entry.id === 'reference-assets' && entry.status === 'fail'), 'case-root path escape did not fail the asset gate');

const rightsLeak = JSON.parse(fs.readFileSync(caseFile, 'utf8'));
rightsLeak.rights.thirdPartyBytesIncluded = true;
const rightsResult = evaluateCase(caseRoot, { document: rightsLeak });
assert(rightsResult.status === 'rejected', 'third-party byte inclusion was not rejected');
assert(rightsResult.gates.some((entry) => entry.id === 'rights-and-community-evidence' && entry.status === 'fail'), 'third-party byte inclusion did not fail the rights gate');

process.stdout.write(`[design-image-style-evaluation-selftest] OK — ${accepted.gates.length} named gates, real image/UI/game-art artifacts, triple-target prompt integrity, hash tamper, boundary leakage, image/game review inflation, game production-axis enforcement, path containment, and rights checks passed\n`);

function failedGates(result) {
  return result.gates.filter((entry) => entry.status === 'fail').map((entry) => `${entry.id}: ${entry.error}`).join('; ');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
