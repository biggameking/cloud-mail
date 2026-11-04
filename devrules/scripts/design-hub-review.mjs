#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import {
  applyDesignReviewWorkspace,
  cleanDesignReviewWorkspace,
  planDesignReviewWorkspace,
} from './devrules-lib/design-hub/review-workspace.mjs';
import {
  DesignReviewContractError,
  validateDesignReviewContract,
} from './devrules-lib/design-hub/critique-contract.mjs';
import {
  compileEvidenceBoundCritique,
  createRepairCyclePlan,
} from './devrules-lib/design-hub/critique.mjs';
import {
  createBlindPairwiseBoard,
  recordPairwiseDecision,
  rejectBothRequiredChanges,
} from './devrules-lib/design-hub/pairwise.mjs';
import { verifyCandidateEvidenceArtifacts } from './devrules-lib/design-hub/review-evidence.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_INPUT_BYTES = 32 * 1024 * 1024;

function helpText() {
  return `design-hub-review\n\nUsage:\n  devrules design-hub-review validate --kind <kind> --input <file> [--json]\n  devrules design-hub-review evidence verify --evidence <evidence.json> --evidence-root <device-private>/design-hub/evidence [--json]\n  devrules design-hub-review critique compile --candidate-set <candidate-set.json> --evidence <evidence.json> --verification <verification.json> --evidence-root <device-private>/design-hub/evidence --registry <critic-registry.json> --request <request.json> --observations <observations.json> [--json]\n  devrules design-hub-review pairwise board --candidate-set <candidate-set.json> --critique <critique.json> --request <pairwise-request.json> [--json]\n  devrules design-hub-review pairwise decide --board <board.json> --critique <critique.json> --request <pairwise-request.json> --input <decision.json> [--json]\n  devrules design-hub-review pairwise reject-both --critique <critique.json> --decision <decision-receipt.json> [--json]\n  devrules design-hub-review repair plan --critique <critique.json> --candidate-id <id> [--iteration <n>] [--json]\n  devrules design-hub-review workspace plan --workspace-root <device-private>/design-hub/reviews --workspace-id <id> --candidate-set <candidate-set.json> --evidence <evidence.json> --verification <verification.json> --critique <critique.json> --board <board.json> --created-at <ISO> [--json]\n  devrules design-hub-review workspace apply <same arguments> --expected-plan-digest <sha256:...> [--json]\n  devrules design-hub-review workspace clean --workspace-root <device-private>/design-hub/reviews --workspace-id <id> --expected-candidate-set-digest <sha256:...> --expected-critique-bundle-digest <sha256:...> [--json]\n\nPhase 4 verifies actual evidence bytes before critique. It never persists a long-term preference, lets a caller choose the blind A/B order or selection owner, overrides a critical veto, writes project authority, modifies production UI, performs network acquisition, or runs background work.\n`;
}

