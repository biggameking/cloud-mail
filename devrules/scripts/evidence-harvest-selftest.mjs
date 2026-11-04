#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  GAP_MARKERS,
  NOT_DECLARED_ELIGIBILITY,
  assertCandidatesAreNonPromotable,
  classifySectionHeading,
  harvestDocument,
  normalizeHeading,
  sectionItems,
  splitSections,
  summarizeHarvest,
} from './devrules-lib/evidence-harvest.mjs';

const NO_REDACTION = (value) => String(value ?? '');
const REF = (kind, value) => `${kind}:${value}`;

function harvest(path, markdown, extra = {}) {
  return harvestDocument({ path, markdown, redact: NO_REDACTION, stableRef: REF, ...extra });
}

// --- heading normalization -------------------------------------------------

assert.equal(normalizeHeading('  ## Verification Evidence  '), 'verification evidence');
assert.equal(normalizeHeading('### `Root Cause:`'), 'root cause');
assert.equal(normalizeHeading('#### 未关闭闸门：'), '未关闭闸门');
assert.equal(normalizeHeading('Root-Cause and Baseline'), 'root cause and baseline');
assert.equal(normalizeHeading('Remaining   gates'), 'remaining gates');

// --- classification: exact, partial, and fail-closed unclassified -----------

assert.deepEqual(
  classifySectionHeading('Remaining gates'),
  { signal: 'unresolved-gates', confidence: 'exact', title: 'Remaining gates', normalized: 'remaining gates' },
);
assert.equal(classifySectionHeading('未关闭闸门').signal, 'unresolved-gates');
assert.equal(classifySectionHeading('Verdict and remaining gates').signal, 'unresolved-gates');
assert.equal(classifySectionHeading('基线与根因').signal, 'root-cause');
assert.equal(classifySectionHeading('Reproduced failure and fix').signal, 'reproduced-failure');
assert.equal(classifySectionHeading('Verification').signal, 'verification');
assert.equal(classifySectionHeading('验证证据').signal, 'verification');

// Partial: qualifiers around a known token still classify, but at lower confidence.
const partial = classifySectionHeading('当前源代码与验证证据');
assert.equal(partial.signal, 'verification');
assert.equal(partial.confidence, 'partial');

// Fail closed: unknown vocabulary is reported, never guessed into a signal.
const unknown = classifySectionHeading('目标与边界');
assert.equal(unknown.signal, 'unclassified');
assert.equal(unknown.confidence, 'unclassified');
assert.equal(unknown.title, '目标与边界', 'unclassified headings must preserve their verbatim title');
assert.equal(classifySectionHeading('Goal and boundary').signal, 'unclassified');
assert.equal(classifySectionHeading('Implementation').signal, 'unclassified');

// --- section splitting -----------------------------------------------------

const split = splitSections([
  '# Document title',
  'Intro prose.',
  '## First section',
  'body one',
  '### Nested',
  'nested body',
  '## Second section',
  'body two',
].join('\n'));

assert.equal(split.length, 3, 'level-1 title is not a section');
assert.deepEqual(split.map(({ level }) => level), [2, 3, 2]);
assert.deepEqual(split.map(({ title }) => title), ['First section', 'Nested', 'Second section']);
assert.deepEqual(split.map(({ line }) => line), [3, 5, 7]);
assert.equal(split[0].body, 'body one');
assert.equal(split[2].body, 'body two');
// A '#' inside prose must not open a section.
assert.equal(splitSections('## A\nsee #anchor here').length, 1);

// --- item extraction -------------------------------------------------------

const bullets = sectionItems('- first item\n- second item\n* third item\n1. fourth item\n\nprose that is not a bullet');
assert.deepEqual(bullets, ['first item', 'second item', 'third item', 'fourth item']);

assert.deepEqual(sectionItems('- dup\n- DUP\n- dup'), ['dup'], 'items are de-duplicated case-insensitively');
// Short items are real content, not noise — single-character CJK gates matter.
assert.deepEqual(sectionItems('- a\n- b', { maxItems: 1 }), ['a'], 'item count is bounded');
assert.deepEqual(sectionItems('- 无\n- 待定\n- TBD'), ['无', '待定', 'TBD'], 'short CJK/abbrev items are retained');
// Decorative separators and bullets with no content are noise and are dropped.
assert.deepEqual(sectionItems('- ---\n- •\n- \nok'), ['ok'], 'punctuation-only items are dropped');
assert.equal(sectionItems('- ' + 'x'.repeat(500))[0].length, 240, 'items are bounded');
// Falls back to prose lines only when no bullets exist.
assert.deepEqual(sectionItems('a plain sentence about the gate'), ['a plain sentence about the gate']);

