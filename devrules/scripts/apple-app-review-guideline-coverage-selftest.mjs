#!/usr/bin/env node

import assert from "node:assert/strict";

import {
  auditGuidelineCoverage,
  clauseIdsFromClauseCell,
  extractMatrixClauseIds,
  validateGuidelineSnapshot,
} from "./apple-app-review-guideline-coverage.mjs";

function snapshot(clauseIds = ["1.1", "1.1.1", "1.1.2", "2.3", "2.3.1"]) {
  return {
    schemaVersion: 1,
    recordType: "apple-app-review-guideline-snapshot",
    source: {
      url: "https://developer.apple.com/app-store/review/guidelines/",
      retrievedAt: "2026-08-15",
      lastUpdated: "2026-06-08",
      capture: "live-browser-dom",
    },
    liveDomClauseIds: clauseIds,
    normalizedReader: {
      sha256: "a".repeat(64),
      missingLiveClauseIds: [],
    },
  };
}

assert.deepEqual(
  clauseIdsFromClauseCell("1.1 / 1.1.1–1.1.2 Objectionable Content"),
  ["1.1.1", "1.1.2", "1.1"],
);
assert.deepEqual(clauseIdsFromClauseCell("3.1.3 / 3.1.3(a–g)"), ["3.1.3"]);
assert.deepEqual(clauseIdsFromClauseCell("2.5.5 IPv6-only"), ["2.5.5"]);

const completeMatrix = `
| Clause | Status | Disposition |
| --- | --- | --- |
| 1.1 / 1.1.1–1.1.2 | Pass | Covered. |
| 2.3 / 2.3.1 | Pass | Covered. |
`;
const complete = auditGuidelineCoverage(snapshot(), completeMatrix);
assert.equal(complete.status, "passed");
assert.equal(complete.coveredCount, 5);

const parentMissingMatrix = `
| Clause | Status | Disposition |
| --- | --- | --- |
| 1.1 / 1.1.1–1.1.2 | Pass | Covered. |
| 2.3.1 | Pass | The prose mentions 2.3, but prose is not the Clause column. |
`;
const parentMissing = auditGuidelineCoverage(snapshot(), parentMissingMatrix);
assert.equal(parentMissing.status, "blocked");
assert.deepEqual(parentMissing.missing, ["2.3"]);
assert(!extractMatrixClauseIds(parentMissingMatrix).includes("2.3"));

assert.throws(
  () => validateGuidelineSnapshot(snapshot(["1.1", "1.1"])),
  /duplicates/,
);
assert.throws(
  () => validateGuidelineSnapshot({ ...snapshot(), source: { ...snapshot().source, url: "https://example.com/" } }),
  /source must be/,
);
assert.throws(
  () => validateGuidelineSnapshot({ ...snapshot(), liveDomClauseIds: ["1.bad"] }),
  /invalid guideline clause ID/,
);

process.stdout.write("apple app review guideline coverage selftest: PASS\n");