function parse(argv) {
  const values = [...argv];
  const first = values.shift() || 'help';
  const needsSecond = ['evidence', 'critique', 'pairwise', 'repair', 'workspace'].includes(first);
  const second = needsSecond ? (values.shift() || '') : '';
  const options = {
    action: ['--help', '-h'].includes(first) ? 'help' : (second ? `${first} ${second}` : first),
    kind: '',
    input: '',
    candidateSet: '',
    evidence: '',
    verification: '',
    evidenceRoot: '',
    registry: '',
    request: '',
    observations: '',
    critique: '',
    board: '',
    decision: '',
    candidateId: '',
    iteration: 1,
    workspaceRoot: '',
    workspaceId: '',
    createdAt: '',
    expectedPlanDigest: '',
    expectedCandidateSetDigest: '',
    expectedCritiqueBundleDigest: '',
    json: false,
  };
  while (values.length) {
    const token = values.shift();
    if (token === '--kind') options.kind = values.shift() || '';
    else if (token === '--input') options.input = values.shift() || '';
    else if (token === '--candidate-set') options.candidateSet = values.shift() || '';
    else if (token === '--evidence') options.evidence = values.shift() || '';
    else if (token === '--verification') options.verification = values.shift() || '';
    else if (token === '--evidence-root') options.evidenceRoot = values.shift() || '';
    else if (token === '--registry') options.registry = values.shift() || '';
    else if (token === '--request') options.request = values.shift() || '';
    else if (token === '--observations') options.observations = values.shift() || '';
    else if (token === '--critique') options.critique = values.shift() || '';
    else if (token === '--board') options.board = values.shift() || '';
    else if (token === '--decision') options.decision = values.shift() || '';
    else if (token === '--candidate-id') options.candidateId = values.shift() || '';
    else if (token === '--iteration') options.iteration = Number(values.shift() || '');
    else if (token === '--workspace-root') options.workspaceRoot = values.shift() || '';
    else if (token === '--workspace-id') options.workspaceId = values.shift() || '';
    else if (token === '--created-at') options.createdAt = values.shift() || '';
    else if (token === '--expected-plan-digest') options.expectedPlanDigest = values.shift() || '';
    else if (token === '--expected-critique-bundle-digest') options.expectedCritiqueBundleDigest = values.shift() || '';
    else if (token === '--expected-candidate-set-digest') options.expectedCandidateSetDigest = values.shift() || '';
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error('Design Hub review command option is unknown');
  }
  const actions = new Set([
    'validate', 'evidence verify', 'critique compile', 'pairwise board',
    'pairwise decide', 'pairwise reject-both', 'repair plan', 'workspace plan',
    'workspace apply', 'workspace clean', 'help',
  ]);
  if (!actions.has(options.action)) throw new Error('Design Hub review command is unknown');
  if (options.action === 'validate' && (!options.kind || !options.input)) {
    throw new Error('Design Hub review validate requires kind and input');
  }
  if (options.action === 'evidence verify' && (!options.evidence || !options.evidenceRoot)) {
    throw new Error('Design Hub evidence verification requires evidence and the device-private evidence root');
  }
  if (options.action === 'critique compile'
    && (!options.candidateSet || !options.evidence || !options.verification
      || !options.evidenceRoot || !options.registry || !options.request
      || !options.observations)) {
    throw new Error('Design Hub critique compile requires candidate set, evidence, verification, evidence root, registry, request and observations');
  }
  if (options.action === 'pairwise board'
    && (!options.candidateSet || !options.critique || !options.request)) {
    throw new Error('Design Hub pairwise board requires candidate set, critique and request');
  }
  if (options.action === 'pairwise decide'
    && (!options.board || !options.critique || !options.request || !options.input)) {
    throw new Error('Design Hub pairwise decide requires board, critique, pairwise request and decision input');
  }
  if (options.action === 'pairwise reject-both'
    && (!options.critique || !options.decision)) {
    throw new Error('Design Hub pairwise reject-both requires critique and decision receipt');
  }
  if (options.action === 'repair plan'
    && (!options.critique || !options.candidateId
      || !Number.isSafeInteger(options.iteration) || options.iteration < 1)) {
    throw new Error('Design Hub repair plan requires critique, candidate id and valid iteration');
  }
  if (['workspace plan', 'workspace apply'].includes(options.action)) {
    for (const key of [
      'workspaceRoot', 'workspaceId', 'candidateSet', 'evidence', 'verification',
      'critique', 'board', 'createdAt',
    ]) {
      if (!options[key]) throw new Error('Design Hub review workspace arguments are incomplete');
    }
  }
  if (options.action === 'workspace apply' && !options.expectedPlanDigest) {
    throw new Error('Design Hub review workspace apply requires reviewed plan digest');
  }
  if (options.action === 'workspace clean'
    && (!options.workspaceRoot || !options.workspaceId
      || !options.expectedCandidateSetDigest || !options.expectedCritiqueBundleDigest)) {
    throw new Error('Design Hub review workspace clean arguments are incomplete');
  }
  return options;
}

