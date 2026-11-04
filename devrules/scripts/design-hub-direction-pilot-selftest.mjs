import assert from 'node:assert/strict';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { compileDirectionCandidates } from './devrules-lib/design-hub/directions.mjs';
import { syntheticIntent, syntheticKnowledge, syntheticRequest } from './design-hub-direction-fixtures.mjs';

function toolCandidate(base, spec) {
  const candidate = structuredClone(base);
  candidate.id = spec.id;
  candidate.name = spec.name;
  candidate.thesis = spec.thesis;
  const axes = {
    macrostructure: [`${spec.id}-macro`, spec.macroDescription, [`${spec.id}-primary-frame`, `${spec.id}-secondary-frame`]],
    hierarchy: [`${spec.id}-hierarchy`, spec.hierarchyDescription, [`${spec.id}-priority`, `${spec.id}-evidence-order`]],
    typography: [`${spec.id}-type`, spec.typeDescription, [`${spec.id}-type-role`, `${spec.id}-density`]],
    palette: [`${spec.id}-palette`, spec.paletteDescription, [`${spec.id}-semantic-color`, `${spec.id}-neutral-field`]],
    componentVoice: [`${spec.id}-components`, spec.componentDescription, [`${spec.id}-component-boundary`, `${spec.id}-control-rhythm`]],
    materialImagery: [`${spec.id}-material`, spec.materialDescription, [`${spec.id}-material-cue`, `${spec.id}-evidence-texture`]],
    motion: [`${spec.id}-motion`, spec.motionDescription, [`${spec.id}-state-transition`, `${spec.id}-reduced-motion`]],
    navigationInteraction: [`${spec.id}-navigation`, spec.navigationDescription, [`${spec.id}-navigation-model`, `${spec.id}-action-model`]],
  };
  candidate.axes = Object.fromEntries(Object.entries(axes).map(([key, [strategy, description, signals]]) => [key, { strategy, description, signals }]));
  candidate.signatureMove = {
    id: `${spec.id}-signature`,
    description: spec.signatureDescription,
    productRationale: spec.signatureRationale,
  };
  candidate.antiReferenceResponses = candidate.antiReferenceResponses.map((entry) => ({
    ...entry,
    response: `${spec.name} rejects the named anti-reference through ${spec.antiResponse}`,
  }));
  candidate.containerGovernance = {
    surfaceStrategy: spec.surfaceStrategy,
    maxContainmentDepth: 1,
    containerBudget: spec.containerBudget,
    rationale: spec.containerRationale,
  };
  candidate.ownerMappings = [{
    id: 'primary-view',
    kind: 'component',
    disposition: 'extend',
    source: 'src/components/PrimaryView.tsx',
    rationale: `Extend the current product owner to implement the ${spec.name} structure without a parallel framework.`,
  }];
  candidate.assetGaps = [];
  candidate.implementationRisk = {
    complexity: spec.complexity,
    risks: [spec.risk],
    performance: [spec.performance],
    accessibility: [spec.accessibility],
    fallback: [spec.fallback],
  };
  return candidate;
}

const mobileIntent = syntheticIntent();
const mobileKnowledge = syntheticKnowledge(mobileIntent);
const mobileRequest = await syntheticRequest(mobileIntent, mobileKnowledge, {
  requestId: 'mobile-consumer-direction-pilot',
  candidateSetId: 'mobile-consumer-direction-set',
});
const mobile = compileDirectionCandidates({ request: mobileRequest, intent: mobileIntent, knowledgeReceipt: mobileKnowledge });