// --- harvest: unresolved gates is the primary signal -----------------------

const gatesOnly = harvest('audit/p-gates.md', [
  '## Remaining gates',
  '- Simulator regression has not been run since a peer project released the device',
  '- Signing profile readback pending on second device',
].join('\n'));

assert.equal(gatesOnly.candidates.length, 1);
assert.equal(gatesOnly.candidates[0].signal, 'unresolved-gates');
assert.equal(gatesOnly.candidates[0].confidence, 'exact');
// Root cause absent from the document stays explicitly absent. It is never inferred.
assert.deepEqual(gatesOnly.candidates[0].rootCause, { status: 'not-declared' });
assert.deepEqual(gatesOnly.candidates[0].verification, { status: 'not-declared', headings: [], gapMarkers: [] });
assert.match(gatesOnly.candidates[0].excerpt, /Simulator regression/);
assert.equal(gatesOnly.signals.unresolvedGates, 1);

// --- harvest: declared root cause enriches, gaps are surfaced --------------

const enriched = harvest('audit/p-rich.md', [
  '## Reproduced failure and fix',
  '- Build broke with missing module artifacts on a cold package cache',
  '## Verification evidence',
  'The rerun captured `incomplete` output for two modules.',
  '## Root cause',
  'Empty package cache in the active build lane.',
].join('\n'));

const enrichedCandidate = enriched.candidates.find(({ signal }) => signal === 'reproduced-failure');
assert.ok(enrichedCandidate, 'reproduced-failure yields a candidate');
assert.equal(enrichedCandidate.rootCause.status, 'declared-in-document');
assert.equal(enrichedCandidate.rootCause.heading, 'Root cause');
assert.equal(enrichedCandidate.verification.status, 'declared-with-gaps');
assert.deepEqual(enrichedCandidate.verification.headings, ['Verification evidence']);
assert.deepEqual(enrichedCandidate.verification.gapMarkers, ['incomplete']);
assert.ok(GAP_MARKERS.includes('incomplete'));

// --- harvest: a root-cause heading is itself a declared root cause ----------

const rootCauseOnly = harvest('audit/p-cause.md', [
  '## Root causes fixed',
  '- Retry delay matched `.rateLimited` against the wrong case',
].join('\n'));
assert.equal(rootCauseOnly.candidates.length, 1);
assert.equal(rootCauseOnly.candidates[0].signal, 'root-cause');
assert.equal(rootCauseOnly.candidates[0].rootCause.status, 'declared-in-document');
assert.equal(rootCauseOnly.candidates[0].rootCause.heading, 'Root causes fixed');
assert.equal(rootCauseOnly.candidates[0].rootCause.line, 1);

// --- negative control: verification alone is not an episode ----------------

const verificationOnly = harvest('audit/p-verify.md', [
  '## Verification',
  '- Full local regression PASS on the current head',
].join('\n'));
assert.deepEqual(verificationOnly.candidates, [], 'a passing verification section alone must not emit a candidate');
assert.equal(verificationOnly.signals.verification, 1);
assert.equal(verificationOnly.signals.unresolvedGates, 0);

// --- negative control: an empty of gates section emits nothing -------------

const emptyGates = harvest('audit/p-empty.md', '## Remaining gates\n\n## Verification\nnone\n');
assert.deepEqual(emptyGates.candidates, [], 'a gate heading with no items must not emit a candidate');

// --- negative control: unrecognised vocabulary emits nothing, reports all ---

const unclassifiedDoc = harvest('audit/p-goal.md', '## Goal and boundary\nSome text\n## Implementation\nMore text\n');
assert.deepEqual(unclassifiedDoc.candidates, []);
assert.equal(unclassifiedDoc.signals.unclassified, 2);

// --- every candidate is structurally incapable of being a case -------------

