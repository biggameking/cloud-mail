import {
  assertDesignHubPublicSafe,
  designHubDigest,
  validateDesignHubContract,
} from './contract.mjs';
import { discoverDesignIntentAuthorities } from './authority-discovery-v2.mjs';
import {
  DESIGN_INTENT_DEFERRED_CAPABILITIES,
  DESIGN_INTENT_IMPLEMENTED_CAPABILITIES,
  validateDesignIntentContract,
} from './intent-contract.mjs';
import { normalizeDesignHubPreferenceContext } from './preference-read.mjs';

function assertAuthorityBinding(brief, discovery) {
  if (discovery.status === 'conflict') throw new Error('Design Hub project authority is conflicting');
  if (brief.projectRef !== discovery.projectRef
    || brief.authority.projectAuthorityDigest !== discovery.authority.projectAuthorityDigest
    || brief.authority.productAuthorityDigest !== discovery.authority.productAuthorityDigest
    || brief.authority.designAuthorityDigest !== discovery.authority.designAuthorityDigest) {
    throw new Error('Design Hub Brief authority binding is stale');
  }
}

function authoritySufficiency(discovery, brief) {
  const checks = [
    { id: 'product-authority', status: discovery.productAuthorities.length ? 'present' : 'missing', blocking: true },
    { id: 'design-authority', status: discovery.designAuthorities.length ? 'present' : 'missing', blocking: brief.risk === 'high' || brief.risk === 'flagship' },
    { id: 'authentic-content', status: brief.authenticContentFixtures.length ? 'present' : 'missing', blocking: true },
    { id: 'component-owners', status: discovery.componentOwners.length ? 'present' : 'coarse', blocking: false },
    { id: 'token-owners', status: discovery.tokensAndThemes.length ? 'present' : 'coarse', blocking: false },
    { id: 'bounded-scan', status: discovery.limits.truncated ? 'truncated' : 'complete', blocking: discovery.limits.truncated },
  ];
  const blocked = checks.some((check) => check.blocking && !['present', 'complete'].includes(check.status));
  const coarse = checks.some((check) => !['present', 'complete'].includes(check.status));
  return { status: blocked ? 'blocked' : coarse ? 'coarse' : 'ready', checks };
}

function evidenceBindings(discovery) {
  const bindings = [];
  const add = (records, kind) => {
    for (const record of records) bindings.push({ path: record.path, digest: record.digest, kind });
  };
  add(discovery.productAuthorities, 'product-authority');
  add(discovery.designAuthorities, 'design-authority');
  add(discovery.tokensAndThemes, 'token-theme');
  add(discovery.componentOwners, 'component');
  add(discovery.assetSources, 'asset');
  add(discovery.manifests, 'manifest');
  return bindings.sort((left, right) => `${left.kind}:${left.path}`.localeCompare(`${right.kind}:${right.path}`));
}

function unresolvedDecisionLedger(brief, discovery, sufficiency) {
  const decisions = brief.openQuestions.map((question, index) => ({
    id: `brief-question-${String(index + 1).padStart(3, '0')}`,
    question,
    owner: 'project',
    blocking: true,
    scope: brief.surfaceIds.join(','),
    source: 'brief',
  }));
  for (const check of sufficiency.checks.filter(({ blocking, status }) => blocking && !['present', 'complete'].includes(status))) {
    decisions.push({
      id: `authority-${check.id}`,
      question: `Resolve ${check.id} before the Design Intent can govern implementation.`,
      owner: check.id.includes('design') ? 'design' : 'product',
      blocking: true,
      scope: 'project',
      source: 'authority-discovery',
    });
  }
  const blocking = decisions.some((decision) => decision.blocking);
  const ledger = {
    schemaVersion: 1,
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    status: blocking ? 'blocked' : decisions.length ? 'open' : 'clear',
    decisions,
  };
  validateDesignIntentContract('unresolved-decision-ledger', ledger);
  return ledger;
}

