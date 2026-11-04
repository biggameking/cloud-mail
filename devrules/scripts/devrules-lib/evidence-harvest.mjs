/**
 * Evidence harvest: turn already-written milestone evidence into review-only
 * Debug-case *candidates*.
 *
 * Why this exists
 * ---------------
 * The Debug experience library (`devrules/debug/cases/`, schema v2) and its
 * distillation path (`debug distill`, `debug propose-evolution`) already exist.
 * They are empty in every project because the *capture* step never fires during
 * ordinary development, not because the mechanism is missing. A schema v2 case
 * requires a real `problemOracle` (procedure + failure/pass signals + stable
 * hash), a reproduced baseline, and a causal status with supporting attempts —
 * none of which can be invented from prose.
 *
 * So this module does not create cases and does not write lessons. It reads
 * evidence that a project already produced, detects the sections that mark an
 * *unresolved* or *causally examined* episode, and emits bounded, redacted,
 * review-only candidates. Promotion into a real case stays with a human or an
 * Agent that actually holds the reproduction and verification evidence.
 *
 * This mirrors the existing `debug migrate-lessons` contract: emits review-only
 * candidates, preserves the source, and never invents reproduction, causal
 * confirmation, versions, or verification.
 *
 * Signal coverage is calibrated, not assumed. Measured over 1174 real phase
 * documents: verification headings 74.1%, unresolved-gate headings 24.4%,
 * root-cause headings 9.8%. Root cause is therefore an *optional enrichment*,
 * never the primary key — keying on it would sample a biased 9.8% minority and
 * present its traits as the general rule.
 */

export const EVIDENCE_HARVEST_SCHEMA_VERSION = 1;

/** Default cap for a redacted excerpt, in characters. */
export const DEFAULT_EXCERPT_LIMIT = 600;
/** Default cap for items captured from one section. */
export const DEFAULT_MAX_ITEMS = 12;

/**
 * Section vocabularies. `exact` is matched after heading normalization;
 * `tokens` is a documented, deliberately narrow containment fallback for
 * headings that carry extra qualifiers (e.g. "current source and verification
 * evidence"). Anything matching neither is reported as `unclassified` with its
 * verbatim title — never guessed, never dropped.
 */
export const SECTION_ALIASES = Object.freeze({
  'unresolved-gates': Object.freeze({
    exact: Object.freeze([
      'remaining gates',
      'open gates',
      'boundaries and remaining gates',
      'verdict and remaining gates',
      '未关闭闸门',
      '剩余闸门',
      '结论与未关闭闸门',
      '结论与剩余闸门',
    ]),
    tokens: Object.freeze(['remaining gates', 'open gates', '未关闭闸门', '剩余闸门']),
  }),
  verification: Object.freeze({
    exact: Object.freeze([
      'verification',
      'verification evidence',
      'verification result',
      '验证',
      '验证证据',
      '验证结果',
    ]),
    tokens: Object.freeze(['verification', '验证']),
  }),
  'root-cause': Object.freeze({
    exact: Object.freeze([
      'root cause',
      'root cause and baseline',
      'baseline and root cause',
      '根因',
      '基线与根因',
      '原因分析',
    ]),
    tokens: Object.freeze(['root cause', '根因']),
  }),
  'reproduced-failure': Object.freeze({
    exact: Object.freeze([
      'reproduced failure and fix',
      'reproduced failure',
      '复现失败与修复',
      '复现与修复',
    ]),
    tokens: Object.freeze(['reproduced failure', '复现']),
  }),
});

/** Signals that, on their own, justify emitting a candidate. */
export const CANDIDATE_SIGNALS = Object.freeze(['unresolved-gates', 'root-cause', 'reproduced-failure']);

/** Verification markers that record an honest gap rather than a pass. */
export const GAP_MARKERS = Object.freeze([
  'not_observed', 'not observed', 'not-run', 'not run', 'incomplete', 'inconclusive', 'blocked',
  '未取得', '未观察', '未完成', '未执行',
]);

/**
 * Every candidate is explicitly ineligible to become a case without new
 * evidence. Frozen so no caller can quietly upgrade a candidate into a case.
 */
export const NOT_DECLARED_ELIGIBILITY = Object.freeze({
  problemOracle: 'not-declared',
  reproducedBaseline: 'not-declared',
  causalStatus: 'unresolved',
  supportingAttempts: 0,
  promotableWithoutNewEvidence: false,
});

