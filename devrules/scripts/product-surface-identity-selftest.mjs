#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  describeSurfaceFile,
  routeFromPath,
} from './devrules-lib/product-surface/identity.mjs';

const dynamicRoute = describeSurfaceFile('pages/users/[id].tsx');
assert.equal(dynamicRoute.surfaceKind, 'route');
assert.equal(dynamicRoute.route, '/users/:id');
assert.match(dynamicRoute.surfaceId, /^surface\.route\.[a-f0-9]{12}$/);

const swiftScreen = describeSurfaceFile('Sources/SettingsScreen.swift');
assert.equal(swiftScreen.surfaceKind, 'screen');
assert.equal(swiftScreen.route, '/Settings');

const component = describeSurfaceFile('src/components/AccountCard.tsx');
assert.equal(component.surfaceKind, 'component');
assert.equal(component.route, '');

assert.equal(
  describeSurfaceFile('pages/account/page.tsx').surfaceId,
  describeSurfaceFile('pages\\account\\page.swift').surfaceId,
  'surface identity follows semantic path rather than source extension',
);
assert.equal(routeFromPath('app/index.tsx', 'route'), '/');

process.stdout.write('product surface identity selftest: PASS\n');
