#!/usr/bin/env node
// Metadata and memory consistency (audit G22): decision_owner is attribution,
// not an approval gate; rules and workflows carry no delivery status; a claimed
// lesson must be an exact lesson that the packet's own change produced; and the
// memory index states the same precedence as the decision log.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateExperienceDeclaration } from './devrules-lib/delivery/experience-contract.mjs';
import { auditGovernanceMetadata } from './devrules-lib/governance-metadata.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

// decision_owner has an operational meaning and is not used as a gate trigger.
assert.match(read('rules/workflow-management.md'), /`decision_owner` attributes the underlying choice[\s\S]{0,120}never creates a human approval gate/);
assert.doesNotMatch(read('workflows/architecture-change-review.md'), /workflow whose decision owner is the\s+user/);

// Delivery status never sits in rule or workflow frontmatter.
const statusFindings = (audit) => audit.findings.filter(({ code }) => code === 'delivery-status-in-authority');
assert.deepEqual(statusFindings(await auditGovernanceMetadata(root)), []);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-g22-'));
try {
  fs.mkdirSync(path.join(scratch, 'rules'), { recursive: true });
  fs.writeFileSync(path.join(scratch, 'rules', 'gate.md'), [
    '---', 'description: Scratch gate.', 'ownership: shared', 'governs: agent', 'activation: conditional',
    'enforcement: advisory', 'decision_owner: project', 'side_effects: none', 'status: implemented-pending-local-acceptance',
    '---', '', '# Scratch', '',
  ].join('\n'));
  assert.equal(statusFindings(await auditGovernanceMetadata(scratch)).length, 1);

  // Lesson references: exact title or stable id, produced by this change.
  const git = (...args) => execFileSync('git', ['-C', scratch, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q');
  git('config', 'user.email', 'selftest@example.invalid');
  git('config', 'user.name', 'selftest');
  fs.mkdirSync(path.join(scratch, 'memory'));
  const oldLesson = '## [2026-09-01] An old lesson about root cause analysis\n\n- Source: `LRN-20260901-001`\n';
  fs.writeFileSync(path.join(scratch, 'memory', 'lessons.md'), `# Lessons\n\n${oldLesson}`);
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  const baseCommit = git('rev-parse', 'HEAD');
  const newLesson = '## [2026-09-28] A new lesson this change produced\n\n- Source: `LRN-20260928-001`\n';
  fs.writeFileSync(path.join(scratch, 'memory', 'lessons.md'), `# Lessons\n\n${newLesson}\n${oldLesson}`);
  const manifestPath = path.join(scratch, 'delivery', 'changes', 'scratch', 'manifest.json');
  const errors = (reference, createdAt = '2026-09-28') => validateExperienceDeclaration({
    schemaVersion: 3,
    createdAt,
    source: { baseCommit },
    experience: { outcome: 'produced', lessons: [{ reference, statement: 'A statement that explains the lesson.' }] },
  }, manifestPath).errors.map(({ message }) => message);

  assert.deepEqual(errors('[2026-09-28] A new lesson this change produced'), []);
  assert.deepEqual(errors('LRN-20260928-001'), []);
  assert.match(errors('Root cause')[0], /complete title/);
  assert.match(errors('A new lesson this change')[0], /complete title/);
  assert.match(errors('[2026-09-01] An old lesson about root cause analysis')[0], /not added or modified by this change/);
  // Packets created before the rule took effect keep the complete-title check only.
  assert.deepEqual(errors('[2026-09-01] An old lesson about root cause analysis', '2026-09-27'), []);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

// The memory index and the decision log state one precedence rule.
assert.doesNotMatch(read('memory/README.md'), /newest applicable entry wins/);
assert.match(read('memory/decisions.md'), /## \[2026-07-14\] GitHub is remote history only; hosted Actions is opt-in\n\n- \*\*Superseded\*\*/);

console.log('governance-authority-metadata-selftest: ok');
