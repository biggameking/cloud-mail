#!/usr/bin/env node
import { PrivatePilotError, fail } from './devrules-lib/design-hub/private-pilot-files.mjs';
import { snapshotPrivatePilotRepository, privatePilotRepositoryStatesEqual, assertDistinctPrivatePilotRepositories } from './devrules-lib/design-hub/private-pilot-snapshot.mjs';
export { PrivatePilotError } from './devrules-lib/design-hub/private-pilot-files.mjs';
export { snapshotPrivatePilotWorkingTree, snapshotPrivatePilotRepository, privatePilotRepositoryStatesEqual, assertDistinctPrivatePilotRepositories } from './devrules-lib/design-hub/private-pilot-snapshot.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { discoverDesignHubAuthorities } from './devrules-lib/design-hub/authority-discovery.mjs';
import {
  applyDesignReviewWorkspace,
  cleanDesignReviewWorkspace,
  planDesignReviewWorkspace,
} from './devrules-lib/design-hub/review-workspace.mjs';
import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { compileEvidenceBoundCritique } from './devrules-lib/design-hub/critique.mjs';
import {
  createBlindPairwiseBoard,
  recordPairwiseDecision,
} from './devrules-lib/design-hub/pairwise.mjs';
import { verifyCandidateEvidenceArtifacts } from './devrules-lib/design-hub/review-evidence.mjs';
import {
  decisionInput,
  pairwiseRequest,
  reviewFixture,
} from './design-hub-review-fixtures.mjs';

const CREATED_AT = '2026-08-28T14:00:00Z';

function parse(argv) {
  const options = {
    mobileRepo: '',
    toolRepo: '',
    json: false,
    help: false,
  };
  const values = [...argv];
  while (values.length) {
    const token = values.shift();
    if (token === '--mobile-repo') options.mobileRepo = values.shift() || '';
    else if (token === '--tool-repo') options.toolRepo = values.shift() || '';
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else fail('unknown-option');
  }
  if (options.help) return options;
  if (!options.mobileRepo || !options.toolRepo) fail('two-repositories-required');
  return options;
}

function helpText() {
  return `design-hub-critique-private-pilot\n\nUsage:\n  node scripts/design-hub-critique-private-pilot.mjs \\\n    --mobile-repo <authenticated-private-mobile-product> \\\n    --tool-repo <authenticated-private-dense-tool> \\\n    --json\n\nThe operator must provide two existing, distinct-origin Git repositories. Pre-existing staged, unstaged and untracked work is allowed and must remain byte-identical. The harness hashes tracked/non-ignored non-credential source bytes and compares ignored/credential file metadata without reading credential contents; reads current product/design authority; runs a content-free visual-unavailable Phase 4 control-plane pilot in a temporary device-private workspace; verifies unchanged Git identity, non-credential source bytes and protected file metadata after success or failure; and emits no repository identity, path, product prose, private UI, screenshot bytes, authority digest, origin identity, Git common-directory identity, or working-tree digest.\n`;
}

function applyProjectAuthority(fixture, discovery, pilotRef) {
  fixture.candidateSet.candidateSetId = `${pilotRef}-phase-4-candidate-set`;
  fixture.candidateSet.requestId = `${pilotRef}-phase-3-direction-request`;
  fixture.candidateSet.projectRef = discovery.projectRef;
  fixture.candidateSet.authority = structuredClone(discovery.authority);

  fixture.evidenceBundle.evidenceBundleId = `${pilotRef}-phase-4-evidence`;
  fixture.evidenceBundle.candidateSetId = fixture.candidateSet.candidateSetId;
  fixture.evidenceBundle.candidateSetDigest = designHubDigest(fixture.candidateSet);

  fixture.request.requestId = `${pilotRef}-phase-4-critique-request`;
  fixture.request.candidateSetDigest = designHubDigest(fixture.candidateSet);
  fixture.request.evidenceBundleDigest = designHubDigest(fixture.evidenceBundle);
  fixture.request.visualObservationMode = 'unavailable';

  const visualRoles = new Set(fixture.criticRegistry.roles
    .filter(({ visualObservationRequired }) => visualObservationRequired)
    .map(({ id }) => id));
  for (const observation of fixture.observationSet.observations) {
    if (!visualRoles.has(observation.role)) continue;
    observation.verdict = 'not-observed';
    observation.findings = [];
    observation.largestResidualFamily = '';
    observation.limitations = [
      'private-project-visual-evidence-remains-device-private-and-unobserved',
    ];
  }
}

