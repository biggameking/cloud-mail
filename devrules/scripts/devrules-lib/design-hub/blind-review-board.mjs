import { designHubDigest } from './contract.mjs';
import { assertBlindPairwiseBoardEvidence } from './pairwise.mjs';
import { DIRECTION_AXIS_KEYS, validateDesignDirectionContract } from './direction-contract.mjs';
import { validateDesignReviewContract } from './critique-contract.mjs';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function list(values) {
  if (!values?.length) return '<p class="muted">None declared.</p>';
  return `<ul>${values.map((value) => `<li>${escapeHtml(value)}</li>`).join('')}</ul>`;
}

function candidatePanel(label, candidate, critiqueBundle) {
  const observations = critiqueBundle.candidateCritiques
    .filter(({ candidateId }) => candidateId === candidate.id);
  const concerns = observations.flatMap(({ role, findings }) => (
    findings.filter(({ status, polarity }) => status === 'observed' && polarity === 'concern')
      .map(({ dimension, region, finding, severity }) => `${role} · ${dimension} · ${region} · ${severity}: ${finding}`)
  ));
  const supports = observations.flatMap(({ role, findings }) => (
    findings.filter(({ status, polarity }) => status === 'observed' && polarity === 'support')
      .map(({ dimension, region, finding }) => `${role} · ${dimension} · ${region}: ${finding}`)
  ));
  const notObserved = observations.filter(({ verdict }) => verdict === 'not-observed')
    .map(({ role, limitations }) => `${role}: ${limitations.join('; ')}`);
  const eligibility = critiqueBundle.candidateEligibility
    .find(({ candidateId }) => candidateId === candidate.id);
  const axes = DIRECTION_AXIS_KEYS.map((axis) => {
    const value = candidate.axes[axis];
    return `<tr><th>${escapeHtml(axis)}</th><td><strong>${escapeHtml(value.strategy)}</strong><br>${escapeHtml(value.description)}</td></tr>`;
  }).join('');
  return `<section class="candidate" aria-labelledby="candidate-${label}">
    <header>
      <p class="eyebrow">Blind candidate</p>
      <h2 id="candidate-${label}">${escapeHtml(label)}</h2>
      <p>${escapeHtml(candidate.thesis)}</p>
      <p class="${eligibility?.eligible ? 'eligible' : 'blocked'}">${eligibility?.eligible ? 'Eligible for pairwise decision' : 'Blocked by critique evidence'}</p>
    </header>
    <table><tbody>${axes}</tbody></table>
    <h3>Signature mechanism</h3>
    <p>${escapeHtml(candidate.signatureMove.description)}</p>
    <p>${escapeHtml(candidate.signatureMove.productRationale)}</p>
    <h3>Evidence-supported strengths</h3>${list(supports)}
    <h3>Evidence-supported concerns</h3>${list(concerns)}
    <h3>Not observed</h3>${list(notObserved)}
  </section>`;
}

export function renderBlindPairwiseReviewBoard({ candidateSet, critiqueBundle, board }) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  validateDesignReviewContract('evidence-bound-critique-bundle', critiqueBundle);
  assertBlindPairwiseBoardEvidence(board, critiqueBundle);
  if (board.candidateSetDigest !== designHubDigest(candidateSet)
    || board.critiqueBundleDigest !== designHubDigest(critiqueBundle)
    || board.contextDigest !== candidateSet.contentLockDigest) {
    throw new Error('Design Hub blind review board binding is stale');
  }
  const candidates = new Map(candidateSet.candidates.map((candidate) => [candidate.id, candidate]));
  const panels = board.presentationOrder.map(({ label, candidateId }) => {
    const candidate = candidates.get(candidateId);
    if (!candidate) throw new Error('Design Hub blind review candidate is unavailable');
    return candidatePanel(label, candidate, critiqueBundle);
  }).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Blind Design Direction Review</title>
<style>
:root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; line-height: 1.5; }
body { margin: 0; padding: 28px; background: Canvas; color: CanvasText; }
main { max-width: 1480px; margin: 0 auto; }
.board { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; align-items: start; }
.candidate { border: 1px solid color-mix(in srgb, CanvasText 22%, transparent); padding: 24px; min-width: 0; }
.eyebrow, .muted { opacity: .68; font-size: .84rem; }
.eligible { border-left: 4px solid currentColor; padding-left: 10px; }
.blocked { border: 2px solid currentColor; padding: 10px; font-weight: 700; }
.notice { border-left: 4px solid currentColor; padding: 12px 16px; margin: 20px 0; }
table { width: 100%; border-collapse: collapse; }
th, td { border-top: 1px solid color-mix(in srgb, CanvasText 14%, transparent); padding: 10px 0; text-align: left; vertical-align: top; }
th { width: 31%; padding-right: 12px; font-size: .82rem; }
code { overflow-wrap: anywhere; }
@media (max-width: 920px) { .board { grid-template-columns: 1fr; } body { padding: 16px; } }
</style>
</head>
<body>
<main>
  <p class="eyebrow">Design Intelligence Hub · Phase 4 · blind pairwise board</p>
  <h1>Compare A and B</h1>
  <p class="notice">The order is randomized and candidate names and identifiers are hidden. Critical vetoes cannot be overridden. Choose A, B, tie, or reject both only after reviewing the evidence-bound strengths, concerns, and limitations.</p>
  <dl>
    <dt>Board</dt><dd><code>${escapeHtml(board.boardId)}</code></dd>
    <dt>Context</dt><dd><code>${escapeHtml(board.contextDigest)}</code></dd>
    <dt>Order</dt><dd><code>${escapeHtml(board.orderDigest)}</code></dd>
  </dl>
  <div class="board">${panels}</div>
</main>
</body>
</html>\n`;
}
