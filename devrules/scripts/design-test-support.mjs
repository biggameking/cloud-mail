// Shared paths, process checks and assertions for design subsystem tests.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const templateRoot = path.resolve(here, '..');
export const fixtureRoot = path.join(templateRoot, '.selftest');

export const scripts = {
  devrules: path.join(here, 'devrules.mjs'),
  sync: path.join(here, 'design-sync.mjs'),
  lint: path.join(here, 'design-lint.mjs'),
  guard: path.join(here, 'design-guard.mjs'),
  inventory: path.join(here, 'design-inventory.mjs'),
  refactorState: path.join(here, 'design-refactor-state.mjs'),
  styleLibrary: path.join(here, 'design-style-library.mjs'),
  designEvidenceSelftest: path.join(here, 'design-evidence-selftest.mjs'),
  styleAbsorbSelftest: path.join(here, 'design-absorb-selftest.mjs'),
  imageIntakeSelftest: path.join(here, 'design-image-intake-selftest.mjs'),
  imageStyleEvaluationSelftest: path.join(here, 'design-image-style-evaluation-selftest.mjs'),
  uiReconstructionEvaluationSelftest: path.join(here, 'design-ui-reconstruction-evaluation-selftest.mjs'),
  visualStyleReconstructionSelftest: path.join(here, 'visual-style-reconstruction-selftest.mjs'),
  visualKnowledgeSelftest: path.join(here, 'design-visual-knowledge-selftest.mjs'),
  styleCatalogSelftest: path.join(here, 'design-style-catalog-selftest.mjs'),
  patternCatalogSelftest: path.join(here, 'design-pattern-catalog-selftest.mjs'),
  patternLibrarySelftest: path.join(here, 'design-pattern-library-selftest.mjs'),
  experienceContractSelftest: path.join(here, 'design-experience-contract-selftest.mjs'),
  experienceAbsorbSelftest: path.join(here, 'design-experience-absorb-selftest.mjs'),
  experiencePreviewSelftest: path.join(here, 'design-experience-preview-selftest.mjs'),
  experienceBundledSelftest: path.join(here, 'design-experience-bundled-selftest.mjs'),
  experienceLibrarySelftest: path.join(here, 'design-experience-library-selftest.mjs'),
  experienceRoutingSelftest: path.join(here, 'design-experience-routing-selftest.mjs'),
};

export function run(label, args, { expectStatus, cwd = fixtureRoot, env = process.env }) {
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    env,
  });
  if (result.error) {
    fail(`${label} failed to start: ${result.error.message}`);
  }
  if (result.status !== expectStatus) {
    fail([
      `${label} exited ${result.status}; expected ${expectStatus}`,
      '--- stdout ---',
      result.stdout,
      '--- stderr ---',
      result.stderr,
    ].join('\n'));
  }
  return result;
}

export function runCommand(label, command, args, { expectStatus, cwd }) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) {
    fail(`${label} failed to start: ${result.error.message}`);
  }
  if (result.status !== expectStatus) {
    fail([
      `${label} exited ${result.status}; expected ${expectStatus}`,
      '--- stdout ---',
      result.stdout,
      '--- stderr ---',
      result.stderr,
    ].join('\n'));
  }
  return result;
}

export function parseJsonOutput(text, label) {
  const start = text.indexOf('{');
  if (start === -1) fail(`${label}: no JSON object in stdout`);
  try {
    return JSON.parse(text.slice(start));
  } catch (err) {
    fail(`${label}: ${err.message}\n${text}`);
  }
}

export function hasRule(findings, rule, needle) {
  const lower = String(needle).toLowerCase();
  return findings.some((f) =>
    f.rule === rule &&
    `${f.message ?? ''}\n${f.snippet ?? ''}`.toLowerCase().includes(lower)
  );
}

export function oneLine(text) {
  return text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(-1)[0] ?? 'ok';
}

export function assert(condition, message) {
  if (!condition) fail(message);
}

function fail(message) {
  process.stderr.write(`[design-selftest] ${message}\n`);
  process.exit(1);
}
