import fs from 'node:fs/promises';
import path from 'node:path';

import {
  acceptReview,
  acceptReviewHandoff,
  addReviewAnnotation,
  beginReviewExecution,
  cancelReview,
  closeReview,
  createReviewExchange,
  createReviewExchangeStore,
  createReviewHandoff,
  requestReview,
  requestReviewRevision,
  resolveAnnotation,
  reviseReviewArtifact,
  reviewIntegrityDigest,
  reviewReceipt,
} from './review-exchange/index.mjs';

const HELP = `devrules review <action> --repo <dir> [options]

Read-only actions:
  list
  get --review <id>
  recover --review <id>

State actions (dry-run by default; add --apply):
  create --input <artifact> [--title <text>] [--review <id>] [--artifact-path <repo-relative>]
         [--decision-class <class>]... [--require-user]
  request|request-revision|execute|close --review <id>
  annotate --review <id> --start-line <n> --end-line <n> --severity <level> --comment <text>
  revise --review <id> --input <artifact>
  resolve --review <id> --annotation <id> --disposition <value> [--comment <text>]
  accept --review <id> [--as agent|user]
  handoff --review <id> --owner-kind <kind> --owner-id <id>
  claim --review <id> --handoff-digest <sha256:...> --owner-kind <kind> --owner-id <id>
  cancel --review <id> [--reason <text>]

Common: [--data-root <dir>] [--dry-run|--apply] [--json]`;

