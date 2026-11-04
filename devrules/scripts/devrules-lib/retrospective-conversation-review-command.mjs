import fs from 'node:fs/promises';
import path from 'node:path';

import { buildConversationReviewRecord } from './retrospective-conversation-review-contract.mjs';
import { renderConversationReviewReport } from './retrospective-conversation-review-report.mjs';
import { assertNoKnownSecrets } from './retrospective-privacy.mjs';
import { readRetrospectiveState, writePrivateJson, writePrivateText } from './retrospective-storage.mjs';
import {
  nextReflectionSequence,
  reflectionRepresentationCurrent,
  retrospectiveCompletionIsFormal,
  retrospectiveReflectionHistory,
  validReflectionCheckpoint,
} from './retrospective-ledger.mjs';
import { withFileLock } from './safe-files.mjs';
import { buildConversationAbsorptionPlan, bindConversationAbsorptionReview } from './retrospective-absorption.mjs';

async function currentContent(filePath, expected) {
  return fs.readFile(filePath, 'utf8').then((value) => value === expected).catch(() => false);
}

function semanticReviewText(review) {
  const semantic = { ...review };
  delete semantic.generatedAt;
  return JSON.stringify(semantic);
}

async function currentReview(jsonPath, reportPath, review) {
  try {
    const stored = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
    if (semanticReviewText(stored) !== semanticReviewText(review)) return false;
    return currentContent(reportPath, renderConversationReviewReport(stored));
  } catch {
    return false;
  }
}

export async function runRetrospectiveConversationReview(options = {}, paths) {
  const inputPath = options.input || options.file;
  if (options.plan === true) {
    if (inputPath || options.apply === true) throw new Error('conversation-review --plan is read-only and cannot be combined with --input or --apply');
    const plan = buildConversationAbsorptionPlan(await readRetrospectiveState(paths), options);
    const issues = assertNoKnownSecrets(JSON.stringify(plan));
    if (issues.length) throw new Error('conversation review plan violates the privacy boundary');
    return plan;
  }
  if (!inputPath) throw new Error('retrospective conversation-review requires --input <json> or --plan');
  const execute = async () => {
    if (options.apply === true) await fs.chmod(paths.dataRoot, 0o700).catch(() => {});
    const raw = JSON.parse(await fs.readFile(path.resolve(String(inputPath)), 'utf8'));
    const validated = buildConversationReviewRecord(raw);
    const binding = raw.absorption === undefined ? null
      : bindConversationAbsorptionReview(validated, raw.absorption, await readRetrospectiveState(paths));
    const review = binding?.review || validated;
    const report = renderConversationReviewReport(review);
    const jsonText = `${JSON.stringify(review, null, 2)}\n`;
    const issues = assertNoKnownSecrets(`${jsonText}\n${report}`);
    if (issues.length) throw new Error(`conversation review violates the private artifact boundary: ${issues.join(', ')}`);
    const jsonPath = path.join(paths.conversationReviewsDir, `${review.reviewId}.json`);
    const reportPath = path.join(paths.conversationReviewsDir, `${review.reviewId}.md`);
    const current = await currentReview(jsonPath, reportPath, review);
    let state = binding?.state;
    let ledgerCurrent = binding?.checkpointCurrent ?? true;
    if (review.processing && !binding) {
      state ||= await readRetrospectiveState(paths);
      const p = review.processing;
      const entry = state.conversationLedger[p.unitRef];
      if (!entry || entry.conversationRef !== review.source.conversationRef) {
        throw new Error('conversation-review processing must bind an existing exact conversation ledger entry');
      }
      if (!retrospectiveCompletionIsFormal(entry.completion, entry.sourceId)) {
        throw new Error('legacy processing input cannot close formal reflection before conversation finality');
      }
      const history = retrospectiveReflectionHistory(entry);
      const processingCurrent = history.some((item) => item.reviewId === review.reviewId);
      ledgerCurrent = ledgerCurrent && processingCurrent;
      if (!processingCurrent) {
        const pipeline = state.units[p.unitRef]?.pipelineSchemaVersion;
        if (!reflectionRepresentationCurrent(entry.sourceId, p.pipelineSchemaVersion, pipeline)) {
          throw new Error('conversation-review source representation changed; bind pipelineSchemaVersion after rereading the affected range');
        }
        if (entry.sourcePresent === false || entry.lastContentFingerprint !== p.sourceFingerprint
          || state.units[p.unitRef]?.fingerprint !== p.sourceFingerprint) {
          throw new Error('conversation-review source version changed; scan and reconcile the exact reviewed range first');
        }
        if (p.sourceRecordCount !== state.sessions[p.unitRef]?.recordCount) {
          throw new Error('conversation-review record count must match the observed source version');
        }
        const candidates = new Set(state.candidates.map((c) => c.candidateId));
        if (p.experienceLinks.some((link) => !candidates.has(link.candidateId))) {
          throw new Error('conversation-review must reuse existing experience candidate identities');
        }
        const checkpoint = {
          schemaVersion: 1, reviewId: review.reviewId, reviewedAt: review.generatedAt,
          sourceSnapshot: { unitRef: p.unitRef, conversationRef: entry.conversationRef,
            fingerprint: p.sourceFingerprint, recordCount: p.sourceRecordCount,
            pipelineSchemaVersion: state.units[p.unitRef]?.pipelineSchemaVersion },
          throughEventRef: review.steeringTimeline.at(-1)?.eventRef,
          coverage: review.coverage.status, reviewedTurns: review.coverage.reviewedTurns,
          totalTurns: review.coverage.totalTurns,
        };
        entry.reflectionHistory = [...history, {
          reviewId: review.reviewId, reviewedAt: review.generatedAt, ...p,
          sequence: nextReflectionSequence(state, entry),
          ...(validReflectionCheckpoint(checkpoint) ? { checkpoint } : {}),
        }];
      }
    }
    const stateIssues = assertNoKnownSecrets(state ? JSON.stringify(state) : '');
    if (stateIssues.length) throw new Error('conversation review state violates the privacy boundary');
    const allCurrent = current && ledgerCurrent;
    const actions = [
      { action: current ? 'current' : 'write', path: jsonPath },
      { action: current ? 'current' : 'write', path: reportPath },
    ];
    if (review.processing || binding) actions.push({ action: ledgerCurrent ? 'current' : 'write', path: paths.statePath });
    const result = {
      command: 'conversation-review',
      status: options.apply === true ? (allCurrent ? 'current' : 'pass') : 'dry-run',
      applied: options.apply === true && !allCurrent,
      progressLinked: Boolean(binding || review.processing),
      progressKind: binding?.progressKind || (review.processing ? 'formal' : 'unlinked'),
      processing: review.processing?.status || 'unknown-legacy',
      reviewId: review.reviewId,
      coverage: review.coverage.status,
      findingCount: review.findings.length,
      improvementCount: review.improvements.length,
      reportPath,
      jsonPath,
      actions,
    };
    if (options.apply !== true || allCurrent) return result;
    if (!current) {
      await writePrivateJson(jsonPath, review);
      await writePrivateText(reportPath, report);
    }
    // Write evidence first. A crash leaves a recoverable artifact, never a false completed ledger.
    if (!ledgerCurrent) await writePrivateJson(paths.statePath, state);
    return result;
  };
  return options.apply === true ? withFileLock(paths.lockPath, execute) : execute();
}
