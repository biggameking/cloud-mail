import path from 'node:path';
import {
  lineNumberAtIndex,
  sortFindings,
  stableHash,
  stableJson,
  uniqueStrings,
} from './support.mjs';

const TECHNICAL_TERMS = /\b(?:API|JSON|SQL|endpoint|database|latency|token(?:s)?|vector|embedding|MCP|webhook|HTTP\s*[45]\d\d|stack trace|payload|schema)\b/i;
const TECHNICAL_SURFACE = /(?:developer|admin|debug|diagnostic|observability|console|api|database|settings\/advanced)/i;
const STANDARD_CATEGORIES = [
  'product-and-content-hierarchy',
  'visual-foundations-and-semantic-tokens',
  'component-pattern-owners-and-states',
  'responsive-platform-and-localization',
  'accessibility-motion-and-performance',
  'enforcement-exceptions-migrations-and-evidence',
];

export function analyzeUiSnapshot(snapshot, config) {
  const findings = [];
  const graph = snapshot.graph;
  const standardCoverage = standardCoverageFor(snapshot);
  if (snapshot.sourceFiles.length > 0 && standardCoverage.status === 'missing') {
    findings.push(finding({
      rule: 'design-materials-standard',
      level: 'review',
      basis: 'project_context',
      confidence: 'high',
      message: 'UI-bearing source exists without a docs/design-materials project standard.',
      question: 'What current production evidence should become the affected-scope UI and content standard before implementation continues?',
      why: 'Tokens or components alone cannot settle information hierarchy, content, states, platform behavior, exceptions, and migration intent.',
      suggestion: 'Extract the affected-ready baseline from current screens, owners, tokens, content patterns, and runtime evidence; classify decisions before treating repeated code as canonical.',
    }));
  }
  if (snapshot.sourceFiles.length > 0 && graph.authority.activationStatus !== 'active') {
    findings.push(finding({
      rule: 'design-authority-not-active',
      level: 'blocker',
      basis: 'project_context',
      confidence: 'high',
      message: 'The UI project has no explicitly active design-authority binding.',
      question: 'Should this project activate project-native materials or explicitly use the devrules universal quality floor only?',
      why: 'Discovery is not activation. An explicit binding is required so implementation and evidence use the same authority state.',
      suggestion: 'Run ui init or declare ui.authority with active project_native or devrules_floor_only mode.',
      protectedClaim: 'UI implementation or completion under a current design authority',
    }));
  }
  for (const issue of graph.issues) {
    findings.push(finding({
      rule: issue.code,
      level: issue.level,
      basis: 'surface_graph_scan',
      confidence: issue.level === 'blocker' ? 'high' : 'medium',
      path: issue.path,
      surfaceId: issue.surfaceId,
      message: issue.message || issue.code,
      question: issue.level === 'blocker'
        ? 'Can the protected evidence claim be made while this scan result is incomplete?'
        : 'Is this topology intentional, or should the surface relationship be clarified?',
      why: issue.protectedClaim ? `This affects the ${issue.protectedClaim}.` : 'This reduces confidence in the product-surface graph.',
      suggestion: issue.level === 'blocker'
        ? 'Repair or narrow the scan, then regenerate the graph before approval.'
        : 'Confirm the relationship with a ui.surfaceOverrides entry when inference is insufficient.',
      protectedClaim: issue.protectedClaim,
    }));
  }
  for (const surface of graph.nodes) {
    if (surface.id === 'product.root') continue;
    if (['route', 'screen', 'shell', 'logical'].includes(surface.kind) && !surface.primaryTask) {
      findings.push(finding({
        rule: 'surface-primary-task',
        level: 'guidance',
        basis: 'surface_contract',
        confidence: 'high',
        surfaceId: surface.id,
        path: surface.sourcePaths[0],
        message: `${surface.label} has no recorded primary user task.`,
        question: 'What should a user be able to understand or complete first on this surface?',
        why: 'A stable task hierarchy prevents visual hierarchy from following implementation structure.',
        suggestion: 'Add a concise primaryTask through ui.surfaceOverrides if the answer is not already obvious from product context.',
      }));
    }
    if (surface.primaryActions.length > 1) {
      findings.push(finding({
        rule: 'competing-primary-actions',
        level: 'review',
        basis: 'surface_contract',
        confidence: 'medium',
        surfaceId: surface.id,
        path: surface.sourcePaths[0],
        evidence: { primaryActions: surface.primaryActions },
        message: `${surface.label} records multiple primary actions in one decision context.`,
        question: 'Are these actions truly peers, or does one advance the user’s current task?',
        why: 'Competing emphasis makes the interface harder to scan and produces inconsistent CTA treatment.',
        suggestion: 'Keep one dominant action per decision context, or explicitly separate independent work areas.',
      }));
    }
  }
  for (const file of snapshot.sourceFiles) {
    findings.push(...analyzeSourceFile(file, graph));
  }
  const promoted = findings.map((item) => promoteFinding(item, config.blockingRules));
  const ordered = sortFindings(dedupeFindings(promoted));
  const summary = {
    blockers: ordered.filter((item) => item.level === 'blocker').length,
    reviews: ordered.filter((item) => item.level === 'review').length,
    guidance: ordered.filter((item) => item.level === 'guidance').length,
    surfaces: graph.summary.surfaces,
    files: graph.files.length,
  };
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceDigest: graph.sourceDigest,
    authorityDigest: graph.authority.digest,
    surfaceDigest: graph.surfaceDigest,
    analysisDigest: `sha256:${stableHash(stableJson({
      findings: ordered.map(digestFinding),
      standardCoverage,
    }))}`,
    status: summary.blockers ? 'approval_blocked' : summary.reviews || summary.guidance ? 'ready_with_guidance' : 'ready',
    consequenceModel: {
      guidance: 'Agent judgment prompt; never blocks by itself.',
      review: 'Resolve when material to the affected surface; ordinary development may continue.',
      blocker: 'Protects only the named evidence or approval claim.',
    },
    standardCoverage,
    summary,
    findings: ordered,
  };
}

