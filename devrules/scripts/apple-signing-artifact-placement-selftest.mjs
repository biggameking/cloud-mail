#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appleWorkflow = await fs.readFile(path.join(root, 'workflows/apple-developer-api-automation.md'), 'utf8');
const signingTemplate = await fs.readFile(path.join(root, 'templates/ops/apple-local-signing.md'), 'utf8');

assert.match(appleWorkflow, /Downloads.*transfer surfaces, never\n+as durable Apple credential or signing storage/);
assert.match(appleWorkflow, /canonical Keychain credential already reports `present`, never overwrite it/);
assert.match(appleWorkflow, /A `\.cer` contains the public certificate, not proof that the matching private\n+  key exists/);
assert.match(appleWorkflow, /exactly one valid\n+  Team record has an active certificate entry whose ID, serial number, and\n+  public fingerprint all match/);
assert.match(appleWorkflow, /A registry match is not provider readback/);
assert.match(appleWorkflow, /certificates\/unresolved\//);
assert.match(appleWorkflow, /Install the UUID-named copy in Xcode's\n+  current user provisioning-profile directory/);
assert.match(appleWorkflow, /<apple-signing-root>\/teams\/<TEAM_ID>\/certificates\/<CERTIFICATE_ID>/);
assert.match(appleWorkflow, /<apple-signing-root>\/projects\/<project-ref>\/provisioning-profiles\/duplicates/);
assert.match(appleWorkflow, /subdirectory use mode `0700`; retained\n+artifacts use mode `0600`/);
assert.match(appleWorkflow, /Keep exact duplicates recoverable in the `duplicates\/` lane unless the user\n+explicitly authorizes deletion/);
assert.match(appleWorkflow, /devrules apple signing-artifact install/);
assert.match(appleWorkflow, /devrules apple signing-artifact archive-certificate/);
assert.match(appleWorkflow, /devrules apple signing-artifact quarantine-private-key/);
assert.match(appleWorkflow, /devrules apple signing-artifact quarantine-api-key/);
assert.match(appleWorkflow, /\.p12.*unverified recovery/s);
assert.match(appleWorkflow, /final audit is a completion gate/);

assert.match(signingTemplate, /`Downloads` is a transfer boundary, not a signing archive/);
assert.match(signingTemplate, /account, Team, and\n+project scopes are never flattened into one folder/);
assert.match(signingTemplate, /neither proves possession of the\n+matching private key/);
assert.match(signingTemplate, /devrules apple signing-artifact install/);
assert.match(signingTemplate, /devrules apple\s+signing-artifact archive-certificate/);
assert.match(signingTemplate, /devrules apple signing-artifact quarantine-private-key|devrules apple\s+signing-artifact quarantine-private-key/);
assert.match(signingTemplate, /quarantine-api-key/);

console.log('Apple signing artifact placement selftest passed.');
