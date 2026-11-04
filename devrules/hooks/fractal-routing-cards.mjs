import { collectHookTargets } from './cursor-routing-core.mjs';

// A leaf card lists one line per routing leaf (id, when, primary target) so an
// Agent can choose among a domain's leaves without reading its full manifest.
// The compiler writes the same rendering to routing/cards/<domain>.md.
export const LEAF_CARD_DIR = 'routing/cards';
export const LEAF_CARD_WHEN_LIMIT = 100;
// Prompt context is bounded: the first candidate card is always injected and
// later cards only while the total stays within this budget; the rest are
// named by path so the Agent can read one when it is relevant.
export const LEAF_CARD_INJECT_BYTES = 6_000;

export function leafCardPath(domainId, prefix = '') {
  const rel = `${LEAF_CARD_DIR}/${domainId}.md`;
  return prefix ? `${String(prefix).replace(/\/$/, '')}/${rel}` : rel;
}

export function compactWhen(value, limit = LEAF_CARD_WHEN_LIMIT) {
  let text = String(value || '').replace(/\s+/g, ' ').trim();
  const firstClause = text.match(/^.*?[.;](?=\s|$)/);
  if (firstClause) text = firstClause[0].slice(0, -1);
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const boundary = cut.lastIndexOf(' ');
  return `${(boundary > limit / 2 ? cut.slice(0, boundary) : cut).replace(/[\s,;:]+$/, '')}…`;
}

export function leafCardLine(node) {
  const target = collectHookTargets(node).primaryTarget.replace(/^devrules\//, '');
  const protectedMark = node.invocation_policy === 'explicit_protected' ? ' [protected]' : '';
  return `- ${node.id}${protectedMark}: ${compactWhen(node.when)} → ${target}`;
}

export function leafCardLines(nodes) {
  return [...nodes]
    .sort((left, right) => (left.order ?? 0) - (right.order ?? 0) || left.id.localeCompare(right.id))
    .map(leafCardLine);
}

export function renderLeafCardFile(domain, nodes) {
  return [
    '---',
    `description: Generated leaf card for the ${domain.id} routing domain, one line per leaf with id, when and primary target.`,
    'ownership: shared',
    'governs: agent',
    'activation: conditional',
    'enforcement: advisory',
    'decision_owner: devrules',
    'side_effects: none',
    '---',
    '',
    `# ${domain.id} leaf card (generated)`,
    '',
    `Generated from \`${domain.manifest}\` by \`node scripts/routing-catalog.mjs compile --apply\`; do not edit by hand.`,
    `${domain.description}`,
    'Choose every leaf whose line fits the current request, or none. Record the choice with',
    '`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;',
    'the selected leaves keep their normal dependencies and obligations.',
    '',
    ...leafCardLines(nodes),
    '',
  ].join('\n');
}

// Candidate domains for an Agent choice: domains whose gate matched the raw
// prompt plus domains owning a prompt hint, ordered by hint count and then
// catalog order.
export function leafCardDomains({ matchedDomains = [], hints = [], rootDomains = [] }) {
  const order = new Map(rootDomains.map((domain, index) => [domain.id, index]));
  const hintCount = new Map();
  for (const hint of hints) hintCount.set(hint.domain, (hintCount.get(hint.domain) || 0) + 1);
  const ids = new Set([...matchedDomains.map(({ id }) => id), ...hintCount.keys()]);
  return [...ids]
    .filter((id) => order.has(id))
    .sort((left, right) => (hintCount.get(right) || 0) - (hintCount.get(left) || 0)
      || order.get(left) - order.get(right));
}

export function injectLeafCards(domains, renderLines, prefix = '') {
  let bytes = 0;
  let open = true;
  return domains.map((id, index) => {
    const lines = open ? renderLines(id) : [];
    const size = Buffer.byteLength(lines.join('\n'));
    open = open && (index === 0 || bytes + size <= LEAF_CARD_INJECT_BYTES);
    if (open) bytes += size;
    return { id, path: leafCardPath(id, prefix), lines: open ? lines : [] };
  });
}

export function formatLeafCardAdvisory(leafCards) {
  if (!leafCards?.domains?.length) return '';
  const injected = leafCards.domains.filter(({ lines }) => lines?.length);
  const named = leafCards.domains.filter(({ lines }) => !lines?.length).map(({ path }) => path);
  return [
    `Leaf cards (${injected.map(({ id }) => id).join(', ')}): choose the leaves that fit the request, or none; record the choice with \`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json\` (obligations unchanged).`,
    ...injected.flatMap(({ lines }) => lines),
    named.length ? `Other candidate cards: ${named.join(', ')}.` : '',
  ].filter(Boolean).join('\n');
}
