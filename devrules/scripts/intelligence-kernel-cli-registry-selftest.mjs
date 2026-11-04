#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cliCommandMetadata, cliCommandRegistry, validateCliCommandRegistry } from './devrules-lib/cli-command-registry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
assert.deepEqual(validateCliCommandRegistry(), []);
const metadata = cliCommandMetadata('intelligence');
assert.ok(metadata);
assert.equal(metadata.exportName, 'runIntelligenceKernelCli');
assert.equal(metadata.mode, 'direct-intelligence');
assert.equal(metadata.mutability, 'mixed');
assert.equal(metadata.outputSchema, 'intelligence-kernel-command-v2');
assert.match(metadata.authorityBoundary, /candidate-growth/);
assert.equal(cliCommandRegistry().filter(({ id }) => id === 'intelligence').length, 1);
const loader = path.resolve(path.dirname(path.join(root, 'scripts/devrules.mjs')), metadata.loader);
assert.equal(fs.existsSync(loader), true, metadata.loader);
const module = await import(pathToFileURL(loader).href);
assert.equal(typeof module[metadata.exportName], 'function');
process.stdout.write('intelligence-kernel cli registry selftest: PASS\n');
