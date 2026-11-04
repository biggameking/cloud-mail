import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function syntheticIntent(overrides = {}) {
  const intent = {
    schemaVersion: 1,
    intentId: 'intent-direction-test',
    projectRef: 'project-1234567890abcdef',
    authority: {
      projectAuthorityDigest: `sha256:${'1'.repeat(64)}`,
      productAuthorityDigest: `sha256:${'2'.repeat(64)}`,
      designAuthorityDigest: `sha256:${'3'.repeat(64)}`,
    },
    inputDigest: `sha256:${'4'.repeat(64)}`,
    mode: 'open',
    risk: 'high',
    compilationStatus: 'ready',
    implementedCapabilities: ['design.hub-contract@1', 'design.intent@1'],
    deferredCapabilities: [
      'design.knowledge-retrieval@1',
      'design.direction-synthesis@1',
      'design.critique@1',
      'design.pairwise-preference@1',
      'design.project-compilation@1',
      'design.portfolio-evolution@1',
    ],
    evidenceBindings: [{
      path: 'reviewed-design-brief',
      digest: `sha256:${'5'.repeat(64)}`,
      kind: 'user-instruction',
    }],
    productIntent: {
      primaryTask: 'Complete the current authentic task.',
      contentHierarchy: [{ priority: 'P1', id: 'primary', summary: 'Current authentic task.' }],
      constraints: ['Preserve product behavior.'],
      protectedBehavior: ['Navigation and states remain stable.'],
      successEvidence: ['fresh-runtime-evidence'],
    },
    surfaceGraph: {
      schemaVersion: 1,
      projectRef: 'project-1234567890abcdef',
      authority: {
        projectAuthorityDigest: `sha256:${'1'.repeat(64)}`,
        productAuthorityDigest: `sha256:${'2'.repeat(64)}`,
        designAuthorityDigest: `sha256:${'3'.repeat(64)}`,
      },
      mode: 'open',
      surfaces: [{
        id: 'surface-home',
        primaryTask: 'Complete the current authentic task.',
        contentHierarchy: [{ priority: 'P1', id: 'primary', summary: 'Current authentic task.' }],
        states: ['default', 'empty', 'error'],
        viewports: ['390x844'],
        platforms: ['ios'],
        protectedBehavior: ['Navigation and states remain stable.'],
        currentOwners: ['project-native-design-authority'],
      }],
    },
    contentStateFixtures: {
      schemaVersion: 1,
      projectRef: 'project-1234567890abcdef',
      authority: {
        projectAuthorityDigest: `sha256:${'1'.repeat(64)}`,
        productAuthorityDigest: `sha256:${'2'.repeat(64)}`,
        designAuthorityDigest: `sha256:${'3'.repeat(64)}`,
      },
      fixtures: [{
        id: 'fixture-default',
        state: 'default',
        kind: 'default',
        surfaceIds: ['surface-home'],
        description: 'Authentic content fixture.',
        provenanceBindings: ['reviewed-design-brief'],
      }],
    },
    productionIntent: {
      platforms: ['ios'],
      viewports: ['390x844'],
      currentOwners: ['project-native-design-authority'],
      componentOwners: ['src/components/PrimaryView.tsx'],
      tokenOwners: [],
      assetOwners: [],
      authorityTargets: [],
    },
    directionPolicy: {
      candidateGeneration: 'deferred',
      executionOwner: 'ui-visual-quality',
      reason: 'Open high-impact work requires bounded direction candidates.',
    },
    preferenceContext: {
      schemaVersion: 1,
      status: 'not-configured',
      source: 'none',
      recordDigests: [],
      limitations: ['no-preference-store-in-phase-1'],
    },
    unresolvedDecisions: {
      schemaVersion: 1,
      projectRef: 'project-1234567890abcdef',
      authority: {
        projectAuthorityDigest: `sha256:${'1'.repeat(64)}`,
        productAuthorityDigest: `sha256:${'2'.repeat(64)}`,
        designAuthorityDigest: `sha256:${'3'.repeat(64)}`,
      },
      status: 'clear',
      decisions: [],
    },
    outputPolicy: {
      writes: 'none',
      projectAuthorityPromotion: 'forbidden',
      candidateGeneration: 'forbidden',
    },
    ...overrides,
  };
  return intent;
}

