#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  applyDirectionCandidateWorkspace,
  cleanDirectionCandidateWorkspace,
  directionWorkspacePlanDigest,
  planDirectionCandidateWorkspace,
} from './devrules-lib/design-hub/candidate-workspace.mjs';
import {
  DesignDirectionContractError,
  validateDesignDirectionContract,
} from './devrules-lib/design-hub/direction-contract.mjs';
import {
  compileDirectionCandidates,
  createDirectionRetryPlan,
} from './devrules-lib/design-hub/directions.mjs';

const MAX_INPUT_BYTES = 4 * 1024 * 1024;
const HERE = path.dirname(fileURLToPath(import.meta.url));

function helpText() {
  return `design-hub-direction\n\nUsage:\n  node scripts/design-hub-direction.mjs compile --request <request.json> --intent <intent.json> --knowledge <receipt.json> [--json]\n  node scripts/design-hub-direction.mjs validate --kind <direction-synthesis-request|direction-candidate-set|candidate-workspace-receipt|direction-retry-plan> --input <file> [--json]\n  node scripts/design-hub-direction.mjs workspace plan --candidate-set <candidate-set.json> --workspace-root <device-private>/design-hub/candidates --created-at <ISO> [--json]\n  node scripts/design-hub-direction.mjs workspace apply --candidate-set <candidate-set.json> --workspace-root <device-private>/design-hub/candidates --created-at <ISO> --expected-plan-digest <sha256:...> [--json]\n  node scripts/design-hub-direction.mjs workspace clean --workspace-root <device-private>/design-hub/candidates --workspace-id <id> --expected-candidate-set-digest <sha256:...> [--json]\n  node scripts/design-hub-direction.mjs retry --candidate-set <candidate-set.json> --reason <text> --required-change <text> [--required-change <text> ...] [--json]\n\nPhase 3 compiles and validates unselected direction candidates. It does not render, critique, select, learn preferences, write project authority, or modify production UI.\n`;
}

function parse(argv) {
  const values = [...argv];
  const first = values.shift() || 'help';
  const second = first === 'workspace' ? (values.shift() || '') : '';
  const options = {
    action: ['--help', '-h'].includes(first) ? 'help' : (second ? `${first} ${second}` : first),
    request: '',
    intent: '',
    knowledge: '',
    input: '',
    kind: '',
    candidateSet: '',
    workspaceRoot: '',
    workspaceId: '',
    createdAt: '',
    expectedPlanDigest: '',
    expectedCandidateSetDigest: '',
    reason: '',
    requiredChanges: [],
    json: false,
  };
  while (values.length) {
    const token = values.shift();
    if (token === '--request') options.request = values.shift() || '';
    else if (token === '--intent') options.intent = values.shift() || '';
    else if (token === '--knowledge') options.knowledge = values.shift() || '';
    else if (token === '--input') options.input = values.shift() || '';
    else if (token === '--kind') options.kind = values.shift() || '';
    else if (token === '--candidate-set') options.candidateSet = values.shift() || '';
    else if (token === '--workspace-root') options.workspaceRoot = values.shift() || '';
    else if (token === '--workspace-id') options.workspaceId = values.shift() || '';
    else if (token === '--created-at') options.createdAt = values.shift() || '';
    else if (token === '--expected-plan-digest') options.expectedPlanDigest = values.shift() || '';
    else if (token === '--expected-candidate-set-digest') options.expectedCandidateSetDigest = values.shift() || '';
    else if (token === '--reason') options.reason = values.shift() || '';
    else if (token === '--required-change') options.requiredChanges.push(values.shift() || '');
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error('Design Hub direction command option is unknown');
  }
  const actions = new Set(['compile', 'validate', 'workspace plan', 'workspace apply', 'workspace clean', 'retry', 'help']);
  if (!actions.has(options.action)) throw new Error('Design Hub direction command is unknown');
  if (options.action === 'compile' && (!options.request || !options.intent || !options.knowledge)) {
    throw new Error('Design Hub direction compile requires request, Intent and knowledge receipt inputs');
  }
  if (options.action === 'validate' && (!options.kind || !options.input)) {
    throw new Error('Design Hub direction validate requires kind and input');
  }
  if (['workspace plan', 'workspace apply'].includes(options.action)
    && (!options.candidateSet || !options.workspaceRoot || !options.createdAt)) {
    throw new Error('Design Hub direction workspace requires candidate set, device-private root and createdAt');
  }
  if (options.action === 'workspace apply' && !options.expectedPlanDigest) {
    throw new Error('Design Hub direction workspace apply requires the reviewed plan digest');
  }
  if (options.action === 'workspace clean'
    && (!options.workspaceRoot || !options.workspaceId || !options.expectedCandidateSetDigest)) {
    throw new Error('Design Hub direction workspace clean requires root, workspace id and candidate set digest');
  }
  if (options.action === 'retry' && (!options.candidateSet || !options.reason || !options.requiredChanges.length)) {
    throw new Error('Design Hub direction retry requires candidate set, reason and required changes');
  }
  return options;
}

