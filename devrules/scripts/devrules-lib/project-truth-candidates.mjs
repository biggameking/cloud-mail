import {
  retrospectiveProjectContext,
  runRetrospective,
} from './retrospective-command.mjs';
import {
  assertNoKnownSecrets,
  sha256,
} from './retrospective-privacy.mjs';

export const PROJECT_TRUTH_CANDIDATES_START = '<!-- DEVRULES:PROJECT-TRUTH-CANDIDATES-START -->';
export const PROJECT_TRUTH_CANDIDATES_END = '<!-- DEVRULES:PROJECT-TRUTH-CANDIDATES-END -->';

const CANDIDATE_CATEGORIES = new Set([
  'user-correction',
  'external-fact',
  'causal-constraint',
  'user-preference',
  'product-intent',
  'scope-feedback',
  'durable-priority',
  'repeated-manual-work',
]);
const DEFAULT_CANDIDATE_LIMIT = 24;
const retrospectiveBootstrapRuns = new Map();

function cleanInline(value) {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCandidateText(value) {
  return cleanInline(value)
    .replaceAll('<!--', '&lt;!--')
    .replaceAll('-->', '--&gt;');
}

function safeEvidenceRef(value) {
  const normalized = cleanInline(value);
  return /^[A-Za-z0-9._-]{8,100}$/.test(normalized)
    ? normalized
    : `evidence-${sha256(normalized).slice(0, 16)}`;
}

function safeTimestamp(value) {
  const normalized = cleanInline(value);
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
}

function candidateLimit(value) {
  const parsed = value === undefined ? DEFAULT_CANDIDATE_LIMIT : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new Error('project truth candidate limit must be an integer from 1 to 100');
  }
  return parsed;
}

