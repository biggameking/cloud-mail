import { lineNumberAtIndex, stableHash, stableJson } from './support.mjs';

const CONTAINER_TAG = /^(?:card|panel|surface|tile|box|sectioncard|featurecard|metriccard)$/i;
// “box” is a common product/domain noun; concrete Box tags and call sites remain covered above.
const CONTAINER_WORD = /\b(?:card|panel|surface|tile|groupbox|elevation|rounded|shadow|box-shadow)\b/gi;
const GENERIC_COPY = /\b(?:powerful|all-in-one|seamless|redefine|unlock|supercharge|next-generation|effortless|transform your|everything you need)\b|强大的|一站式|无缝(?:集成)?|重新定义|开启.{0,8}之旅|赋能|极致体验/giu;
const FAKE_METRIC = /(?:["'`>\s])(?:\+?\d{1,3}%|\d{2,5}\+|\d+(?:\.\d+)?[KMB])(?:["'`<\s])/g;
const GRADIENT = /(?:linear|radial|conic)-gradient\s*\(([^)]{0,800})\)|\b(?:Linear|Radial|Angular)Gradient\s*\(([^)]{0,800})\)|Brush\.(?:linear|radial|sweep)Gradient\s*\(([^)]{0,800})\)/giu;
const EXCEPTION_RULES = new Set([
  'ai-blue-purple-gradient',
  'false-containment-nesting',
  'container-chrome-saturation',
  'generic-saas-page-fingerprint',
  'generic-ai-interface-copy',
  'ornamental-hardcoded-metrics',
]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function analyzeAntiAiUi(snapshot, config = {}) {
  const configured = config.projectConfig?.uiGovernance || {};
  const strict = config.governancePolicy
    ? config.governancePolicy.mandatory === true
    : configured.antiAiMode === 'strict'
      || configured.enforcement === 'personal_portfolio_mandatory';
  const exceptions = normalizeExceptions(config.projectConfig?.uiGovernance?.antiAiExceptions);
  const findings = [];
  for (const file of snapshot.sourceFiles || []) findings.push(...fileFindings(file, strict, exceptions));
  const ordered = dedupe(findings).sort((left, right) => (
    levelOrder(left.level) - levelOrder(right.level)
    || left.rule.localeCompare(right.rule)
    || left.path.localeCompare(right.path)
    || left.line - right.line
  ));
  return {
    schemaVersion: 1,
    mode: strict ? 'strict' : 'guidance',
    digest: `sha256:${stableHash(stableJson(ordered.map(({ evidence, ...item }) => ({ ...item, evidence }))))}`,
    summary: {
      blockers: ordered.filter(({ level }) => level === 'blocker').length,
      reviews: ordered.filter(({ level }) => level === 'review').length,
      guidance: ordered.filter(({ level }) => level === 'guidance').length,
    },
    findings: ordered,
  };
}

function fileFindings(file, strict, exceptions) {
  const findings = [];
  const text = file.text || '';
  for (const match of text.matchAll(GRADIENT)) {
    const body = match[1] || match[2] || match[3] || '';
    const hues = extractHues(body);
    const blue = hues.some((hue) => hue >= 185 && hue <= 255) || /\b(?:blue|cyan|indigo)\b/i.test(body);
    const purple = hues.some((hue) => hue >= 260 && hue <= 330) || /\b(?:purple|violet|fuchsia|magenta)\b/i.test(body);
    if (blue && purple) {
      push(findings, candidate({
        rule: 'ai-blue-purple-gradient',
        level: strict ? 'blocker' : 'review',
        path: file.path,
        line: lineNumberAtIndex(text, match.index || 0),
        confidence: 'high',
        message: 'A blue-to-purple decorative gradient matches a common generated-interface default.',
        why: 'This palette is repeatedly selected without product, data, state, or brand evidence and makes unrelated products converge on the same synthetic identity.',
        suggestion: 'Remove it or bind the exact gradient to a documented brand/data/state role and a scoped exception.',
        evidence: { gradient: bounded(match[0], 240), hues },
      }), exceptions);
    }
  }

  const nesting = nestedContainerSignals(text);
  if (nesting.maxDepth >= 3) {
    push(findings, candidate({
      rule: 'false-containment-nesting',
      level: strict && nesting.maxDepth >= 4 ? 'blocker' : 'review',
      path: file.path,
      line: nesting.line,
      confidence: nesting.kind === 'semantic-tags' ? 'high' : 'medium',
      message: `The source contains ${nesting.maxDepth} nested container-like layers.`,
      why: 'Repeated panel-inside-card-inside-surface containment fragments information that should often be grouped by alignment, typography, spacing, or a divider.',
      suggestion: 'Keep only boundaries that represent a distinct interaction, state, scroll, selection, or elevation context; flatten ordinary informational grouping.',
      evidence: nesting,
    }), exceptions);
  }

  const cardSignals = count(text, CONTAINER_WORD);
  const visibleBlocks = Math.max(1, count(text, /<(?:section|article|aside|main|form)\b|\b(?:Section|GroupBox|Card|Surface|Scaffold)\s*\(/gi));
  if (cardSignals >= 14 && cardSignals / visibleBlocks >= 2.5) {
    push(findings, candidate({
      rule: 'container-chrome-saturation',
      level: strict && cardSignals >= 24 ? 'blocker' : 'review',
      path: file.path,
      line: 1,
      confidence: 'medium',
      message: 'Container, radius, shadow, and elevation chrome is dense relative to the surface structure.',
      why: 'This is a typical “AI dashboard” texture: every idea receives a rounded raised wrapper regardless of its semantic relationship.',
      suggestion: 'Rebuild hierarchy with reading order, alignment, type, proximity, and negative space before admitting another container.',
      evidence: { cardSignals, visibleBlocks, ratio: Number((cardSignals / visibleBlocks).toFixed(2)) },
    }), exceptions);
  }

  const fingerprint = genericSaasFingerprint(text);
  if (fingerprint.matchedAxes >= 4) {
    push(findings, candidate({
      rule: 'generic-saas-page-fingerprint',
      level: strict ? 'blocker' : 'review',
      path: file.path,
      line: fingerprint.line,
      confidence: 'high',
      message: 'The surface combines a generic hero, paired CTA, equal feature cards, and ornamental metrics/dashboard structure.',
      why: 'Changing colors does not make this structure product-specific; it is a repeated training-data page skeleton rather than a layout derived from the real task.',
      suggestion: 'Return to the primary task and authentic content, select a structure from their relationships, and remove invented marketing or dashboard modules.',
      evidence: fingerprint,
    }), exceptions);
  }

  for (const match of text.matchAll(GENERIC_COPY)) {
    push(findings, candidate({
      rule: 'generic-ai-interface-copy',
      level: strict ? 'review' : 'guidance',
      path: file.path,
      line: lineNumberAtIndex(text, match.index || 0),
      confidence: 'high',
      message: `Generic generated-interface phrase detected: ${match[0]}`,
      why: 'The phrase does not identify a real user action, state, consequence, or product-owned fact.',
      suggestion: 'Replace it with authentic task language or remove the sentence when it adds no decision value.',
      evidence: { phrase: match[0] },
    }), exceptions);
  }

  const metricMatches = [...text.matchAll(FAKE_METRIC)];
  const metricContext = /\b(?:metric|kpi|dashboard|growth|completion|coverage|active projects?|users?|revenue)\b|指标|增长|完成率|覆盖率|活跃项目|用户数|收入/i.test(text);
  if (metricContext && metricMatches.length >= 2) {
    push(findings, candidate({
      rule: 'ornamental-hardcoded-metrics',
      level: strict ? 'review' : 'guidance',
      path: file.path,
      line: lineNumberAtIndex(text, metricMatches[0].index || 0),
      confidence: 'medium',
      message: 'Multiple hard-coded metrics appear in a dashboard or marketing context.',
      why: 'Invented percentages and counts are commonly used to make generated UI look complete even when the product does not own those facts.',
      suggestion: 'Bind values to authentic deterministic fixtures or remove the metric surface.',
      evidence: { samples: metricMatches.slice(0, 8).map((match) => match[0].trim()) },
    }), exceptions);
  }
  return findings;
}

function nestedContainerSignals(text) {
  const tagPattern = /<\/?([A-Za-z][A-Za-z0-9_.-]*)\b[^>]*>/g;
  const stack = [];
  let maxDepth = 0;
  let line = 1;
  for (const match of text.matchAll(tagPattern)) {
    const raw = match[0];
    const name = match[1].split('.').at(-1) || match[1];
    const closing = raw.startsWith('</');
    const selfClosing = /\/\s*>$/.test(raw);
    if (closing) {
      const index = stack.map((item) => item.name).lastIndexOf(name);
      if (index >= 0) stack.splice(index, 1);
      continue;
    }
    const classBody = /(?:class|className)\s*=\s*["'`]([^"'`]*)/i.exec(raw)?.[1] || '';
    const isContainer = CONTAINER_TAG.test(name) || /\b(?:card|panel|surface|tile|glass|rounded|shadow)\b/i.test(classBody);
    if (!isContainer || selfClosing) continue;
    stack.push({ name, index: match.index || 0 });
    if (stack.length > maxDepth) {
      maxDepth = stack.length;
      line = lineNumberAtIndex(text, match.index || 0);
    }
  }
  const functionalDepth = maxNestedCallDepth(text, /\b(?:Card|Surface|GroupBox|Box|Container|RoundedRectangle)\s*\(/g);
  return {
    kind: maxDepth ? 'semantic-tags' : 'call-signals',
    maxDepth: Math.max(maxDepth, functionalDepth.depth),
    line: maxDepth >= functionalDepth.depth ? line : functionalDepth.line,
  };
}

function maxNestedCallDepth(text, pattern) {
  let max = 0;
  let line = 1;
  for (const match of text.matchAll(pattern)) {
    const start = match.index || 0;
    let depth = 1;
    let localMax = 1;
    for (let index = start + match[0].length; index < Math.min(text.length, start + 2500); index += 1) {
      if (text[index] === '(') depth += 1;
      else if (text[index] === ')') depth -= 1;
      if (depth <= 0) break;
      const next = text.slice(index, Math.min(text.length, index + 80));
      if (/^\b(?:Card|Surface|GroupBox|Box|Container|RoundedRectangle)\s*\(/.test(next)) localMax += 1;
    }
    if (localMax > max) {
      max = localMax;
      line = lineNumberAtIndex(text, start);
    }
  }
  return { depth: max, line };
}

function genericSaasFingerprint(text) {
  const lower = text.toLowerCase();
  const axes = {
    hero: /\bhero\b|<h1\b|typo-display|displaylarge|largetitle/.test(lower),
    pairedCta: count(text, /<button\b|\bButton\s*\(/g) >= 2 && /primary/.test(lower) && /secondary|ghost/.test(lower),
    equalFeatures: /feature(?:s|-grid|_grid)|card-grid|grid-template-columns\s*:\s*repeat\(3|lazyvgrid/.test(lower),
    metrics: /\b(?:metric|kpi|dashboard|completion|coverage)\b/.test(lower) && /\d{1,3}%/.test(lower),
    genericLabels: /primary action|secondary action|system principles|components in context|operational clarity/.test(lower),
  };
  const matched = Object.entries(axes).filter(([, value]) => value).map(([key]) => key);
  const probes = { hero: 'hero', pairedCta: 'primary', equalFeatures: 'feature', metrics: 'metric', genericLabels: 'primary action' };
  const positions = matched.map((key) => lower.indexOf(probes[key])).filter((index) => index >= 0);
  return { axes, matched, matchedAxes: matched.length, line: lineNumberAtIndex(text, positions.length ? Math.min(...positions) : 0) };
}

function extractHues(text) {
  const hues = [];
  for (const match of text.matchAll(/#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})\b/gi)) {
    const hex = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1].slice(0, 6);
    const rgb = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
    hues.push(rgbHue(...rgb));
  }
  for (const match of text.matchAll(/\bhsla?\(\s*(-?\d+(?:\.\d+)?)/gi)) hues.push(normalizeHue(Number(match[1])));
  return [...new Set(hues.filter(Number.isFinite).map((value) => Math.round(value)))].sort((a, b) => a - b);
}
function rgbHue(r, g, b) { const max = Math.max(r, g, b); const min = Math.min(r, g, b); const delta = max - min; if (!delta) return 0; let hue; if (max === r) hue = 60 * (((g - b) / delta) % 6); else if (max === g) hue = 60 * ((b - r) / delta + 2); else hue = 60 * ((r - g) / delta + 4); return normalizeHue(hue); }
function normalizeHue(value) { return ((value % 360) + 360) % 360; }
function candidate(input) { return { rule: input.rule, level: input.level, path: input.path, line: input.line || 0, surfaceId: '', message: input.message, question: 'What product, content, state, platform, or brand evidence earns this choice?', why: input.why, suggestion: input.suggestion, evidence: input.evidence || null, protectedClaim: input.level === 'blocker' ? `personal-portfolio ${input.rule} acceptance` : '', basis: 'anti-ai-structural-analysis', confidence: input.confidence || 'medium' }; }
function push(findings, item, exceptions) {
  const exception = exceptions.find((entry) => entry.rule === item.rule && scopeMatches(item.path, entry.path));
  if (!exception) { findings.push(item); return; }
  findings.push({
    ...item,
    level: 'guidance',
    protectedClaim: '',
    exception: { path: exception.path, owner: exception.owner, reason: exception.reason, reviewAfter: exception.reviewAfter },
    message: `${item.message} A scoped project exception is recorded and remains reviewable.`,
  });
}
function normalizeExceptions(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const rule = String(entry.rule || '').trim();
    const owner = String(entry.owner || '').trim();
    const reason = String(entry.reason || '').trim();
    const reviewAfter = String(entry.reviewAfter || '').trim();
    const hasPath = Object.prototype.hasOwnProperty.call(entry, 'path');
    const hasScope = Object.prototype.hasOwnProperty.call(entry, 'scope');
    const rawPath = entry.path ?? entry.scope;
    const pathValue = String(rawPath || '').replaceAll('\\', '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
    if (!EXCEPTION_RULES.has(rule) || !oneLine(owner) || !oneLine(reason)
      || !ISO_DATE.test(reviewAfter) || !futureDate(reviewAfter)
      || hasPath === hasScope || !safeExceptionPath(pathValue)) return [];
    return [{ rule, path: pathValue, owner, reason, reviewAfter }];
  });
}
function scopeMatches(filePath, exceptionPath) {
  const file = String(filePath || '').replaceAll('\\', '/').replace(/^\.\/+/, '');
  return file === exceptionPath || file.startsWith(`${exceptionPath}/`);
}
function safeExceptionPath(value) {
  return Boolean(value)
    && !/[\r\n]/.test(value)
    && !value.startsWith('/')
    && !/^[A-Za-z]:\//.test(value)
    && !value.split('/').some((part) => !part || part === '.' || part === '..')
    && !/[?*\[\]{}]/.test(value);
}
function oneLine(value) { return Boolean(value) && !/[\r\n]/.test(String(value)); }
function futureDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const timestamp = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999);
  return new Date(timestamp).toISOString().startsWith(`${value}T`) && timestamp > Date.now();
}
function count(text, pattern) { return [...text.matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`))].length; }
function bounded(value, max) { const text = String(value || '').replace(/\s+/g, ' ').trim(); return text.length <= max ? text : `${text.slice(0, max - 1)}…`; }
function dedupe(findings) { return [...new Map(findings.map((item) => [`${item.rule}\0${item.path}\0${item.line}`, item])).values()]; }
function levelOrder(level) { return level === 'blocker' ? 0 : level === 'review' ? 1 : 2; }