function standardCoverageFor(snapshot) {
  const paths = snapshot.graph.authority.paths
    .filter((relPath) => /^docs\/design-materials(?:\/|$)/i.test(relPath));
  return {
    status: paths.length ? 'documented-requires-semantic-sufficiency-review' : 'missing',
    coverageClaim: paths.length ? 'affected-scope-undetermined' : 'none',
    designMaterialsPaths: paths,
    requiredCategories: STANDARD_CATEGORIES,
    decisionStatuses: ['canonical', 'deprecated', 'experimental', 'exception', 'accidental'],
    automatedBoundary: 'Discovery proves presence and digest freshness only; the Agent must assess granularity and design quality against affected production evidence.',
  };
}

function analyzeSourceFile(file, graph) {
  const findings = [];
  const surface = graph.nodes.find((node) => node.id === file.surfaceId);
  const base = {
    path: file.path,
    surfaceId: surface?.id || file.surfaceId,
    basis: 'static_source_heuristic',
    confidence: 'low',
  };
  for (const match of file.text.matchAll(/\b(?:linear|radial|conic)-gradient\s*\(|\b(?:Linear|Radial|Angular)Gradient\s*\(|Brush\.(?:linear|radial|sweep)Gradient\s*\(/gi)) {
    findings.push(finding({
      ...base,
      rule: 'decorative-gradient',
      level: 'guidance',
      line: lineNumberAtIndex(file.text, match.index || 0),
      evidence: { token: match[0] },
      message: 'A gradient is used in product UI.',
      question: 'Does the gradient encode brand, depth, or state, or is it compensating for weak hierarchy?',
      why: 'Decorative gradients are a common default that can make unrelated products feel generated and reduce contrast predictability.',
      suggestion: 'Keep it when project evidence supports it; otherwise test a solid semantic color and stronger typography/spacing hierarchy.',
    }));
  }

  const radii = radiusValues(file.text);
  if (radii.length >= 5) {
    findings.push(finding({
      ...base,
      rule: 'radius-vocabulary-drift',
      level: 'guidance',
      evidence: { distinctValues: radii },
      message: `The file uses ${radii.length} distinct literal corner-radius values.`,
      question: 'Do these radii express a deliberate component hierarchy, or have local tweaks accumulated?',
      why: 'A wide local radius vocabulary makes the product feel inconsistent and is difficult to maintain.',
      suggestion: 'Prefer the project’s semantic radius tokens and reserve exceptions for components with a clear physical or platform reason.',
    }));
  }

  const spacing = spacingValues(file.text);
  if (spacing.length >= 10) {
    findings.push(finding({
      ...base,
      rule: 'spacing-vocabulary-drift',
      level: 'guidance',
      evidence: { distinctValues: spacing.slice(0, 20), count: spacing.length },
      message: `The file uses ${spacing.length} distinct literal spacing values.`,
      question: 'Are these values aligned to the project spacing rhythm, or are they page-local corrections?',
      why: 'Repeated local corrections are a leading cause of UI rework and cross-page drift.',
      suggestion: 'Map repeated values to semantic layout tokens; keep optical exceptions explicit and local.',
    }));
  }

  const cardSignals = countMatches(file.text, /\b(?:card|rounded|cornerRadius|shadow|box-shadow|elevation)\b/gi);
  if (cardSignals >= 12) {
    findings.push(finding({
      ...base,
      rule: 'card-container-overuse',
      level: 'guidance',
      evidence: { signalCount: cardSignals },
      message: 'The surface has a high concentration of card, rounding, shadow, or elevation signals.',
      question: 'Does each container represent a real grouping or interaction boundary?',
      why: 'Wrapping every section in a floating card fragments information structure and creates a familiar “AI dashboard” texture.',
      suggestion: 'Use spacing, dividers, headings, and alignment for ordinary grouping; reserve raised containers for meaningful boundaries.',
    }));
  }

  if (!TECHNICAL_SURFACE.test(`${file.path} ${surface?.route || ''}`)) {
    for (const match of visibleStringMatches(file.text)) {
      if (!TECHNICAL_TERMS.test(match.value)) continue;
      findings.push(finding({
        ...base,
        rule: 'implementation-detail-copy',
        level: 'guidance',
        line: lineNumberAtIndex(file.text, match.index),
        evidence: { text: bounded(match.value, 120) },
        message: 'User-visible copy appears to expose implementation terminology.',
        question: 'Does the target user need this technical term to make a decision or recover from an error?',
        why: 'Interfaces should explain user outcomes; implementation details create noise unless the product is explicitly for technical operators.',
        suggestion: 'Translate the message into user intent and next action, while retaining technical detail in an expandable diagnostic path when useful.',
      }));
    }
  }

  const density = {
    headings: countMatches(file.text, /<h[1-6]\b|\b(?:navigationTitle|Section)\s*\(/gi),
    controls: countMatches(file.text, /<(?:button|input|select|textarea)\b|\b(?:Button|Toggle|Picker|TextField)\s*\(/gi),
    containers: countMatches(file.text, /<(?:section|article|aside)\b|\b(?:GroupBox|Card|Surface)\s*\(/gi),
  };
  if (density.headings >= 8 && density.controls >= 12 && density.containers >= 8) {
    findings.push(finding({
      ...base,
      rule: 'information-structure-density',
      level: 'guidance',
      confidence: 'medium',
      evidence: density,
      message: 'The surface contains many headings, controls, and containers in one source unit.',
      question: 'Can users scan this as one coherent task, or are multiple workflows competing on the same surface?',
      why: 'High structural density often reflects implementation modules rather than a user-centered information hierarchy.',
      suggestion: 'Recheck P1/P2/P3 hierarchy and progressive disclosure before polishing individual components.',
    }));
  }
  return findings;
}

function promoteFinding(item, blockingRules) {
  if (!blockingRules.includes(item.rule) || item.level === 'blocker') return item;
  return {
    ...item,
    originalLevel: item.level,
    level: 'blocker',
    protectedClaim: item.protectedClaim || `project-configured ${item.rule} acceptance`,
    promotion: 'Explicitly promoted by ui.blockingRules.',
  };
}

function finding(input) {
  return {
    rule: input.rule,
    level: input.level || 'guidance',
    path: input.path || '',
    line: input.line || 0,
    surfaceId: input.surfaceId || '',
    message: input.message || '',
    question: input.question || '',
    why: input.why || '',
    suggestion: input.suggestion || '',
    evidence: input.evidence || null,
    protectedClaim: input.protectedClaim || '',
    basis: input.basis || 'agent_judgment',
    confidence: input.confidence || 'low',
  };
}

function radiusValues(text) {
  const values = [];
  const patterns = [
    /border-radius\s*:\s*([0-9.]+(?:px|rem|em|%))/gi,
    /\.(?:cornerRadius)\s*\(\s*([0-9.]+)/g,
    /\bRoundedRectangle\s*\(\s*cornerRadius\s*:\s*([0-9.]+)/g,
    /\bBorderRadius\.(?:circular|all)\s*\(\s*([0-9.]+)/g,
    /\bRoundedCornerShape\s*\(\s*([0-9.]+(?:dp)?)/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) values.push(match[1]);
  }
  return uniqueStrings(values).sort();
}

function spacingValues(text) {
  const values = [];
  const patterns = [
    /\b(?:margin|padding|gap|top|right|bottom|left)(?:-[a-z]+)?\s*:\s*(-?[0-9.]+(?:px|rem|em))/gi,
    /\b(?:padding|spacing)\s*:\s*([0-9.]+)/g,
    /\.(?:padding|offset)\s*\([^)]*?([0-9.]+)\s*\)/g,
    /\b(?:EdgeInsets|SizedBox|Spacer)\s*\([^)]*?([0-9.]+)/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) values.push(match[1]);
  }
  return uniqueStrings(values).sort();
}

function visibleStringMatches(text) {
  const matches = [];
  const patterns = [
    />\s*([^<>{}\n]{3,240})\s*</g,
    /\b(?:Text|Label|Button|Alert|Toast|Tooltip)\s*\(\s*["']([^"']{3,240})["']/g,
    /\b(?:title|label|message|description|placeholder|error)\s*[:=]\s*["'`]([^"'`]{3,240})["'`]/gi,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) matches.push({ value: match[1].trim(), index: match.index || 0 });
  }
  return matches;
}

function dedupeFindings(findings) {
  return [...new Map(findings.map((item) => [
    `${item.rule}\0${item.path}\0${item.line}\0${item.surfaceId}\0${stableJson(item.evidence)}`,
    item,
  ])).values()];
}

function digestFinding(item) {
  return {
    rule: item.rule,
    level: item.level,
    path: item.path,
    line: item.line,
    surfaceId: item.surfaceId,
    evidence: item.evidence,
    protectedClaim: item.protectedClaim,
    basis: item.basis,
    confidence: item.confidence,
  };
}

function countMatches(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

function bounded(value, length) {
  const normalized = String(value).replace(/\s+/g, ' ').trim();
  return normalized.length > length ? `${normalized.slice(0, length - 1)}…` : normalized;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sourceKind(relPath) {
  return path.posix.extname(relPath).slice(1).toLowerCase();
}
