#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  validateExternalCapabilityProviderCatalog,
} from './devrules-lib/external-capability-provider-contract.mjs';
import {
  validateExternalSidecarCatalog,
} from './devrules-lib/external-capability-sidecar-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

const agents = readText('AGENTS.md');
const fit = readText('integrations/external-capability-protocol/OPERATIONAL-FIT.md');
const adoption = readText('workflows/external-capability-adoption.md');
const providers = readJson('integrations/external-capability-providers/catalog.json');
assert.deepEqual(validateExternalCapabilityProviderCatalog(providers), []);
const sidecars = validateExternalSidecarCatalog(
  readJson('integrations/external-capability-sidecars/catalog.json'),
);

assert.match(
  agents,
  /OPERATIONAL-FIT\.md[\s\S]*source-native operational value[\s\S]*core system should change/,
  'AGENTS.md must route external-source evaluation through the operational-fit gate',
);

const requiredFitMarkers = [
  'Operational value:',
  'System evolution:',
  'community-signal',
  'proves attention, not task effectiveness',
  'Non-executable sidecar eligibility',
  'Global prompt injection is not installation or health',
  'Bind capabilities to concrete scenarios',
  'Steelman direct use before downgrading it',
  '`reference-only` or `reject` requires negative proof',
  'Decide capability disposition and system change separately',
  '## Orthogonality examples',
  'First-round completeness gate',
  'no-system-change',
  'sidecar-candidate',
];
for (const marker of requiredFitMarkers) {
  assert.ok(fit.includes(marker), `Operational-fit contract is missing: ${marker}`);
}

assert.ok(
  fit.indexOf('Operational value:') < fit.indexOf('System evolution:'),
  'operational value must be evaluated before system evolution',
);
assert.match(
  fit,
  /proves attention, not task effectiveness[\s\S]*cannot satisfy the[\s\S]*capability proof/,
  'community popularity must remain an attention signal rather than effect proof',
);
assert.match(
  fit,
  /Non-executable sidecar eligibility[\s\S]*cannot be a `sidecar-candidate`[\s\S]*Global prompt injection is not installation or health/,
  'copyable prompts without a callable and health-checkable boundary must not become sidecars',
);

const orthogonalityCases = [
  {
    label: 'useful executable source without core change',
    pattern: /Mature executable tool[\s\S]*`direct` or `sidecar-candidate`[\s\S]*`no-system-change`/,
  },
  {
    label: 'method or reference source that strengthens an existing owner',
    pattern: /Repeatable paper or post method[\s\S]*`method-absorption` or `reference-only`[\s\S]*`strengthen-existing-owner`/,
  },
  {
    label: 'bounded adapter pilot',
    pattern: /Useful executable tool[\s\S]*`adapter-pilot`[\s\S]*`add-bounded-adapter`/,
  },
  {
    label: 'popular global prompt without source or system adoption',
    pattern: /Popular global prompt[\s\S]*`reference-only`[\s\S]*`no-system-change`[\s\S]*Do not register it as a sidecar/,
  },
];
for (const fixture of orthogonalityCases) {
  assert.match(fit, fixture.pattern, `missing orthogonality fixture: ${fixture.label}`);
}

assert.match(
  adoption,
  /Establish source-native operational fit before asking whether devrules should[\s\S]*change/,
  'project adoption must preserve operational-fit-first ordering',
);
assert.match(
  adoption,
  /reference-only[\s\S]*requires[\s\S]*evidence/,
  'reference-only must require negative evidence',
);

const provider = providers.providers.find(
  (entry) => entry.id === 'provider:img2threejs.img2threejs',
);
assert.ok(provider, 'img2threejs Provider candidate must be registered');
assert.equal(provider.kind, 'skill');
assert.equal(provider.source.ref, '9fbd0ca5bbcc3b13bebe712745d6784d33db0b85');
assert.equal(provider.source.version, '1.5.1');
assert.equal(provider.source.contentDigest, null);
assert.equal(provider.health.status, 'unknown');
assert.equal(provider.authority.routeEligible, false);
assert.equal(provider.authority.executionAuthorized, false);
assert.equal(provider.authority.installAuthorized, false);

const offer = provider.offers.find(
  (entry) => entry.capability.id === 'frontend.visual.procedural-asset'
    && entry.capability.version === 1,
);
assert.ok(offer, 'img2threejs must offer the existing procedural-asset capability');
assert.ok(
  offer.useCases.includes('visual.reference-image-to-procedural-threejs'),
  'img2threejs must preserve its actual Three.js output contract',
);
assert.ok(
  offer.limitations.some((item) => item.includes('GLB')),
  'the Provider record must not imply guaranteed GLB delivery',
);
assert.ok(
  offer.requiredProjectConstraints.includes('multi-angle-review'),
  'the Provider record must require multi-angle review',
);

const sidecar = sidecars.sidecars.find((entry) => entry.id === 'img2threejs');
assert.ok(sidecar, 'img2threejs universal sidecar intent must be registered');
assert.equal(sidecar.state, 'candidate');
assert.equal(sidecar.source.ref, provider.source.ref);
assert.equal(sidecar.distribution.mode, 'universal');
assert.equal(sidecar.authority.executionAuthorized, false);
assert.equal(sidecar.authority.installAuthorized, false);
assert.equal(sidecar.authority.productionAuthorized, false);
assert.equal(sidecar.authority.routingAuthorized, false);
assert.equal(sidecar.authority.publicationAuthorized, false);

process.stdout.write(`${JSON.stringify({
  status: 'pass',
  operationalFitGate: true,
  evidenceStrengthGate: true,
  nonExecutableSidecarGate: true,
  orthogonalityFixtures: orthogonalityCases.length,
  provider: provider.id,
  providerHealth: provider.health.status,
  routeEligible: provider.authority.routeEligible,
  sidecar: sidecar.id,
  sidecarState: sidecar.state,
  executions: 0,
}, null, 2)}\n`);