function directionPolicy(mode) {
  if (mode === 'exact-reproduction') {
    return {
      candidateGeneration: 'forbidden',
      executionOwner: 'ui-fidelity-engineering',
      reason: 'Exact reference reproduction remains outside open direction exploration.',
    };
  }
  if (mode === 'reference-study') {
    return {
      candidateGeneration: 'forbidden',
      executionOwner: 'design-read',
      reason: 'Reference study extracts portable mechanisms without generating product directions.',
    };
  }
  if (mode === 'established') {
    return {
      candidateGeneration: 'not-required',
      executionOwner: 'project-native-design-authority',
      reason: 'Established work preserves the accepted project system unless a real direction fork is documented.',
    };
  }
  return {
    candidateGeneration: 'deferred',
    executionOwner: 'design-direction-exploration',
    reason: 'Direction generation is deferred to design.direction-synthesis@1; this compiler only fixes intent and boundaries.',
  };
}

export async function inspectDesignHubBrief({ repoPath, brief }) {
  validateDesignHubContract('design-brief', brief);
  const discovery = await discoverDesignIntentAuthorities(repoPath);
  assertAuthorityBinding(brief, discovery);
  const sufficiency = authoritySufficiency(discovery, brief);
  const result = {
    schemaVersion: 1,
    command: 'design-hub brief',
    status: sufficiency.status === 'blocked' ? 'blocked' : 'ready',
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    briefDigest: designHubDigest(brief),
    sufficiency,
    authorityBindings: evidenceBindings(discovery),
    openQuestions: [...brief.openQuestions],
    writeMode: 'none',
  };
  assertDesignHubPublicSafe(result);
  return result;
}

export async function compileDesignIntent({ repoPath, brief, preferenceContext = null }) {
  validateDesignHubContract('design-brief', brief);
  const discovery = await discoverDesignIntentAuthorities(repoPath);
  assertAuthorityBinding(brief, discovery);
  const preferences = normalizeDesignHubPreferenceContext(preferenceContext);
  const sufficiency = authoritySufficiency(discovery, brief);
  const evidence = evidenceBindings(discovery);
  const ledger = unresolvedDecisionLedger(brief, discovery, sufficiency);
  const surfaceGraph = {
    schemaVersion: 1,
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    mode: brief.mode,
    surfaces: brief.surfaceIds.map((id) => ({
      id,
      primaryTask: brief.primaryTask,
      contentHierarchy: brief.contentHierarchy.map((entry) => ({ ...entry })),
      states: [...brief.states],
      viewports: [...brief.viewports],
      platforms: [...brief.platforms],
      protectedBehavior: [...brief.protectedBehavior],
      currentOwners: [...brief.currentOwners],
    })),
  };
  const productBindings = evidence.filter(({ kind }) => kind === 'product-authority').map(({ path }) => path);
  const contentStateFixtures = {
    schemaVersion: 1,
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    fixtures: brief.authenticContentFixtures.map((fixture) => ({
      id: fixture.id,
      state: fixture.state,
      kind: ['empty', 'loading', 'partial', 'error', 'restricted', 'localized', 'success'].includes(fixture.state)
        ? fixture.state : 'default',
      surfaceIds: [...brief.surfaceIds],
      description: fixture.description,
      provenanceBindings: productBindings.length ? productBindings : ['reviewed-design-brief'],
    })),
  };
  validateDesignIntentContract('surface-graph', surfaceGraph);
  validateDesignIntentContract('content-state-fixtures', contentStateFixtures);
  const inputDigest = designHubDigest({ brief, authority: discovery.authority, evidence, preferenceContext: preferences });
  const intent = {
    schemaVersion: 1,
    intentId: `intent-${inputDigest.slice(7, 23)}`,
    projectRef: discovery.projectRef,
    authority: { ...discovery.authority },
    inputDigest,
    mode: brief.mode,
    risk: brief.risk,
    compilationStatus: ledger.status === 'blocked' ? 'blocked' : ledger.status === 'open' ? 'ready-with-open-decisions' : 'ready',
    implementedCapabilities: [...DESIGN_INTENT_IMPLEMENTED_CAPABILITIES],
    deferredCapabilities: [...DESIGN_INTENT_DEFERRED_CAPABILITIES],
    evidenceBindings: evidence.length ? evidence : [{
      path: 'reviewed-design-brief',
      digest: designHubDigest(brief),
      kind: 'user-instruction',
    }],
    productIntent: {
      primaryTask: brief.primaryTask,
      contentHierarchy: brief.contentHierarchy.map((entry) => ({ ...entry })),
      constraints: [...brief.constraints],
      protectedBehavior: [...brief.protectedBehavior],
      successEvidence: [...brief.successEvidence],
    },
    surfaceGraph,
    contentStateFixtures,
    productionIntent: {
      platforms: [...brief.platforms],
      viewports: [...brief.viewports],
      currentOwners: [...brief.currentOwners],
      componentOwners: discovery.componentOwners.map(({ path }) => path),
      tokenOwners: discovery.tokensAndThemes.map(({ path }) => path),
      assetOwners: discovery.assetSources.map(({ path }) => path),
      authorityTargets: discovery.designAuthorities.map(({ path }) => path),
    },
    directionPolicy: directionPolicy(brief.mode),
    preferenceContext: preferences,
    unresolvedDecisions: ledger,
    outputPolicy: {
      writes: 'none',
      projectAuthorityPromotion: 'forbidden',
      candidateGeneration: 'forbidden',
    },
  };
  validateDesignIntentContract('design-intent', intent);
  const markdown = renderDesignIntentMarkdown(intent);
  const result = {
    schemaVersion: 1,
    command: 'design-hub intent compile',
    status: intent.compilationStatus,
    intentDigest: designHubDigest(intent),
    intent,
    markdown,
    writeMode: 'none',
  };
  assertDesignHubPublicSafe(result);
  return result;
}

