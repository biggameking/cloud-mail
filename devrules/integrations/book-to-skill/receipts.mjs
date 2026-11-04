import {
  BOOK_TO_SKILL_COMMIT,
  BOOK_TO_SKILL_REPOSITORY,
  BOOK_TO_SKILL_TREE_SHA,
  BOOK_TO_SKILL_VERSION,
} from './constants.mjs';
import { boundedLines, exactKeys, line } from './primitives.mjs';

const CHECKOUT_FIELDS = new Set([
  'schemaVersion',
  'state',
  'repository',
  'commit',
  'treeSha',
  'version',
  'verifiedAt',
  'evidenceRefs',
]);
const ISOLATION_FIELDS = new Set([
  'schemaVersion',
  'state',
  'network',
  'dependencyInstallation',
  'generatedContentExecution',
  'filesystemScope',
  'evidenceRefs',
]);
const EXECUTION_FIELDS = new Set([
  'exitCode',
  'signal',
  'timedOut',
  'stdout',
  'stderr',
  'networkUsed',
  'dependenciesInstalled',
  'generatedContentExecuted',
  'isolationState',
  'evidenceRefs',
]);

export function validateBookToSkillCheckoutReceipt(receipt) {
  exactKeys(receipt, CHECKOUT_FIELDS, 'checkoutReceipt');
  if (receipt.schemaVersion !== 1 || receipt.state !== 'pass') {
    throw new Error('checkoutReceipt must be a passing v1 receipt');
  }
  const expected = {
    repository: BOOK_TO_SKILL_REPOSITORY,
    commit: BOOK_TO_SKILL_COMMIT,
    treeSha: BOOK_TO_SKILL_TREE_SHA,
    version: BOOK_TO_SKILL_VERSION,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (receipt[key] !== value) throw new Error(`checkoutReceipt.${key} mismatch`);
  }
  if (!Number.isFinite(Date.parse(receipt.verifiedAt))) {
    throw new Error('checkoutReceipt.verifiedAt must be ISO-compatible');
  }
  boundedLines(receipt.evidenceRefs, 'checkoutReceipt.evidenceRefs', { min: 1 });
  return receipt;
}

export function validateBookToSkillIsolationReceipt(receipt) {
  exactKeys(receipt, ISOLATION_FIELDS, 'isolationReceipt');
  if (receipt.schemaVersion !== 1 || receipt.state !== 'pass') {
    throw new Error('isolationReceipt must be a passing v1 receipt');
  }
  if (receipt.network !== 'denied') throw new Error('isolationReceipt.network must be denied');
  if (receipt.dependencyInstallation !== 'denied') {
    throw new Error('isolationReceipt.dependencyInstallation must be denied');
  }
  if (receipt.generatedContentExecution !== 'denied') {
    throw new Error('isolationReceipt.generatedContentExecution must be denied');
  }
  if (receipt.filesystemScope !== 'private-run-root-only') {
    throw new Error('isolationReceipt.filesystemScope must be private-run-root-only');
  }
  boundedLines(receipt.evidenceRefs, 'isolationReceipt.evidenceRefs', { min: 1 });
  return receipt;
}

export function validateBookToSkillExecutionResult(result, plan) {
  exactKeys(result, EXECUTION_FIELDS, 'executionResult');
  if (!Number.isSafeInteger(result.exitCode) || result.exitCode < 0 || result.exitCode > 255) {
    throw new Error('executionResult.exitCode is invalid');
  }
  if (result.signal !== null) line(result.signal, 'executionResult.signal', { max: 64 });
  if (typeof result.timedOut !== 'boolean') throw new Error('executionResult.timedOut must be boolean');
  if (result.timedOut) throw new Error('provider execution timed out');
  if (typeof result.stdout !== 'string' || Buffer.byteLength(result.stdout) > plan.limits.maxStdoutBytes) {
    throw new Error('executionResult.stdout exceeds its limit');
  }
  if (typeof result.stderr !== 'string' || Buffer.byteLength(result.stderr) > plan.limits.maxStderrBytes) {
    throw new Error('executionResult.stderr exceeds its limit');
  }
  if (result.networkUsed !== false) {
    throw new Error('provider execution used or could not disprove network access');
  }
  if (result.dependenciesInstalled !== false) {
    throw new Error('provider execution installed or could not disprove dependencies');
  }
  if (result.generatedContentExecuted !== false) {
    throw new Error('provider execution ran generated content');
  }
  if (result.isolationState !== 'pass') throw new Error('provider execution isolation did not pass');
  boundedLines(result.evidenceRefs, 'executionResult.evidenceRefs', { min: 1 });
  return result;
}