function normalizedHistoricalCandidates(context, limit) {
  const candidates = [];
  let privacyFilteredCount = 0;
  const seen = new Set();
  for (const row of Array.isArray(context?.evidence) ? context.evidence : []) {
    const category = cleanInline(row?.category).toLowerCase();
    const text = cleanCandidateText(row?.text);
    if (!CANDIDATE_CATEGORIES.has(category) || !text) continue;
    if (assertNoKnownSecrets(text).length > 0) {
      privacyFilteredCount += 1;
      continue;
    }
    const evidenceRef = safeEvidenceRef(row?.evidenceRef);
    const key = `${category}\0${text.toLocaleLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({
      id: `PTC-${sha256(evidenceRef).slice(0, 12).toUpperCase()}`,
      category,
      evidenceType: row?.evidenceType === 'direct' ? 'direct' : 'inferred',
      timestamp: safeTimestamp(row?.timestamp),
      evidenceRef,
      text,
    });
    if (candidates.length >= limit) break;
  }
  return { candidates, privacyFilteredCount };
}

export function buildProjectTruthCandidateInbox(context = {}, options = {}) {
  const limit = candidateLimit(options.limit);
  const { candidates, privacyFilteredCount } = normalizedHistoricalCandidates(context, limit);
  const status = cleanInline(context.status || 'not-run').toLowerCase() || 'not-run';
  const lastIndexed = safeTimestamp(context.lastCompletedRunAt) || 'none';
  const matchedSessionCount = Number.isInteger(context?.summary?.matchedSessionCount)
    ? context.summary.matchedSessionCount
    : 0;
  const totalEvidenceCount = Number.isInteger(context?.summary?.totalEvidenceCount)
    ? context.summary.totalEvidenceCount
    : candidates.length;
  const body = candidates.length
    ? candidates.map((candidate) => `### ${candidate.id} — ${candidate.category}

- Evidence type: ${candidate.evidenceType}
- Observed: ${candidate.timestamp || 'unknown'}
- Evidence ref: ${candidate.evidenceRef}
- Candidate: ${candidate.text}
- Reconciliation: pending`).join('\n\n')
    : '_No project-matched historical candidates were available for this bootstrap._';
  const content = `${PROJECT_TRUTH_CANDIDATES_START}
- Status: ${status}
- Last private index: ${lastIndexed}
- Matched sessions: ${matchedSessionCount}
- Available evidence: ${totalEvidenceCount}
- Stored candidates: ${candidates.length}
- Privacy-filtered candidates: ${privacyFilteredCount}

${body}
${PROJECT_TRUTH_CANDIDATES_END}`;
  const privacyIssues = assertNoKnownSecrets(content);
  if (privacyIssues.length > 0) {
    throw new Error(`project truth candidate inbox privacy gate rejected output: ${privacyIssues.join(', ')}`);
  }
  return {
    content,
    status,
    candidateCount: candidates.length,
    privacyFilteredCount,
  };
}

export function renderProjectTruthCandidateInbox(context = {}, options = {}) {
  return buildProjectTruthCandidateInbox(context, options).content;
}

function markerCount(content, marker) {
  return content.split(marker).length - 1;
}

export function projectTruthCandidateInboxIssues(content) {
  const startCount = markerCount(content, PROJECT_TRUTH_CANDIDATES_START);
  const endCount = markerCount(content, PROJECT_TRUTH_CANDIDATES_END);
  if (startCount !== 1 || endCount !== 1) {
    return ['managed Historical Candidate Inbox markers must appear exactly once'];
  }
  const start = content.indexOf(PROJECT_TRUTH_CANDIDATES_START);
  const end = content.indexOf(PROJECT_TRUTH_CANDIDATES_END);
  if (end <= start) return ['managed Historical Candidate Inbox markers are out of order'];
  const managed = content.slice(start, end + PROJECT_TRUTH_CANDIDATES_END.length);
  const privacyIssues = assertNoKnownSecrets(managed);
  return privacyIssues.length
    ? [`managed Historical Candidate Inbox contains private or secret material: ${privacyIssues.join(', ')}`]
    : [];
}

export function projectTruthCandidateInboxStatus(content) {
  const startCount = markerCount(content, PROJECT_TRUTH_CANDIDATES_START);
  const endCount = markerCount(content, PROJECT_TRUTH_CANDIDATES_END);
  if (startCount !== 1 || endCount !== 1) return '';
  const start = content.indexOf(PROJECT_TRUTH_CANDIDATES_START);
  const end = content.indexOf(PROJECT_TRUTH_CANDIDATES_END);
  if (end <= start) return '';
  const managed = content.slice(start, end + PROJECT_TRUTH_CANDIDATES_END.length);
  const match = managed.match(/^- Status:\s*(.+)$/m);
  return cleanInline(match?.[1]).toLowerCase();
}

export function upsertProjectTruthCandidateInbox(content, candidateInbox) {
  const startCount = markerCount(content, PROJECT_TRUTH_CANDIDATES_START);
  const endCount = markerCount(content, PROJECT_TRUTH_CANDIDATES_END);
  if (startCount === 1 && endCount === 1) {
    const start = content.indexOf(PROJECT_TRUTH_CANDIDATES_START);
    const end = content.indexOf(PROJECT_TRUTH_CANDIDATES_END);
    if (end <= start) throw new Error('project truth candidate inbox markers are out of order');
    return `${content.slice(0, start)}${candidateInbox}${content.slice(end + PROJECT_TRUTH_CANDIDATES_END.length)}`;
  }
  if (startCount !== 0 || endCount !== 0) {
    throw new Error('project truth candidate inbox markers are incomplete or duplicated');
  }
  const section = `## Historical Candidate Inbox

This managed inbox is bootstrap evidence, not current project authority. Reconcile only consequential, still-current claims into the Truth Ledger and then keep conflicts, supersession, scope, and freshness explicit.

${candidateInbox}`;
  const maintenance = content.indexOf('\n## Maintenance Notes');
  if (maintenance !== -1) {
    return `${content.slice(0, maintenance)}\n\n${section}\n${content.slice(maintenance)}`;
  }
  return `${content.trimEnd()}\n\n${section}\n`;
}

function retrospectiveOptions(options) {
  return {
    homeDir: options.homeDir,
    dataRoot: options.dataRoot,
    configRoot: options.configRoot,
  };
}

async function runRetrospectiveBootstrapOnce(options) {
  const privateOptions = retrospectiveOptions(options);
  const key = JSON.stringify([
    privateOptions.homeDir || '',
    privateOptions.dataRoot || '',
    privateOptions.configRoot || '',
  ]);
  if (!retrospectiveBootstrapRuns.has(key)) {
    const runner = options.retrospectiveRunner || runRetrospective;
    retrospectiveBootstrapRuns.set(key, Promise.resolve()
      .then(() => runner({
        ...privateOptions,
        apply: true,
        backfill: true,
      }))
      .then((result) => ({
        status: result?.status || 'unknown',
        applied: result?.applied === true,
      }))
      .catch(() => ({
        status: 'failed',
        applied: false,
      })));
  }
  return retrospectiveBootstrapRuns.get(key);
}

export async function historicalProjectTruthContext(repoPath, apply, options) {
  const provider = options.projectContextProvider || retrospectiveProjectContext;
  const privateOptions = retrospectiveOptions(options);
  const readContext = () => provider({
    ...privateOptions,
    repo: repoPath,
    limit: candidateLimit(options.candidateLimit),
  });
  let context;
  try {
    context = await readContext();
  } catch {
    return {
      context: { status: 'unavailable', evidence: [], summary: {} },
      backfill: { status: 'not-attempted', applied: false },
    };
  }
  let backfill = { status: 'not-needed', applied: false };
  if (context.status === 'not-run' && apply && options.historyBootstrap === true) {
    backfill = await runRetrospectiveBootstrapOnce(options);
    if (backfill.status === 'pass') {
      try {
        context = await readContext();
      } catch {
        context = { status: 'unavailable', evidence: [], summary: {} };
      }
    }
  }
  return { context, backfill };
}
