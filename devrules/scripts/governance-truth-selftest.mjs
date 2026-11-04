// Selftest for enforcement-truth audit and governance-subtraction check.
// Run: node scripts/governance-truth-selftest.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  auditEnforcementTruth,
  compiledStatusByDoc,
  parseDeclaredEnforcement,
} from './devrules-lib/enforcement-truth.mjs';
import { evaluateSubtraction } from './governance-subtraction-check.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-govtruth-'));

// --- parseDeclaredEnforcement ---
assert.equal(parseDeclaredEnforcement('---\nenforcement: hard\n---\nbody'), 'hard');
assert.equal(parseDeclaredEnforcement('---\nenforcement: gate\n---'), 'gate');
assert.equal(parseDeclaredEnforcement('no frontmatter here'), null);
assert.equal(parseDeclaredEnforcement('---\nenforcement: bogus\n---'), null);

// --- compiledStatusByDoc classification ---
const registry = {
  rules: [
    { ruleId: 'a', rulePath: 'devrules/rules/a.md', mode: 'enforce', protect: [{ command: 'x' }] },
    { ruleId: 'b', rulePath: 'devrules/rules/b.md', mode: 'observe', protect: [{ command: 'y' }] },
    { ruleId: 'c', rulePath: 'devrules/rules/c.md', mode: 'enforce', protect: [] },
    { ruleId: 'd', rulePath: 'devrules/workflows/d.md', mode: 'observe', protect: [{ command: 'z' }, { command: 'w' }] },
  ],
};
const compiled = compiledStatusByDoc(registry);
assert.equal(compiled.get('rules/a.md').status, 'compiled-enforce');
assert.equal(compiled.get('rules/b.md').status, 'compiled-observe');
assert.equal(compiled.get('rules/c.md').status, 'compiled-empty');
assert.equal(compiled.get('workflows/d.md').status, 'compiled-observe');
assert.equal(compiled.get('workflows/d.md').protectCount, 2);

// --- full audit on a fixture root ---
const root = path.join(tmp, 'fixture');
fs.mkdirSync(path.join(root, 'rules'), { recursive: true });
fs.mkdirSync(path.join(root, 'workflows'), { recursive: true });
fs.mkdirSync(path.join(root, 'hooks'), { recursive: true });
fs.writeFileSync(path.join(root, 'rules', 'a.md'), '---\nenforcement: hard\n---\nA');
fs.writeFileSync(path.join(root, 'rules', 'b.md'), '---\nenforcement: gate\n---\nB');
fs.writeFileSync(path.join(root, 'rules', 'c.md'), '---\nenforcement: hard\n---\nC');
fs.writeFileSync(path.join(root, 'rules', 'e.md'), '---\nenforcement: hard\n---\nE (text only)');
fs.writeFileSync(path.join(root, 'rules', 'f.md'), '---\nenforcement: advisory\n---\nF (advisory text-only is fine)');
fs.writeFileSync(path.join(root, 'workflows', 'd.md'), '---\nenforcement: gate\n---\nD');
fs.writeFileSync(path.join(root, 'hooks', 'gate-registry.json'), JSON.stringify(registry));

const audit = auditEnforcementTruth({ root });
assert.equal(audit.registryPresent, true);
assert.equal(audit.summary.total, 6);
assert.equal(audit.summary.machineClaiming, 5); // all except advisory f
const findings = Object.fromEntries(audit.documents.map((d) => [d.path, d.finding]));
assert.equal(findings['rules/a.md'], 'consistent');
assert.equal(findings['rules/b.md'], 'consistent'); // declared gate tolerates compiled-observe (downgrade finding is hard-only)
assert.equal(findings['rules/c.md'], 'declared-machine-enforced-but-not-compiled'); // compiled-empty
assert.equal(findings['rules/e.md'], 'declared-machine-enforced-but-not-compiled'); // text-only
assert.equal(findings['rules/f.md'], 'consistent'); // advisory + text-only is honest
assert.equal(findings['workflows/d.md'], 'consistent'); // gate + compiled-observe
assert.equal(audit.summary.byFinding['declared-machine-enforced-but-not-compiled'], 2);

// --- missing registry: everything text-only, warning surfaced ---
const auditNoReg = auditEnforcementTruth({ root: path.join(tmp, 'empty-root') });
assert.equal(auditNoReg.registryPresent, false);
assert.equal(auditNoReg.summary.total, 0);

// --- subtraction evaluation logic ---
const balanced = evaluateSubtraction(
  [{ status: 'A', path: 'rules/new.md' }, { status: 'D', path: 'rules/old.md' }],
  null,
);
assert.equal(balanced.pass, true);
assert.equal(balanced.netAdd, 0);

const subtractive = evaluateSubtraction([{ status: 'D', path: 'rules/old.md' }], null);
assert.equal(subtractive.pass, true);
assert.equal(subtractive.netAdd, -1);

const growth = evaluateSubtraction(
  [{ status: 'A', path: 'rules/new.md' }, { status: 'M', path: 'rules/other.md' }],
  null,
);
assert.equal(growth.pass, false);
assert.equal(growth.netAdd, 1);
assert.match(growth.rule, /--allow-net-add/);

const justified = evaluateSubtraction([{ status: 'A', path: 'rules/new.md' }], 'splitting an oversized rule');
assert.equal(justified.pass, true);
assert.equal(justified.overrideReason, 'splitting an oversized rule');

// --- CLI: enforcement truth audit on the real repo (read-only) ---
const repoRoot = path.resolve(import.meta.dirname, '..');
const auditOut = execFileSync(process.execPath, ['scripts/enforcement-truth-audit.mjs', '--repo', repoRoot, '--json'], {
  cwd: repoRoot,
  encoding: 'utf8',
});
const realAudit = JSON.parse(auditOut);
assert.equal(realAudit.registryPresent, true);
assert.ok(realAudit.summary.total > 200, `expected 200+ governance docs, got ${realAudit.summary.total}`);
// Ratchet: the declared-vs-compiled gap population may only shrink. Lower the
// ceiling when documents are reconciled; closing every gap keeps this green.
const ENFORCEMENT_GAP_CEILING = 107;
assert.ok(
  realAudit.summary.gaps <= ENFORCEMENT_GAP_CEILING,
  `enforcement-truth gaps rose to ${realAudit.summary.gaps} (ceiling ${ENFORCEMENT_GAP_CEILING}); compile the gate, downgrade the declaration, or retire a document`,
);

// --- CLI: --strict exits 1 on the real repo (gaps are known to exist) ---
let strictFailed = false;
try {
  execFileSync(process.execPath, ['scripts/enforcement-truth-audit.mjs', '--repo', repoRoot, '--strict'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: 'pipe',
  });
} catch (error) {
  strictFailed = error.status === 1;
}
assert.equal(strictFailed, realAudit.summary.gaps > 0, '--strict fails exactly when declared-vs-compiled gaps exist');

// --- CLI: subtraction check on the real repo, HEAD vs itself is balanced ---
const subOut = execFileSync(
  process.execPath,
  ['scripts/governance-subtraction-check.mjs', '--base', 'HEAD', '--head', 'HEAD', '--json'],
  { cwd: repoRoot, encoding: 'utf8' },
);
const sub = JSON.parse(subOut);
assert.equal(sub.pass, true);
assert.equal(sub.netAdd, 0);
assert.ok(sub.maturityCoverage.documents > 200);
assert.ok(sub.maturityCoverage.missingReviewAfter > 0, 'maturity coverage gap must be reported');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('governance-truth-selftest: all assertions passed');
