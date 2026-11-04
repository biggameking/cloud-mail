#!/usr/bin/env node
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DeliveryValidationLanesError,
  buildStackedPhasePlan,
  compileDeliveryValidationLanesFromManifest,
  evaluateDeliveryValidationLanes,
  evaluateDeferredValidationAction,
  validateDeliveryValidationLanesBundle,
} from './devrules-lib/delivery/validation-lanes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_INPUT_BYTES = 8 * 1024 * 1024;

function helpText() {
  return `delivery-validation-lanes

Usage:
  node scripts/delivery-validation-lanes.mjs validate --input <bundle.json> [--json]
  node scripts/delivery-validation-lanes.mjs evaluate --input <bundle.json> [--json]
  node scripts/delivery-validation-lanes.mjs check-action --manifest <delivery-manifest.json> --before <local-merge|stage-boundary|target-release|production-release> [--target <platform>] [--json]
  node scripts/delivery-validation-lanes.mjs compile-manifest --manifest <delivery-manifest.json> --phase <phase-id> [--head-commit <sha>] [--json]
  node scripts/delivery-validation-lanes.mjs stacked-plan --input <bundle.json> --child-phase <phase-id> --child-branch <branch> [--json]

The command is read-only. It separates cloud-development disposition from later local acceptance, merge, release, runtime, private-project, device and project-authority claims. A deferred local lane never becomes passed evidence and does not block cloud development unless it explicitly protects a source-contract cloud claim.
`;
}

function parse(argv) {
  const values = [...argv];
  const action = values.shift() || 'help';
  const options = {
    action: ['--help', '-h'].includes(action) ? 'help' : action,
    input: '',
    manifest: '',
    phaseId: '',
    headCommit: '',
    childPhaseId: '',
    childBranch: '',
    json: false,
  };
  while (values.length) {
    const token = values.shift();
    if (token === '--input') options.input = values.shift() || '';
    else if (token === '--manifest') options.manifest = values.shift() || '';
    else if (token === '--before') options.before = values.shift() || '';
    else if (token === '--target') options.target = values.shift() || '';
    else if (token === '--phase') options.phaseId = values.shift() || '';
    else if (token === '--head-commit') options.headCommit = values.shift() || '';
    else if (token === '--child-phase') options.childPhaseId = values.shift() || '';
    else if (token === '--child-branch') options.childBranch = values.shift() || '';
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new DeliveryValidationLanesError('unknown-option', '$argv');
  }
  if (!['validate', 'evaluate', 'compile-manifest', 'check-action', 'stacked-plan', 'help']
    .includes(options.action)) {
    throw new DeliveryValidationLanesError('unknown-action', '$argv');
  }
  if (['validate', 'evaluate', 'stacked-plan'].includes(options.action)
    && !options.input) {
    throw new DeliveryValidationLanesError('input-required', '$argv');
  }
  if (options.action === 'compile-manifest'
    && (!options.manifest || !options.phaseId)) {
    throw new DeliveryValidationLanesError('manifest-and-phase-required', '$argv');
  }
  if (options.action === 'check-action' && (!options.manifest || !options.before)) {
    throw new DeliveryValidationLanesError('manifest-and-action-required', '$argv');
  }
  if (options.action === 'stacked-plan'
    && (!options.childPhaseId || !options.childBranch)) {
    throw new DeliveryValidationLanesError('child-phase-and-branch-required', '$argv');
  }
  return options;
}

