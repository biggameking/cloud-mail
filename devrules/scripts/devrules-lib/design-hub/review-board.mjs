import { designHubDigest } from './contract.mjs';
import { DIRECTION_AXIS_KEYS, validateDesignDirectionContract } from './direction-contract.mjs';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function list(items) {
  if (!items?.length) return '<p class="muted">None declared.</p>';
  return `<ul>${items.map((item) => `<li>${escapeHtml(typeof item === 'string' ? item : item.rationale || item.reason || item.id)}</li>`).join('')}</ul>`;
}

function candidateSection(candidate) {
  const axes = DIRECTION_AXIS_KEYS.map((axis) => {
    const value = candidate.axes[axis];
    return `<tr><th>${escapeHtml(axis)}</th><td><strong>${escapeHtml(value.strategy)}</strong><br>${escapeHtml(value.description)}<br><span class="signals">${value.signals.map(escapeHtml).join(' · ')}</span></td></tr>`;
  }).join('');
  return `<section class="candidate" data-candidate="${escapeHtml(candidate.id)}">
    <header>
      <p class="eyebrow">Unselected candidate</p>
      <h2>${escapeHtml(candidate.name)}</h2>
      <p>${escapeHtml(candidate.thesis)}</p>
    </header>
    <table><tbody>${axes}</tbody></table>
    <h3>Signature move</h3>
    <p><strong>${escapeHtml(candidate.signatureMove.id)}</strong> — ${escapeHtml(candidate.signatureMove.description)}</p>
    <p>${escapeHtml(candidate.signatureMove.productRationale)}</p>
    <h3>Anti-reference responses</h3>
    ${list(candidate.antiReferenceResponses.map(({ antiReferenceId, response }) => `${antiReferenceId}: ${response}`))}
    <h3>Owner mapping</h3>
    ${list(candidate.ownerMappings.map((entry) => `${entry.disposition} ${entry.kind} ${entry.id}: ${entry.rationale}`))}
    <h3>Asset gaps</h3>
    ${list(candidate.assetGaps.map((entry) => `${entry.id} (${entry.rightsMode}): ${entry.reason}`))}
    <h3>Implementation boundary</h3>
    <p>Complexity: <strong>${escapeHtml(candidate.implementationRisk.complexity)}</strong></p>
    ${list([
      ...candidate.implementationRisk.risks.map((entry) => `Risk: ${entry}`),
      ...candidate.implementationRisk.performance.map((entry) => `Performance: ${entry}`),
      ...candidate.implementationRisk.accessibility.map((entry) => `Accessibility: ${entry}`),
      ...candidate.implementationRisk.fallback.map((entry) => `Fallback: ${entry}`),
    ])}
  </section>`;
}

export function renderDirectionReviewBoard(candidateSet) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  const candidateSetDigest = designHubDigest(candidateSet);
  const pairs = candidateSet.pairwiseDiversity.map((pair) => (
    `<li>${escapeHtml(pair.left)} ↔ ${escapeHtml(pair.right)}: ${pair.differentAxes.map(escapeHtml).join(', ')}</li>`
  )).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Design Direction Review Board</title>
<style>
:root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; line-height: 1.5; }
body { margin: 0; padding: 32px; background: Canvas; color: CanvasText; }
main { max-width: 1440px; margin: 0 auto; }
.board { display: grid; grid-template-columns: repeat(${candidateSet.candidateCount}, minmax(0, 1fr)); gap: 24px; align-items: start; }
.candidate { border: 1px solid color-mix(in srgb, CanvasText 22%, transparent); padding: 24px; min-width: 0; }
.eyebrow, .muted, .signals { opacity: .68; font-size: .84rem; }
h1, h2, h3 { line-height: 1.15; }
table { width: 100%; border-collapse: collapse; }
th, td { border-top: 1px solid color-mix(in srgb, CanvasText 14%, transparent); padding: 10px 0; vertical-align: top; text-align: left; }
th { width: 32%; padding-right: 12px; font-size: .82rem; }
.notice { border-left: 4px solid currentColor; padding: 12px 16px; margin: 20px 0; }
code { overflow-wrap: anywhere; }
@media (max-width: 980px) { .board { grid-template-columns: 1fr; } body { padding: 18px; } }
</style>
</head>
<body>
<main>
  <p class="eyebrow">Design Intelligence Hub · Phase 3 · non-selecting offline board</p>
  <h1>Direction candidates</h1>
  <p class="notice">All candidates are bound to the same content, states, viewports, locale, appearance, and protected behavior. This board does not select, approve, or promote a candidate.</p>
  <dl>
    <dt>Candidate set</dt><dd><code>${escapeHtml(candidateSet.candidateSetId)}</code></dd>
    <dt>Digest</dt><dd><code>${escapeHtml(candidateSetDigest)}</code></dd>
    <dt>Content lock</dt><dd><code>${escapeHtml(candidateSet.contentLockDigest)}</code></dd>
    <dt>Surfaces</dt><dd>${candidateSet.contentLock.surfaceIds.map(escapeHtml).join(', ')}</dd>
    <dt>States</dt><dd>${candidateSet.contentLock.states.map(escapeHtml).join(', ')}</dd>
    <dt>Viewports</dt><dd>${candidateSet.contentLock.viewports.map(escapeHtml).join(', ')}</dd>
  </dl>
  <h2>Pairwise structural separation</h2>
  <ul>${pairs}</ul>
  <div class="board">${candidateSet.candidates.map(candidateSection).join('')}</div>
</main>
</body>
</html>\n`;
}