function lineList(values, empty = 'None') {
  return values.length ? values.map((value) => `- ${value}`).join('\n') : `- ${empty}`;
}

export function renderDesignIntentMarkdown(intent) {
  validateDesignIntentContract('design-intent', intent);
  const hierarchy = intent.productIntent.contentHierarchy
    .map((entry) => `- ${entry.priority} · ${entry.id}: ${entry.summary}`)
    .join('\n');
  const surfaces = intent.surfaceGraph.surfaces.map((surface) => [
    `### ${surface.id}`,
    `- Primary task: ${surface.primaryTask}`,
    `- States: ${surface.states.join(', ')}`,
    `- Viewports: ${surface.viewports.join(', ')}`,
    `- Platforms: ${surface.platforms.join(', ')}`,
  ].join('\n')).join('\n\n');
  const decisions = intent.unresolvedDecisions.decisions.map((decision) => (
    `- [${decision.blocking ? 'blocking' : 'open'}] ${decision.id}: ${decision.question}`
  ));
  return [
    `# Design Intent · ${intent.intentId}`,
    '',
    `- Status: ${intent.compilationStatus}`,
    `- Mode: ${intent.mode}`,
    `- Risk: ${intent.risk}`,
    `- Input digest: ${intent.inputDigest}`,
    `- Candidate generation: ${intent.directionPolicy.candidateGeneration}`,
    `- Execution owner: ${intent.directionPolicy.executionOwner}`,
    '',
    '## Primary outcome',
    '',
    intent.productIntent.primaryTask,
    '',
    '## Content hierarchy',
    '',
    hierarchy,
    '',
    '## Surfaces',
    '',
    surfaces,
    '',
    '## Constraints',
    '',
    lineList(intent.productIntent.constraints),
    '',
    '## Protected behavior',
    '',
    lineList(intent.productIntent.protectedBehavior),
    '',
    '## Unresolved decisions',
    '',
    lineList(decisions, 'None'),
    '',
    '## Project-native targets',
    '',
    lineList(intent.productionIntent.authorityTargets, 'No accepted design authority target discovered'),
    '',
    '> This projection is read-only coordination evidence. It does not replace project product or design authority.',
    '',
  ].join('\n');
}