async function readJson(filePath, label) {
  const target = path.resolve(filePath);
  const state = await fs.lstat(target).catch(() => null);
  if (!state?.isFile() || state.isSymbolicLink()
    || state.size < 2 || state.size > MAX_INPUT_BYTES) {
    throw new DeliveryValidationLanesError('input-unavailable-or-unsafe', `$${label}`);
  }
  try {
    const handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    let bytes;
    try {
      const before = await handle.stat();
      if (!before.isFile() || before.size < 2 || before.size > MAX_INPUT_BYTES) {
        throw new DeliveryValidationLanesError('input-unavailable-or-unsafe', `$${label}`);
      }
      const buffer = Buffer.alloc(before.size + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      const after = await handle.stat();
      const current = await fs.lstat(target);
      if (offset !== before.size || after.size !== before.size
        || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs
        || current.isSymbolicLink() || current.dev !== after.dev || current.ino !== after.ino) {
        throw new DeliveryValidationLanesError('input-changed-during-read', `$${label}`);
      }
      bytes = buffer.subarray(0, offset);
    } finally {
      await handle.close();
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof DeliveryValidationLanesError) throw error;
    if (!(error instanceof SyntaxError) && !(error instanceof TypeError)) throw error;
    throw new DeliveryValidationLanesError('input-json-invalid', `$${label}`);
  }
}

function render(result) {
  if (result.command === 'delivery validation lanes check action') {
    return `Deferred validation: ${result.before} ${result.status}; ${result.remainingObligations.length} outstanding obligation(s).`;
  }
  if (result.command === 'delivery validation lanes evaluate') {
    return `Delivery validation lanes: ${result.cloudContinuation}; acceptance ${result.canAccept ? 'eligible' : 'blocked'}; merge ${result.canMerge ? 'eligible' : 'blocked'}.`;
  }
  if (result.command === 'delivery validation lanes stacked plan') {
    return `Stacked phase plan: ${result.status}; ${result.child.phaseId}; base ${result.child.baseBranch}.`;
  }
  if (result.status === 'valid') {
    return `Delivery validation lanes: valid; ${result.laneCount} lane(s); ${result.digest}.`;
  }
  if (result.capability && result.bundleId) {
    return `Delivery validation lane bundle compiled: ${result.bundleId}; ${result.lanes.length} lane(s).`;
  }
  return 'Delivery validation lane operation completed.';
}

function safeError(error) {
  if (error instanceof DeliveryValidationLanesError) return error.message;
  return 'Delivery validation lanes operation failed';
}

export async function runDeliveryValidationLanesCli(argv, io = {}) {
  const stdout = (value) => io.stdout?.(value);
  const stderr = (value) => io.stderr?.(value);
  try {
    const options = parse(argv);
    if (options.action === 'help') {
      stdout(helpText());
      return { exitCode: 0 };
    }
    let result;
    if (options.action === 'validate') {
      result = validateDeliveryValidationLanesBundle(
        await readJson(options.input, 'input'),
      );
    } else if (options.action === 'evaluate') {
      result = evaluateDeliveryValidationLanes(
        await readJson(options.input, 'input'),
      );
    } else if (options.action === 'check-action') {
      result = evaluateDeferredValidationAction(await readJson(options.manifest, 'manifest'), options);
    } else if (options.action === 'compile-manifest') {
      result = compileDeliveryValidationLanesFromManifest(
        await readJson(options.manifest, 'manifest'),
        {
          phaseId: options.phaseId,
          ...(options.headCommit ? { headCommit: options.headCommit } : {}),
        },
      );
    } else {
      result = buildStackedPhasePlan(
        await readJson(options.input, 'input'),
        {
          childPhaseId: options.childPhaseId,
          childBranch: options.childBranch,
        },
      );
    }
    stdout(options.json
      ? `${JSON.stringify(result, null, 2)}\n`
      : `${render(result)}\n`);
    return {
      exitCode: result.status === 'blocked' ? 1 : 0,
      result,
    };
  } catch (error) {
    stderr(`delivery-validation-lanes error: ${safeError(error)}\n`);
    return { exitCode: 1 };
  }
}

if (path.resolve(process.argv[1] || '') === path.resolve(HERE, 'delivery-validation-lanes.mjs')) {
  const result = await runDeliveryValidationLanesCli(process.argv.slice(2), {
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
  });
  process.exitCode = result.exitCode;
}
