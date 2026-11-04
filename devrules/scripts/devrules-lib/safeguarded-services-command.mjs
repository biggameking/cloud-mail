import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  inspectSafeguardOutput,
  safeguardReceiptIsContentFree,
} from '../../hooks/safeguard-core.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const LEGACY_CLI = path.resolve(SCRIPT_DIR, '..', 'devrules-legacy.mjs');
const DEFAULT_TIMEOUT_MS = 180_000;
const DEFAULT_MAX_OUTPUT_BYTES = 1_000_000;

function writeJson(io, value) {
  io.stdout(`${JSON.stringify(value, null, 2)}\n`);
}

function text(value) {
  if (typeof value === 'string') return value;
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  return '';
}

function isCredentialExecution(argv) {
  return argv[0] === 'credential' && argv[1] === 'exec';
}

function boundedPositiveInteger(value, fallback) {
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

function safeSummary({ credentialExecution, result, inspected, disposition, status, receiptValidator = safeguardReceiptIsContentFree }) {
  const summary = {
    schemaVersion: 1,
    recordType: 'devrules-safeguarded-services-execution',
    commandClass: credentialExecution ? 'credential-exec' : 'developer-services',
    status,
    exitCode: Number.isInteger(result?.status) ? result.status : 1,
    signal: typeof result?.signal === 'string' ? result.signal : null,
    outputObserved: disposition !== 'none',
    outputDisposition: disposition,
    ...(inspected?.receipt ? { receipt: inspected.receipt } : {}),
  };
  if (summary.receipt && !receiptValidator(summary.receipt)) {
    throw new Error('Safeguard refused a services receipt that violated the content-free contract');
  }
  return summary;
}

export async function runSafeguardedServicesCli(argv, io = {}, options = {}) {
  const output = {
    stdout: io.stdout || ((value) => process.stdout.write(value)),
    stderr: io.stderr || ((value) => process.stderr.write(value)),
  };
  const spawn = options.spawnSyncImpl || spawnSync;
  const inspectOutput = options.inspectOutputImpl || inspectSafeguardOutput;
  const receiptValidator = options.receiptValidatorImpl || safeguardReceiptIsContentFree;
  const credentialExecution = isCredentialExecution(argv);
  const appliedCredentialExecution = credentialExecution && argv.includes('--apply');
  const result = spawn(process.execPath, [LEGACY_CLI, 'services', ...argv], {
    cwd: options.cwd || process.cwd(),
    env: options.environment || process.env,
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'pipe'],
    timeout: boundedPositiveInteger(options.timeoutMs, DEFAULT_TIMEOUT_MS),
    maxBuffer: boundedPositiveInteger(options.maxOutputBytes, DEFAULT_MAX_OUTPUT_BYTES),
    windowsHide: true,
  });

  if (result?.error?.code === 'ETIMEDOUT') {
    writeJson(output, safeSummary({
      credentialExecution,
      result,
      inspected: null,
      disposition: 'quarantined',
      status: 'timed-out-output-withheld',
      receiptValidator,
    }));
    return { exitCode: 78 };
  }
  if (result?.error?.code === 'ENOBUFS') {
    writeJson(output, safeSummary({
      credentialExecution,
      result,
      inspected: null,
      disposition: 'quarantined',
      status: 'output-limit-exceeded',
      receiptValidator,
    }));
    return { exitCode: 78 };
  }
  if (result?.error) {
    writeJson(output, safeSummary({
      credentialExecution,
      result,
      inspected: null,
      disposition: 'none',
      status: 'failed-to-start',
      receiptValidator,
    }));
    return { exitCode: 1 };
  }

  const stdout = text(result?.stdout);
  const stderr = text(result?.stderr);
  const combined = [stdout, stderr].filter(Boolean).join('\n');
  const inspected = combined
    ? inspectOutput(combined, {
      host: appliedCredentialExecution ? 'credential-child' : 'generic',
      stage: 'implementation',
      ...(appliedCredentialExecution ? { taint: 'secret' } : {}),
    })
    : null;

  if (appliedCredentialExecution) {
    const disposition = combined ? 'quarantined' : 'none';
    writeJson(output, safeSummary({
      credentialExecution,
      result,
      inspected,
      disposition,
      status: result.status === 0
        ? combined ? 'executed-output-quarantined' : 'executed'
        : combined ? 'failed-output-quarantined' : 'failed',
      receiptValidator,
    }));
    return { exitCode: Number.isInteger(result.status) ? result.status : 1 };
  }

  if (inspected?.status === 'quarantined') {
    writeJson(output, safeSummary({
      credentialExecution,
      result,
      inspected,
      disposition: 'quarantined',
      status: 'output-quarantined',
      receiptValidator,
    }));
    return { exitCode: 78 };
  }

  if (stdout) output.stdout(stdout);
  if (stderr) output.stderr(stderr);
  return { exitCode: Number.isInteger(result.status) ? result.status : 1 };
}
