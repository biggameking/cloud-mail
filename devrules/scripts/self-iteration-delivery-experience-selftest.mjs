#!/usr/bin/env node
// Schema-v3 delivery verification.
//
// Two responsibilities, both of which exist only because schema v3 exists:
//
// 1. the experience gate — does a packet honestly declare whether the change
//    produced a reusable lesson, and can a *claimed* lesson be verified;
// 2. a regression guard that raising the schema version must never weaken the
//    requirement-lineage gate that v2 established.
//
// Split out of `self-iteration-delivery-selftest.mjs` so each file mirrors one
// module boundary: this one tracks `devrules-lib/delivery/experience-contract.mjs`
// plus the version predicate in `manifest-contract.mjs`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { validateDeliveryManifestFile } from './self-iteration-delivery.mjs';
import { report, withBundle } from './self-iteration-delivery-test-support.mjs';

// --- experience gate (schema v3) -------------------------------------------

/** Write a v3 packet with the given `experience` value and validate it. */
function withExperienceBundle(experience, callback, { lessonsFile = null } = {}) {
  return withBundle(({ root, directory, manifest }) => {
    manifest.schemaVersion = 3;
    if (experience !== undefined) manifest.experience = experience;
    fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    if (lessonsFile !== null) {
      fs.mkdirSync(path.join(root, 'memory'), { recursive: true });
      fs.writeFileSync(path.join(root, 'memory', 'lessons.md'), lessonsFile);
    }
    const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
    callback({ root, directory, manifest, result });
  });
}

const fieldsOf = (result) => result.errors.map(({ field }) => field);

// A v2 packet stays valid and is warned about, not failed. Legacy packets must
// not break merely because the gate became required.
withBundle(({ directory }) => {
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, true, 'v2 packets must remain valid');
  assert.ok(
    result.warnings.some(({ field }) => field === 'experience'),
    'v2 packets must be warned about the missing experience declaration',
  );
  assert.equal(result.summary.experienceOutcome, 'undeclared');
});

// v3 requires the declaration outright.
withExperienceBundle(undefined, ({ result }) => {
  assert.equal(result.ok, false);
  assert.ok(fieldsOf(result).includes('experience'), 'v3 must require experience');
});

// "none" is legitimate, but it must be a reason rather than a shrug.
withExperienceBundle({ outcome: 'none', reason: 'too short' }, ({ result }) => {
  assert.equal(result.ok, false);
  assert.ok(fieldsOf(result).includes('experience.reason'));
});
for (const shrug of ['n/a', '无', 'TBD', 'none', '见上']) {
  withExperienceBundle({ outcome: 'none', reason: shrug }, ({ result }) => {
    assert.equal(result.ok, false, `placeholder reason ${shrug} must be rejected`);
    assert.ok(fieldsOf(result).includes('experience.reason'));
  });
}
withExperienceBundle({ outcome: 'none', reason: 'The change fixed a typo and taught nothing reusable beyond the existing rule.' }, ({ result }) => {
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.summary.experienceOutcome, 'none');
  assert.equal(result.summary.experienceLessons, 0);
});

// Declaring "none" while listing lessons is contradictory.
withExperienceBundle({
  outcome: 'none',
  reason: 'The change fixed a typo and taught nothing reusable beyond the existing rule.',
  lessons: [{ reference: 'LRN-20260728-001', statement: 'placeholder' }],
}, ({ result }) => {
  assert.equal(result.ok, false);
  assert.ok(fieldsOf(result).includes('experience.lessons'));
});

// "produced" without lessons is an unsupported claim.
withExperienceBundle({ outcome: 'produced', lessons: [] }, ({ result }) => {
  assert.equal(result.ok, false);
  assert.ok(fieldsOf(result).includes('experience.lessons'));
});

// The decisive anti-formality check: a claimed lesson must exist in the file
// that is supposed to hold it.
const LESSONS = '# Lessons\n\n## [2026-07-28] A dirty repository is not convergence\n\n- Source: `LRN-20260728-001`\n';
withExperienceBundle({
  outcome: 'produced',
  lessons: [{ reference: 'LRN-99999999-999', statement: 'A lesson that was never written down anywhere.' }],
}, ({ result }) => {
  assert.equal(result.ok, false, 'a fabricated lesson reference must not validate');
  assert.ok(
    result.errors.some(({ field, message }) => field === 'experience.lessons[0].reference' && /memory\/lessons\.md/.test(message)),
    'the failure must name the file that should hold the lesson',
  );
}, { lessonsFile: LESSONS });

