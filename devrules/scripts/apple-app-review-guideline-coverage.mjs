#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const clauseIdPattern = /^\d+(?:\.\d+)*$/;
const officialGuidelineUrl = "https://developer.apple.com/app-store/review/guidelines/";

function optionValue(argumentsList, name) {
  const index = argumentsList.indexOf(name);
  if (index < 0) return "";
  const value = argumentsList[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

function expandNumericRange(start, end) {
  const startParts = start.split(".");
  const endParts = end.split(".");
  if (
    startParts.length !== endParts.length
    || startParts.slice(0, -1).join(".") !== endParts.slice(0, -1).join(".")
  ) {
    return [start, end];
  }
  const first = Number(startParts.at(-1));
  const last = Number(endParts.at(-1));
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last) {
    return [start, end];
  }
  const prefix = startParts.slice(0, -1).join(".");
  return Array.from({ length: last - first + 1 }, (_, offset) => (
    prefix ? `${prefix}.${first + offset}` : String(first + offset)
  ));
}

export function clauseIdsFromClauseCell(cell) {
  const clauseExpression = cell.match(
    /^[\s*`]*(\d+(?:\.\d+)*(?:\([a-z](?:\s*[–—-]\s*[a-z])?\))?(?:\s*(?:\/|[–—-])\s*\d+(?:\.\d+)*(?:\([a-z](?:\s*[–—-]\s*[a-z])?\))?)*)/i,
  )?.[1] ?? "";
  const clauseIds = new Set();
  const rangePattern = /(\d+(?:\.\d+)*)\s*[–—-]\s*(\d+(?:\.\d+)*)/g;
  let rangeMatch;
  while ((rangeMatch = rangePattern.exec(clauseExpression)) !== null) {
    for (const clauseId of expandNumericRange(rangeMatch[1], rangeMatch[2])) {
      clauseIds.add(clauseId);
    }
  }
  for (const match of clauseExpression.matchAll(/\d+(?:\.\d+)*/g)) clauseIds.add(match[0]);
  return [...clauseIds];
}

export function extractMatrixClauseIds(markdown) {
  const clauseIds = new Set();
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.trimStart().startsWith("|")) continue;
    const cells = line.split("|");
    if (cells.length < 4) continue;
    const clauseCell = cells[1].trim();
    if (!clauseCell || clauseCell === "Clause" || /^:?-{3,}:?$/.test(clauseCell)) continue;
    for (const clauseId of clauseIdsFromClauseCell(clauseCell)) clauseIds.add(clauseId);
  }
  return [...clauseIds].sort(compareClauseIds);
}

function compareClauseIds(left, right) {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? -1) - (rightParts[index] ?? -1);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function validateGuidelineSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new Error("guideline snapshot must be an object");
  }
  if (snapshot.schemaVersion !== 1) throw new Error("guideline snapshot schemaVersion must be 1");
  if (snapshot.recordType !== "apple-app-review-guideline-snapshot") {
    throw new Error("guideline snapshot recordType is invalid");
  }
  if (snapshot.source?.url !== officialGuidelineUrl) {
    throw new Error(`guideline snapshot source must be ${officialGuidelineUrl}`);
  }
  for (const field of ["retrievedAt", "lastUpdated"]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(snapshot.source?.[field] ?? "")) {
      throw new Error(`guideline snapshot source.${field} must be an ISO date`);
    }
  }
  if (!Array.isArray(snapshot.liveDomClauseIds) || snapshot.liveDomClauseIds.length === 0) {
    throw new Error("guideline snapshot liveDomClauseIds must be a non-empty array");
  }
  const uniqueIds = new Set(snapshot.liveDomClauseIds);
  if (uniqueIds.size !== snapshot.liveDomClauseIds.length) {
    throw new Error("guideline snapshot liveDomClauseIds contains duplicates");
  }
  for (const clauseId of snapshot.liveDomClauseIds) {
    if (!clauseIdPattern.test(clauseId)) throw new Error(`invalid guideline clause ID: ${clauseId}`);
  }
  if (!/^[a-f0-9]{64}$/.test(snapshot.normalizedReader?.sha256 ?? "")) {
    throw new Error("guideline snapshot normalizedReader.sha256 must be SHA-256");
  }
  const missingLiveClauseIds = snapshot.normalizedReader?.missingLiveClauseIds;
  if (!Array.isArray(missingLiveClauseIds)) {
    throw new Error("guideline snapshot normalizedReader.missingLiveClauseIds must be an array");
  }
  for (const clauseId of missingLiveClauseIds) {
    if (!uniqueIds.has(clauseId)) {
      throw new Error(`normalized reader missing clause is absent from live DOM snapshot: ${clauseId}`);
    }
  }
  return snapshot;
}

export function auditGuidelineCoverage(snapshot, markdown) {
  validateGuidelineSnapshot(snapshot);
  const required = [...snapshot.liveDomClauseIds].sort(compareClauseIds);
  const covered = extractMatrixClauseIds(markdown);
  const coveredSet = new Set(covered);
  const requiredSet = new Set(required);
  const missing = required.filter((clauseId) => !coveredSet.has(clauseId));
  const unexpected = covered.filter((clauseId) => !requiredSet.has(clauseId));
  return {
    status: missing.length === 0 ? "passed" : "blocked",
    source: snapshot.source,
    requiredCount: required.length,
    coveredCount: required.length - missing.length,
    matrixClauseIdCount: covered.length,
    missing,
    unexpected,
    normalizedReaderGap: [...snapshot.normalizedReader.missingLiveClauseIds],
  };
}

async function main(argumentsList = process.argv.slice(2)) {
  const [command] = argumentsList;
  if (command !== "check") {
    throw new Error("usage: apple-app-review-guideline-coverage.mjs check --snapshot <json> --matrix <md> [--json]");
  }
  const snapshotPath = optionValue(argumentsList, "--snapshot");
  const matrixPath = optionValue(argumentsList, "--matrix");
  if (!snapshotPath || !matrixPath) throw new Error("--snapshot and --matrix are required");
  const [snapshotSource, markdown] = await Promise.all([
    fs.readFile(path.resolve(snapshotPath), "utf8"),
    fs.readFile(path.resolve(matrixPath), "utf8"),
  ]);
  const result = auditGuidelineCoverage(JSON.parse(snapshotSource), markdown);
  if (argumentsList.includes("--json")) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(
      `App Review guideline coverage: ${result.status.toUpperCase()} `
      + `${result.coveredCount}/${result.requiredCount}; missing=${result.missing.join(",") || "none"}; `
      + `normalized-reader-gap=${result.normalizedReaderGap.join(",") || "none"}\n`,
    );
  }
  if (result.status !== "passed") process.exitCode = 1;
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  });
}