const toolIntent = syntheticIntent({
  intentId: 'intent-tool-pilot',
  risk: 'flagship',
  projectRef: 'project-fedcba0987654321',
  authority: {
    projectAuthorityDigest: `sha256:${'4'.repeat(64)}`,
    productAuthorityDigest: `sha256:${'5'.repeat(64)}`,
    designAuthorityDigest: `sha256:${'6'.repeat(64)}`,
  },
});
toolIntent.surfaceGraph.projectRef = toolIntent.projectRef;
toolIntent.surfaceGraph.authority = structuredClone(toolIntent.authority);
toolIntent.surfaceGraph.surfaces[0].viewports = ['1440x1024'];
toolIntent.surfaceGraph.surfaces[0].platforms = ['web'];
toolIntent.contentStateFixtures.projectRef = toolIntent.projectRef;
toolIntent.contentStateFixtures.authority = structuredClone(toolIntent.authority);
toolIntent.productionIntent.platforms = ['web'];
toolIntent.productionIntent.viewports = ['1440x1024'];
toolIntent.unresolvedDecisions.projectRef = toolIntent.projectRef;
toolIntent.unresolvedDecisions.authority = structuredClone(toolIntent.authority);
const toolKnowledge = syntheticKnowledge(toolIntent);
const baseRequest = await syntheticRequest(toolIntent, toolKnowledge);
baseRequest.requestId = 'dense-tool-direction-pilot';
baseRequest.candidateSetId = 'dense-tool-direction-set';
baseRequest.contentLock.viewports = ['1440x1024'];
const base = baseRequest.candidateSeeds[0];
baseRequest.candidateSeeds = [
  toolCandidate(base, {
    id: 'split-inspector', name: 'Split Inspector',
    thesis: 'Keep the operational list continuously visible while a stable inspector reveals the selected item’s evidence and actions.',
    macroDescription: 'A persistent split inspector separates scan-heavy inventory from focused evidence and action work.',
    hierarchyDescription: 'Operational exceptions lead in the list while selected evidence leads inside the inspector.',
    typeDescription: 'Compact tabular roles support scanning and a larger evidence role anchors the inspector.',
    paletteDescription: 'Neutral operational surfaces use semantic status color only where the data state requires it.',
    componentDescription: 'Rows, rules and one inspector boundary replace nested dashboard cards.',
    materialDescription: 'Material is nearly absent so status, selection and evidence remain easy to compare.',
    motionDescription: 'Selection changes update the inspector without moving the list or losing keyboard position.',
    navigationDescription: 'Keyboard and pointer selection move through the list while inspector actions remain context-bound.',
    signatureDescription: 'The selected row and inspector share one continuous evidence rail that makes cause and action visibly connected.',
    signatureRationale: 'The tool is used to diagnose and act on dense operational evidence, so selection continuity must be unmistakable.',
    antiResponse: 'stable list-and-inspector structure with direct evidence regions',
    surfaceStrategy: 'mixed', containerBudget: 2,
    containerRationale: 'Only the inspector and exceptional action confirmation require bounded regions.',
    complexity: 'medium', risk: 'Selection state must survive data refreshes.', performance: 'Virtualized rows must not remount the inspector.', accessibility: 'Keyboard selection and inspector headings require explicit relationships.', fallback: 'Without animation, selection updates content and moves focus only on explicit user request.',
  }),
  toolCandidate(base, {
    id: 'command-grid', name: 'Command Grid',
    thesis: 'Organize high-frequency operational actions around a compact command grid whose cells expose real state and drill into evidence.',
    macroDescription: 'A command grid groups operational domains while a dedicated evidence strip preserves cross-domain alerts.',
    hierarchyDescription: 'Urgent exceptions and next actions lead before aggregate context and historical detail.',
    typeDescription: 'Dense mono labels and aligned numeric roles improve scan speed without ornamental dashboard typography.',
    paletteDescription: 'A dark neutral field reserves high-visibility colors for severity, action readiness and live state.',
    componentDescription: 'Bounded command cells have explicit action ownership and never contain secondary card shells.',
    materialDescription: 'Industrial rule lines and restrained depth distinguish actionable cells from passive evidence.',
    motionDescription: 'State changes pulse once and settle; reduced-motion mode uses text and border state only.',
    navigationDescription: 'Command search and directional keyboard movement provide direct access to frequent operations.',
    signatureDescription: 'A live evidence strip cuts across the command grid so cross-domain incidents remain visible without another dashboard layer.',
    signatureRationale: 'The tool coordinates many operational domains, so shared evidence must remain visible while actions stay locally owned.',
    antiResponse: 'real commands, explicit state and a bounded cell budget rather than decorative metrics',
    surfaceStrategy: 'bounded-panels', containerBudget: 3,
    containerRationale: 'Each command domain receives one bounded cell and no internal card hierarchy.',
    complexity: 'high', risk: 'Command cells must not hide infrequent but critical actions.', performance: 'Live state updates must batch without repainting the whole grid.', accessibility: 'Grid navigation needs a linear fallback and clear action names.', fallback: 'A list view preserves every command and status when grid navigation is unsuitable.',
  }),
  toolCandidate(base, {
    id: 'timeline-trace', name: 'Timeline Trace',
    thesis: 'Represent the tool as an evidence timeline where each event exposes state, causality and the next authorized operation.',
    macroDescription: 'A chronological trace becomes the primary surface with a compact filter rail and event-bound action layer.',
    hierarchyDescription: 'Current unresolved events lead, followed by causal context and completed history.',
    typeDescription: 'Timestamp, source and event roles align vertically while narrative evidence remains readable.',
    paletteDescription: 'Warm neutral history recedes while semantic event states mark unresolved, blocked and resolved moments.',
    componentDescription: 'Events are separated by time and causality rules rather than card containers.',
    materialDescription: 'Trace lines and evidence markers carry structure without decorative surface elevation.',
    motionDescription: 'New events enter at the active boundary without displacing the user’s current reading position.',
    navigationDescription: 'Time navigation, filters and event-local actions preserve chronological context.',
    signatureDescription: 'A causality spine connects each unresolved event to the evidence and operation that can resolve it.',
    signatureRationale: 'The product’s core value is understanding what happened and what to do next, so causality should be the remembered structure.',
    antiResponse: 'chronological evidence and event-local actions instead of generic analytics cards',
    surfaceStrategy: 'direct-content', containerBudget: 1,
    containerRationale: 'The trace is direct content; only the filter rail requires a bounded control region.',
    complexity: 'high', risk: 'Causal relationships must not be inferred from unverified data.', performance: 'Long traces require windowing and stable anchors.', accessibility: 'Timeline order, event headings and causal links need equivalent linear semantics.', fallback: 'A linear event list preserves chronology and all operations without spatial motion.',
  }),
];
baseRequest.candidateCount = 3;
baseRequest.intentDigest = designHubDigest(toolIntent);
baseRequest.knowledgeReceiptDigest = designHubDigest(toolKnowledge);
const tool = compileDirectionCandidates({ request: baseRequest, intent: toolIntent, knowledgeReceipt: toolKnowledge });

const mobileStructures = new Set(mobile.candidateSet.candidates.map(({ axes }) => axes.macrostructure.strategy));
const toolStructures = new Set(tool.candidateSet.candidates.map(({ axes }) => axes.macrostructure.strategy));
assert.equal([...mobileStructures].filter((entry) => toolStructures.has(entry)).length, 0);
assert.equal(mobile.candidateSet.candidateCount, 2);
assert.equal(tool.candidateSet.candidateCount, 3);
assert.equal(mobile.candidateSet.selection.status, 'unselected');
assert.equal(tool.candidateSet.selection.status, 'unselected');
assert.notEqual(mobile.candidateSet.contentLockDigest, tool.candidateSet.contentLockDigest);
console.log('design-hub direction differentiated pilot selftest: PASS');