function parse(argv) {
  const [action, ...tokens] = argv;
  const options = {
    action: ['--help', '-h'].includes(action) ? 'help' : action || '',
    apply: false,
    json: false,
    decisionClasses: [],
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const value = () => {
      const next = tokens[++index];
      if (next == null) throw new Error(`${token} requires a value`);
      return String(next);
    };
    if (token === '--repo') options.repo = path.resolve(value());
    else if (token === '--data-root') options.dataRoot = path.resolve(value());
    else if (token === '--review') options.reviewId = value();
    else if (token === '--input') options.input = path.resolve(value());
    else if (token === '--title') options.title = value();
    else if (token === '--artifact-ref') options.artifactRef = value();
    else if (token === '--artifact-path') options.artifactPath = value().replace(/\\/g, '/').replace(/^\.\//, '');
    else if (token === '--decision-class') options.decisionClasses.push(value());
    else if (token === '--require-user') options.explicitUserApproval = true;
    else if (token === '--start-line') options.startLine = Number(value());
    else if (token === '--end-line') options.endLine = Number(value());
    else if (token === '--severity') options.severity = value();
    else if (token === '--comment') options.comment = value();
    else if (token === '--annotation') options.annotationId = value();
    else if (token === '--disposition') options.disposition = value();
    else if (token === '--as') options.as = value();
    else if (token === '--owner-kind') options.ownerKind = value();
    else if (token === '--owner-id') options.ownerId = value();
    else if (token === '--handoff-digest') options.handoffDigest = value();
    else if (token === '--reason') options.reason = value();
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown review option: ${token}`);
  }
  return options;
}

function safeArtifactPath(repo, value) {
  if (!value) return null;
  const absolute = path.resolve(repo, value);
  const relative = path.relative(repo, absolute);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('--artifact-path must be a non-root path inside --repo');
  }
  return relative.replace(/\\/g, '/');
}

async function contentFrom(file, label) {
  if (!file) throw new Error(`${label} requires --input <artifact>`);
  return fs.readFile(file, 'utf8');
}

async function exactRecord(store, reviewId) {
  if (!reviewId) throw new Error('review action requires --review <id>');
  const record = await store.get(reviewId);
  if (!record) throw new Error(`review exchange is missing: ${reviewId}`);
  return record;
}

function actor(kind, id) {
  return { kind, id: id || `cli:${kind}` };
}

function mutateRecord(action, record, options, content) {
  if (action === 'request') return requestReview(record, { actor: actor('agent') });
  if (action === 'annotate') return addReviewAnnotation(record, {
    anchor: { kind: 'line', startLine: options.startLine, endLine: options.endLine },
    severity: options.severity,
    comment: options.comment,
    author: actor('reviewer'),
  });
  if (action === 'request-revision') return requestReviewRevision(record, { actor: actor('reviewer') });
  if (action === 'revise') return reviseReviewArtifact(record, { content, actor: actor('agent') });
  if (action === 'resolve') return resolveAnnotation(record, {
    annotationId: options.annotationId,
    disposition: options.disposition || 'resolved',
    comment: options.comment || '',
    actor: actor('agent'),
  });
  if (action === 'accept') {
    if (options.as && !['agent', 'user'].includes(options.as)) throw new Error('--as must be agent or user');
    return acceptReview(record, { actor: options.as === 'user' ? actor('user') : actor('agent') });
  }
  if (action === 'handoff') {
    if (!options.ownerId) throw new Error('review handoff requires --owner-id <id>');
    return createReviewHandoff(record, {
      actor: actor('agent'),
      executionOwner: actor(options.ownerKind || 'external-executor', options.ownerId),
    });
  }
  if (action === 'claim') {
    if (!options.ownerId) throw new Error('review claim requires --owner-id <id>');
    if (!record.handoff || options.handoffDigest !== record.handoff.digest) {
      const error = new Error('claim requires the exact digest-bound handoff, not only a review id or artifact path');
      error.code = 'REVIEW_HANDOFF_MISMATCH';
      throw error;
    }
    return acceptReviewHandoff(record, {
      handoffId: record.handoff.handoffId,
      handoffDigest: options.handoffDigest,
      artifactDigest: record.handoff.artifact.digest,
      cwd: record.handoff.cwd,
      reviewReceiptDigest: record.handoff.reviewReceiptDigest,
      actor: actor(options.ownerKind || 'external-executor', options.ownerId),
    });
  }
  if (action === 'execute') return beginReviewExecution(record, { actor: actor('agent', 'cli:executor') });
  if (action === 'close') return closeReview(record, { actor: actor('agent') });
  if (action === 'cancel') return cancelReview(record, { actor: actor('agent'), reason: options.reason || 'cancelled from CLI' });
  throw new Error(`Unknown review action: ${action}`);
}

function summary(record) {
  return {
    reviewId: record.reviewId,
    title: record.title,
    status: record.status,
    artifactRef: record.artifact.ref,
    artifactDigest: record.artifact.digest,
    revision: record.artifact.revision,
    approvalMode: record.approvalPolicy.mode,
    updatedAt: record.updatedAt,
    receiptDigest: reviewReceipt(record).digest,
  };
}

function render(result) {
  if (result.command === 'review list') return result.records.length
    ? result.records.map((record) => `${record.reviewId} ${record.status} r${record.revision} ${record.title}`).join('\n')
    : 'No review exchanges.';
  if (result.command === 'review recover') return `${result.recovery.reviewId || 'review'}: ${result.recovery.state}${result.recovery.status ? ` (${result.recovery.status})` : ''}`;
  return `${result.record.reviewId}: ${result.status} (${result.record.status}, r${result.record.artifact.revision})`;
}

export async function runReviewExchangeCli(argv, io = {}) {
  const options = parse(argv);
  if (!options.action || options.action === 'help' || options.help) {
    io.stdout?.(`${HELP}\n`);
    return { exitCode: 0, result: { command: 'review help', status: 'report' } };
  }
  if (!options.repo) throw new Error('review command requires --repo <dir>');
  const store = createReviewExchangeStore({ repo: options.repo, dataRoot: options.dataRoot });
  let result;
  if (options.action === 'list') {
    result = { schemaVersion: 1, command: 'review list', status: 'report', records: (await store.list()).map(summary) };
  } else if (options.action === 'get') {
    const record = await exactRecord(store, options.reviewId);
    result = { schemaVersion: 1, command: 'review get', status: 'report', record };
  } else if (options.action === 'recover') {
    if (!options.reviewId) throw new Error('review recover requires --review <id>');
    result = { schemaVersion: 1, command: 'review recover', status: 'report', recovery: await store.recover(options.reviewId) };
  } else if (options.action === 'create') {
    const active = await store.findActive();
    if (active) throw new Error(`active planning review already exists: ${active.reviewId}`);
    const content = await contentFrom(options.input, 'review create');
    const artifactPath = safeArtifactPath(options.repo, options.artifactPath);
    const record = createReviewExchange({
      reviewId: options.reviewId,
      title: options.title,
      cwd: options.repo,
      artifact: {
        kind: 'plan',
        ref: options.artifactRef || (artifactPath ? `file://${artifactPath}` : undefined),
        content,
        source: artifactPath ? 'file' : 'inline',
        repoRelativePath: artifactPath,
      },
      decisionClasses: options.decisionClasses.length ? options.decisionClasses : ['routine-quality'],
      explicitUserApproval: options.explicitUserApproval === true,
      actor: actor('agent'),
      ownerAdapter: 'cli/review-exchange',
      allowArtifactWrite: false,
    });
    if (options.apply) await store.create(record);
    result = { schemaVersion: 1, command: 'review create', status: options.apply ? 'created' : 'dry-run', applied: options.apply, record };
  } else {
    const current = await exactRecord(store, options.reviewId);
    const content = options.action === 'revise' ? await contentFrom(options.input, 'review revise') : undefined;
    const next = mutateRecord(options.action, current, options, content);
    if (options.apply) {
      await store.update(current.reviewId, () => next, {
        integrityDigest: reviewIntegrityDigest(current),
        artifactDigest: current.artifact.digest,
      });
    }
    result = {
      schemaVersion: 1,
      command: `review ${options.action}`,
      status: options.apply ? next.status : 'dry-run',
      applied: options.apply,
      record: next,
    };
  }
  io.stdout?.(`${options.json ? JSON.stringify(result, null, 2) : render(result)}\n`);
  return { exitCode: 0, result };
}