withExperienceBundle({
  outcome: 'produced',
  lessons: [{ reference: 'LRN-20260728-001', statement: 'A dirty or diverged repository is not convergence.' }],
}, ({ result }) => {
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.summary.experienceOutcome, 'produced');
  assert.equal(result.summary.experienceLessons, 1);
}, { lessonsFile: LESSONS });

// Fail closed: an unreadable lessons file must not be treated as "no lesson
// needed". An unverifiable claim is a failure, not a pass.
withExperienceBundle({
  outcome: 'produced',
  lessons: [{ reference: 'LRN-20260728-001', statement: 'Present only in a file that cannot be read.' }],
}, ({ result }) => {
  assert.equal(result.ok, false, 'an unverifiable lesson claim must fail closed');
  assert.ok(result.errors.some(({ field, message }) => field === 'experience.lessons[0].reference' && /could not be read/.test(message)));
});

// Unknown fields stay rejected so the block cannot accumulate undeclared meaning.
withExperienceBundle({ outcome: 'none', reason: 'The change fixed a typo and taught nothing reusable beyond the existing rule.', extra: true }, ({ result }) => {
  assert.equal(result.ok, false);
  assert.ok(fieldsOf(result).includes('experience.extra'));
});

// --- schema v3 must not weaken the lineage gate -----------------------------
//
// Regression guard. The lineage checks were originally written as an equality
// test against schema version 2, so raising the schema to 3 turned the whole
// lineage gate off: a v3 packet validated clean with no origin, no decisions,
// no requirement mappings, and no lineage heading in its report. These tests
// fail if a future version bump repeats that mistake.

/** Write a fully experience-declared v3 bundle, then mutate and re-validate it. */
function withV3Bundle(mutate, callback) {
  return withBundle((context) => {
    const { directory, manifest } = context;
    manifest.schemaVersion = 3;
    manifest.experience = {
      outcome: 'none',
      reason: 'This fixture exercises the delivery gate rather than recording a reusable lesson.',
    };
    mutate?.(context);
    fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    fs.writeFileSync(path.join(directory, 'report.md'), report(manifest));
    callback(context);
  });
}

// A v3 packet that omits the lineage object must fail, exactly as v2 does.
withV3Bundle(({ manifest }) => { delete manifest.requirementLineage; }, ({ directory }) => {
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false, 'schema v3 must not drop the requirement-lineage gate');
  assert.ok(result.errors.some(({ field }) => field === 'requirementLineage'), JSON.stringify(result.errors));
});

// The lineage must still be *evaluated*, not merely present: a v3 packet with a
// dangling decision reference must fail just as a v2 packet would.
withV3Bundle(({ manifest }) => {
  manifest.requirementLineage.requirements[0].decisionIds = ['DEC-MISSING'];
}, ({ directory }) => {
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false, 'v3 must still resolve decision references');
  assert.ok(result.errors.some(({ message }) => message.includes('unknown decision id DEC-MISSING')));
});

// And the report heading requirement must apply to v3 as well.
withV3Bundle(null, ({ directory, manifest }) => {
  fs.writeFileSync(
    path.join(directory, 'report.md'),
    report(manifest).replace('## Requirement and Decision Lineage', '## Lineage Removed'),
  );
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false, 'v3 must still require the lineage report heading');
  assert.ok(result.errors.some(({ message }) => message.includes('## Requirement and Decision Lineage')));
});

// The complete v3 packet still passes, so the guards above are not failing for
// an unrelated reason.
withV3Bundle(null, ({ directory }) => {
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.summary.schemaVersion, 3);
  assert.equal(result.summary.decisions, 2);
  assert.equal(result.summary.requirements, 1);
  assert.equal(result.summary.experienceOutcome, 'none');
});

process.stdout.write('Self-iteration delivery experience selftest: PASS\n');
