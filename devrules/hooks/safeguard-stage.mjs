import { SAFEGUARD_STAGES } from './safeguard-policy.mjs';

const STAGES = new Set(SAFEGUARD_STAGES);
const EVENT_STAGE = Object.freeze({
  'before-release': 'release',
  'before-deploy': 'deployment',
  'runtime-observation': 'operations',
  decommission: 'decommission',
});
const STAGE_PRIORITY = Object.freeze([
  'decommission', 'deployment', 'release', 'operations', 'review', 'build-test',
  'dependency', 'architecture', 'requirements', 'discovery', 'implementation',
]);

const SURFACE_RULES = Object.freeze([
  { id: 'decommission', stage: 'decommission', pattern: /(?:^|\/)(?:decommission|sunset|retirement|retire|teardown)(?:\/|\.|-|$)/i },
  { id: 'deployment', stage: 'deployment', pattern: /(?:^|\/)(?:deploy|deployment|infra|infrastructure|terraform|tofu|k8s|kubernetes|helm|cloudformation|ansible|pulumi)(?:\/|\.|-|$)|(?:^|\/)docker-compose(?:\.|$)/i },
  { id: 'release', stage: 'release', pattern: /(?:^|\/)(?:release|releases|changelog|provenance|attestation|signing|sbom)(?:\/|\.|-|$)|(?:^|\/)(?:version|changeset)(?:\.json|\.md|$)/i },
  { id: 'operations', stage: 'operations', pattern: /(?:^|\/)(?:runbook|operations|observability|monitoring|telemetry|logging|alerts?|incident|backup|restore|disaster-recovery)(?:\/|\.|-|$)/i },
  { id: 'review', stage: 'review', pattern: /(?:^|\/)(?:review|audit|findings?|security-review)(?:\/|\.|-|$)/i },
  { id: 'build-test', stage: 'build-test', pattern: /(?:^|\/)(?:test|tests|__tests__|spec|specs|fixtures?|snapshots?|coverage|build)(?:\/|\.|-|$)|(?:^|\/)(?:jest|vitest|playwright|cypress|pytest|xctest)[^/]*$/i },
  { id: 'dependency', stage: 'dependency', pattern: /(?:^|\/)(?:package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|requirements(?:-[^/]*)?\.txt|pyproject\.toml|poetry\.lock|cargo\.toml|cargo\.lock|go\.mod|go\.sum|gemfile(?:\.lock)?|composer\.(?:json|lock)|podfile(?:\.lock)?|package\.resolved)$/i },
  { id: 'architecture', stage: 'architecture', pattern: /(?:^|\/)(?:architecture|architectural|adr|threat-model|data-flow|trust-boundary|security-design)(?:\/|\.|-|$)/i },
  { id: 'requirements', stage: 'requirements', pattern: /(?:^|\/)(?:prd|requirements?|product-spec|acceptance-criteria|user-stories?)(?:\/|\.|-|$)/i },
  { id: 'discovery', stage: 'discovery', pattern: /(?:^|\/)(?:discovery|research|market-research|problem-space|abuse-cases?)(?:\/|\.|-|$)/i },
]);

const SURFACE_CLASS_RULES = Object.freeze([
  ['credential', /(?:^|\/)(?:\.env(?:\.[^/]*)?|\.npmrc|\.netrc|\.pypirc|\.git-credentials|credentials?|secrets?|id_(?:rsa|dsa|ecdsa|ed25519))(?:$|\/|\.)/i],
  ['privacy', /(?:privacy|personal-data|pii|retention|data-subject|consent)/i],
  ['database', /(?:^|\/)(?:db|database|schema|migrations?)(?:\/|\.|-|$)|\.(?:sql|prisma)$/i],
  ['agent', /(?:agent|prompt|retrieval|memory|mcp|tool-call|guardrail)/i],
  ['container', /(?:dockerfile|docker-compose|container|image)/i],
  ['iac', /(?:terraform|tofu|kubernetes|k8s|helm|cloudformation|ansible|pulumi)|\.(?:tf|tfvars)$/i],
  ['dependency', /(?:package(?:-lock)?\.json|pnpm-lock|yarn\.lock|requirements|pyproject|poetry\.lock|cargo\.(?:toml|lock)|go\.(?:mod|sum)|gemfile|composer\.(?:json|lock)|podfile|package\.resolved)/i],
  ['test', /(?:^|\/)(?:test|tests|__tests__|spec|specs|fixtures?|snapshots?)(?:\/|\.|-|$)/i],
  ['release', /(?:release|changelog|version|provenance|attestation|signing|sbom)/i],
  ['operations', /(?:runbook|observability|monitoring|telemetry|logging|incident|backup|restore)/i],
  ['documentation', /\.(?:md|mdx|txt|rst)$/i],
  ['source', /\.(?:[cm]?[jt]sx?|mjs|cjs|py|go|rs|swift|kt|kts|java|c|cc|cpp|h|hpp|rb|php|cs)$/i],
  ['config', /\.(?:json|ya?ml|toml|ini|conf|config)$/i],
]);