const HEADING_PATTERN = /^(#{2,4})[ \t]+(.+?)[ \t]*$/;

export function normalizeHeading(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/[`*_]/g, ' ')
    .replace(/[\u3000]/g, ' ')
    .replace(/[：:。.!！?？,，;；()（）[\]【】"'“”‘’—–\-/\\|+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classify one heading. Returns `unclassified` rather than a best guess when no
 * alias matches, so vocabulary gaps surface in the report instead of silently
 * shrinking the harvest.
 */
export function classifySectionHeading(raw) {
  const title = String(raw ?? '').trim();
  const normalized = normalizeHeading(title);
  for (const [signal, { exact }] of Object.entries(SECTION_ALIASES)) {
    if (exact.includes(normalized)) return { signal, confidence: 'exact', title, normalized };
  }
  for (const [signal, { tokens }] of Object.entries(SECTION_ALIASES)) {
    if (tokens.some((token) => normalized.includes(token))) {
      return { signal, confidence: 'partial', title, normalized };
    }
  }
  return { signal: 'unclassified', confidence: 'unclassified', title, normalized };
}

/** Split a markdown document into level 2-4 sections with line numbers. */
export function splitSections(markdown) {
  const lines = String(markdown ?? '').split(/\r?\n/);
  const sections = [];
  let current = null;
  for (let index = 0; index < lines.length; index += 1) {
    const match = HEADING_PATTERN.exec(lines[index]);
    if (match && lines[index].startsWith('#')) {
      if (current) sections.push(current);
      current = { level: match[1].length, title: match[2].trim(), line: index + 1, body: [] };
    } else if (current) {
      current.body.push(lines[index]);
    }
  }
  if (current) sections.push(current);
  return sections.map((section) => ({ ...section, body: section.body.join('\n') }));
}

/**
 * Bounded extraction of the concrete statements under a section: list items
 * first (they carry the enumerated debt), then short standalone lines.
 */
export function sectionItems(body, { maxItems = DEFAULT_MAX_ITEMS, maxChars = 240 } = {}) {
  const items = [];
  const seen = new Set();
  const push = (value) => {
    const text = String(value).replace(/\s+/g, ' ').trim();
    if (!text) return;
    // Reject decorative noise only. A length threshold would silently drop
    // legitimate short items — including single-character CJK values such as
    // 无 ("none"), which the calibrated corpus uses freely.
    if (!/[\p{L}\p{N}]/u.test(text)) return;
    const bounded = text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
    const key = bounded.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (items.length < maxItems) items.push(bounded);
  };
  for (const rawLine of String(body ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const bullet = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) push(bullet[1]);
  }
  if (items.length === 0) {
    for (const rawLine of String(body ?? '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('```')) continue;
      push(line);
    }
  }
  return items;
}

function detectGapMarkers(text) {
  const haystack = String(text ?? '').toLowerCase();
  return GAP_MARKERS.filter((marker) => haystack.includes(marker.toLowerCase()));
}

/**
 * Harvest one document. Pure: takes markdown, returns sections, per-signal
 * evidence, a bounded redacted excerpt, and any candidates the document yields.
 * `redact` is injected so the caller owns the privacy policy.
 */
