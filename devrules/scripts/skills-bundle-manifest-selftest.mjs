#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  declarationTargetsRoot,
  DEFAULT_BUNDLE_PROJECTION_SURFACES,
} from './devrules-lib/skills-bundle-manifest.mjs';

assert.deepEqual(DEFAULT_BUNDLE_PROJECTION_SURFACES, ['grok']);

const grokRoot = { surface: 'grok', authority: false };
const claudeRoot = { surface: 'claude', authority: true };

assert.equal(
  declarationTargetsRoot({}, grokRoot, { defaultProjectionSurfaces: ['grok'] }),
  true,
  'policy defaultProjectionSurfaces projects onto Grok without per-skill surfaces',
);
assert.equal(
  declarationTargetsRoot({ surfaces: ['claude'] }, grokRoot, { defaultProjectionSurfaces: ['grok'] }),
  true,
  'explicit surfaces still union the policy Grok default',
);
assert.equal(
  declarationTargetsRoot({}, claudeRoot, { defaultProjectionSurfaces: ['grok'] }),
  false,
  'Grok default does not imply other undeclared host roots',
);
assert.equal(
  declarationTargetsRoot({}, grokRoot, { defaultProjectionSurfaces: [] }),
  false,
  'an empty policy default disables the Grok target',
);

console.log('skills bundle manifest selftest passed');