const COMMAND_SURFACES = Object.freeze([
  ['dependency', /\b(?:npm|pnpm|yarn|bun|pip|poetry|cargo|go|get|gem|bundle|composer|pod)\s+(?:add|install|update|upgrade|remove)\b/i],
  ['test', /\b(?:test|pytest|jest|vitest|playwright|cypress|xcodebuild\s+test|gradlew\s+test)\b/i],
  ['release', /\b(?:publish|release|sign|attest|cosign|npm\s+pack)\b/i],
  ['iac', /\b(?:terraform|tofu|kubectl|helm|pulumi|ansible-playbook)\b/i],
  ['operations', /\b(?:logs?|monitor|backup|restore|incident|rollout\s+status)\b/i],
  ['review', /\b(?:git\s+diff|review|audit|scan)\b/i],
]);

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function validStage(value) {
  const stage = String(value || '').trim();
  return STAGES.has(stage) ? stage : '';
}

function portable(value) {
  return String(value || '').replaceAll('\\', '/');
}

export function classifySafeguardSurfaces(input = {}) {
  const surfaces = new Set((input.surfaces || []).map(String).filter(Boolean));
  const paths = Array.isArray(input.paths) ? input.paths : [];
  for (const rawPath of paths) {
    const value = portable(rawPath);
    for (const [surface, pattern] of SURFACE_CLASS_RULES) {
      pattern.lastIndex = 0;
      if (pattern.test(value)) surfaces.add(surface);
    }
  }
  const command = String(input.command || '');
  for (const [surface, pattern] of COMMAND_SURFACES) {
    pattern.lastIndex = 0;
    if (pattern.test(command)) surfaces.add(surface);
  }
  if (input.action?.credentialUse === true) surfaces.add('credential');
  if (input.action?.outsideRepo === true) surfaces.add('external-boundary');
  if (input.action?.effectClass === 'external-write') surfaces.add('external-operation');
  return [...surfaces].sort();
}

function inferredStages(input, surfaces) {
  const values = [];
  const paths = Array.isArray(input.paths) ? input.paths : [];
  for (const rawPath of paths) {
    const value = portable(rawPath);
    for (const rule of SURFACE_RULES) {
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(value)) values.push(rule.stage);
    }
  }
  if (surfaces.includes('dependency')) values.push('dependency');
  if (surfaces.includes('test')) values.push('build-test');
  if (surfaces.includes('release')) values.push('release');
  if (surfaces.includes('operations')) values.push('operations');
  if (surfaces.includes('iac') || surfaces.includes('container')) values.push('deployment');
  const command = String(input.command || '');
  for (const [surface, pattern] of COMMAND_SURFACES) {
    pattern.lastIndex = 0;
    if (!pattern.test(command)) continue;
    if (surface === 'test') values.push('build-test');
    else if (surface === 'iac') values.push(/\b(?:apply|deploy|rollout|upgrade|delete)\b/i.test(command) ? 'deployment' : 'architecture');
    else if (surface === 'review') values.push('review');
    else values.push(surface);
  }
  return unique(values);
}

export function deriveSafeguardStage(input = {}) {
  const surfaces = classifySafeguardSurfaces(input);
  const explicit = validStage(input.explicitStage);
  if (explicit) {
    return Object.freeze({
      schemaVersion: 1,
      stage: explicit,
      confidence: 'authoritative',
      reasonCodes: ['explicit-stage'],
      surfaceClasses: surfaces,
    });
  }
  const workflow = validStage(input.workflowStage);
  if (workflow) {
    return Object.freeze({
      schemaVersion: 1,
      stage: workflow,
      confidence: 'authoritative',
      reasonCodes: ['workflow-stage'],
      surfaceClasses: surfaces,
    });
  }
  const eventStage = EVENT_STAGE[String(input.event || '')];
  if (eventStage) {
    return Object.freeze({
      schemaVersion: 1,
      stage: eventStage,
      confidence: 'strong',
      reasonCodes: [`event-${String(input.event)}`],
      surfaceClasses: surfaces,
    });
  }
  const candidates = inferredStages(input, surfaces);
  const stage = STAGE_PRIORITY.find((candidate) => candidates.includes(candidate)) || 'implementation';
  return Object.freeze({
    schemaVersion: 1,
    stage,
    confidence: candidates.length ? 'bounded' : 'default',
    reasonCodes: candidates.length ? ['artifact-or-command-signal'] : ['default-implementation-stage'],
    surfaceClasses: surfaces,
  });
}
