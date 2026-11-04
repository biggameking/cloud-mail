#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
// Keep the facade visible to affected-test selection; all inventory reads run
// in a child with both ambient and explicitly requested fixture roots.
import { commandSkillsAudit, commandSkillsLocation } from './devrules-lib/skills-registry.mjs';

assert.equal(typeof commandSkillsAudit, 'function');
assert.equal(typeof commandSkillsLocation, 'function');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-registry-boundary-'));
try {
  const ambient = path.join(root, 'ambient');
  const requested = path.join(root, 'requested');
  const env = { PATH: process.env.PATH, HOME: ambient, USERPROFILE: ambient,
    DEVRULES_CODEX_DATA_SKILLS: path.join(ambient, 'codex-data'), DEVRULES_PROJECT_ROOT: path.join(ambient, 'project') };
  const options = { env: { ...env, HOME: requested, USERPROFILE: requested, DEVRULES_SKILLS_ROOT: path.join(requested, 'authority') } };
  const source = `import { commandSkillsAudit, commandSkillsLocation } from ${JSON.stringify(new URL('./devrules-lib/skills-registry.mjs', import.meta.url).href)};
    const options = ${JSON.stringify(options)};
    const context = { output() {} };
    console.log(JSON.stringify({ audit: await commandSkillsAudit(options, context), location: await commandSkillsLocation(options, context) }));`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', source], { env, timeout: 30_000, maxBuffer: 2 * 1024 * 1024 });
  const result = JSON.parse(stdout);
  assert.equal(result.audit.authorityRoot, options.env.DEVRULES_SKILLS_ROOT, 'audit must honor the caller environment');
  assert.equal(result.location.authorityRoot, options.env.DEVRULES_SKILLS_ROOT, 'location and audit must share the same target');
  assert.equal(result.location.source, 'environment');
  console.log('skills registry boundary selftest: PASS');
} finally { await fs.rm(root, { recursive: true, force: true }); }