async function readJson(filePath, label) {
  const target = path.resolve(filePath);
  const stat = await fs.stat(target).catch(() => null);
  if (!stat?.isFile() || stat.size > MAX_INPUT_BYTES) throw new Error(`${label} is unavailable or too large`);
  try {
    return JSON.parse(await fs.readFile(target, 'utf8'));
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

function render(result) {
  if (result.command === 'design-hub directions compile') {
    return `Direction candidates: ${result.status}; ${result.candidateSet.candidateCount} unselected candidates; ${result.candidateSetDigest}`;
  }
  if (result.command === 'design-hub directions workspace plan') {
    return `Direction workspace ${result.workspaceId}: ${result.status}; ${result.actions.length} candidate-only file(s)`;
  }
  if (result.command === 'design-hub directions workspace apply') {
    return `Direction workspace ${result.workspaceId}: applied; ${result.actions.length} file(s); project writes 0`;
  }
  if (result.command === 'design-hub directions workspace clean') {
    return `Direction workspace ${result.workspaceId}: ${result.status}; project writes 0`;
  }
  if (result.status === 'retry-required') return `Direction retry plan: ${result.retryId}; ${result.requiredChanges.length} required change(s)`;
  if (result.kind) return `Design Hub direction contract ${result.kind}: ${result.status}; ${result.digest}`;
  return 'Design Hub direction command completed.';
}

function safeError(error) {
  if (error instanceof DesignDirectionContractError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith('Design Hub') ? message : 'Design Hub direction operation failed';
}

export async function runDesignHubDirectionCli(argv, io = {}) {
  const stdout = (value) => io.stdout?.(value);
  const stderr = (value) => io.stderr?.(value);
  try {
    const options = parse(argv);
    if (options.action === 'help') {
      stdout(helpText());
      return { exitCode: 0 };
    }
    let result;
    if (options.action === 'compile') {
      result = compileDirectionCandidates({
        request: await readJson(options.request, 'Direction synthesis request'),
        intent: await readJson(options.intent, 'Design Intent'),
        knowledgeReceipt: await readJson(options.knowledge, 'Knowledge receipt'),
      });
    } else if (options.action === 'validate') {
      result = validateDesignDirectionContract(options.kind, await readJson(options.input, 'Direction contract input'));
    } else if (options.action === 'workspace plan') {
      result = await planDirectionCandidateWorkspace({
        workspaceRoot: options.workspaceRoot,
        candidateSet: await readJson(options.candidateSet, 'Direction candidate set'),
        createdAt: options.createdAt,
      });
      result = { ...result, planDigest: directionWorkspacePlanDigest(result, options.createdAt) };
    } else if (options.action === 'workspace apply') {
      result = await applyDirectionCandidateWorkspace({
        workspaceRoot: options.workspaceRoot,
        candidateSet: await readJson(options.candidateSet, 'Direction candidate set'),
        createdAt: options.createdAt,
        expectedPlanDigest: options.expectedPlanDigest,
      });
    } else if (options.action === 'workspace clean') {
      result = await cleanDirectionCandidateWorkspace({
        workspaceRoot: options.workspaceRoot,
        workspaceId: options.workspaceId,
        expectedCandidateSetDigest: options.expectedCandidateSetDigest,
      });
    } else {
      result = createDirectionRetryPlan(
        await readJson(options.candidateSet, 'Direction candidate set'),
        options.reason,
        options.requiredChanges,
      );
    }
    stdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: ['blocked', 'fail'].includes(result.status) ? 1 : 0, result };
  } catch (error) {
    stderr(`design-hub-direction error: ${safeError(error)}\n`);
    return { exitCode: 1 };
  }
}

if (path.resolve(process.argv[1] || '') === path.resolve(HERE, 'design-hub-direction.mjs')) {
  const outcome = await runDesignHubDirectionCli(process.argv.slice(2), {
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
  });
  process.exitCode = outcome.exitCode;
}