export function harvestDocument({
  path: documentPath,
  markdown,
  maxItems = DEFAULT_MAX_ITEMS,
  excerptLimit = DEFAULT_EXCERPT_LIMIT,
  redact = (value) => String(value ?? ''),
  stableRef = (kind, value) => `${kind}:${value}`,
} = {}) {
  const sections = splitSections(markdown);
  const found = [];
  for (const section of sections) {
    const classification = classifySectionHeading(section.title);
    const items = sectionItems(section.body, { maxItems });
    found.push({
      ...classification,
      line: section.line,
      itemCount: items.length,
      items: CANDIDATE_SIGNALS.includes(classification.signal) ? items : [],
      gapMarkers: classification.signal === 'verification' ? detectGapMarkers(section.body) : [],
    });
  }

  const bySignal = (signal) => found.filter((entry) => entry.signal === signal);
  const unresolvedGates = bySignal('unresolved-gates').filter((entry) => entry.itemCount > 0);
  const rootCause = bySignal('root-cause');
  const reproducedFailure = bySignal('reproduced-failure');
  const verification = bySignal('verification');

  const candidates = [];
  const primarySignals = [
    ...unresolvedGates.map((entry) => ({ signal: 'unresolved-gates', entry })),
    ...reproducedFailure.map((entry) => ({ signal: 'reproduced-failure', entry })),
    ...rootCause.map((entry) => ({ signal: 'root-cause', entry })),
  ];

  for (const { signal, entry } of primarySignals) {
    const excerptSource = entry.items.length ? entry.items.join('\n') : entry.title;
    const excerpt = redact(excerptSource).slice(0, excerptLimit);
    const rootCauseEvidence = rootCause.find((item) => item !== entry);
    // Root cause is reported as declared when this very section is the root-cause
    // section, or when the document carries a separate one. Otherwise it is
    // explicitly absent. It is never inferred.
    const rootCauseState = signal === 'root-cause'
      ? { status: 'declared-in-document', heading: entry.title, line: entry.line }
      : rootCauseEvidence
        ? { status: 'declared-in-document', heading: rootCauseEvidence.title, line: rootCauseEvidence.line }
        : { status: 'not-declared' };
    candidates.push({
      candidateId: stableRef('evidence-candidate', `${documentPath}#${entry.line}:${signal}`),
      source: { path: documentPath, heading: entry.title, line: entry.line },
      signal,
      confidence: entry.confidence,
      excerpt,
      rootCause: rootCauseState,
      verification: verification.length
        ? {
          status: verification.some((item) => item.gapMarkers.length > 0) ? 'declared-with-gaps' : 'declared',
          headings: verification.map((item) => item.title),
          gapMarkers: [...new Set(verification.flatMap((item) => item.gapMarkers))],
        }
        : { status: 'not-declared', headings: [], gapMarkers: [] },
      // Structurally incapable of being mistaken for a case.
      caseEligibility: { ...NOT_DECLARED_ELIGIBILITY },
      promotionRequires: 'a real, repeatable problem oracle plus post-change verification on the same oracle',
    });
  }

  return {
    path: documentPath,
    sections: found,
    signals: {
      // Every gate heading, including empty ones: an empty gate section is
      // itself a drift signal, so it must not be invisible.
      unresolvedGates: bySignal('unresolved-gates').length,
      // Only the gate sections that actually enumerate debt. These are the ones
      // that can carry a candidate.
      unresolvedGatesWithItems: unresolvedGates.length,
      rootCause: rootCause.length,
      reproducedFailure: reproducedFailure.length,
      verification: verification.length,
      unclassified: found.filter((entry) => entry.signal === 'unclassified').length,
    },
    candidates,
  };
}

/**
 * Aggregate per-document harvests. `unclassifiedHeadings` is the actionable
 * output: it is the exact list of headings the vocabulary could not classify, so
 * the alias set can be extended from evidence instead of intuition.
 */
export function summarizeHarvest(documents = []) {
  const unclassified = new Map();
  const signalTotals = {
    unresolvedGates: 0,
    unresolvedGatesWithItems: 0,
    rootCause: 0,
    reproducedFailure: 0,
    verification: 0,
    unclassified: 0,
  };
  let candidateCount = 0;
  let documentsWithGates = 0;
  const bySignal = {};
  for (const document of documents) {
    candidateCount += document.candidates.length;
    // A document only carries gate *debt* when the section lists something.
    const hasGates = document.signals.unresolvedGatesWithItems > 0;
    if (hasGates) documentsWithGates += 1;
    for (const key of Object.keys(signalTotals)) signalTotals[key] += document.signals[key] || 0;
    for (const section of document.sections) {
      if (section.signal !== 'unclassified') continue;
      const existing = unclassified.get(section.title) || { title: section.title, count: 0, examplePath: document.path };
      existing.count += 1;
      unclassified.set(section.title, existing);
    }
  }
  for (const document of documents) {
    for (const candidate of document.candidates) {
      bySignal[candidate.signal] = (bySignal[candidate.signal] || 0) + 1;
    }
  }
  return {
    documentCount: documents.length,
    documentsWithUnresolvedGates: documentsWithGates,
    candidateCount,
    candidatesBySignal: bySignal,
    sectionTotals: signalTotals,
    // Sorted so the vocabulary backlog is stable and reviewable across runs.
    unclassifiedHeadings: [...unclassified.values()].sort((left, right) => (
      right.count - left.count || left.title.localeCompare(right.title)
    )),
  };
}

/** Assert no candidate smuggled in a promotable case. Fails closed. */
export function assertCandidatesAreNonPromotable(candidates = []) {
  for (const candidate of candidates) {
    const eligibility = candidate?.caseEligibility;
    if (!eligibility) throw new Error(`candidate ${candidate?.candidateId} lacks caseEligibility`);
    if (eligibility.promotableWithoutNewEvidence !== false) {
      throw new Error(`candidate ${candidate.candidateId} must not be promotable without new evidence`);
    }
    if (eligibility.problemOracle !== 'not-declared' || eligibility.reproducedBaseline !== 'not-declared') {
      throw new Error(`candidate ${candidate.candidateId} must not claim an oracle or reproduced baseline`);
    }
    if (eligibility.causalStatus !== 'unresolved') {
      throw new Error(`candidate ${candidate.candidateId} must not claim a causal status`);
    }
  }
  return candidates;
}