async function readJson(filePath, label) {
  const target = path.resolve(filePath);
  const state = await fs.stat(target).catch(() => null);
  if (!state?.isFile() || state.size > MAX_INPUT_BYTES) {
    throw new Error(`${label} is unavailable or too large`);
  }
  try {
    return JSON.parse(await fs.readFile(target, 'utf8'));
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

function render(result) {
  if (result.command === 'design-hub review evidence verify') {
    return `Review evidence: ${result.status}; ${result.verification.records.length} verified artifact(s); ${result.verificationDigest}`;
  }
  if (result.command === 'design-hub review critique compile') {
    return `Design critique: ${result.status}; ${result.critiqueBundle.candidateEligibility.filter(({ eligible }) => eligible).length} eligible candidate(s); ${result.critiqueBundleDigest}`;
  }
  if (result.command === 'design-hub review pairwise board') {
    return `Blind pairwise board: ${result.status}; ${result.board.boardId}; ${result.boardDigest}`;
  }
  if (result.command === 'design-hub review pairwise decide') {
    return `Pairwise decision: ${result.status}; ${result.receipt.outcome}; ${result.receiptDigest}`;
  }
  if (result.command?.startsWith('design-hub review workspace')) {
    return `Design review workspace ${result.workspaceId}: ${result.status}; project writes 0; preference writes 0`;
  }
  if (result.status === 'repair-required') {
    return `Design repair plan: ${result.repairPlanId}; ${result.dominantResidualFamily}`;
  }
  if (result.status === 'retry-required') {
    return `Design retry: ${result.requiredChanges.length} required change(s)`;
  }
  if (result.kind) {
    return `Design Hub review contract ${result.kind}: ${result.status}; ${result.digest}`;
  }
  return 'Design Hub review command completed.';
}
function safeError(error) {
  if (error instanceof DesignReviewContractError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith('Design Hub') ? message : 'Design Hub review operation failed';
}

async function verifyEvidence(options, evidenceBundle) {
  const live = await verifyCandidateEvidenceArtifacts({
    evidenceRoot: options.evidenceRoot,
    evidenceBundle,
  });
  if (!options.verification) return live;
  const expected = await readJson(options.verification, 'Candidate evidence verification');
  validateDesignReviewContract('candidate-evidence-verification', expected);
  if (designHubDigest(expected) !== live.verificationDigest) {
    throw new DesignReviewContractError(
      'evidence-verification-live-mismatch',
      '$verification',
    );
  }
  return live;
}

export async function runDesignHubReviewCli(argv, io = {}) {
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
      result = validateDesignReviewContract(
        options.kind,
        await readJson(options.input, 'Review contract input'),
      );
    } else if (options.action === 'evidence verify') {
      result = await verifyEvidence(
        options,
        await readJson(options.evidence, 'Candidate evidence bundle'),
      );
    } else if (options.action === 'critique compile') {
      const evidenceBundle = await readJson(options.evidence, 'Candidate evidence bundle');
      const verified = await verifyEvidence(options, evidenceBundle);
      const compiled = compileEvidenceBoundCritique({
        candidateSet: await readJson(options.candidateSet, 'Direction candidate set'),
        evidenceBundle,
        evidenceVerification: verified.verification,
        criticRegistry: await readJson(options.registry, 'Critic registry'),
        request: await readJson(options.request, 'Critique request'),
        observationSet: await readJson(options.observations, 'Critic observation set'),
      });
      result = {
        ...compiled,
        evidenceVerification: verified.verification,
        evidenceVerificationDigest: verified.verificationDigest,
      };
    } else if (options.action === 'pairwise board') {
      result = createBlindPairwiseBoard({
        candidateSet: await readJson(options.candidateSet, 'Direction candidate set'),
        critiqueBundle: await readJson(options.critique, 'Critique bundle'),
        request: await readJson(options.request, 'Pairwise request'),
      });
    } else if (options.action === 'pairwise decide') {
      result = recordPairwiseDecision({
        board: await readJson(options.board, 'Blind pairwise board'),
        critiqueBundle: await readJson(options.critique, 'Critique bundle'),
        request: await readJson(options.request, 'Pairwise request'),
        input: await readJson(options.input, 'Pairwise decision input'),
      });
    } else if (options.action === 'pairwise reject-both') {
      result = rejectBothRequiredChanges(
        await readJson(options.critique, 'Critique bundle'),
        await readJson(options.decision, 'Pairwise decision receipt'),
      );
    } else if (options.action === 'repair plan') {
      result = createRepairCyclePlan(
        await readJson(options.critique, 'Critique bundle'),
        options.candidateId,
        options.iteration,
      );
    } else if (['workspace plan', 'workspace apply'].includes(options.action)) {
      const args = {
        workspaceRoot: options.workspaceRoot,
        workspaceId: options.workspaceId,
        candidateSet: await readJson(options.candidateSet, 'Direction candidate set'),
        evidenceBundle: await readJson(options.evidence, 'Candidate evidence bundle'),
        evidenceVerification: await readJson(
          options.verification,
          'Candidate evidence verification',
        ),
        critiqueBundle: await readJson(options.critique, 'Critique bundle'),
        board: await readJson(options.board, 'Blind pairwise board'),
        createdAt: options.createdAt,
      };
      result = options.action === 'workspace plan'
        ? await planDesignReviewWorkspace(args)
        : await applyDesignReviewWorkspace({
          ...args,
          expectedPlanDigest: options.expectedPlanDigest,
        });
    } else {
      result = await cleanDesignReviewWorkspace({
        workspaceRoot: options.workspaceRoot,
        workspaceId: options.workspaceId,
        expectedCandidateSetDigest: options.expectedCandidateSetDigest,
        expectedCritiqueBundleDigest: options.expectedCritiqueBundleDigest,
      });
    }
    stdout(options.json
      ? `${JSON.stringify(result, null, 2)}\n`
      : `${render(result)}\n`);
    return {
      exitCode: ['blocked', 'fail'].includes(result.status) ? 1 : 0,
      result,
    };
  } catch (error) {
    stderr(`design-hub-review error: ${safeError(error)}\n`);
    return { exitCode: 1 };
  }
}

if (path.resolve(process.argv[1] || '') === path.resolve(HERE, 'design-hub-review.mjs')) {
  const result = await runDesignHubReviewCli(process.argv.slice(2), {
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
  });
  process.exitCode = result.exitCode;
}