async function runPilot({ before, pilotRef, decisionChoice }) {
  const discovery = await discoverDesignHubAuthorities(before.root);
  if (discovery.status === 'conflict') fail('project-authority-conflict');
  if (discovery.limits?.truncated) fail('project-authority-scan-truncated');

  const fixture = await reviewFixture();
  try {
    applyProjectAuthority(fixture, discovery, pilotRef);
    const verified = await verifyCandidateEvidenceArtifacts({
      evidenceRoot: fixture.evidenceRoot,
      evidenceBundle: fixture.evidenceBundle,
    });
    fixture.evidenceVerification = verified.verification;
    fixture.request.evidenceVerificationDigest = verified.verificationDigest;

    fixture.observationSet.observationSetId = `${pilotRef}-phase-4-observations`;
    fixture.observationSet.requestDigest = designHubDigest(fixture.request);
    fixture.observationSet.candidateSetDigest = designHubDigest(fixture.candidateSet);
    fixture.observationSet.evidenceBundleDigest = designHubDigest(fixture.evidenceBundle);

    const critique = compileEvidenceBoundCritique({
      candidateSet: fixture.candidateSet,
      evidenceBundle: fixture.evidenceBundle,
      evidenceVerification: fixture.evidenceVerification,
      criticRegistry: fixture.criticRegistry,
      request: fixture.request,
      observationSet: fixture.observationSet,
    });
    if (critique.critiqueBundle.status !== 'complete-with-not-observed') {
      fail('degraded-critique-status');
    }

    const request = pairwiseRequest(
      fixture.candidateSet,
      critique.critiqueBundle,
      { requestId: `${pilotRef}-phase-4-pairwise-request` },
    );
    const board = createBlindPairwiseBoard({
      candidateSet: fixture.candidateSet,
      critiqueBundle: critique.critiqueBundle,
      request,
    });
    const input = decisionInput(board.board, decisionChoice);
    input.decisionId = `${pilotRef}-phase-4-decision`;
    const decision = recordPairwiseDecision({
      board: board.board,
      critiqueBundle: critique.critiqueBundle,
      request,
      input,
    });

    const workspaceRoot = path.join(fixture.privateRoot, 'design-hub', 'reviews');
    const workspaceId = `${pilotRef}-phase-4-review`;
    const plan = await planDesignReviewWorkspace({
      workspaceRoot,
      workspaceId,
      candidateSet: fixture.candidateSet,
      evidenceBundle: fixture.evidenceBundle,
      evidenceVerification: fixture.evidenceVerification,
      critiqueBundle: critique.critiqueBundle,
      board: board.board,
      createdAt: CREATED_AT,
    });
    const applied = await applyDesignReviewWorkspace({
      workspaceRoot,
      workspaceId,
      candidateSet: fixture.candidateSet,
      evidenceBundle: fixture.evidenceBundle,
      evidenceVerification: fixture.evidenceVerification,
      critiqueBundle: critique.critiqueBundle,
      board: board.board,
      createdAt: CREATED_AT,
      expectedPlanDigest: plan.planDigest,
    });
    const cleaned = await cleanDesignReviewWorkspace({
      workspaceRoot,
      workspaceId,
      expectedCandidateSetDigest: applied.candidateSetDigest,
      expectedCritiqueBundleDigest: applied.critiqueBundleDigest,
    });
    if (applied.projectWriteCount !== 0
      || applied.preferenceWriteCount !== 0
      || cleaned.status !== 'cleaned') {
      fail('workspace-zero-write-boundary');
    }

    return {
      pilotRef,
      gitCheckoutVerified: true,
      originRemotePresent: true,
      authorityStatus: discovery.status,
      visualObservationMode: 'unavailable',
      notObservedRoleCount: critique.critiqueBundle.roleCoverage.notObservedRoles.length,
      candidateCount: fixture.candidateSet.candidateCount,
      pairwiseOutcome: decision.receipt.outcome,
      selectionOwner: decision.receipt.selectionOwner,
      promotion: decision.receipt.promotion,
      preferencePersistence: decision.receipt.preferencePersistence,
      projectGitStateByteIdentical: true,
      projectWorkingTreeByteIdentical: before.metadataOnlyFileCount === 0,
      projectNonCredentialSourceBytesIdentical: true,
      ignoredAndCredentialFileMetadataUnchanged: true,
      credentialContentRead: false,
      ignoredAndUntrackedBytesIncluded: false,
      gitInternalMetadataExcluded: true,
      projectWriteCount: 0,
      preferenceWriteCount: 0,
      workspaceLifecycle: 'planned-applied-cleaned',
    };
  } finally {
    await fixture.cleanup();
  }
}

