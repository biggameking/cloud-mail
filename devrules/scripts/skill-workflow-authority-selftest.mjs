#!/usr/bin/env node
// Skill and workflow authority (audit G19): one owner per capability, every
// maintained product Skill reachable from a workflow, and no Skill or
// workflow text that offers GitHub Actions as an option.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

// Exact reproduction: the workflow owns the loop; the required Skill must not
// be named as the owner, or the two point at each other.
const reproduction = read('workflows/reference-ui-reproduction.md');
assert.match(reproduction, /only owner of the reproduction loop and its evidence/);
assert.doesNotMatch(reproduction, /Route the task through the managed `ui-visual-quality` Skill/);
assert.match(reproduction, /activation never replaces this workflow's steps/);
const hooks = JSON.parse(read('hooks/hooks.json'));
const route = hooks.hooks.find((entry) => entry.id === 'reference-ui-reproduction');
assert.deepEqual(route.activationContract.requiredSkills.map((skill) => skill.id), ['ui-visual-quality']);

// The PRD-to-plan Skill is reachable from the PRD and lifecycle workflows.
for (const workflow of ['workflows/prd-authoring.md', 'workflows/product-lifecycle-phase-profiles.md']) {
  assert.match(read(workflow), /`prd-to-development` Skill/, `${workflow} must hand off to prd-to-development`);
}

// Design initialization never offers GitHub Actions as a project option.
const designInit = read('workflows/design-system-adoption.md');
assert.doesNotMatch(designInit, /hosted workflows are separate project choices/i);
assert.match(designInit, /GitHub Actions is never\s+an option/);

// The maintained fidelity Skill mirror keeps hosted CI read-only.
const FENCE = /^```[^\n]*\n([\s\S]*?)^```/gm;
const mirror = path.join(root, 'core-skills', 'library', 'ui-fidelity-engineering');
const violations = [];
const visit = (directory) => {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(mirror, absolute).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (!['tests', 'evals', 'fixtures'].includes(entry.name)) visit(absolute);
    } else if (/\.(?:md|txt|ya?ml|json)$/.test(entry.name)) {
      const text = fs.readFileSync(absolute, 'utf8');
      if ([...text.matchAll(FENCE)].some((match) => /^\s*runs-on\s*:/m.test(match[1]))) violations.push(`${relative}: workflow job template`);
      if (/\.github\/workflows\/[\w.-]+\.ya?ml/.test(text)) violations.push(`${relative}: names a workflow file to add`);
    }
  }
};
visit(mirror);
assert.deepEqual(violations, []);
assert.match(fs.readFileSync(path.join(mirror, 'SKILL.md'), 'utf8'), /never create or modify a GitHub Actions workflow/);

console.log('skill-workflow-authority-selftest: ok');