export function syntheticKnowledge(intent, overrides = {}) {
  const intentDigest = designHubDigest(intent);
  return {
    schemaVersion: 1,
    queryId: 'knowledge-direction-test',
    queryDigest: `sha256:${'6'.repeat(64)}`,
    registryDigest: `sha256:${'7'.repeat(64)}`,
    ontologyDigest: `sha256:${'8'.repeat(64)}`,
    authority: {
      projectRef: intent.projectRef,
      authorityDigest: intent.authority.projectAuthorityDigest,
      intentDigest,
      surfaceFamily: 'productivity',
      platforms: ['ios'],
    },
    corpusDigests: {
      'project-authority': `sha256:${'9'.repeat(64)}`,
      'visual-recipes': `sha256:${'a'.repeat(64)}`,
      'experience-packs': `sha256:${'b'.repeat(64)}`,
    },
    filters: {
      includeResearch: false,
      includeStale: false,
      excludedStatuses: ['blocked'],
    },
    ranking: {
      policyVersion: 'deterministic-v1',
      deterministic: true,
      projectAuthorityFirst: true,
      notForExcludes: true,
    },
    results: [
      {
        id: 'project-product-structure',
        kind: 'project-mechanism',
        owner: 'project-authority',
        catalogId: 'project-authority',
        title: 'Project product structure',
        summary: 'Current project authority preserves authentic task and navigation.',
        status: 'current',
        rightsMode: 'project-private',
        score: 1000,
        fit: ['current project'],
        notFor: ['external reuse'],
        mechanisms: ['project-product-structure'],
        targetFit: 'context-bound',
        adapterRisk: 'none',
        provenance: {
          path: 'docs/design-materials/03-ui-system.md',
          digest: `sha256:${'c'.repeat(64)}`,
          recordDigest: `sha256:${'d'.repeat(64)}`,
        },
        sourceDisposition: 'project-authority',
      },
      {
        id: 'recipe-production-ui-surface',
        kind: 'recipe',
        owner: 'design-knowledge',
        catalogId: 'visual-recipes',
        title: 'Production UI Surface',
        summary: 'Production-aware UI mechanism.',
        status: 'current',
        rightsMode: 'original',
        score: 800,
        fit: ['product UI'],
        notFor: ['source identity copying'],
        mechanisms: ['production-ui-surface'],
        targetFit: 'direct',
        adapterRisk: 'none',
        provenance: {
          path: 'design-hub/knowledge/recipe-catalog.json',
          digest: `sha256:${'e'.repeat(64)}`,
          recordDigest: `sha256:${'f'.repeat(64)}`,
        },
        sourceDisposition: 'original',
      },
      {
        id: 'experience-artifact-studio',
        kind: 'experience-pack',
        owner: 'experience-packs',
        catalogId: 'experience-packs',
        title: 'Artifact Studio',
        summary: 'A bounded artifact workflow.',
        status: 'current',
        rightsMode: 'original',
        score: 780,
        fit: ['design workflow'],
        notFor: ['one-shot generation'],
        mechanisms: ['experience:artifact-studio'],
        targetFit: 'direct',
        adapterRisk: 'none',
        provenance: {
          path: 'design-hub/experience-packs/catalog.json',
          digest: `sha256:${'0'.repeat(64)}`,
          recordDigest: `sha256:${'1'.repeat(64)}`,
        },
        sourceDisposition: 'original',
      },
      {
        id: 'source-review-only',
        kind: 'source-metadata',
        owner: 'reference-only',
        catalogId: 'external-source-atlas',
        title: 'Reference source',
        summary: 'Metadata only.',
        status: 'reference-only',
        rightsMode: 'reference-only',
        score: 100,
        fit: ['reference'],
        notFor: ['automatic adoption'],
        mechanisms: [],
        targetFit: 'metadata-only',
        adapterRisk: 'review-required',
        provenance: {
          path: 'docs/design-hub/source-atlas.json',
          digest: `sha256:${'2'.repeat(64)}`,
          recordDigest: `sha256:${'3'.repeat(64)}`,
        },
        sourceDisposition: 'reference-only',
      },
    ],
    excluded: [],
    limitations: ['metadata-and-original-mechanism-index-only'],
    status: 'ready',
    ...overrides,
  };
}

export async function syntheticRequest(intent, knowledge, overrides = {}) {
  const request = JSON.parse(await fs.readFile(path.join(root, 'templates', 'design-hub', 'direction-synthesis-request.template.json'), 'utf8'));
  request.intentDigest = designHubDigest(intent);
  request.knowledgeReceiptDigest = designHubDigest(knowledge);
  return { ...request, ...overrides };
}
