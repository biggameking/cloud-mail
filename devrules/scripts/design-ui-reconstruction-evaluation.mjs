#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { inspectImageBuffer } from './design-lib/image-file-inspection.mjs';
import { comparePngBuffers } from './design-lib/png-visual-comparison.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const casesRoot = path.join(repoRoot, 'design-hub/evaluation', 'ui-reconstruction-cases');
const VERDICTS = new Set(['pass', 'partial', 'fail']);
const COMPARISON_METRICS = new Set(['normalizedMae', 'globalSsim', 'coarseLumaMae', 'coarseEdgeCorrelation', 'darkPixelIou']);

export function evaluateUiReconstructionCase(caseRoot, { document } = {}) {
  const resolvedCaseRoot = path.resolve(caseRoot);
  const value = document ?? readJson(path.join(resolvedCaseRoot, 'case.json'));
  const gates = [];
  let analysis;
  let browserEvidence;

  gate(gates, 'case-rights-and-acceptance-contract', () => {
    assert(value?.schemaVersion === 1, 'case schemaVersion must be 1');
    assert(value?.format === 'devrules-ui-reconstruction-evaluation-case', 'case format is invalid');
    assertSlug(value?.id, 'case id');
    assert(typeof value.name === 'string' && value.name.length >= 8, 'case name is required');
    assert(['draft', 'accepted', 'rejected'].includes(value.status), 'case status is invalid');
    assert(value.rights?.mode === 'original', 'UI reference must be repository-owned original evidence');
    assert(value.rights?.thirdPartyBytesIncluded === false, 'third-party UI bytes are prohibited in the committed case');
    assert(value.acceptance?.aggregateNumericScoreAllowed === false, 'aggregate numeric scoring must remain disabled');
    assert(!Object.hasOwn(value, 'score'), 'case must not contain an aggregate score');
    assert(Array.isArray(value.acceptance.requiredViewports) && value.acceptance.requiredViewports.length >= 2, 'wide and narrow acceptance viewports are required');
    return { id: value.id, status: value.status, rights: 'original', scoring: 'named-gates-with-axis-thresholds' };
  });

  gate(gates, 'reference-assets-and-pixel-only-analysis', () => {
    assert(Array.isArray(value.references) && value.references.length >= 2, 'at least two reference screenshots are required');
    const ids = new Set();
    const hashes = new Set();
    for (const reference of value.references) {
      assertSlug(reference.id, 'reference id');
      assert(!ids.has(reference.id), `duplicate reference id: ${reference.id}`);
      assert(!hashes.has(reference.sha256), `duplicate reference bytes: ${reference.id}`);
      ids.add(reference.id);
      hashes.add(reference.sha256);
      validateImageAsset(resolvedCaseRoot, reference, `reference ${reference.id}`);
      assert(reference.format === 'png', `reference ${reference.id} must be PNG for repeatable comparison`);
    }
    const analysisPath = validateCaseArtifact(resolvedCaseRoot, value.analysis, 'analysis');
    analysis = readJson(analysisPath);
    assert(analysis.schemaVersion === 1 && analysis.format === 'devrules-ui-reconstruction-analysis', 'analysis format is invalid');
    assert(analysis.id === value.id, 'analysis id does not match case');
    assert(analysis.analysisMode === 'screenshot-pixels-only', 'analysis must declare screenshot-pixels-only mode');
    assert(analysis.sourceCodeInspected === false, 'analysis must not inspect the original implementation source');
    assert(analysis.rights?.mode === 'original' && analysis.rights?.thirdPartyBytesIncluded === false, 'analysis rights boundary is invalid');
    for (const field of ['artifactClass', 'communicationGoal', 'visualThesis', 'attentionStrategy']) {
      assert(typeof analysis.macroInterpretation?.[field] === 'string' && analysis.macroInterpretation[field].trim().length >= 24, `analysis macroInterpretation.${field} is incomplete`);
    }
    assert(Array.isArray(analysis.macroInterpretation?.readingOrder) && analysis.macroInterpretation.readingOrder.length >= 6, 'analysis reading order is incomplete');
    assert(Array.isArray(analysis.transferableMechanisms) && analysis.transferableMechanisms.length >= 5, 'analysis requires at least five transferable mechanisms');
    for (const mechanism of analysis.transferableMechanisms) {
      assertSlug(mechanism.id, 'transferable mechanism id');
      assert(typeof mechanism.mechanism === 'string' && mechanism.mechanism.length >= 48, `mechanism ${mechanism.id} is too shallow`);
      assert(typeof mechanism.evidence === 'string' && mechanism.evidence.length >= 48, `mechanism ${mechanism.id} lacks pixel evidence`);
    }
    return { references: ids.size, analysisMode: analysis.analysisMode, macroMechanisms: analysis.transferableMechanisms.length };
  });

  gate(gates, 'isolated-code-native-implementation', () => {
    assert(analysis, 'analysis must load before source isolation');
    assert(value.implementation?.sourceEvidenceOnly === true, 'implementation must declare source-evidence-only reconstruction');
    assert(value.implementation?.networkRequestsAllowed === false, 'implementation must prohibit network requests');
    assert(value.implementation?.externalRuntimeDependencies === 0, 'implementation must have zero external runtime dependencies');
    const implementationRoot = resolveContained(resolvedCaseRoot, value.implementation.root, 'implementation.root');
    const declared = new Set();
    const sourceTexts = [];
    for (const artifact of value.implementation.files ?? []) {
      const file = validateCaseArtifact(resolvedCaseRoot, artifact, `implementation file ${artifact.path}`);
      assert(isInside(implementationRoot, file), `implementation file escapes implementation root: ${artifact.path}`);
      const relative = slash(path.relative(resolvedCaseRoot, file));
      assert(!declared.has(relative), `duplicate implementation file: ${relative}`);
      declared.add(relative);
      sourceTexts.push(fs.readFileSync(file, 'utf8'));
    }
    assert(declared.size === 3, 'isolated implementation must contain exactly HTML, CSS, and JavaScript source files');
    const actual = listFiles(implementationRoot).map((file) => slash(path.relative(resolvedCaseRoot, file))).sort();
    assert(JSON.stringify(actual) === JSON.stringify([...declared].sort()), 'implementation root contains undeclared files');
    const combined = sourceTexts.join('\n');
    assert(!/https?:\/\//i.test(combined), 'implementation contains an external URL');
    assert(!/@import\b|\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|import\s*\(/.test(combined), 'implementation contains a network or dynamic dependency path');
    assert(combined.includes('prefers-reduced-motion'), 'implementation lacks reduced-motion handling');
    assert(combined.includes(':focus-visible'), 'implementation lacks explicit visible keyboard focus');
    const forbidden = value.implementation.forbiddenSourcePaths;
    assert(Array.isArray(forbidden) && forbidden.length >= 4, 'forbidden original-source boundary is incomplete');
    assert(JSON.stringify(forbidden) === JSON.stringify(analysis.implementationBoundary.forbiddenSourcePaths), 'case and analysis disagree on forbidden source paths');
    for (const sourcePath of forbidden) {
      assert(!combined.includes(sourcePath) && !combined.includes(path.basename(sourcePath)), `implementation references forbidden original source: ${sourcePath}`);
    }
    return { files: actual, externalRuntimeDependencies: 0, networkRequestsAllowed: false, sourceEvidenceOnly: true };
  });

  gate(gates, 'rendered-assets-and-browser-evidence', () => {
    const referencesById = new Map(value.references.map((entry) => [entry.id, entry]));
    const screenshots = value.rendered?.screenshots;
    assert(Array.isArray(screenshots) && screenshots.length >= 2, 'rendered screenshots are required');
    const required = new Set(value.acceptance.requiredViewports);
    const hashes = new Set(value.references.map((entry) => entry.sha256));
    for (const screenshot of screenshots) {
      assertSlug(screenshot.id, 'rendered screenshot id');
      validateImageAsset(resolvedCaseRoot, screenshot, `rendered screenshot ${screenshot.id}`);
      assert(screenshot.format === 'png', `rendered screenshot ${screenshot.id} must be PNG`);
      assert(!hashes.has(screenshot.sha256), `rendered screenshot ${screenshot.id} duplicates a reference or prior output`);
      hashes.add(screenshot.sha256);
      const reference = referencesById.get(screenshot.id);
      assert(reference, `rendered screenshot ${screenshot.id} has no matching reference`);
      assert(reference.width === screenshot.width && reference.height === screenshot.height, `rendered screenshot ${screenshot.id} dimensions differ from its reference`);
      required.delete(screenshot.id);
    }
    assert(required.size === 0, `missing rendered viewports: ${[...required].join(', ')}`);
    const evidencePath = validateCaseArtifact(resolvedCaseRoot, value.rendered.browserEvidence, 'rendered.browserEvidence');
    browserEvidence = readJson(evidencePath);
    assert(browserEvidence.schemaVersion === 1 && browserEvidence.format === 'devrules-ui-reconstruction-browser-evidence', 'browser evidence format is invalid');
    assert(browserEvidence.networkBoundary?.externalRequests === 0 && browserEvidence.networkBoundary?.externalRuntimeDependencies === 0, 'browser evidence crossed the network/dependency boundary');
    assert(typeof browserEvidence.captureEncoding === 'string' && browserEvidence.captureEncoding.length >= 80, 'browser capture encoding provenance is incomplete');
    for (const assertion of value.browserAssertions ?? []) {
      assertSlug(assertion.id, 'browser assertion id');
      const actual = getPath(browserEvidence, assertion.path);
      assert(Number.isFinite(actual), `browser assertion ${assertion.id} does not resolve to a number`);
      assert(actual >= assertion.minimum && actual <= assertion.maximum, `browser assertion ${assertion.id} is ${actual}; expected ${assertion.minimum}..${assertion.maximum}`);
    }
    for (const id of value.acceptance.requiredViewports) {
      const viewport = browserEvidence.viewports?.[id];
      const screenshot = screenshots.find((entry) => entry.id === id);
      assert(viewport?.viewport?.width === screenshot.width && viewport.viewport.height === screenshot.height, `browser viewport ${id} does not match screenshot dimensions`);
      assert(viewport.document.scrollTop === 0, `browser viewport ${id} was not captured at the top`);
      assert(viewport.consoleErrors === 0 && viewport.consoleWarnings === 0, `browser viewport ${id} contains console findings`);
    }
    assert(browserEvidence.viewports.wide.headline.lineCount === 3, 'wide headline did not reproduce the three-line reference structure');
    assert(browserEvidence.viewports.narrow.headline.lineCount === 4, 'narrow headline did not reproduce the four-line reference structure');
    assert(browserEvidence.viewports.narrow.headline.fontSize === '42px', 'narrow headline 42px correction is missing');
    assert(browserEvidence.viewports.narrow.primaryAction.bottom <= browserEvidence.viewports.narrow.viewport.height, 'narrow primary action is outside the initial viewport');
    return { viewports: value.acceptance.requiredViewports, assertions: value.browserAssertions.length, capture: 'real-browser' };
  });

  gate(gates, 'recomputed-multi-axis-pixel-comparison', () => {
    assert(value.visualComparison?.algorithm === 'devrules-png-visual-comparison@1', 'visual comparison algorithm is invalid');
    const references = new Map(value.references.map((entry) => [entry.id, entry]));
    const rendered = new Map(value.rendered.screenshots.map((entry) => [entry.id, entry]));
    const evidence = {};
    for (const id of value.acceptance.requiredViewports) {
      const reference = references.get(id);
      const candidate = rendered.get(id);
      assert(reference && candidate, `visual comparison is missing ${id}`);
      const metrics = comparePngBuffers(
        fs.readFileSync(resolveContained(resolvedCaseRoot, reference.path, `reference ${id}.path`)),
        fs.readFileSync(resolveContained(resolvedCaseRoot, candidate.path, `rendered ${id}.path`)),
      );
      const thresholds = value.visualComparison.thresholds?.[id];
      assertObject(thresholds, `visualComparison.thresholds.${id}`);
      for (const [metric, boundary] of Object.entries(thresholds)) {
        assert(COMPARISON_METRICS.has(metric), `unknown visual comparison metric: ${metric}`);
        assertObject(boundary, `visual threshold ${id}.${metric}`);
        assert(Number.isFinite(metrics[metric]), `visual metric ${id}.${metric} is unavailable`);
        if (boundary.minimum !== undefined) assert(metrics[metric] >= boundary.minimum, `${id} ${metric} is ${metrics[metric]}; requires at least ${boundary.minimum}`);
        if (boundary.maximum !== undefined) assert(metrics[metric] <= boundary.maximum, `${id} ${metric} is ${metrics[metric]}; requires at most ${boundary.maximum}`);
        assert(boundary.minimum !== undefined || boundary.maximum !== undefined, `visual threshold ${id}.${metric} has no boundary`);
      }
      assert(Object.keys(thresholds).length === COMPARISON_METRICS.size, `visual threshold ${id} must cover every comparison axis`);
      evidence[id] = metrics;
    }
    return evidence;
  });

  gate(gates, 'responsive-accessibility-and-interaction', () => {
    assert(browserEvidence, 'browser evidence must load before behavior audit');
    const behavior = browserEvidence.behavior;
    assert(Array.isArray(behavior?.buttonTabIndexes) && behavior.buttonTabIndexes.length === 2 && behavior.buttonTabIndexes.every((entry) => entry === 0), 'button tab order is not natural');
    assert(behavior.visibleKeyboardFocus === true && behavior.focusedControl === 'Primary action', 'visible keyboard focus evidence is missing');
    assert(behavior.reducedMotionRule === true, 'reduced-motion evidence is missing');
    assert(behavior.primaryStatus === 'Primary workspace action is ready.', 'primary action did not emit expected status');
    assert(behavior.secondaryStatus === 'Secondary workspace action is ready.', 'secondary action did not emit expected status');
    return { naturalTabOrder: true, visibleKeyboardFocus: true, reducedMotion: true, distinctActionFeedback: true };
  });

  gate(gates, 'macro-and-pixel-structured-review', () => {
    const requiredAxes = value.review?.requiredAxes;
    assert(Array.isArray(requiredAxes) && requiredAxes.length >= value.acceptance.minimumStructuredAxes, 'structured review does not cover enough axes');
    assert(value.review.reviewer === 'native-vision-structured', 'structured review must use native-vision-structured');
    assertObject(value.review.axes, 'review.axes');
    const seen = new Set();
    for (const axis of requiredAxes) {
      assert(typeof axis === 'string' && /^[a-z][A-Za-z]+$/.test(axis), `invalid structured review axis: ${axis}`);
      assert(!seen.has(axis), `duplicate structured review axis: ${axis}`);
      seen.add(axis);
      const result = value.review.axes[axis];
      assertObject(result, `review.axes.${axis}`);
      assert(VERDICTS.has(result.verdict), `review axis ${axis} has an invalid verdict`);
      assert(result.verdict === 'pass', `accepted UI reconstruction axis ${axis} is not pass`);
      assert(typeof result.evidence === 'string' && result.evidence.trim().length >= 64, `review axis ${axis} lacks concrete evidence`);
    }
    return { requiredAxes };
  });

  gate(gates, 'final-acceptance', () => {
    const priorFailures = gates.filter((entry) => entry.status === 'fail');
    assert(priorFailures.length === 0, `prior gates failed: ${priorFailures.map((entry) => entry.id).join(', ')}`);
    assert(value.status === 'accepted', 'case is not marked accepted');
    return { status: 'accepted' };
  });

  const failures = gates.filter((entry) => entry.status === 'fail');
  return {
    schemaVersion: 1,
    format: 'devrules-ui-reconstruction-evaluation-result',
    case: value.id ?? path.basename(resolvedCaseRoot),
    status: failures.length === 0 ? 'accepted' : 'rejected',
    gates,
    summary: { passed: gates.length - failures.length, failed: failures.length },
  };
}

function main(argv) {
  const options = parseArgs(argv);
  const caseIds = options.caseId ? [options.caseId] : loadCatalogCaseIds();
  const results = caseIds.map((caseId) => evaluateUiReconstructionCase(resolveContained(casesRoot, caseId, 'case id')));
  const failed = results.filter((result) => result.status !== 'accepted');
  const output = {
    schemaVersion: 1,
    format: 'devrules-ui-reconstruction-evaluation-run',
    status: failed.length === 0 ? 'accepted' : 'rejected',
    cases: results,
    summary: { accepted: results.length - failed.length, rejected: failed.length },
  };
  process.stdout.write(options.json ? `${JSON.stringify(output, null, 2)}\n` : renderText(output));
  if (failed.length > 0) process.exitCode = 1;
}

function parseArgs(argv) {
  const options = { json: false, caseId: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') options.json = true;
    else if (arg === '--case') {
      options.caseId = argv[++index];
      assertSlug(options.caseId, '--case');
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write('Usage: node scripts/design-ui-reconstruction-evaluation.mjs [--case <id>] [--json]\n');
      process.exit(0);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function loadCatalogCaseIds() {
  const catalog = readJson(path.join(casesRoot, 'catalog.json'));
  assert(catalog.schemaVersion === 1 && catalog.format === 'devrules-ui-reconstruction-evaluation-catalog', 'UI reconstruction catalog is invalid');
  assert(Array.isArray(catalog.cases) && catalog.cases.length > 0, 'UI reconstruction catalog is empty');
  return catalog.cases.map((entry) => {
    assertSlug(entry.id, 'catalog case id');
    assert(entry.caseFile === `${entry.id}/case.json`, `catalog caseFile is invalid for ${entry.id}`);
    return entry.id;
  });
}

function validateCaseArtifact(root, artifact, label) {
  assertObject(artifact, label);
  const file = resolveContained(root, artifact.path, `${label}.path`);
  assert(fs.statSync(file).isFile(), `${label} is not a file`);
  assertDigest(artifact.sha256, `${label}.sha256`);
  assert(sha256(fs.readFileSync(file)) === artifact.sha256, `${label} sha256 is stale`);
  return file;
}

function validateImageAsset(root, asset, label) {
  const file = validateCaseArtifact(root, asset, label);
  const inspected = inspectImageBuffer(fs.readFileSync(file), file);
  assert(inspected.format === asset.format, `${label} format is stale`);
  assert(inspected.width === asset.width && inspected.height === asset.height, `${label} dimensions are stale`);
  assert(inspected.warnings.length === 0, `${label} has inspection warnings: ${inspected.warnings.map((entry) => entry.code).join(', ')}`);
  return inspected;
}

function getPath(object, dottedPath) {
  assert(typeof dottedPath === 'string' && /^[a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9]*)+$/.test(dottedPath), `invalid evidence path: ${dottedPath}`);
  return dottedPath.split('.').reduce((value, key) => value?.[key], object);
}

function listFiles(root) {
  const files = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(target));
    else if (entry.isFile()) files.push(target);
    else throw new Error(`implementation contains unsupported filesystem entry: ${slash(path.relative(repoRoot, target))}`);
  }
  return files;
}

function isInside(root, target) {
  const relation = path.relative(path.resolve(root), path.resolve(target));
  return relation === '' || (relation !== '..' && !relation.startsWith(`..${path.sep}`) && !path.isAbsolute(relation));
}

function resolveContained(root, relative, label) {
  assert(typeof relative === 'string' && relative.length > 0, `${label} is required`);
  assert(!path.isAbsolute(relative), `${label} must be relative`);
  const base = path.resolve(root);
  const resolved = path.resolve(base, relative);
  assert(isInside(base, resolved), `${label} escapes its root`);
  assert(fs.existsSync(resolved), `${label} does not exist: ${slash(path.relative(repoRoot, resolved))}`);
  const realBase = fs.realpathSync(base);
  const realResolved = fs.realpathSync(resolved);
  assert(isInside(realBase, realResolved), `${label} resolves outside its root`);
  return realResolved;
}

function gate(target, id, check) {
  try {
    target.push({ id, status: 'pass', evidence: check() ?? null });
  } catch (error) {
    target.push({ id, status: 'fail', error: error instanceof Error ? error.message : String(error) });
  }
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`cannot read JSON ${slash(path.relative(repoRoot, file))}: ${error.message}`); }
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function assertDigest(value, label) {
  assert(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value), `${label} must be a lowercase sha256 digest`);
}

function assertSlug(value, label) {
  assert(typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value), `${label} must be a lowercase slug`);
}

function assertObject(value, label) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function slash(value) {
  return value.split(path.sep).join('/');
}

function renderText(output) {
  const lines = [`[design-ui-reconstruction-evaluation] ${output.status.toUpperCase()}`];
  for (const result of output.cases) {
    lines.push(`  ${result.case}: ${result.status} (${result.summary.passed} passed, ${result.summary.failed} failed)`);
    for (const failure of result.gates.filter((entry) => entry.status === 'fail')) lines.push(`    - ${failure.id}: ${failure.error}`);
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write(`[design-ui-reconstruction-evaluation] ERROR: ${error.message}\n`);
    process.exitCode = 1;
  }
}
