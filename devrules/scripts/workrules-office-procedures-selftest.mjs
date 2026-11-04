#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { WORKRULES_OFFICE_FAMILIES } from './devrules-lib/workrules/office-intent.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const procedures = Object.freeze({
  'research-brief': 'workflows/research-to-brief.md',
  'meeting-actions': 'workflows/meeting-to-actions.md',
  'document-production': 'workflows/document-production.md',
  'policy-sop': 'workflows/policy-to-sop.md',
  'spreadsheet-insight': 'workflows/spreadsheet-to-insight.md',
  'presentation-brief': 'workflows/brief-to-presentation.md',
});

const templates = Object.freeze([
  'templates/work/README.md',
  'templates/work/research-brief.md',
  'templates/work/meeting-action-record.md',
  'templates/work/document-production-brief.md',
  'templates/work/policy-to-sop.md',
  'templates/work/spreadsheet-insight.md',
  'templates/work/presentation-brief.md',
]);

function read(relativePath) {
  const absolute = path.join(root, relativePath);
  assert.equal(fs.existsSync(absolute), true, `missing ${relativePath}`);
  return fs.readFileSync(absolute, 'utf8');
}

function frontmatter(text, relativePath) {
  assert.match(text, /^---\n[\s\S]*?\n---\n/u, `${relativePath} needs frontmatter`);
  for (const field of [
    'description:',
    'ownership: shared',
    'governs: agent',
    'activation: conditional',
    'decision_owner:',
    'side_effects:',
  ]) assert.equal(text.includes(field), true, `${relativePath} missing ${field}`);
}

for (const [family, relativePath] of Object.entries(procedures)) {
  const text = read(relativePath);
  frontmatter(text, relativePath);
  for (const heading of [
    '## Activate when',
    '## Primary and composed owners',
    '## Required inputs',
    '## Procedure',
    '## Artifact contract',
    '## Done criteria',
    '## Stop conditions',
    '## Recovery',
    '## Observability',
  ]) assert.equal(text.includes(heading), true, `${relativePath} missing ${heading}`);
  assert.match(text, /current .*owner|existing .*owner/iu, `${family} must reuse an existing owner`);
  assert.match(text, /separate (?:action|connected-service|external)|does not authorize/iu,
    `${family} must separate external effects`);
  assert.match(text, /Do not|does not|cannot/iu, `${family} needs a non-goal boundary`);
}

for (const relativePath of templates) {
  const text = read(relativePath);
  frontmatter(text, relativePath);
  assert.doesNotMatch(text, /send immediately|publish automatically|auto-promote/iu);
}

assert.deepEqual(
  [...WORKRULES_OFFICE_FAMILIES].sort(),
  [...Object.keys(procedures), 'communication-package', 'knowledge-internalization'].sort(),
  'P6 procedure coverage must match the canonical office-family classifier',
);
for (const forbidden of [
  'routing/workrules-office-composition.json',
  'workrules/manifest.json',
]) assert.equal(fs.existsSync(path.join(root, forbidden)), false, forbidden);

const dispatcher = read('workflows/workrules-office-task.md');
for (const relativePath of Object.values(procedures)) {
  assert.equal(
    dispatcher.includes(path.basename(relativePath)),
    true,
    `dispatcher must reference ${relativePath}`,
  );
}
assert.match(dispatcher, /`communication-package`[\s\S]*current communication or email drafting owner/iu);
assert.match(dispatcher, /`knowledge-internalization`[\s\S]*knowledge-internalization\.md/iu);
assert.match(dispatcher, /communication-package[\s\S]*exact owner audit/iu);
assert.match(dispatcher, /Gmail, Calendar, Contacts,[\s\S]*publication/iu);
assert.match(dispatcher, /separate\s+protected\s+actions/iu);

const templateIndex = read('templates/work/README.md');
for (const relativePath of templates.slice(1)) {
  assert.equal(
    templateIndex.includes(path.basename(relativePath)),
    true,
    `template index must reference ${relativePath}`,
  );
}
assert.match(templateIndex, /information structures\*{0,2}, not visual house styles/iu);
assert.match(templateIndex, /does not create a Skill/iu);

const acceptanceRunbook = read(
  'docs/workrules-knowledge-compiler/P6-LOCAL-ACCEPTANCE.md',
);
for (const required of [
  '## 2. Reconcile current owners before accepting each procedure',
  '## 4. End-to-end fixture matrix',
  '## 5. Artifact-owner checks',
  '## 6. External-action separation',
  '## 9. Repository and delivery acceptance',
  '## 10. Stop boundary',
]) assert.equal(acceptanceRunbook.includes(required), true, required);
assert.match(acceptanceRunbook, /Keep P6 Draft while/iu);
assert.match(acceptanceRunbook, /native artifact owner is unavailable/iu);

const expectedPairs = Object.freeze([
  ['workflows/research-to-brief.md', 'templates/work/research-brief.md'],
  ['workflows/meeting-to-actions.md', 'templates/work/meeting-action-record.md'],
  ['workflows/document-production.md', 'templates/work/document-production-brief.md'],
  ['workflows/policy-to-sop.md', 'templates/work/policy-to-sop.md'],
  ['workflows/spreadsheet-to-insight.md', 'templates/work/spreadsheet-insight.md'],
  ['workflows/brief-to-presentation.md', 'templates/work/presentation-brief.md'],
]);
for (const [procedurePath, templatePath] of expectedPairs) {
  assert.equal(
    read(procedurePath).includes(templatePath),
    true,
    `${procedurePath} must bind ${templatePath}`,
  );
}

const allText = [
  ...Object.values(procedures).map(read),
  ...templates.map(read),
].join('\n');
for (const forbiddenClaim of [
  'automatically send the email',
  'automatically create the calendar event',
  'automatically publish',
  'automatically promote the Skill',
]) assert.equal(allText.includes(forbiddenClaim), false, forbiddenClaim);

process.stdout.write('workrules office procedures and templates selftest: PASS\n');