function privacyLeak(result, snapshots) {
  const serialized = JSON.stringify(result);
  const forbidden = snapshots.flatMap((snapshot) => [
    snapshot.root,
    snapshot.originRaw,
    snapshot.commonDir,
    snapshot.originIdentity,
    snapshot.commonDirIdentity,
    snapshot.workingTreeDigest,
    snapshot.stateDigest,
  ]).filter((value) => typeof value === 'string' && value.length >= 8);
  return forbidden.some((value) => serialized.includes(value));
}

export async function runDesignHubCritiquePrivatePilot({ mobileRepo, toolRepo }) {
  const mobileBefore = await snapshotPrivatePilotRepository(mobileRepo, { requireClean: false });
  const toolBefore = await snapshotPrivatePilotRepository(toolRepo, { requireClean: false });
  const before = [mobileBefore, toolBefore];
  assertDistinctPrivatePilotRepositories(before);

  let result;
  let executionError = null;
  try {
    const mobile = await runPilot({
      before: mobileBefore,
      pilotRef: 'mobile-consumer',
      decisionChoice: 'A',
    });
    const tool = await runPilot({
      before: toolBefore,
      pilotRef: 'dense-tool',
      decisionChoice: 'reject-both',
    });
    result = {
      schemaVersion: 1,
      command: 'design-hub Phase 4 private pilot',
      status: 'pass',
      privacy: {
        projectIdentityStored: false,
        projectPathStored: false,
        rawProjectContentStored: false,
        privateUiStored: false,
        privateProjectScreenshotBytesStored: false,
        sharedEvidenceBytesStored: false,
        authorityDigestStored: false,
        originIdentityStored: false,
        gitCommonDirectoryStored: false,
        workingTreeDigestStored: false,
        temporarySyntheticEvidenceCleaned: true,
        outputMode: 'content-free-control-plane-receipt',
      },
      pilots: [mobile, tool],
      crossPilot: {
        distinctRepositories: true,
        distinctGitRepositories: true,
        distinctOriginRepositories: true,
        distinctOutcomes: mobile.pairwiseOutcome !== tool.pairwiseOutcome,
      },
      limitations: [
        'operator-supplied-authenticated-checkouts-are-a-precondition-not-a-network-verified-claim',
        'control-plane-and-zero-write-pilot-only',
        'private-project-visual-quality-not-exported-or-claimed',
        'visual-roles-honestly-not-observed',
        'git-internal-metadata-excluded-non-credential-source-bytes-and-ignored-credential-metadata-verified',
        'ignored-and-credential-contents-not-read-size-mode-inode-mtime-ctime-compared-extended-attributes-excluded',
        'fresh-product-runtime-visual-acceptance-remains-separate',
      ],
    };
    if (!result.crossPilot.distinctOutcomes) fail('pilot-outcomes-not-differentiated');
  } catch (error) {
    executionError = error;
  }

  let mobileAfter;
  let toolAfter;
  let integrityError = null;
  try {
    mobileAfter = await snapshotPrivatePilotRepository(mobileBefore.root, { requireClean: false });
    toolAfter = await snapshotPrivatePilotRepository(toolBefore.root, { requireClean: false });
    if (!privatePilotRepositoryStatesEqual(mobileBefore, mobileAfter)
      || !privatePilotRepositoryStatesEqual(toolBefore, toolAfter)) {
      integrityError = new PrivatePilotError('project-working-tree-changed');
    }
  } catch (error) {
    integrityError = error instanceof PrivatePilotError
      ? error
      : new PrivatePilotError('project-post-snapshot-failed');
  }

  if (integrityError) throw integrityError;
  if (executionError) throw executionError;
  if (privacyLeak(result, before)) fail('private-output-leak');
  return result;
}

export async function runDesignHubCritiquePrivatePilotCli(argv, io = {}) {
  const stdout = (value) => io.stdout?.(value);
  const stderr = (value) => io.stderr?.(value);
  try {
    const options = parse(argv);
    if (options.help) {
      stdout(helpText());
      return { exitCode: 0 };
    }
    const result = await runDesignHubCritiquePrivatePilot(options);
    stdout(options.json
      ? `${JSON.stringify(result, null, 2)}\n`
      : `Design Hub Phase 4 private pilots: ${result.status}; ${result.pilots.length} zero-write repositories\n`);
    return { exitCode: 0, result };
  } catch (error) {
    const code = error instanceof PrivatePilotError ? error.code : 'unexpected-error';
    stderr(`design-hub private pilot error: ${code}\n`);
    return { exitCode: 1 };
  }
}

if (path.resolve(process.argv[1] || '') === path.resolve(fileURLToPath(import.meta.url))) {
  const result = await runDesignHubCritiquePrivatePilotCli(process.argv.slice(2), {
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
  });
  process.exitCode = result.exitCode;
}
