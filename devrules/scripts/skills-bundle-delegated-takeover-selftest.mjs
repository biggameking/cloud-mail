#!/usr/bin/env node
// When the template delegates a Skill to the bundle, the untouched template
// copy already installed on a device is adopted as a safe update; an edited
// copy, a copy without the template marker, or an undelegated Skill stays
// local drift that needs an explicit replacement.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildProjectionRecords, projectionTree } from './devrules-lib/skills-bundle-projections.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-delegated-takeover-'));
const id = 'inspect-files-efficiently';
const write = async (file, content) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
};
const SKILL = '---\nname: inspect-files-efficiently\ndescription: Read local documents.\n---\n\n# Inspect\n';
const MARKER = `${JSON.stringify({ schemaVersion: 1, managedBy: 'devrules/global-managed-skills', skillId: id, sourceDigest: 'x' })}\n`;

try {
  const templateRoot = path.join(root, 'template');
  await write(path.join(templateRoot, 'templates', 'global-skills', id, 'SKILL.md'), SKILL);
  const bundleSkill = path.join(root, 'bundle', 'skills', 'files', id);
  await write(path.join(bundleSkill, 'SKILL.md'), SKILL);
  await write(path.join(bundleSkill, 'route-hints.json'), '{"schemaVersion":1,"positive":["pdf"]}\n');
  const source = await projectionTree({ skillId: id }, bundleSkill);

  async function stateOf({ skill = SKILL, marker = MARKER, delegated = [id] } = {}) {
    const surfaceRoot = await fs.mkdtemp(path.join(root, 'surface-'));
    const target = path.join(surfaceRoot, id);
    await write(path.join(target, 'SKILL.md'), skill);
    if (marker) await write(path.join(target, '.devrules-managed.json'), marker);
    const [record] = await buildProjectionRecords({
      inventory: {
        roots: [{ root: surfaceRoot, surface: 'claude', scope: 'global', authority: true }],
        definitions: [{ skillId: id, surface: 'claude', priority: 0, discoveryPath: target, realPath: target }],
      },
      declarations: [{ id, domain: 'files', path: `skills/files/${id}` }],
      sourceTrees: new Map([[id, source]]),
      projectionState: { projections: {} },
      policy: { path: path.join(templateRoot, 'registry', 'skills-bundle-authority.json'), templateDelegatedSkillIds: delegated },
    });
    return record.state;
  }

  assert.equal(await stateOf(), 'stale', 'an untouched delegated template copy is adoptable');
  assert.equal(await stateOf({ skill: `${SKILL}\nLocal note.\n` }), 'local-drift', 'an edited copy is preserved');
  assert.equal(await stateOf({ marker: '' }), 'local-drift', 'a copy without the template marker is not assumed');
  assert.equal(await stateOf({ delegated: [] }), 'local-drift', 'an undelegated Skill is not adopted');
  assert.equal(await stateOf({ marker: MARKER.replace(id, 'other-skill') }), 'local-drift', 'a marker for another Skill is not trusted');
  console.log('skills-bundle-delegated-takeover-selftest: ok');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