const allCandidates = [...gatesOnly.candidates, ...enriched.candidates];
assert.deepEqual(assertCandidatesAreNonPromotable(allCandidates), allCandidates);
for (const candidate of allCandidates) {
  assert.deepEqual(candidate.caseEligibility, NOT_DECLARED_ELIGIBILITY);
  assert.equal(candidate.caseEligibility.problemOracle, 'not-declared');
  assert.equal(candidate.caseEligibility.reproducedBaseline, 'not-declared');
  assert.equal(candidate.caseEligibility.causalStatus, 'unresolved');
  assert.equal(candidate.caseEligibility.promotableWithoutNewEvidence, false);
  assert.match(candidate.promotionRequires, /oracle/);
}

// Negative control: a tampered candidate must be rejected, not written.
assert.throws(
  () => assertCandidatesAreNonPromotable([{
    candidateId: 'forged',
    caseEligibility: { ...NOT_DECLARED_ELIGIBILITY, problemOracle: 'oracle-abc', causalStatus: 'confirmed' },
  }]),
  /must not claim an oracle or reproduced baseline|must not claim a causal status/,
);
assert.throws(() => assertCandidatesAreNonPromotable([{ candidateId: 'no-eligibility' }]), /lacks caseEligibility/);

// --- candidate identity is stable and source-anchored ---------------------

const again = harvest('audit/p-gates.md', [
  '## Remaining gates',
  '- Simulator regression has not been run since a peer project released the device',
  '- Signing profile readback pending on second device',
].join('\n'));
assert.equal(again.candidates[0].candidateId, gatesOnly.candidates[0].candidateId, 'ids are deterministic');
assert.notEqual(
  harvest('audit/other.md', '## Remaining gates\n- a real gate item').candidates[0].candidateId,
  gatesOnly.candidates[0].candidateId,
  'ids are anchored to the source document',
);

// --- excerpt bounding and redaction injection ------------------------------

const longDoc = harvest('audit/p-long.md', `## Remaining gates\n- ${'y'.repeat(4000)}`, { excerptLimit: 120 });
assert.equal(longDoc.candidates[0].excerpt.length, 120, 'excerpt is bounded by excerptLimit');

let redactorCalled = false;
harvestDocument({
  path: 'audit/p-redact.md',
  markdown: '## Remaining gates\n- SECRET_TOKEN=abcdef',
  redact: (value) => { redactorCalled = true; return String(value).replace(/abcdef/g, '[redacted]'); },
  stableRef: REF,
});
assert.ok(redactorCalled, 'the caller-supplied redactor must run over candidate text');

// --- aggregation and the vocabulary backlog --------------------------------

const summary = summarizeHarvest([gatesOnly, enriched, verificationOnly, unclassifiedDoc, emptyGates]);
assert.equal(summary.documentCount, 5);
assert.equal(summary.documentsWithUnresolvedGates, 1);
assert.equal(summary.candidateCount, gatesOnly.candidates.length + enriched.candidates.length);
assert.equal(summary.sectionTotals.unresolvedGates, 2, 'both gate headings counted, even the empty one');
assert.equal(summary.sectionTotals.unresolvedGatesWithItems, 1, 'only the populated gate section carries debt');
assert.equal(summary.sectionTotals.rootCause, 1);
assert.equal(summary.sectionTotals.reproducedFailure, 1);
assert.equal(summary.sectionTotals.verification, 3);
assert.equal(summary.sectionTotals.unclassified, 2);

// The unclassified list is the actionable vocabulary backlog: verbatim, deduped, ordered.
const backlog = summary.unclassifiedHeadings.map(({ title }) => title).sort();
assert.deepEqual(backlog, ['Goal and boundary', 'Implementation']);
for (const entry of summary.unclassifiedHeadings) {
  assert.equal(typeof entry.count, 'number');
  assert.ok(entry.examplePath.length > 0);
}
const ordered = summarizeHarvest([
  harvest('a.md', '## Nope\nx'),
  harvest('b.md', '## Nope\nx'),
  harvest('c.md', '## Other\nx'),
]);
assert.deepEqual(
  ordered.unclassifiedHeadings.map(({ title, count }) => [title, count]),
  [['Nope', 2], ['Other', 1]],
  'backlog is ordered by frequency',
);

console.log('evidence-harvest selftest: PASS');
